import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createMockSocketContext, type MockSocketClient, type MockIO } from '@games/test-utils';
import type { RoomManager, MetricsCollector, SocketContext } from '@games/server-core';
import { GamePhase } from '@games/adtaboo-shared';
import { AdtabooRoom } from '../AdtabooRoom.js';
import { registerAdtabooLobbyHandlers } from './lobbyHandlers.js';
import { registerSetupHandlers, prepareCluingPhase } from './setupHandlers.js';
import { registerGameHandlers } from './gameHandlers.js';
import { handlePlayerKicked } from './departureHandlers.js';

vi.mock('../words/index.js', () => ({ fetchWords: async (count: number) => Array(count).fill('fresh') }));

/** Team A: host1 (host, TM), p2 (cluer). Team B: p3 (TM), p4 (cluer). */
function startedRoom(rooms: RoomManager<AdtabooRoom>): AdtabooRoom {
  const room = rooms.createRoom('host1');
  const seats = [
    ['host1', 'A'],
    ['p2', 'A'],
    ['p3', 'B'],
    ['p4', 'B'],
  ] as const;
  for (const [id, team] of seats) {
    room.addPlayer(id, id, `sock-${id}`);
    room.getPlayer(id)!.team = team;
    rooms.trackPlayer(id, room.code);
  }
  room.setTabooMaster('A', 'host1');
  room.setTabooMaster('B', 'p3');
  room.startGame();
  room.game!.challenges.A.cards = [
    { word: 'cat', result: null },
    { word: 'dog', result: null },
  ];
  room.game!.challenges.A.tabooWords = ['meow'];
  room.game!.challenges.B.cards = [{ word: 'sun', result: null }];
  room.game!.challenges.B.tabooWords = ['hot'];
  return room;
}

describe('adtaboo game flow', () => {
  let socket: MockSocketClient;
  let io: MockIO;
  let rooms: RoomManager<AdtabooRoom>;
  let metrics: MetricsCollector;
  let ctx: SocketContext<AdtabooRoom>;
  let room: AdtabooRoom;

  beforeEach(() => {
    vi.useFakeTimers();
    const mock = createMockSocketContext<AdtabooRoom>({
      roomFactory: (code, hostId) => new AdtabooRoom(code, hostId),
      roomFromJSON: (data) => AdtabooRoom.fromJSON(data),
    });
    ({ socket, io, rooms, metrics, ctx } = mock);
    registerAdtabooLobbyHandlers(ctx);
    registerSetupHandlers(ctx);
    registerGameHandlers(ctx);
    room = startedRoom(rooms);
  });

  afterEach(() => {
    room.clearTimer();
    rooms.destroy();
    metrics.destroy();
    vi.useRealTimers();
  });

  describe('turn start when the cluer is gone before Begin (P0 stall)', () => {
    beforeEach(() => {
      prepareCluingPhase(room, 'A', io as never);
    });

    it('host starts the turn for a kicked cluer, and the turn ends on the timer', () => {
      room.kickPlayer('p2');
      ctx.setPlayerId('host1');
      socket.trigger('clue:begin');

      expect(room.game!.timerEnd).not.toBeNull();
      expect(io.getRoomEvent(room.code, 'clue:timer-started')).toHaveLength(1);
      vi.advanceTimersByTime(room.settings.timerSeconds * 1000);
      expect(room.game!.phase).toBe(GamePhase.REVIEW_A);
    });

    it('host starts the turn for a disconnected cluer', () => {
      room.getPlayer('p2')!.connected = false;
      ctx.setPlayerId('host1');
      socket.trigger('clue:begin');
      expect(room.game!.timerEnd).not.toBeNull();
    });

    it('host cannot start while the cluer is connected', () => {
      ctx.setPlayerId('host1');
      socket.trigger('clue:begin');
      expect(room.game!.timerEnd).toBeNull();
    });

    it('a non-host cannot start for a gone cluer', () => {
      room.getPlayer('p2')!.connected = false;
      ctx.setPlayerId('p3');
      socket.trigger('clue:begin');
      expect(room.game!.timerEnd).toBeNull();
    });

    it('nobody can start a timer during review', () => {
      room.game!.phase = GamePhase.REVIEW_A;
      ctx.setPlayerId('p2');
      socket.trigger('clue:begin');
      expect(room.game!.timerEnd).toBeNull();
    });
  });

  describe('Taboo Master departure', () => {
    it('a kicked TM is replaced by a connected teammate and the room is told', () => {
      // Same order as server-core player:kick: kickPlayer, then the onPlayerKicked callback
      room.kickPlayer('p3');
      handlePlayerKicked({ room, kickedId: 'p3', io: io as never });

      expect(room.tabooMasters.B).toBe('p4');
      expect(io.getRoomEvent(room.code, 'taboo-master:updated').at(-1)).toEqual([
        { tabooMasters: { A: 'host1', B: 'p4' } },
      ]);
    });

    it('a TM kicked mid turn is replaced and the new TM gets the taboo words to buzz', () => {
      prepareCluingPhase(room, 'A', io as never);
      room.kickPlayer('p3');
      handlePlayerKicked({ room, kickedId: 'p3', io: io as never });

      const [payload] = io.getRoomEvent('sock-p4', 'clue:start').at(-1)!;
      expect(payload).toMatchObject({ team: 'A', tabooWords: ['meow'] });
    });

    it('a TM who leaves hands the role on and tells the rest of the room', () => {
      // Same order as server-core room:leave: removePlayer, then the onPlayerKicked callback
      room.removePlayer('p3');
      handlePlayerKicked({ room, kickedId: 'p3', io: io as never });

      expect(room.tabooMasters.B).toBe('p4');
      expect(io.getRoomEvent(room.code, 'taboo-master:updated').at(-1)).toEqual([
        { tabooMasters: { A: 'host1', B: 'p4' } },
      ]);
    });

    it('a TM kicked in the lobby clears the slot and the room is told', () => {
      const lobby = rooms.createRoom('lobbyHost');
      for (const [id, team] of [
        ['lobbyHost', 'A'],
        ['lobbyTM', 'B'],
      ] as const) {
        lobby.addPlayer(id, id, `sock-${id}`);
        lobby.getPlayer(id)!.team = team;
      }
      lobby.setTabooMaster('B', 'lobbyTM');

      lobby.kickPlayer('lobbyTM');
      handlePlayerKicked({ room: lobby, kickedId: 'lobbyTM', io: io as never });

      expect(lobby.tabooMasters.B).toBeNull();
      expect(io.getRoomEvent(lobby.code, 'taboo-master:updated').at(-1)).toEqual([
        { tabooMasters: { A: null, B: null } },
      ]);
    });

    it('host setting a TM on the cluing team mid turn sends that player no taboo words', () => {
      prepareCluingPhase(room, 'A', io as never);
      ctx.setPlayerId('host1');
      socket.trigger('taboo-master:set', { team: 'A', masterId: 'p2' });

      expect(room.tabooMasters.A).toBe('p2');
      const toCluer = io.getRoomEvent('sock-p2', 'clue:start').map(([p]) => p as { tabooWords: string[] });
      expect(toCluer.every((p) => p.tabooWords.length === 0)).toBe(true);
    });
  });

  describe('malformed payloads are ignored instead of throwing', () => {
    const events = [
      'team:join',
      'team:assign',
      'team-names:update',
      'taboo-master:set',
      'settings:update',
      'setup:pick-clue-giver',
      'setup:suggest',
      'setup:remove',
      'setup:refresh-word',
      'clue:got-it',
      'clue:undo',
      'taboo:buzz',
      'taboo:undo-buzz',
      'review:buzz',
      'review:undo-buzz',
      'review:toggle-card',
    ];
    const payloads = [undefined, null, 1, {}, { team: 7, word: 1, cardIndex: 'length', tabooWord: 'toString' }];
    const phases = [GamePhase.PARALLEL_SETUP, GamePhase.CLUING_A, GamePhase.REVIEW_A];

    it.each(phases)('in %s', (phase) => {
      room.game!.phase = phase;
      const before = JSON.stringify(room.game);
      for (const playerId of ['host1', 'p2', 'p3']) {
        ctx.setPlayerId(playerId);
        for (const event of events) {
          for (const payload of payloads) {
            expect(() => socket.trigger(event, payload)).not.toThrow();
          }
        }
      }
      expect(JSON.stringify(room.game)).toBe(before);
    });
  });

  describe('server guards match what the UI offers', () => {
    it('play-again is ignored before GAME_OVER', () => {
      ctx.setPlayerId('host1');
      socket.trigger('game:play-again');
      expect(room.game).not.toBeNull();

      room.game!.phase = GamePhase.GAME_OVER;
      socket.trigger('game:play-again');
      expect(room.game).toBeNull();
    });

    it('a locked challenge cannot be edited until it is unlocked', async () => {
      room.settings.maxTabooWords = 1;
      room.game!.challenges.B.tabooSuggestions = ['hot'];
      ctx.setPlayerId('host1');
      socket.trigger('setup:confirm');
      expect(room.game!.challenges.B.ready).toBe(true);

      socket.trigger('setup:suggest', { word: 'warm' });
      socket.trigger('setup:remove', { word: 'hot' });
      socket.trigger('setup:refresh-word', { cardIndex: 0 });
      await vi.advanceTimersByTimeAsync(0);
      expect(room.game!.challenges.B.tabooSuggestions).toEqual(['hot']);
      expect(room.game!.challenges.B.cards[0].word).toBe('sun');

      socket.trigger('setup:unconfirm');
      socket.trigger('setup:suggest', { word: 'warm' });
      expect(room.game!.challenges.B.tabooSuggestions).toEqual(['hot', 'warm']);
    });

    it('lock-in error names the exact taboo word count', () => {
      ctx.setPlayerId('host1');
      socket.trigger('setup:confirm');
      expect(socket.getLastEmitted('room:error')).toEqual([{ message: 'Need exactly 20 taboo words' }]);
    });

    it('both TMs can refresh a word at the same time', async () => {
      await Promise.all([room.refreshWord('A', 0), room.refreshWord('B', 0)]);
      expect(room.game!.challenges.A.cards[0].word).toBe('fresh');
      expect(room.game!.challenges.B.cards[0].word).toBe('fresh');
    });

    it('undo-buzz ignores words that are not taboo words', () => {
      room.prepareCluingPhase('A');
      expect(room.undoBuzzTabooWord('toString')).toBeNull();
      expect(room.game!.scores.A).toBe(0);
    });
  });

  describe('round result: anyone advances, only the host ends the game', () => {
    beforeEach(() => {
      room.game!.phase = GamePhase.ROUND_RESULT;
    });

    it('a non host starts the next round', () => {
      ctx.setPlayerId('p4');
      socket.trigger('round:next');

      expect(room.game!.phase).toBe(GamePhase.PARALLEL_SETUP);
      expect(room.game!.round).toBe(2);
      expect(io.getRoomEvent(room.code, 'setup:started')).toHaveLength(1);
    });

    it('a second Next Round tap from another player does not skip a round', () => {
      ctx.setPlayerId('p4');
      socket.trigger('round:next');
      ctx.setPlayerId('p2');
      socket.trigger('round:next');

      expect(room.game!.round).toBe(2);
      expect(io.getRoomEvent(room.code, 'setup:started')).toHaveLength(1);
    });

    it('a non host cannot end the game', () => {
      ctx.setPlayerId('p2');
      socket.trigger('game:end');

      expect(room.game!.phase).toBe(GamePhase.ROUND_RESULT);
      expect(io.getRoomEvent(room.code, 'round:ended')).toHaveLength(0);
    });

    it('the host ends the game', () => {
      ctx.setPlayerId('host1');
      socket.trigger('game:end');

      expect(room.game!.phase).toBe(GamePhase.GAME_OVER);
    });
  });
});
