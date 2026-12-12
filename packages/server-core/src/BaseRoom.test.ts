import { describe, it, expect, beforeEach } from 'vitest';
import { TestRoom } from '@games/test-utils';

describe('BaseRoom', () => {
  let room: TestRoom;

  beforeEach(() => {
    room = new TestRoom('TEST', 'host1');
    room.addPlayer('host1', 'Host', 'sock1');
    room.addPlayer('p2', 'Player2', 'sock2');
  });

  describe('addPlayer', () => {
    it('adds player to map', () => {
      expect(room.players.size).toBe(2);
      expect(room.getPlayer('host1')?.name).toBe('Host');
    });

    it('sets default connected state', () => {
      const p = room.getPlayer('host1')!;
      expect(p.connected).toBe(true);
    });

    it('updates lastActivity', () => {
      const before = room.lastActivity;
      room.addPlayer('p3', 'Player3', 'sock3');
      expect(room.lastActivity).toBeGreaterThanOrEqual(before);
    });
  });

  describe('removePlayer', () => {
    it('hard-deletes when game not active', () => {
      room.removePlayer('p2');
      expect(room.players.size).toBe(1);
      expect(room.getPlayer('p2')).toBeUndefined();
    });

    it('soft-removes when game active', () => {
      room.gameActive = true;
      room.removePlayer('p2');
      expect(room.players.size).toBe(2);
      expect(room.getPlayer('p2')?.removed).toBe(true);
      expect(room.getPlayer('p2')?.connected).toBe(false);
      expect(room.getPlayer('p2')?.socketId).toBe('');
      expect(room.getPlayer('p2')?.removedReason).toBe('left');
    });

    it('calls onPlayerRemoved hook', () => {
      room.removePlayer('p2');
      expect(room.removedPlayerIds).toContain('p2');
    });
  });

  describe('kickPlayer', () => {
    it('hard-deletes when game not active', () => {
      expect(room.kickPlayer('p2')).toBe(true);
      expect(room.players.size).toBe(1);
      expect(room.getPlayer('p2')).toBeUndefined();
    });

    it('soft-removes when game active', () => {
      room.gameActive = true;
      expect(room.kickPlayer('p2')).toBe(true);
      expect(room.players.size).toBe(2);
      expect(room.getPlayer('p2')?.removed).toBe(true);
      expect(room.getPlayer('p2')?.connected).toBe(false);
      expect(room.getPlayer('p2')?.socketId).toBe('');
      expect(room.getPlayer('p2')?.removedReason).toBe('kicked');
    });

    it('returns false for nonexistent player', () => {
      expect(room.kickPlayer('nobody')).toBe(false);
    });

    it('calls onPlayerRemoved hook', () => {
      room.kickPlayer('p2');
      expect(room.removedPlayerIds).toContain('p2');
    });
  });

  describe('queries', () => {
    it('getActivePlayers excludes removed', () => {
      room.gameActive = true;
      room.removePlayer('p2');
      expect(room.getActivePlayers()).toHaveLength(1);
    });

    it('getPlayerByName finds by name', () => {
      expect(room.getPlayerByName('Host')?.id).toBe('host1');
      expect(room.getPlayerByName('Nobody')).toBeUndefined();
    });
  });

  describe('serialization', () => {
    it('playerDTOs maps to client shape', () => {
      const dtos = room.playerDTOs();
      expect(dtos).toHaveLength(2);
      expect(dtos[0]).toHaveProperty('id');
      expect(dtos[0]).toHaveProperty('name');
      expect(dtos[0]).toHaveProperty('connected');
      expect(dtos[0]).not.toHaveProperty('socketId');
    });

    it('toDTO includes room fields', () => {
      room.phase = 'PLAYING';
      const dto = room.toDTO();
      expect(dto.code).toBe('TEST');
      expect(dto.hostId).toBe('host1');
      expect(dto.phase).toBe('PLAYING');
      expect(dto.players).toHaveLength(2);
    });

    it('toJSON includes game state from serializeGameState', () => {
      room.gameActive = true;
      room.phase = 'SETUP';
      const json = room.toJSON() as any;
      expect(json.code).toBe('TEST');
      expect(json.gameActive).toBe(true);
      expect(json.phase).toBe('SETUP');
      expect(json.players).toHaveLength(2);
    });

    it('restorePlayers sets all as disconnected', () => {
      const data = { players: [{ id: 'x1', name: 'X' }] };
      const newRoom = new TestRoom('R2', 'x1');
      newRoom.restorePlayers(data);
      const p = newRoom.getPlayer('x1')!;
      expect(p.connected).toBe(false);
      expect(p.socketId).toBe('');
      expect(p.disconnectedAt).toBeDefined();
    });
  });

  describe('touch', () => {
    it('updates lastActivity', () => {
      const old = room.lastActivity;
      room.touch();
      expect(room.lastActivity).toBeGreaterThanOrEqual(old);
    });
  });

  describe('leaving and kicks', () => {
    beforeEach(() => {
      room.addPlayer('host1', 'Host', 's0');
      room.addPlayer('p2', 'Bob', 's2');
    });

    it('a soft removed player keeps their record but loses their socket and roster slot', () => {
      room.gameActive = true;
      expect(room.removePlayer('p2')).toBe(true);
      expect(room.getPlayer('p2')).toMatchObject({ removed: true, connected: false, socketId: '' });
      expect(room.playerDTOs().map((p) => p.id)).toEqual(['host1']);
    });

    it('removePlayer of an unknown id is a no op', () => {
      expect(room.removePlayer('nobody')).toBe(false);
      expect(room.removedPlayerIds).toEqual([]);
    });

    it('a mid game kick is remembered until resetToLobby, a lobby kick and a leave are not', () => {
      room.kickPlayer('p2');
      expect(room.isKicked('p2')).toBe(false);
      room.addPlayer('p2', 'Bob', 's2');
      room.addPlayer('p3', 'Carol', 's3');
      room.gameActive = true;
      room.removePlayer('p3');
      room.kickPlayer('p2');
      expect(room.isKicked('p2')).toBe(true);
      expect(room.isKicked('p3')).toBe(false);
      room.resetToLobby();
      expect(room.isKicked('p2')).toBe(false);
    });

    it('names match ignoring case and surrounding whitespace', () => {
      expect(room.getPlayerByName(' bOB ')?.id).toBe('p2');
    });
  });

  describe('host hand back', () => {
    beforeEach(() => {
      room.addPlayer('host1', 'Host', 's0');
      room.addPlayer('p2', 'Bob', 's2');
      room.addPlayer('p3', 'Carol', 's3');
    });

    it('an offline host handed off reclaims host once', () => {
      room.getPlayer('host1')!.connected = false;
      room.handOffHost('p2');
      expect(room.hostId).toBe('p2');
      expect(room.reclaimHost('p3')).toBe(false);
      expect(room.reclaimHost('host1')).toBe(true);
      expect(room.hostId).toBe('host1');
      expect(room.reclaimHost('host1')).toBe(false);
    });

    it('no hand back after the interim host transferred host explicitly', () => {
      room.handOffHost('p2');
      room.transferHostTo('p3');
      expect(room.reclaimHost('host1')).toBe(false);
      expect(room.hostId).toBe('p3');
    });

    it('no hand back after host is transferred away and back to the interim host', () => {
      room.handOffHost('p2');
      room.transferHostTo('p3');
      room.transferHostTo('p2');
      expect(room.reclaimHost('host1')).toBe(false);
      expect(room.hostId).toBe('p2');
    });

    it('the hand back survives a restart', () => {
      room.getPlayer('host1')!.connected = false;
      room.handOffHost('p2');
      const restored = TestRoom.fromJSON(JSON.parse(JSON.stringify(room.toJSON())));
      expect(restored.reclaimHost('host1')).toBe(true);
      expect(restored.hostId).toBe('host1');
    });

    it('no hand back to a host who left', () => {
      room.gameActive = true;
      room.handOffHost('p2');
      room.removePlayer('host1');
      expect(room.reclaimHost('host1')).toBe(false);
    });
  });
});
