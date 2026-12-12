import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createMockSocketContext, type MockSocketClient, type MockIO } from '@games/test-utils';
import { type RoomManager, type MetricsCollector } from '@games/server-core';
import { CaveRoom } from '../CaveRoom.js';
import { registerGameHandlers, handleCluerRemoved } from './gameHandlers.js';
import { BONK_COOLDOWN_MS, GamePhase } from '@games/odes-for-cave-men-shared';

const socketOpts = {
  roomFactory: (code: string, hostId: string) => new CaveRoom(code, hostId),
  roomFromJSON: (data: any) => CaveRoom.fromJSON(data),
};

function setupRoom(rooms: RoomManager<CaveRoom>, ctx: any): CaveRoom {
  const room = rooms.createRoom('host1');
  room.addPlayer('host1', 'Host', 'mock-socket-id');
  room.addPlayer('p2', 'Player2', 'sock2');
  room.addPlayer('p3', 'Player3', 'sock3');
  room.addPlayer('p4', 'Player4', 'sock4');
  room.getPlayer('host1')!.team = 'A';
  room.getPlayer('p2')!.team = 'A';
  room.getPlayer('p3')!.team = 'B';
  room.getPlayer('p4')!.team = 'B';
  rooms.trackPlayer('host1', room.code);
  rooms.trackPlayer('p2', room.code);
  rooms.trackPlayer('p3', room.code);
  rooms.trackPlayer('p4', room.code);
  ctx.setPlayerId('host1');
  return room;
}

describe('cave game handlers', () => {
  let socket: MockSocketClient;
  let io: MockIO;
  let rooms: RoomManager<CaveRoom>;
  let metrics: MetricsCollector;
  let ctx: any;

  beforeEach(() => {
    const mock = createMockSocketContext<CaveRoom>(socketOpts);
    socket = mock.socket;
    io = mock.io;
    rooms = mock.rooms;
    metrics = mock.metrics;
    ctx = mock.ctx;
    registerGameHandlers(mock.ctx);
  });

  afterEach(() => {
    rooms.destroy();
    metrics.destroy();
  });

  describe('turn:pick-cluer', () => {
    it('changes cluer during READY phase', () => {
      const room = setupRoom(rooms, ctx);
      room.startGame(); // phase = READY, playingTeam = A, cluerId = auto-picked
      const originalCluer = room.game!.cluerId;

      // Pick a different cluer on team A
      const newCluer = originalCluer === 'host1' ? 'p2' : 'host1';
      socket.trigger('turn:pick-cluer', { cluerId: newCluer });

      expect(room.game!.cluerId).toBe(newCluer);
      const event = io.getRoomEvent(room.code, 'turn:cluer-changed');
      expect(event).toHaveLength(1);
      expect(event[0][0].cluerId).toBe(newCluer);
    });

    it('rejects player not on playing team', () => {
      const room = setupRoom(rooms, ctx);
      room.startGame(); // playing team A

      socket.trigger('turn:pick-cluer', { cluerId: 'p3' }); // p3 is on team B
      expect(room.game!.cluerId).not.toBe('p3');
    });

    it('rejects a sender who is not on the playing team', () => {
      const room = setupRoom(rooms, ctx);
      room.startGame(); // playing team A
      room.game!.cluerId = 'host1';
      ctx.setPlayerId('p3'); // team B

      socket.trigger('turn:pick-cluer', { cluerId: 'p2' });
      expect(room.game!.cluerId).toBe('host1');
      expect(io.getRoomEvent(room.code, 'turn:cluer-changed')).toHaveLength(0);
    });

    it('rejects a disconnected or removed target', () => {
      const room = setupRoom(rooms, ctx);
      room.startGame();
      room.game!.cluerId = 'host1';
      room.getPlayer('p2')!.connected = false;

      socket.trigger('turn:pick-cluer', { cluerId: 'p2' });
      expect(room.game!.cluerId).toBe('host1');

      room.getPlayer('p2')!.connected = true;
      room.getPlayer('p2')!.removed = true;
      socket.trigger('turn:pick-cluer', { cluerId: 'p2' });
      expect(room.game!.cluerId).toBe('host1');
      expect(io.getRoomEvent(room.code, 'turn:cluer-changed')).toHaveLength(0);
    });

    it('rejects when not in READY phase', () => {
      const room = setupRoom(rooms, ctx);
      room.startGame();
      room.startTurn(); // phase = PLAYING

      const cluerBefore = room.game!.cluerId;
      socket.trigger('turn:pick-cluer', { cluerId: 'p2' });
      expect(room.game!.cluerId).toBe(cluerBefore);
    });
  });

  describe('turn:start', () => {
    it('the cluer starts the turn', () => {
      const room = setupRoom(rooms, ctx);
      room.startGame();
      room.game!.cluerId = 'p2';
      ctx.setPlayerId('p2');

      socket.trigger('turn:start');
      expect(room.game!.phase).toBe(GamePhase.PLAYING);
      room.clearTimer();
    });

    it('the host cannot start for an offline cluer', () => {
      const room = setupRoom(rooms, ctx);
      room.startGame();
      room.game!.cluerId = 'p2';
      room.getPlayer('p2')!.connected = false;

      socket.trigger('turn:start'); // ctx is host1
      expect(room.game!.phase).toBe(GamePhase.READY);
    });
  });

  describe('review', () => {
    function toReview(room: CaveRoom) {
      room.startGame();
      room.game!.cluerId = 'p2';
      room.startTurn();
      room.resolveCurrentWord({ result: 'correct', points: 3 });
      room.endTurn(); // REVIEW, playing team A (host1, p2)
    }

    it('a playing team member who is not the cluer can adjust and lock in', () => {
      const room = setupRoom(rooms, ctx);
      toReview(room);
      ctx.setPlayerId('host1');

      socket.trigger('review:adjust', { index: 0, points: 1 });
      expect(room.game!.scores.A).toBe(1);
      socket.trigger('review:lock-in');
      expect(room.game!.phase).toBe(GamePhase.READY);
      expect(room.game!.playingTeam).toBe('B');
    });

    it('a host on the other team cannot adjust or lock in, even with the cluer offline', () => {
      const room = setupRoom(rooms, ctx);
      room.getPlayer('host1')!.team = 'B';
      room.getPlayer('p3')!.team = 'A';
      toReview(room);
      room.getPlayer('p2')!.connected = false;
      ctx.setPlayerId('host1');

      socket.trigger('review:adjust', { index: 0, points: 1 });
      socket.trigger('review:lock-in');
      expect(room.game!.scores.A).toBe(3);
      expect(room.game!.phase).toBe(GamePhase.REVIEW);
    });

    it('an opponent cannot lock in', () => {
      const room = setupRoom(rooms, ctx);
      toReview(room);
      ctx.setPlayerId('p3');

      socket.trigger('review:lock-in');
      expect(room.game!.phase).toBe(GamePhase.REVIEW);
    });

    it('tells everyone the cluer name, kept for a cluer who left', () => {
      const room = setupRoom(rooms, ctx);
      room.startGame();
      room.game!.cluerId = 'p2';
      room.startTurn();
      room.kickPlayer('p2');
      handleCluerRemoved({ room, removedId: 'p2', io: ctx.io });

      expect(io.getRoomEvent(room.code, 'turn:review')[0][0].cluerName).toBe('Player2');
      expect(room.gameStateFor('host1')!.cluerName).toBe('Player2');
      expect(room.playerDTOs().map((p) => p.id)).not.toContain('p2');
    });
  });

  describe('bonk:alert', () => {
    function startPlayingAsOpponent(room: CaveRoom) {
      room.startGame();
      room.game!.cluerId = 'p2';
      room.startTurn();
      ctx.setPlayerId('p3'); // team B
    }

    afterEach(() => {
      vi.useRealTimers();
    });

    it('flashes the cluer at most once per cooldown for each opponent', () => {
      vi.useFakeTimers();
      const room = setupRoom(rooms, ctx);
      startPlayingAsOpponent(room);

      socket.trigger('bonk:alert');
      socket.trigger('bonk:alert');
      expect(io.getRoomEvent('sock2', 'bonk:flash')).toHaveLength(1);

      vi.advanceTimersByTime(BONK_COOLDOWN_MS - 1);
      socket.trigger('bonk:alert');
      expect(io.getRoomEvent('sock2', 'bonk:flash')).toHaveLength(1);

      vi.advanceTimersByTime(1);
      socket.trigger('bonk:alert');
      expect(io.getRoomEvent('sock2', 'bonk:flash')).toHaveLength(2);
    });

    it('one opponent on cooldown does not block another', () => {
      vi.useFakeTimers();
      const room = setupRoom(rooms, ctx);
      startPlayingAsOpponent(room);

      socket.trigger('bonk:alert');
      ctx.setPlayerId('p4');
      socket.trigger('bonk:alert');
      expect(io.getRoomEvent('sock2', 'bonk:flash')).toHaveLength(2);
    });

    it('the playing team cannot bonk', () => {
      const room = setupRoom(rooms, ctx);
      startPlayingAsOpponent(room);
      ctx.setPlayerId('host1');

      socket.trigger('bonk:alert');
      expect(io.getRoomEvent('sock2', 'bonk:flash')).toHaveLength(0);
    });
  });

  describe('game:next-round', () => {
    function toRoundResult(room: CaveRoom) {
      room.startGame();
      room.startTurn();
      room.endTurn();
      room.lockInReview();
      room.startTurn();
      room.endTurn();
      room.lockInReview(); // -> ROUND_RESULT
    }

    it('any player, not only the host, starts the next round', () => {
      const room = setupRoom(rooms, ctx);
      toRoundResult(room);
      ctx.setPlayerId('p3');

      socket.trigger('game:next-round');
      expect(room.game!.phase).toBe(GamePhase.READY);
      expect(room.game!.round).toBe(2);
      expect(io.getRoomEvent(room.code, 'turn:ready')).toHaveLength(1);
    });
  });

  describe('game:end', () => {
    it('host ends game during ROUND_RESULT', () => {
      const room = setupRoom(rooms, ctx);
      room.startGame();
      room.startTurn();
      room.endTurn();
      room.lockInReview();
      room.startTurn();
      room.endTurn();
      room.lockInReview(); // -> ROUND_RESULT

      socket.trigger('game:end');
      expect(room.game!.phase).toBe(GamePhase.GAME_OVER);
      const event = io.getRoomEvent(room.code, 'round:ended');
      expect(event).toHaveLength(1);
      expect(event[0][0].phase).toBe(GamePhase.GAME_OVER);
      expect(event[0][0].roundHistory).toHaveLength(1);
      expect(event[0][0].roundHistory).toBe(room.getRoundHistory());
    });

    it('non-host cannot end game', () => {
      const room = setupRoom(rooms, ctx);
      room.startGame();
      room.startTurn();
      room.endTurn();
      room.lockInReview();
      room.startTurn();
      room.endTurn();
      room.lockInReview();

      ctx.setPlayerId('p2'); // not host
      socket.trigger('game:end');
      expect(room.game!.phase).toBe(GamePhase.ROUND_RESULT);
    });

    it('rejects when not in ROUND_RESULT phase', () => {
      const room = setupRoom(rooms, ctx);
      room.startGame(); // phase = READY

      socket.trigger('game:end');
      expect(room.game!.phase).toBe(GamePhase.READY);
    });
  });

  describe('clue:end-turn', () => {
    it('cluer can end turn early during PLAYING', () => {
      const room = setupRoom(rooms, ctx);
      room.startGame();
      room.startTurn();
      room.beginTimer(() => {});
      const cluerId = room.game!.cluerId!;
      ctx.setPlayerId(cluerId);

      socket.trigger('clue:end-turn');
      expect(room.game!.phase).toBe(GamePhase.REVIEW);
    });

    it('non-cluer cannot end turn', () => {
      const room = setupRoom(rooms, ctx);
      room.startGame();
      room.startTurn();
      room.beginTimer(() => {});
      // ctx is still host1, who may or may not be cluer
      const nonCluer = room.game!.cluerId === 'host1' ? 'p2' : 'host1';
      ctx.setPlayerId(nonCluer);

      socket.trigger('clue:end-turn');
      expect(room.game!.phase).toBe(GamePhase.PLAYING);
    });
  });

  describe('word:resolve', () => {
    function startPlaying(room: CaveRoom) {
      room.startGame();
      room.game!.cluerId = 'p2';
      room.startTurn();
      ctx.setPlayerId('p2');
    }

    it('scores a valid +3 for the word the cluer saw', () => {
      const room = setupRoom(rooms, ctx);
      startPlaying(room);

      socket.trigger('word:resolve', { result: 'correct', points: 3, index: 0 });
      expect(room.game!.scores.A).toBe(3);
      expect(room.game!.currentWordIndex).toBe(1);
    });

    it('ignores a repeated tap for the same word, so the next unseen word is not scored', () => {
      const room = setupRoom(rooms, ctx);
      startPlaying(room);

      socket.trigger('word:resolve', { result: 'correct', points: 1, index: 0 });
      socket.trigger('word:resolve', { result: 'correct', points: 1, index: 0 });
      expect(room.game!.scores.A).toBe(1);
      expect(room.game!.currentWordIndex).toBe(1);
      expect(room.game!.words[1].result).toBeNull();
    });

    it('rejects client supplied points and unknown results', () => {
      const room = setupRoom(rooms, ctx);
      startPlaying(room);

      socket.trigger('word:resolve', { result: 'correct', points: 1000, index: 0 });
      socket.trigger('word:resolve', { result: 'hacked', points: 5, index: 0 });
      expect(room.game!.scores.A).toBe(0);
      expect(room.game!.currentWordIndex).toBe(0);
    });

    it('scores skipped as -1 whatever points the client sends', () => {
      const room = setupRoom(rooms, ctx);
      startPlaying(room);

      socket.trigger('word:resolve', { result: 'skipped', points: 5, index: 0 });
      expect(room.game!.scores.A).toBe(-1);
    });
  });

  describe('cluer kicked', () => {
    function setupThreeOnA(room: CaveRoom) {
      room.addPlayer('p5', 'Player5', 'sock5');
      room.getPlayer('p5')!.team = 'A';
      rooms.trackPlayer('p5', room.code);
      room.startGame();
      room.game!.cluerId = 'p2';
    }

    it('in REVIEW keeps the kicked cluer so a teammate can lock in instead of stalling', () => {
      const room = setupRoom(rooms, ctx);
      setupThreeOnA(room);
      room.startTurn();
      room.endTurn(); // REVIEW

      room.kickPlayer('p2');
      handleCluerRemoved({ room, removedId: 'p2', io: ctx.io });
      expect(room.game!.cluerId).toBe('p2');

      ctx.setPlayerId('host1');
      socket.trigger('review:lock-in');
      expect(room.game!.phase).toBe(GamePhase.READY);
      expect(room.game!.playingTeam).toBe('B');
      expect(io.getRoomEvent(room.code, 'turn:ready')).toHaveLength(1);
    });

    it('in PLAYING ends the turn and tells everyone', () => {
      const room = setupRoom(rooms, ctx);
      setupThreeOnA(room);
      room.startTurn();
      room.beginTimer(() => {});

      room.kickPlayer('p2');
      handleCluerRemoved({ room, removedId: 'p2', io: ctx.io });
      expect(room.game!.phase).toBe(GamePhase.REVIEW);
      expect(io.getRoomEvent(room.code, 'turn:review')).toHaveLength(1);
    });

    it('in READY picks a connected teammate and tells everyone', () => {
      const room = setupRoom(rooms, ctx);
      setupThreeOnA(room);

      room.kickPlayer('p2');
      handleCluerRemoved({ room, removedId: 'p2', io: ctx.io });
      expect(['host1', 'p5']).toContain(room.game!.cluerId);
      const event = io.getRoomEvent(room.code, 'turn:ready');
      expect(event).toHaveLength(1);
      expect(event[0][0].cluerId).toBe(room.game!.cluerId);
    });

    it('ignores a kicked player who is not the cluer', () => {
      const room = setupRoom(rooms, ctx);
      setupThreeOnA(room);
      room.startTurn();

      room.kickPlayer('p5');
      handleCluerRemoved({ room, removedId: 'p5', io: ctx.io });
      expect(room.game!.phase).toBe(GamePhase.PLAYING);
      expect(room.game!.cluerId).toBe('p2');
    });
  });
});
