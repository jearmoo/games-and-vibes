import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createMockSocketContext, type MockSocketClient, type MockIO } from '@games/test-utils';
import { type RoomManager, type MetricsCollector } from '@games/server-core';
import { AdtabooRoom } from '../AdtabooRoom.js';
import { registerAdtabooLobbyHandlers } from './lobbyHandlers.js';

const socketOpts = {
  roomFactory: (code: string, hostId: string) => new AdtabooRoom(code, hostId),
  roomFromJSON: (data: any) => AdtabooRoom.fromJSON(data),
};

function setupRoom(rooms: RoomManager<AdtabooRoom>, ctx: any): AdtabooRoom {
  const room = rooms.createRoom('host1');
  room.addPlayer('host1', 'Host', 'mock-socket-id');
  room.addPlayer('p2', 'Player2', 'sock2');
  room.addPlayer('p3', 'Player3', 'sock3');
  room.addPlayer('p4', 'Player4', 'sock4');
  rooms.trackPlayer('host1', room.code);
  rooms.trackPlayer('p2', room.code);
  rooms.trackPlayer('p3', room.code);
  rooms.trackPlayer('p4', room.code);
  ctx.setPlayerId('host1');
  return room;
}

describe('adtaboo lobby handlers', () => {
  let socket: MockSocketClient;
  let io: MockIO;
  let rooms: RoomManager<AdtabooRoom>;
  let metrics: MetricsCollector;
  let ctx: any;

  beforeEach(() => {
    const mock = createMockSocketContext<AdtabooRoom>(socketOpts);
    socket = mock.socket;
    io = mock.io;
    rooms = mock.rooms;
    metrics = mock.metrics;
    ctx = mock.ctx;
    registerAdtabooLobbyHandlers(mock.ctx);
  });

  afterEach(() => {
    rooms.destroy();
    metrics.destroy();
  });

  describe('team:join', () => {
    it('allows any player to join a team', () => {
      const room = setupRoom(rooms, ctx);
      ctx.setPlayerId('p2');

      socket.trigger('team:join', { team: 'A' });

      expect(room.getPlayer('p2')!.team).toBe('A');
      expect(io.getRoomEvent(room.code, 'team:updated')).toHaveLength(1);
    });

    it('allows any player to switch teams', () => {
      const room = setupRoom(rooms, ctx);
      room.getPlayer('p2')!.team = 'A';
      ctx.setPlayerId('p2');

      socket.trigger('team:join', { team: 'B' });

      expect(room.getPlayer('p2')!.team).toBe('B');
    });

    it('allows any player to unassign with null', () => {
      const room = setupRoom(rooms, ctx);
      room.getPlayer('p2')!.team = 'A';
      ctx.setPlayerId('p2');

      socket.trigger('team:join', { team: null });

      expect(room.getPlayer('p2')!.team).toBeNull();
    });

    it('no-ops when joining same team', () => {
      const room = setupRoom(rooms, ctx);
      room.getPlayer('p2')!.team = 'A';
      ctx.setPlayerId('p2');

      socket.trigger('team:join', { team: 'A' });

      expect(io.getRoomEvent(room.code, 'team:updated')).toHaveLength(0);
    });

    it('rejects when player not in room', () => {
      setupRoom(rooms, ctx);
      ctx.setPlayerId('unknown');

      socket.trigger('team:join', { team: 'A' });

      // No broadcast means it was rejected
      expect(io.broadcasts.size).toBe(0);
    });
  });

  describe('team:assign', () => {
    it('allows host to assign another player', () => {
      const room = setupRoom(rooms, ctx);

      socket.trigger('team:assign', { team: 'A', targetPlayerId: 'p2' });

      expect(room.getPlayer('p2')!.team).toBe('A');
      expect(io.getRoomEvent(room.code, 'team:updated')).toHaveLength(1);
    });

    it('allows host to unassign another player with null', () => {
      const room = setupRoom(rooms, ctx);
      room.getPlayer('p2')!.team = 'A';

      socket.trigger('team:assign', { team: null, targetPlayerId: 'p2' });

      expect(room.getPlayer('p2')!.team).toBeNull();
    });

    it('rejects non-host', () => {
      const room = setupRoom(rooms, ctx);
      ctx.setPlayerId('p2');

      socket.trigger('team:assign', { team: 'A', targetPlayerId: 'p3' });

      expect(room.getPlayer('p3')!.team).toBeNull();
    });

    it('no-ops when assigning to same team', () => {
      const room = setupRoom(rooms, ctx);
      room.getPlayer('p2')!.team = 'B';

      socket.trigger('team:assign', { team: 'B', targetPlayerId: 'p2' });

      expect(io.getRoomEvent(room.code, 'team:updated')).toHaveLength(0);
    });
  });

  describe('team-names:update', () => {
    it('allows host to update team names', () => {
      const room = setupRoom(rooms, ctx);

      socket.trigger('team-names:update', { teamNames: { A: 'Alphas' } });

      expect(room.teamNames.A).toBe('Alphas');
      expect(io.getRoomEvent(room.code, 'team-names:updated')).toHaveLength(1);
    });

    it('trims and caps at 20 chars', () => {
      const room = setupRoom(rooms, ctx);

      socket.trigger('team-names:update', { teamNames: { B: '  A Very Long Team Name That Exceeds  ' } });

      expect(room.teamNames.B).toBe('A Very Long Team Nam');
    });

    it('resets to default on empty string', () => {
      const room = setupRoom(rooms, ctx);
      room.teamNames.A = 'Custom';

      socket.trigger('team-names:update', { teamNames: { A: '   ' } });

      expect(room.teamNames.A).toBe('Team A');
    });

    it('rejects non-host', () => {
      const room = setupRoom(rooms, ctx);
      ctx.setPlayerId('p2');

      socket.trigger('team-names:update', { teamNames: { A: 'Hacked' } });

      expect(room.teamNames.A).toBe('Team A');
    });

    it('rejects during active game', () => {
      const room = setupRoom(rooms, ctx);
      room.getPlayer('host1')!.team = 'A';
      room.getPlayer('p2')!.team = 'A';
      room.getPlayer('p3')!.team = 'B';
      room.getPlayer('p4')!.team = 'B';
      room.setTabooMaster('A', 'host1');
      room.setTabooMaster('B', 'p3');
      room.startGame();

      socket.trigger('team-names:update', { teamNames: { A: 'During Game' } });

      expect(room.teamNames.A).toBe('Team A');
    });
  });

  describe('mid game guards', () => {
    function startGame(room: AdtabooRoom) {
      room.getPlayer('host1')!.team = 'A';
      room.getPlayer('p2')!.team = 'A';
      room.getPlayer('p3')!.team = 'B';
      room.getPlayer('p4')!.team = 'B';
      room.setTabooMaster('A', 'host1');
      room.setTabooMaster('B', 'p3');
      room.startGame();
    }

    it('settings:update is ignored during a game', () => {
      const room = setupRoom(rooms, ctx);
      startGame(room);

      socket.trigger('settings:update', { maxTabooWords: 5, rounds: 1 });

      expect(room.settings.maxTabooWords).toBe(20);
      expect(room.settings.rounds).toBeNull();
    });

    it('settings:update ignores values that are not whole numbers', () => {
      const room = setupRoom(rooms, ctx);

      socket.trigger('settings:update', { timerSeconds: 'soon', wordsPerTurn: 2.5, maxTabooWords: NaN });

      expect(room.settings).toMatchObject({ timerSeconds: 60, wordsPerTurn: 5, maxTabooWords: 20 });
    });

    it('settings:update still accepts unlimited rounds and whole numbers in the lobby', () => {
      const room = setupRoom(rooms, ctx);

      socket.trigger('settings:update', { rounds: 3, timerSeconds: 45 });
      expect(room.settings).toMatchObject({ rounds: 3, timerSeconds: 45 });
      socket.trigger('settings:update', { rounds: null });
      expect(room.settings.rounds).toBeNull();
    });

    it('team:assign cannot move a player who already has a team mid game', () => {
      const room = setupRoom(rooms, ctx);
      startGame(room);

      socket.trigger('team:assign', { team: 'B', targetPlayerId: 'p2' });

      expect(room.getPlayer('p2')!.team).toBe('A');
    });

    it('team:assign still places a mid game joiner who has no team', () => {
      const room = setupRoom(rooms, ctx);
      startGame(room);
      room.addPlayer('p5', 'Player5', 'sock5');

      socket.trigger('team:assign', { team: 'B', targetPlayerId: 'p5' });

      expect(room.getPlayer('p5')!.team).toBe('B');
    });
  });

  describe('taboo-master:set', () => {
    function seedTeams(room: AdtabooRoom) {
      room.getPlayer('host1')!.team = 'A';
      room.getPlayer('p2')!.team = 'A';
      room.getPlayer('p3')!.team = 'B';
      room.getPlayer('p4')!.team = 'B';
    }

    it('allows host to set a TM', () => {
      const room = setupRoom(rooms, ctx);
      seedTeams(room);

      socket.trigger('taboo-master:set', { team: 'A', masterId: 'p2' });

      expect(room.tabooMasters.A).toBe('p2');
      expect(io.getRoomEvent(room.code, 'taboo-master:updated')).toHaveLength(1);
    });

    it('allows current TM to pass the role to a teammate', () => {
      const room = setupRoom(rooms, ctx);
      seedTeams(room);
      room.setTabooMaster('A', 'p2');
      ctx.setPlayerId('p2');

      socket.trigger('taboo-master:set', { team: 'A', masterId: 'host1' });

      expect(room.tabooMasters.A).toBe('host1');
      expect(io.getRoomEvent(room.code, 'taboo-master:updated')).toHaveLength(1);
    });

    it("rejects TM of one team trying to reassign the opposing team's TM", () => {
      const room = setupRoom(rooms, ctx);
      seedTeams(room);
      room.setTabooMaster('A', 'p2');
      room.setTabooMaster('B', 'p3');
      ctx.setPlayerId('p2');

      socket.trigger('taboo-master:set', { team: 'B', masterId: 'p4' });

      expect(room.tabooMasters.B).toBe('p3');
      expect(io.getRoomEvent(room.code, 'taboo-master:updated')).toHaveLength(0);
    });

    it('rejects a non-host, non-TM player', () => {
      const room = setupRoom(rooms, ctx);
      seedTeams(room);
      room.setTabooMaster('A', 'host1');
      ctx.setPlayerId('p2');

      socket.trigger('taboo-master:set', { team: 'A', masterId: 'p2' });

      expect(room.tabooMasters.A).toBe('host1');
      expect(io.getRoomEvent(room.code, 'taboo-master:updated')).toHaveLength(0);
    });

    it("rejects setting a TM to a player who isn't on the named team", () => {
      const room = setupRoom(rooms, ctx);
      seedTeams(room);

      socket.trigger('taboo-master:set', { team: 'A', masterId: 'p3' });

      expect(room.tabooMasters.A).toBeNull();
      expect(io.getRoomEvent(room.code, 'taboo-master:updated')).toHaveLength(0);
    });
  });
});
