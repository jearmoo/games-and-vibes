import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createMockSocketContext, MockSocketClient, type MockIO } from '@games/test-utils';
import type { MetricsCollector, RoomManager, SocketContext } from '@games/server-core';
import { TwoRoomsEvent, type GameStartedPayload } from '@games/two-rooms-and-a-boom-shared';
import { TwoRoomsRoom } from '../TwoRoomsRoom.js';
import { registerGameHandlers } from './gameHandlers.js';

const HOST_SOCKET = 'sock-host';

describe('two rooms handlers', () => {
  let socket: MockSocketClient;
  let io: MockIO;
  let rooms: RoomManager<TwoRoomsRoom>;
  let metrics: MetricsCollector;
  let ctx: SocketContext<TwoRoomsRoom>;

  /** Host on the handler socket plus `count - 1` players, each on their own registered socket. */
  function setupRoom(count: number): { room: TwoRoomsRoom; sockets: Map<string, MockSocketClient> } {
    const room = rooms.createRoom('host');
    room.addPlayer('host', 'Host', HOST_SOCKET);
    rooms.trackPlayer('host', room.code);
    const sockets = new Map<string, MockSocketClient>([['host', socket]]);
    for (let i = 1; i < count; i++) {
      const player = new MockSocketClient(`sock-${i}`);
      io.sockets.sockets.set(player.id, player);
      room.addPlayer(`p${i}`, `Player ${i}`, player.id);
      rooms.trackPlayer(`p${i}`, room.code);
      sockets.set(`p${i}`, player);
    }
    return { room, sockets };
  }

  function dealtTo(target: MockSocketClient): GameStartedPayload[] {
    return target.getEmitted(TwoRoomsEvent.GameStarted).map((args) => args[0] as GameStartedPayload);
  }

  function act(playerId: string, event: string) {
    ctx.setPlayerId(playerId);
    socket.trigger(event);
  }

  beforeEach(() => {
    const mock = createMockSocketContext<TwoRoomsRoom>({
      roomFactory: (code, hostId) => new TwoRoomsRoom(code, hostId),
      roomFromJSON: (data) => TwoRoomsRoom.fromJSON(data),
      socketId: HOST_SOCKET,
    });
    socket = mock.socket;
    io = mock.io;
    rooms = mock.rooms;
    metrics = mock.metrics;
    ctx = mock.ctx;
    registerGameHandlers(ctx);
  });

  afterEach(() => {
    rooms.destroy();
    metrics.destroy();
  });

  it('sends each socket only its own card and never broadcasts a card to the room', () => {
    const { room, sockets } = setupRoom(6);
    act('host', TwoRoomsEvent.StartGame);

    for (const [playerId, target] of sockets) {
      const payloads = dealtTo(target);
      expect(payloads).toHaveLength(1);
      expect(payloads[0].role).toEqual(room.getRoleFor(playerId));
    }
    const roomEvents = io.getBroadcasts(room.code).map((e) => JSON.stringify(e.args));
    for (const args of roomEvents) expect(args).not.toContain('roleId');
  });

  it('deals a card to an offline player without sending it to their old socket', () => {
    const { room, sockets } = setupRoom(4);
    room.getPlayer('p2')!.connected = false;
    act('host', TwoRoomsEvent.StartGame);

    expect(room.getRoleFor('p2')).not.toBeNull();
    expect(dealtTo(sockets.get('p2')!)).toHaveLength(0);
    expect(room.assignedCount()).toBe(4);
  });

  it('refuses a deal with one player and says why', () => {
    const { room } = setupRoom(1);
    act('host', TwoRoomsEvent.StartGame);

    expect(room.game).toBeNull();
    expect(socket.getLastEmitted('room:error')?.[0]).toEqual({ message: 'Cannot deal yet: Need at least 2 players.' });
  });

  it('ignores a deal from a player who is not the host', () => {
    const { room } = setupRoom(4);
    act('p1', TwoRoomsEvent.StartGame);
    expect(room.game).toBeNull();
  });
});
