import { DurableObject } from 'cloudflare:workers';
import type { Server, Socket } from 'socket.io';
import { MetricsCollector, RoomManager, handleGameConnection } from '@games/server-core';
import { GAME_DISPLAY_NAME } from '@games/interference-shared';
import { InterferenceRoom } from '../../server/src/InterferenceRoom.js';
import { INTERFERENCE_CALLBACKS, restoreRoom } from '../../server/src/gameCallbacks.js';
import { StorageMetricsStore, StorageRoomStore } from './storage-stores.js';
import { SocketHub } from './socket-hub.js';

const TICK_MS = 5_000;
/** An open connection keeps this object awake and billed, so tabs left open are let go. Rooms expire after the same time. */
const IDLE_MS = 30 * 60_000;

/** The Interference server: the same rooms and handlers as games/interference/server, hosted in a Durable Object. */
export class GameServerObject extends DurableObject<Env> {
  private readonly hub = new SocketHub();
  private readonly io = this.hub as unknown as Server;
  private readonly rooms: RoomManager<InterferenceRoom>;
  private readonly metrics: MetricsCollector;
  private ticker: ReturnType<typeof setInterval> | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.metrics = new MetricsCollector(new StorageMetricsStore(ctx.storage.kv), { autoStartTimers: false });
    this.rooms = new RoomManager<InterferenceRoom>({
      store: new StorageRoomStore(ctx.storage.kv),
      roomFactory: (code, hostId) => new InterferenceRoom(code, hostId),
      roomFromJSON: (data) => InterferenceRoom.fromJSON(data),
      autoStartTimers: false,
    });
    this.rooms.restore((room) => restoreRoom({ room, io: this.io }));
  }

  override async fetch(request: Request): Promise<Response> {
    if (new URL(request.url).pathname.endsWith('/api/health')) {
      return Response.json({
        status: 'ok',
        game: GAME_DISPLAY_NAME,
        rooms: this.rooms.getRoomCount(),
        players: this.rooms.getPlayerCount(),
        connections: this.hub.sockets.sockets.size,
      });
    }
    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('This server only accepts WebSocket connections', { status: 426 });
    }

    const { 0: client, 1: server } = new WebSocketPair();
    server.accept();
    this.hub.accept({
      ws: server,
      onConnect: (socket) =>
        handleGameConnection({
          ...INTERFERENCE_CALLBACKS,
          rooms: this.rooms,
          metrics: this.metrics,
          io: this.io,
          socket: socket as unknown as Socket,
        }),
    });
    this.rooms.startTimers();
    this.metrics.startTimers();
    this.ticker ??= setInterval(() => this.tick(), TICK_MS);
    return new Response(null, { status: 101, webSocket: client });
  }

  /** Cloudflare gives no shutdown signal, so rooms are saved while people play. A deploy loses at most one tick. */
  private tick(): void {
    this.hub.heartbeat();
    if (this.hub.isIdle(IDLE_MS)) this.hub.disconnectAll();
    this.rooms.save();
    // Any timer left running keeps the object awake, and billed, with nobody here.
    if (this.hub.isEmpty() && this.ticker) {
      clearInterval(this.ticker);
      this.ticker = null;
      this.rooms.stopTimers();
      this.metrics.stopTimers();
    }
  }
}
