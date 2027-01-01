/**
 * The part of a Socket.IO server that server-core uses, over plain WebSockets. The real one needs a Node HTTP server,
 * which Workers do not have. Browsers keep the normal socket.io-client: this speaks its wire format (Engine.IO 4,
 * Socket.IO 5), WebSocket transport and default namespace only, without acknowledgements or binary data.
 */
type Handler = (...args: unknown[]) => void;

const PING_INTERVAL_MS = 25_000;
const PING_TIMEOUT_MS = 20_000;
const MAX_MESSAGE_CHARS = 100_000;

// Engine.IO packet types, then the Socket.IO packet type inside an Engine.IO message (4).
const OPEN = '0';
const CLOSE = '1';
const PING = '2';
const CONNECT = '40';
const DISCONNECT = '41';
const EVENT = '42';

/** The WebSocket methods used here, so tests can pass a fake. */
export interface HubWebSocket {
  send(message: string): void;
  close(code?: number, reason?: string): void;
  addEventListener(type: 'message', listener: (event: { data: unknown }) => void): void;
  addEventListener(type: 'close' | 'error', listener: () => void): void;
}

export class HubSocket {
  readonly id = crypto.randomUUID();
  readonly rooms = new Set<string>([this.id]);
  lastSeenAt = Date.now();
  lastPingAt = Date.now();
  private readonly handlers = new Map<string, Handler[]>();
  private closed = false;

  constructor(
    private readonly hub: SocketHub,
    private readonly ws: HubWebSocket,
  ) {}

  on(event: string, handler: Handler): this {
    this.handlers.set(event, [...(this.handlers.get(event) ?? []), handler]);
    return this;
  }

  emit(event: string, ...args: unknown[]): void {
    this.sendRaw(EVENT + JSON.stringify([event, ...args]));
  }

  join(room: string): void {
    this.rooms.add(room);
  }

  leave(room: string): void {
    this.rooms.delete(room);
  }

  /** Everyone in the room except this socket. */
  to(room: string): { emit: (event: string, ...args: unknown[]) => void } {
    return this.hub.to(room, this);
  }

  /** Tells the client not to reconnect, then closes. Disconnect handlers run before this returns. */
  disconnect(_close?: boolean): void {
    this.sendRaw(DISCONNECT);
    this.drop();
  }

  dispatch(event: string, args: unknown[]): void {
    for (const handler of this.handlers.get(event) ?? []) handler(...args);
  }

  sendRaw(packet: string): void {
    if (this.closed) return;
    try {
      this.ws.send(packet);
    } catch {
      // The connection is already gone. Its close event or the next heartbeat cleans up.
    }
  }

  drop(): void {
    if (this.closed) return;
    this.closed = true;
    this.hub.sockets.sockets.delete(this.id);
    this.dispatch('disconnect', []);
    this.rooms.clear();
    try {
      this.ws.close(1000);
    } catch {
      // Already closed by the other side.
    }
  }
}

export class SocketHub {
  /** Same shape as Socket.IO's io.sockets.sockets. */
  readonly sockets = { sockets: new Map<string, HubSocket>() };
  /** Every open connection, including ones that have not finished the handshake. */
  private readonly connections = new Set<HubSocket>();
  /** When someone last connected or did something. Answering a ping does not count. */
  private lastEventAt = Date.now();

  accept({ ws, onConnect }: { ws: HubWebSocket; onConnect: (socket: HubSocket) => void }): void {
    const socket = new HubSocket(this, ws);
    this.connections.add(socket);
    this.lastEventAt = Date.now();
    const drop = () => {
      this.connections.delete(socket);
      socket.drop();
    };

    ws.addEventListener('close', drop);
    ws.addEventListener('error', drop);
    ws.addEventListener('message', ({ data }) => {
      if (!this.connections.has(socket)) return;
      if (typeof data !== 'string' || data.length > MAX_MESSAGE_CHARS) return drop();
      socket.lastSeenAt = Date.now();
      if (data.startsWith(EVENT)) {
        if (!this.sockets.sockets.has(socket.id)) return;
        this.lastEventAt = Date.now();
        const packet = parseEvent(data.slice(EVENT.length));
        if (packet) socket.dispatch(packet.event, packet.args);
        return;
      }
      if (data.startsWith(CONNECT)) {
        if (this.sockets.sockets.has(socket.id)) return;
        this.sockets.sockets.set(socket.id, socket);
        socket.sendRaw(CONNECT + JSON.stringify({ sid: socket.id }));
        onConnect(socket);
        return;
      }
      if (data === CLOSE || data.startsWith(DISCONNECT)) drop();
    });

    socket.sendRaw(
      OPEN +
        JSON.stringify({
          sid: crypto.randomUUID(),
          upgrades: [],
          pingInterval: PING_INTERVAL_MS,
          pingTimeout: PING_TIMEOUT_MS,
          maxPayload: MAX_MESSAGE_CHARS,
        }),
    );
  }

  to(room: string, except?: HubSocket): { emit: (event: string, ...args: unknown[]) => void } {
    return {
      emit: (event, ...args) => {
        for (const socket of this.sockets.sockets.values()) {
          if (socket !== except && socket.rooms.has(room)) socket.emit(event, ...args);
        }
      },
    };
  }

  /** Call every few seconds: pings quiet clients and drops the ones that stopped answering. */
  heartbeat(): void {
    const now = Date.now();
    for (const socket of [...this.connections]) {
      if (now - socket.lastSeenAt > PING_INTERVAL_MS + PING_TIMEOUT_MS) {
        this.connections.delete(socket);
        socket.drop();
      } else if (now - socket.lastPingAt >= PING_INTERVAL_MS - HEARTBEAT_SLACK_MS) {
        socket.lastPingAt = now;
        socket.sendRaw(PING);
      }
    }
  }

  /** Nobody has done anything for this long, so the open connections are forgotten tabs. */
  isIdle(maxIdleMs: number): boolean {
    return Date.now() - this.lastEventAt >= maxIdleMs;
  }

  disconnectAll(): void {
    for (const socket of [...this.connections]) {
      this.connections.delete(socket);
      socket.disconnect();
    }
  }

  isEmpty(): boolean {
    return this.connections.size === 0;
  }
}

/** The client gives up when no ping arrives within interval + timeout, so ping a little early rather than late. */
const HEARTBEAT_SLACK_MS = 5_000;

function parseEvent(json: string): { event: string; args: unknown[] } | null {
  try {
    const packet: unknown = JSON.parse(json);
    if (!Array.isArray(packet) || typeof packet[0] !== 'string') return null;
    const [event, ...args] = packet as [string, ...unknown[]];
    // Lifecycle events are ours to raise. A client must not be able to fake them.
    return event === 'disconnect' || event === 'connect' ? null : { event, args };
  } catch {
    return null;
  }
}
