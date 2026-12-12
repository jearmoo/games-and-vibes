import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { TestRoom, createMockSocketContext } from '@games/test-utils';
import type { MockSocketClient, MockIO, MockStore } from '@games/test-utils';
import { RoomManager } from './RoomManager.js';
import { MetricsCollector } from './metrics.js';
import { registerConnectionHandlers } from './connectionHandlers.js';
import { registerLobbyHandlers, NAME_TAKEN_MESSAGE, KICKED_REJOIN_MESSAGE } from './lobbyHandlers.js';
import { guardSocketHandlers } from './socketErrorGuard.js';
import type { RoomDTO } from './types.js';

type RoomCreatedPayload = { roomCode: string; playerId: string; room: RoomDTO };
type RoomPayload = { room: RoomDTO };
type ErrorPayload = { message: string };
type PlayerLeftPayload = { playerId: string; hostId: string; players: RoomDTO['players'] };
type GuardedSocket = Parameters<typeof guardSocketHandlers>[0]['socket'];

const socketOpts = {
  roomFactory: (code: string, hostId: string) => new TestRoom(code, hostId),
  roomFromJSON: (data: Parameters<typeof TestRoom.fromJSON>[0]) => TestRoom.fromJSON(data),
};

describe('lobbyHandlers', () => {
  let socket: MockSocketClient;
  let io: MockIO;
  let rooms: RoomManager<TestRoom>;
  let metrics: MetricsCollector;
  let store: MockStore;
  let ctx: { setPlayerId: (id: string | null) => void };

  beforeEach(() => {
    const mock = createMockSocketContext<TestRoom>(socketOpts);
    socket = mock.socket;
    io = mock.io;
    rooms = mock.rooms;
    metrics = mock.metrics;
    store = mock.store;
    ctx = mock.ctx;

    registerLobbyHandlers(mock.ctx, {
      buildGameState: (_room, _playerId) => null,
    });
  });

  afterEach(() => {
    rooms.destroy();
    metrics.destroy();
  });

  it('room:create creates room and emits room:created', () => {
    socket.trigger('room:create', { playerName: 'Alice' });

    const emitted = socket.getLastEmitted('room:created');
    expect(emitted).toBeDefined();
    const data = emitted![0] as RoomCreatedPayload;
    expect(data.roomCode).toHaveLength(4);
    expect(data.playerId).toBeDefined();
    expect(data.room.hostId).toBe(data.playerId);
    expect(rooms.getRoomCount()).toBe(1);
  });

  it('room:create accepts an available custom room code', () => {
    socket.trigger('room:create', { playerName: 'Alice', roomCode: 'test' });

    const emitted = socket.getLastEmitted('room:created');
    expect(emitted).toBeDefined();
    const data = emitted![0] as any;
    expect(data.roomCode).toBe('TEST');
    expect(rooms.getRoom('TEST')).toBeDefined();
  });

  it('room:create rejects an unavailable custom room code', () => {
    socket.trigger('room:create', { playerName: 'Alice', roomCode: 'PLAY' });
    socket.trigger('room:create', { playerName: 'Bob', roomCode: 'PLAY' });

    const errorEmit = socket.getLastEmitted('room:error');
    expect(errorEmit).toBeDefined();
    expect((errorEmit![0] as any).message).toBe('That room code is already taken.');
  });

  it('room:create rejects invalid custom room codes', () => {
    socket.trigger('room:create', { playerName: 'Alice', roomCode: 'A!' });

    const errorEmit = socket.getLastEmitted('room:error');
    expect(errorEmit).toBeDefined();
    expect((errorEmit![0] as any).message).toBe('Custom room code must be 4 letters or numbers.');
    expect(rooms.getRoomCount()).toBe(0);
  });

  it('room:join adds new player to existing room', () => {
    socket.trigger('room:create', { playerName: 'Host' });
    const { roomCode } = socket.getLastEmitted('room:created')![0] as RoomCreatedPayload;

    const bob = createMockSocketContext<TestRoom>({ ...socketOpts, shared: { io, rooms, metrics, store } });
    registerLobbyHandlers(bob.ctx, { buildGameState: () => null });
    bob.socket.trigger('room:join', { roomCode, playerName: 'Bob' });

    expect(bob.socket.getLastEmitted('room:joined')).toBeDefined();
    expect(rooms.getRoom(roomCode)!.getPlayerByName('Bob')).toBeDefined();
  });

  it('room:join emits error for non-existent room', () => {
    socket.trigger('room:join', { roomCode: 'ZZZZ', playerName: 'Nobody' });
    const errorEmit = socket.getLastEmitted('room:error');
    expect(errorEmit).toBeDefined();
    expect((errorEmit![0] as ErrorPayload).message).toBe('Room not found');
  });

  it('room:join reconnects by name when player is already in room', () => {
    socket.trigger('room:create', { playerName: 'Alice' });
    const { roomCode } = socket.getLastEmitted('room:created')![0] as RoomCreatedPayload;

    // Re-join with same name (e.g. re-attached)
    socket.trigger('room:join', { roomCode, playerName: 'Alice' });
    const rejoinEmit = socket.getLastEmitted('room:rejoined');
    expect(rejoinEmit).toBeDefined();
  });

  it('room:join reconnects disconnected player by name', () => {
    socket.trigger('room:create', { playerName: 'Alice' });
    const { roomCode, playerId } = socket.getLastEmitted('room:created')![0] as RoomCreatedPayload;

    // Disconnect Alice
    const room = rooms.getRoom(roomCode)!;
    const player = room.getPlayer(playerId)!;
    player.connected = false;

    // Rejoin with same name, no sessionId
    socket.trigger('room:join', { roomCode, playerName: 'Alice' });
    const rejoinEmit = socket.getLastEmitted('room:rejoined');
    expect(rejoinEmit).toBeDefined();
    expect(player.connected).toBe(true);
  });

  it('room:join allows reconnection via sessionId', () => {
    socket.trigger('room:create', { playerName: 'Alice' });
    const { roomCode, playerId } = socket.getLastEmitted('room:created')![0] as RoomCreatedPayload;

    // Disconnect Alice
    const room = rooms.getRoom(roomCode)!;
    const player = room.getPlayer(playerId)!;
    player.connected = false;

    // Reconnect with sessionId
    socket.trigger('room:join', { roomCode, playerName: 'Alice', sessionId: playerId });
    const rejoinEmit = socket.getLastEmitted('room:rejoined');
    expect(rejoinEmit).toBeDefined();
    expect(player.connected).toBe(true);
  });

  it('room:join refreshes room activity when a player reconnects', () => {
    socket.trigger('room:create', { playerName: 'Alice' });
    const { roomCode, playerId } = socket.getLastEmitted('room:created')![0] as any;

    const room = rooms.getRoom(roomCode)!;
    const player = room.getPlayer(playerId)!;
    player.connected = false;
    room.lastActivity = 1;

    socket.trigger('room:join', { roomCode, playerName: 'Alice', sessionId: playerId });
    expect(socket.getLastEmitted('room:rejoined')).toBeDefined();
    expect(room.lastActivity).toBeGreaterThan(1);
  });

  it('room:join rejects new player when game active and no onMidGameJoin', () => {
    socket.trigger('room:create', { playerName: 'Alice' });
    const { roomCode } = socket.getLastEmitted('room:created')![0] as RoomCreatedPayload;

    const room = rooms.getRoom(roomCode)!;
    room.gameActive = true;

    socket.trigger('room:join', { roomCode, playerName: 'NewPlayer' });
    const errorEmit = socket.getLastEmitted('room:error');
    expect(errorEmit).toBeDefined();
    expect((errorEmit![0] as ErrorPayload).message).toContain('Game in progress');
  });

  it('room:join allows mid-game join when onMidGameJoin callback provided', () => {
    const mock = createMockSocketContext<TestRoom>(socketOpts);
    let midGameJoinCalled = false;
    registerLobbyHandlers(mock.ctx, {
      buildGameState: (_room, _playerId) => ({ phase: 'PLAYING' }),
      onMidGameJoin: () => {
        midGameJoinCalled = true;
      },
    });

    mock.socket.trigger('room:create', { playerName: 'Host' });
    const { roomCode } = mock.socket.getLastEmitted('room:created')![0] as RoomCreatedPayload;

    const room = mock.rooms.getRoom(roomCode)!;
    room.gameActive = true;

    mock.socket.trigger('room:join', { roomCode, playerName: 'Latecomer' });
    const midGameEmit = mock.socket.getLastEmitted('room:mid-game-joined');
    expect(midGameEmit).toBeDefined();
    expect(midGameJoinCalled).toBe(true);
    mock.rooms.destroy();
  });

  it('room:join reconnects a player who left an active game without notifying a stale socket', () => {
    const mock = createMockSocketContext<TestRoom>(socketOpts);
    let reconnectCalled = false;
    registerLobbyHandlers(mock.ctx, {
      buildGameState: (_room, _playerId) => ({ phase: 'PLAYING' }),
      onPlayerReconnect: () => {
        reconnectCalled = true;
      },
    });

    mock.socket.trigger('room:create', { playerName: 'Host' });
    const { roomCode } = mock.socket.getLastEmitted('room:created')![0] as any;
    mock.socket.trigger('room:join', { roomCode, playerName: 'Bob' });

    const room = mock.rooms.getRoom(roomCode)!;
    const removedBob = room.getPlayerByName('Bob')!;
    room.gameActive = true;
    room.removePlayer(removedBob.id);
    expect(removedBob.removed).toBe(true);
    expect(removedBob.removedReason).toBe('left');
    expect(removedBob.socketId).toBe('');

    mock.socket.trigger('room:join', { roomCode, playerName: 'Bob', sessionId: removedBob.id });

    const rejoinEmit = mock.socket.getLastEmitted('room:rejoined');
    expect(rejoinEmit).toBeDefined();
    expect(reconnectCalled).toBe(true);
    expect((rejoinEmit![0] as any).playerId).toBe(removedBob.id);
    expect(removedBob.removed).toBe(false);
    expect(removedBob.removedReason).toBeUndefined();
    expect(removedBob.socketId).toBe(mock.socket.id);
    mock.rooms.destroy();
  });

  it('room:join does not reconnect a kicked player by name or stale session id', () => {
    const mock = createMockSocketContext<TestRoom>(socketOpts);
    let midGameJoinCalled = false;
    registerLobbyHandlers(mock.ctx, {
      buildGameState: (_room, _playerId) => ({ phase: 'PLAYING' }),
      onMidGameJoin: () => {
        midGameJoinCalled = true;
      },
    });

    mock.socket.trigger('room:create', { playerName: 'Host' });
    const { roomCode } = mock.socket.getLastEmitted('room:created')![0] as any;
    mock.socket.trigger('room:join', { roomCode, playerName: 'Bob' });

    const room = mock.rooms.getRoom(roomCode)!;
    const removedBob = room.getPlayerByName('Bob')!;
    room.gameActive = true;
    expect(room.kickPlayer(removedBob.id)).toBe(true);
    expect(removedBob.removed).toBe(true);
    expect(removedBob.removedReason).toBe('kicked');
    expect(removedBob.socketId).toBe('');

    mock.socket.trigger('room:join', { roomCode, playerName: 'Bob', sessionId: removedBob.id });

    // A kick bars the seat and the name until the room is back in the lobby
    expect(mock.socket.getLastEmitted('room:mid-game-joined')).toBeUndefined();
    expect(midGameJoinCalled).toBe(false);
    expect((mock.socket.getLastEmitted('room:error')![0] as any).message).toBe(KICKED_REJOIN_MESSAGE);
    expect(removedBob.removed).toBe(true);
    mock.rooms.destroy();
  });

  describe('player:kick', () => {
    it('host kicks player — player removed, room notified', () => {
      socket.trigger('room:create', { playerName: 'Host' });
      const { roomCode, playerId: hostId } = socket.getLastEmitted('room:created')![0] as RoomCreatedPayload;

      socket.trigger('room:join', { roomCode, playerName: 'Bob' });
      const room = rooms.getRoom(roomCode)!;
      const bob = room.getPlayerByName('Bob')!;

      // After join, playerId is Bob. Switch back to host for the kick.
      ctx.setPlayerId(hostId);

      socket.trigger('player:kick', { targetId: bob.id });
      expect(room.getPlayer(bob.id)).toBeUndefined();
      const leftEvent = io.getRoomEvent(roomCode, 'room:player-left');
      expect(leftEvent.length).toBeGreaterThan(0);
    });

    it('non-host cannot kick', () => {
      socket.trigger('room:create', { playerName: 'Host' });
      const { roomCode } = socket.getLastEmitted('room:created')![0] as RoomCreatedPayload;

      socket.trigger('room:join', { roomCode, playerName: 'Bob' });
      const room = rooms.getRoom(roomCode)!;
      // playerId is Bob after join — Bob tries to kick the host
      socket.trigger('player:kick', { targetId: room.hostId });
      expect(room.getPlayer(room.hostId)).toBeDefined();
    });

    it('host cannot kick self', () => {
      socket.trigger('room:create', { playerName: 'Host' });
      const { roomCode, playerId: hostId } = socket.getLastEmitted('room:created')![0] as RoomCreatedPayload;

      socket.trigger('player:kick', { targetId: hostId });
      expect(rooms.getRoom(roomCode)!.getPlayer(hostId)).toBeDefined();
    });

    it('kick calls onPlayerKicked callback', () => {
      let kickedId: string | null = null;
      const mock = createMockSocketContext<TestRoom>(socketOpts);
      registerLobbyHandlers(mock.ctx, {
        buildGameState: () => null,
        onPlayerKicked: (_room, id) => {
          kickedId = id;
        },
      });

      mock.socket.trigger('room:create', { playerName: 'Host' });
      const { roomCode, playerId: hostId } = mock.socket.getLastEmitted('room:created')![0] as RoomCreatedPayload;
      mock.socket.trigger('room:join', { roomCode, playerName: 'Bob' });
      const room = mock.rooms.getRoom(roomCode)!;
      const bob = room.getPlayerByName('Bob')!;

      mock.ctx.setPlayerId(hostId);
      mock.socket.trigger('player:kick', { targetId: bob.id });
      expect(kickedId).toBe(bob.id);
      mock.rooms.destroy();
    });
  });

  describe('host:transfer', () => {
    it('host transfers lobby ownership to another player', () => {
      socket.trigger('room:create', { playerName: 'Host' });
      const { roomCode, playerId: hostId } = socket.getLastEmitted('room:created')![0] as any;

      socket.trigger('room:join', { roomCode, playerName: 'Bob' });
      const room = rooms.getRoom(roomCode)!;
      const bob = room.getPlayerByName('Bob')!;

      ctx.setPlayerId(hostId);
      socket.trigger('host:transfer', { targetId: bob.id });

      expect(room.hostId).toBe(bob.id);
      const hostUpdatedEvents = io.getRoomEvent(roomCode, 'room:host-updated');
      const hostUpdated = hostUpdatedEvents[hostUpdatedEvents.length - 1]?.[0] as any;
      expect(hostUpdated.hostId).toBe(bob.id);
    });

    it('non-host cannot transfer lobby ownership', () => {
      socket.trigger('room:create', { playerName: 'Host' });
      const { roomCode, playerId: hostId } = socket.getLastEmitted('room:created')![0] as any;

      socket.trigger('room:join', { roomCode, playerName: 'Bob' });
      const room = rooms.getRoom(roomCode)!;

      socket.trigger('host:transfer', { targetId: hostId });

      expect(room.hostId).toBe(hostId);
    });

    it('host transfer is blocked during active games', () => {
      socket.trigger('room:create', { playerName: 'Host' });
      const { roomCode, playerId: hostId } = socket.getLastEmitted('room:created')![0] as any;

      socket.trigger('room:join', { roomCode, playerName: 'Bob' });
      const room = rooms.getRoom(roomCode)!;
      const bob = room.getPlayerByName('Bob')!;
      room.gameActive = true;

      ctx.setPlayerId(hostId);
      socket.trigger('host:transfer', { targetId: bob.id });

      expect(room.hostId).toBe(hostId);
    });

    it('calls host transfer callback after manual transfer', () => {
      let callbackArgs: { oldHostId: string; newHostId: string } | null = null;
      const mock = createMockSocketContext<TestRoom>(socketOpts);
      registerLobbyHandlers(mock.ctx, {
        buildGameState: () => null,
        onHostTransferred: (_room, oldHostId, newHostId) => {
          callbackArgs = { oldHostId, newHostId };
        },
      });

      mock.socket.trigger('room:create', { playerName: 'Host' });
      const { roomCode, playerId: hostId } = mock.socket.getLastEmitted('room:created')![0] as any;
      mock.socket.trigger('room:join', { roomCode, playerName: 'Bob' });
      const room = mock.rooms.getRoom(roomCode)!;
      const bob = room.getPlayerByName('Bob')!;

      mock.ctx.setPlayerId(hostId);
      mock.socket.trigger('host:transfer', { targetId: bob.id });

      expect(callbackArgs).toEqual({ oldHostId: hostId, newHostId: bob.id });
      mock.rooms.destroy();
    });
  });

  it('room:join allows different names in the same room', () => {
    socket.trigger('room:create', { playerName: 'Alice' });
    const { roomCode } = socket.getLastEmitted('room:created')![0] as RoomCreatedPayload;

    socket.trigger('room:join', { roomCode, playerName: 'Bob' });
    const joinedEmit = socket.getLastEmitted('room:joined');
    expect(joinedEmit).toBeDefined();
  });
});

describe('connectionHandlers', () => {
  let socket: MockSocketClient;
  let rooms: RoomManager<TestRoom>;
  let metrics: MetricsCollector;
  let ctx: { setPlayerId: (id: string | null) => void };

  beforeEach(() => {
    const mock = createMockSocketContext<TestRoom>(socketOpts);
    socket = mock.socket;
    rooms = mock.rooms;
    metrics = mock.metrics;
    ctx = mock.ctx;

    registerLobbyHandlers(mock.ctx, {
      buildGameState: (_room, _playerId) => null,
    });

    registerConnectionHandlers(mock.ctx);
  });

  afterEach(() => {
    rooms.destroy();
    metrics.destroy();
  });

  it('room:leave removes player from room', () => {
    socket.trigger('room:create', { playerName: 'Host' });
    expect(rooms.getRoomCount()).toBe(1);

    socket.trigger('room:leave');
    // Room should be deleted (last player left)
    expect(rooms.getRoomCount()).toBe(0);
  });

  it('disconnect marks player as disconnected', () => {
    socket.trigger('room:create', { playerName: 'Host' });
    const { roomCode } = socket.getLastEmitted('room:created')![0] as RoomCreatedPayload;

    socket.trigger('disconnect');

    const host = Array.from(rooms.getRoom(roomCode)!.players.values())[0];
    expect(host.connected).toBe(false);
    expect(host.disconnectedAt).toBeDefined();
  });
});

/** Several sockets on one server: each has its own id, is registered in io.sockets, and runs every handler. */
function createServerWithSockets({
  onPlayerDisconnect,
  onPlayerKicked,
}: {
  onPlayerDisconnect?: (room: TestRoom, playerId: string) => void;
  onPlayerKicked?: (room: TestRoom, playerId: string) => void;
} = {}) {
  const first = createMockSocketContext<TestRoom>({ ...socketOpts, socketId: 'socket-0' });
  const shared = { io: first.io, rooms: first.rooms, metrics: first.metrics, store: first.store };
  let count = 0;
  const register = (mock: typeof first) => {
    registerLobbyHandlers(mock.ctx, { buildGameState: () => null, onPlayerKicked });
    registerConnectionHandlers(mock.ctx, { onPlayerDisconnect, onPlayerKicked });
    return mock;
  };
  register(first);
  const connect = () =>
    register(createMockSocketContext<TestRoom>({ ...socketOpts, socketId: `socket-${++count}`, shared }));
  return { first, connect, ...shared };
}

describe('host handling', () => {
  let server: ReturnType<typeof createServerWithSockets>;

  afterEach(() => {
    server.rooms.destroy();
    server.metrics.destroy();
  });

  function startRoomWithBob() {
    server.first.socket.trigger('room:create', { playerName: 'Host' });
    const { roomCode, playerId: hostId } = server.first.socket.getLastEmitted('room:created')![0] as RoomCreatedPayload;
    const bob = server.connect();
    bob.socket.trigger('room:join', { roomCode, playerName: 'Bob' });
    const room = server.rooms.getRoom(roomCode)!;
    return { room, roomCode, hostId, bob, bobId: room.getPlayerByName('Bob')!.id };
  }

  it('host leaving mid game hands host to a connected player', () => {
    server = createServerWithSockets();
    const { room, roomCode, hostId, bobId } = startRoomWithBob();
    room.gameActive = true;

    server.first.socket.trigger('room:leave');

    expect(room.getPlayer(hostId)?.removed).toBe(true);
    expect(room.hostId).toBe(bobId);
    const [left] = server.io.getRoomEvent(roomCode, 'room:player-left');
    expect((left[0] as PlayerLeftPayload).hostId).toBe(bobId);
  });

  it('a player leaving mid game is broadcast to the room and reaches the kick callback', () => {
    const departed: string[] = [];
    server = createServerWithSockets({ onPlayerKicked: (_room, playerId) => departed.push(playerId) });
    const { room, roomCode, hostId, bob, bobId } = startRoomWithBob();
    room.gameActive = true;

    bob.socket.trigger('room:leave');

    expect(room.getPlayer(bobId)).toMatchObject({ removed: true, connected: false });
    expect(departed).toEqual([bobId]);
    const left = server.io.getRoomEvent(roomCode, 'room:player-left');
    expect(left).toHaveLength(1);
    const payload = left[0][0] as PlayerLeftPayload;
    expect(payload).toMatchObject({ playerId: bobId, hostId });
    expect(payload.players.map((p) => p.id)).toEqual([hostId]);
  });

  it('host leaving in the lobby still hands host over in room:player-left', () => {
    server = createServerWithSockets();
    const { room, roomCode, bobId } = startRoomWithBob();

    server.first.socket.trigger('room:leave');

    expect(room.hostId).toBe(bobId);
    const [left] = server.io.getRoomEvent(roomCode, 'room:player-left');
    expect((left[0] as PlayerLeftPayload).hostId).toBe(bobId);
  });

  it('host reconnecting on a new socket keeps host while the old socket is still open', () => {
    const disconnected: string[] = [];
    server = createServerWithSockets({ onPlayerDisconnect: (_room, playerId) => disconnected.push(playerId) });
    const { room, roomCode, hostId } = startRoomWithBob();
    room.gameActive = true;

    const hostAgain = server.connect();
    hostAgain.socket.trigger('room:join', { roomCode, playerName: 'Host', sessionId: hostId });

    expect(server.first.socket.getLastEmitted('session:taken-over')).toBeDefined();
    expect(room.hostId).toBe(hostId);
    expect(room.getPlayer(hostId)).toMatchObject({ connected: true, socketId: hostAgain.socket.id });
    expect(disconnected).toEqual([]);
    expect(server.io.getRoomEvent(roomCode, 'room:host-updated')).toEqual([]);
    expect(server.io.getRoomEvent(roomCode, 'room:player-disconnected')).toEqual([]);
  });

  it('a joiner takes host when the host is offline and nobody connected could inherit it', () => {
    server = createServerWithSockets();
    server.first.socket.trigger('room:create', { playerName: 'Host' });
    const { roomCode } = server.first.socket.getLastEmitted('room:created')![0] as RoomCreatedPayload;
    server.first.socket.trigger('disconnect');

    const bob = server.connect();
    bob.socket.trigger('room:join', { roomCode, playerName: 'Bob' });

    const room = server.rooms.getRoom(roomCode)!;
    const bobId = room.getPlayerByName('Bob')!.id;
    expect(room.hostId).toBe(bobId);
    expect((bob.socket.getLastEmitted('room:joined')![0] as RoomPayload).room.hostId).toBe(bobId);
    expect(server.io.getRoomEvent(roomCode, 'room:host-updated')).toEqual([[{ hostId: bobId }]]);
  });

  it('after a restart the first player to rejoin becomes host', () => {
    server = createServerWithSockets();
    server.store.restoreData = [
      {
        code: 'REST',
        hostId: 'gone-host',
        players: [
          { id: 'gone-host', name: 'Host' },
          { id: 'bob', name: 'Bob' },
        ],
      },
    ];
    server.rooms.restore();

    const bob = server.connect();
    bob.socket.trigger('room:join', { roomCode: 'REST', playerName: 'Bob', sessionId: 'bob' });

    expect(server.rooms.getRoom('REST')!.hostId).toBe('bob');
    expect((bob.socket.getLastEmitted('room:rejoined')![0] as RoomPayload).room.hostId).toBe('bob');
  });

  it('a player who left mid game does not take host back from a connected player when the host is offline', () => {
    server = createServerWithSockets();
    const { room, roomCode, hostId, bob, bobId } = startRoomWithBob();
    const carol = server.connect();
    carol.socket.trigger('room:join', { roomCode, playerName: 'Carol' });
    const carolId = room.getPlayerByName('Carol')!.id;
    room.gameActive = true;
    bob.socket.trigger('room:leave');
    // Host goes offline with nobody to hand it to: only possible if Carol is offline at that moment
    room.getPlayer(carolId)!.connected = false;
    server.first.socket.trigger('disconnect');
    room.getPlayer(carolId)!.connected = true;
    expect(room.hostId).toBe(hostId);

    const bobAgain = server.connect();
    bobAgain.socket.trigger('room:join', { roomCode, playerName: 'Bob', sessionId: bobId });

    expect(room.getPlayer(bobId)?.removed).toBe(false);
    expect(room.hostId).toBe(carolId);
    expect((bobAgain.socket.getLastEmitted('room:rejoined')![0] as RoomPayload).room.hostId).toBe(carolId);
  });

  it('a player who left mid game takes host when nobody else is connected', () => {
    server = createServerWithSockets();
    const { room, roomCode, bob, bobId } = startRoomWithBob();
    room.gameActive = true;
    bob.socket.trigger('room:leave');
    server.first.socket.trigger('disconnect');

    server.connect().socket.trigger('room:join', { roomCode, playerName: 'Bob', sessionId: bobId });

    expect(room.hostId).toBe(bobId);
  });

  it('a connected host keeps host when someone joins', () => {
    server = createServerWithSockets();
    const { room, hostId } = startRoomWithBob();
    expect(room.hostId).toBe(hostId);
  });
});

describe('guardSocketHandlers', () => {
  it('turns throws from malformed payloads into onError calls instead of exceptions', () => {
    const mock = createMockSocketContext<TestRoom>(socketOpts);
    const failures: string[] = [];
    guardSocketHandlers({
      socket: mock.socket as unknown as GuardedSocket,
      onError: ({ event }) => failures.push(event),
    });
    registerLobbyHandlers(mock.ctx, { buildGameState: () => null });
    registerConnectionHandlers(mock.ctx);

    expect(() => {
      mock.socket.trigger('room:create');
      mock.socket.trigger('room:join');
      mock.socket.trigger('room:join', { roomCode: 42, playerName: 'Bob' });
      mock.socket.trigger('room:create', { playerName: 'Host' });
      mock.socket.trigger('player:kick');
    }).not.toThrow();

    expect(failures).toEqual(['room:create', 'room:join', 'room:join', 'player:kick']);
    expect(mock.rooms.getRoomCount()).toBe(1);
    mock.rooms.destroy();
    mock.metrics.destroy();
  });

  it('catches rejected async handlers', async () => {
    const mock = createMockSocketContext<TestRoom>(socketOpts);
    const failures: string[] = [];
    guardSocketHandlers({
      socket: mock.socket as unknown as GuardedSocket,
      onError: ({ event }) => failures.push(event),
    });
    mock.socket.on('game:async', async () => {
      throw new Error('boom');
    });

    mock.socket.trigger('game:async');
    await Promise.resolve();

    expect(failures).toEqual(['game:async']);
    mock.rooms.destroy();
    mock.metrics.destroy();
  });
});

describe('seat takeover by name', () => {
  let server: ReturnType<typeof createServerWithSockets>;

  afterEach(() => {
    server.rooms.destroy();
    server.metrics.destroy();
  });

  function roomWithBob() {
    server = createServerWithSockets();
    server.first.socket.trigger('room:create', { playerName: 'Host' });
    const { roomCode } = server.first.socket.getLastEmitted('room:created')![0] as RoomCreatedPayload;
    const bob = server.connect();
    bob.socket.trigger('room:join', { roomCode, playerName: 'Bob' });
    const room = server.rooms.getRoom(roomCode)!;
    return { room, roomCode, bob, bobId: room.getPlayerByName('Bob')!.id };
  }

  it('a name matching a connected player is refused and the seat is untouched', () => {
    const { room, roomCode, bob, bobId } = roomWithBob();

    const impostor = server.connect();
    impostor.socket.trigger('room:join', { roomCode, playerName: 'Bob' });

    expect((impostor.socket.getLastEmitted('room:error')![0] as ErrorPayload).message).toBe(NAME_TAKEN_MESSAGE);
    expect(bob.socket.getLastEmitted('session:taken-over')).toBeUndefined();
    expect(room.getPlayer(bobId)).toMatchObject({ connected: true, socketId: bob.socket.id });
  });

  it('a name matching an offline player takes the seat (new device recovery)', () => {
    const { room, roomCode, bob, bobId } = roomWithBob();
    bob.socket.trigger('disconnect');

    const phone = server.connect();
    phone.socket.trigger('room:join', { roomCode, playerName: 'Bob' });

    expect((phone.socket.getLastEmitted('room:rejoined')![0] as RoomCreatedPayload).playerId).toBe(bobId);
    expect(room.getPlayer(bobId)).toMatchObject({ connected: true, socketId: phone.socket.id });
  });

  it('a session match takes the seat even while the old socket is connected', () => {
    const { room, roomCode, bob, bobId } = roomWithBob();

    const tab = server.connect();
    tab.socket.trigger('room:join', { roomCode, playerName: 'Bob', sessionId: bobId });

    expect(bob.socket.getLastEmitted('session:taken-over')).toBeDefined();
    expect(room.getPlayer(bobId)?.socketId).toBe(tab.socket.id);
  });
});

describe('kicks during a game', () => {
  let server: ReturnType<typeof createServerWithSockets>;

  afterEach(() => {
    server.rooms.destroy();
    server.metrics.destroy();
  });

  function kickBobMidGame() {
    const disconnected: string[] = [];
    server = createServerWithSockets({ onPlayerDisconnect: (_room, playerId) => disconnected.push(playerId) });
    server.first.socket.trigger('room:create', { playerName: 'Host' });
    const { roomCode, playerId: hostId } = server.first.socket.getLastEmitted('room:created')![0] as RoomCreatedPayload;
    const bob = server.connect();
    bob.socket.trigger('room:join', { roomCode, playerName: 'Bob' });
    const room = server.rooms.getRoom(roomCode)!;
    const bobId = room.getPlayerByName('Bob')!.id;
    room.gameActive = true;
    server.first.socket.trigger('player:kick', { targetId: bobId });
    return { room, roomCode, hostId, bob, bobId, disconnected };
  }

  it('a kick runs no disconnect side effects for the kicked player', () => {
    const { room, roomCode, bob, bobId, disconnected } = kickBobMidGame();

    expect(bob.socket.getLastEmitted('room:kicked')).toBeDefined();
    expect(room.getPlayer(bobId)).toMatchObject({ removed: true, connected: false, socketId: '' });
    expect(disconnected).toEqual([]);
    expect(server.io.getRoomEvent(roomCode, 'room:player-disconnected')).toEqual([]);
  });

  it('the kicked player cannot rejoin by session or by name until the room is back in the lobby', () => {
    const { room, roomCode, bobId } = kickBobMidGame();

    const bySession = server.connect();
    bySession.socket.trigger('room:join', { roomCode, playerName: 'Bob', sessionId: bobId });
    const byName = server.connect();
    byName.socket.trigger('room:join', { roomCode, playerName: 'Bob' });

    expect((bySession.socket.getLastEmitted('room:error')![0] as ErrorPayload).message).toBe(KICKED_REJOIN_MESSAGE);
    expect((byName.socket.getLastEmitted('room:error')![0] as ErrorPayload).message).toBe(KICKED_REJOIN_MESSAGE);
    expect(room.getPlayer(bobId)?.removed).toBe(true);

    room.resetToLobby();
    const back = server.connect();
    back.socket.trigger('room:join', { roomCode, playerName: 'Bob' });
    expect(back.socket.getLastEmitted('room:joined')).toBeDefined();
  });

  it('a kicked player cannot get back in by changing the case or spacing of their name', () => {
    const { roomCode } = kickBobMidGame();

    for (const playerName of ['bob', ' BOB ']) {
      const retry = server.connect();
      retry.socket.trigger('room:join', { roomCode, playerName });
      expect((retry.socket.getLastEmitted('room:error')![0] as ErrorPayload).message).toBe(KICKED_REJOIN_MESSAGE);
    }
  });

  it('a kick survives a server restart mid game', () => {
    const { room, bobId } = kickBobMidGame();
    const restored = TestRoom.fromJSON(JSON.parse(JSON.stringify(room.toJSON())));

    expect(restored.isKicked(bobId)).toBe(true);
  });

  it('a player who leaves mid game may rejoin', () => {
    server = createServerWithSockets();
    server.first.socket.trigger('room:create', { playerName: 'Host' });
    const { roomCode } = server.first.socket.getLastEmitted('room:created')![0] as RoomCreatedPayload;
    const bob = server.connect();
    bob.socket.trigger('room:join', { roomCode, playerName: 'Bob' });
    const room = server.rooms.getRoom(roomCode)!;
    const bobId = room.getPlayerByName('Bob')!.id;
    room.gameActive = true;
    bob.socket.trigger('room:leave');

    const again = server.connect();
    again.socket.trigger('room:join', { roomCode, playerName: 'Bob' });

    expect((again.socket.getLastEmitted('room:rejoined')![0] as RoomCreatedPayload).playerId).toBe(bobId);
    expect(room.getPlayer(bobId)).toMatchObject({ removed: false, connected: true });
  });
});

describe('host hand back', () => {
  let server: ReturnType<typeof createServerWithSockets>;

  afterEach(() => {
    server.rooms.destroy();
    server.metrics.destroy();
  });

  function roomWithHostBobCarol() {
    server = createServerWithSockets();
    server.first.socket.trigger('room:create', { playerName: 'Host' });
    const { roomCode, playerId: hostId } = server.first.socket.getLastEmitted('room:created')![0] as RoomCreatedPayload;
    const bob = server.connect();
    bob.socket.trigger('room:join', { roomCode, playerName: 'Bob' });
    const carol = server.connect();
    carol.socket.trigger('room:join', { roomCode, playerName: 'Carol' });
    const room = server.rooms.getRoom(roomCode)!;
    const ids = { bobId: room.getPlayerByName('Bob')!.id, carolId: room.getPlayerByName('Carol')!.id };
    return { room, roomCode, hostId, bob, carol, ...ids };
  }

  function hostRejoins({ roomCode, hostId }: { roomCode: string; hostId: string }) {
    server.connect().socket.trigger('room:join', { roomCode, playerName: 'Host', sessionId: hostId });
  }

  it('the original host gets host back on rejoin and every client is told', () => {
    const { room, roomCode, hostId, bobId } = roomWithHostBobCarol();
    server.first.socket.trigger('disconnect');
    expect(room.hostId).toBe(bobId);

    hostRejoins({ roomCode, hostId });

    expect(room.hostId).toBe(hostId);
    expect(server.io.getRoomEvent(roomCode, 'room:host-updated')).toEqual([[{ hostId: bobId }], [{ hostId }]]);
  });

  it('host comes back through a chain of interim hosts going offline', () => {
    const { room, roomCode, hostId, bob, carolId } = roomWithHostBobCarol();
    server.first.socket.trigger('disconnect');
    bob.socket.trigger('disconnect');
    expect(room.hostId).toBe(carolId);

    hostRejoins({ roomCode, hostId });

    expect(room.hostId).toBe(hostId);
  });

  it('an explicit transfer by the interim host ends the hand back', () => {
    const { room, roomCode, hostId, bobId, carolId } = roomWithHostBobCarol();
    server.first.socket.trigger('disconnect');
    expect(room.hostId).toBe(bobId);
    room.transferHostTo(carolId);

    hostRejoins({ roomCode, hostId });

    expect(room.hostId).toBe(carolId);
  });

  it('host transferred away and back to the interim host still ends the hand back', () => {
    const { room, roomCode, hostId, bobId, carolId } = roomWithHostBobCarol();
    server.first.socket.trigger('disconnect');
    room.transferHostTo(carolId);
    room.transferHostTo(bobId);

    hostRejoins({ roomCode, hostId });

    expect(room.hostId).toBe(bobId);
  });

  it('a host who leaves does not get host back on rejoin', () => {
    const { room, roomCode, hostId, bobId } = roomWithHostBobCarol();
    room.gameActive = true;
    server.first.socket.trigger('room:leave');
    expect(room.hostId).toBe(bobId);

    hostRejoins({ roomCode, hostId });

    expect(room.hostId).toBe(bobId);
  });

  it('a host kicked while away does not get host back', () => {
    const { room, roomCode, hostId, bob, bobId } = roomWithHostBobCarol();
    room.gameActive = true;
    server.first.socket.trigger('disconnect');
    bob.socket.trigger('player:kick', { targetId: hostId });
    room.resetToLobby();

    hostRejoins({ roomCode, hostId });

    expect(room.hostId).toBe(bobId);
  });

  it('the interim host leaving keeps the hand back for the original host', () => {
    const { room, roomCode, hostId, bob, carolId } = roomWithHostBobCarol();
    room.gameActive = true;
    server.first.socket.trigger('disconnect');
    bob.socket.trigger('room:leave');
    expect(room.hostId).toBe(carolId);

    hostRejoins({ roomCode, hostId });

    expect(room.hostId).toBe(hostId);
  });

  it('after a restart the original host takes host back from the first player to rejoin', () => {
    server = createServerWithSockets();
    server.store.restoreData = [
      {
        code: 'REST',
        hostId: 'host',
        players: [
          { id: 'host', name: 'Host' },
          { id: 'bob', name: 'Bob' },
        ],
      },
    ];
    server.rooms.restore();
    const room = server.rooms.getRoom('REST')!;

    server.connect().socket.trigger('room:join', { roomCode: 'REST', playerName: 'Bob', sessionId: 'bob' });
    expect(room.hostId).toBe('bob');
    hostRejoins({ roomCode: 'REST', hostId: 'host' });

    expect(room.hostId).toBe('host');
  });

  it('reassigns host by default when the host disconnects', () => {
    const mock = createMockSocketContext<TestRoom>(socketOpts);
    registerLobbyHandlers(mock.ctx, { buildGameState: () => null });
    registerConnectionHandlers(mock.ctx);
    const { socket, rooms, ctx, io } = mock;
    socket.trigger('room:create', { playerName: 'Host' });
    const { roomCode, playerId: hostId } = socket.getLastEmitted('room:created')![0] as any;
    socket.trigger('room:join', { roomCode, playerName: 'Bob' });

    const room = rooms.getRoom(roomCode)!;
    const bob = room.getPlayerByName('Bob')!;
    expect(bob.connected).toBe(true);

    ctx.setPlayerId(hostId);
    socket.trigger('disconnect');

    expect(room.hostId).toBe(bob.id);
    expect(room.getPlayer(hostId)?.connected).toBe(false);
    const hostUpdated = io.getRoomEvent(roomCode, 'room:host-updated').at(-1)![0] as any;
    expect(hostUpdated.hostId).toBe(bob.id);
  });

  it('can suppress host reassignment when a game opts out', () => {
    const mock = createMockSocketContext<TestRoom>(socketOpts);
    registerLobbyHandlers(mock.ctx, {
      buildGameState: (_room, _playerId) => null,
    });
    registerConnectionHandlers(mock.ctx, {
      onHostReassign: () => undefined,
    });

    mock.socket.trigger('room:create', { playerName: 'Host' });
    const { roomCode, playerId: hostId } = mock.socket.getLastEmitted('room:created')![0] as any;
    mock.socket.trigger('room:join', { roomCode, playerName: 'Bob' });

    const room = mock.rooms.getRoom(roomCode)!;

    mock.ctx.setPlayerId(hostId);
    mock.socket.trigger('disconnect');

    expect(room.hostId).toBe(hostId);
    expect(room.getPlayer(hostId)?.connected).toBe(false);
    expect(mock.io.getRoomEvent(roomCode, 'room:host-updated')).toHaveLength(0);
    mock.rooms.destroy();
    mock.metrics.destroy();
  });

  it('reassigns host when the host leaves the lobby', () => {
    const mock = createMockSocketContext<TestRoom>(socketOpts);
    registerLobbyHandlers(mock.ctx, { buildGameState: () => null });
    registerConnectionHandlers(mock.ctx);
    const { socket, rooms, ctx, io } = mock;
    socket.trigger('room:create', { playerName: 'Host' });
    const { roomCode, playerId: hostId } = socket.getLastEmitted('room:created')![0] as any;
    socket.trigger('room:join', { roomCode, playerName: 'Bob' });

    const room = rooms.getRoom(roomCode)!;
    const bob = room.getPlayerByName('Bob')!;

    ctx.setPlayerId(hostId);
    socket.trigger('room:leave');

    expect(room.hostId).toBe(bob.id);
    expect(room.getPlayer(hostId)).toBeUndefined();
    const leftEvent = io.getRoomEvent(roomCode, 'room:player-left').at(-1)![0] as any;
    expect(leftEvent.hostId).toBe(bob.id);
  });

  it('reassigns host when the host leaves during an active game', () => {
    const mock = createMockSocketContext<TestRoom>(socketOpts);
    registerLobbyHandlers(mock.ctx, { buildGameState: () => null });
    registerConnectionHandlers(mock.ctx);
    const { socket, rooms, ctx, io } = mock;
    socket.trigger('room:create', { playerName: 'Host' });
    const { roomCode, playerId: hostId } = socket.getLastEmitted('room:created')![0] as any;
    socket.trigger('room:join', { roomCode, playerName: 'Bob' });

    const room = rooms.getRoom(roomCode)!;
    const bob = room.getPlayerByName('Bob')!;
    room.gameActive = true;

    ctx.setPlayerId(hostId);
    socket.trigger('room:leave');

    expect(room.hostId).toBe(bob.id);
    expect(room.getPlayer(hostId)?.removed).toBe(true);
    const leftEvent = io.getRoomEvent(roomCode, 'room:player-left').at(-1)![0] as any;
    expect(leftEvent.hostId).toBe(bob.id);
  });
});
