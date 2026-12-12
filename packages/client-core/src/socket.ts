import { io, Socket } from 'socket.io-client';
import { clearSession, loadSession } from './sessionStore.js';

export interface SocketOptions {
  /** localStorage key for session persistence */
  sessionKey: string;
  /** Server URL override (defaults to window.location.origin, which lets the Vite proxy handle /socket.io in dev) */
  url?: string;
  /** Max time (ms) a disconnect can last before session is cleared instead of auto-rejoining. Default: no limit. */
  reconnectTimeoutMs?: number;
}

/** What a player sees after a disconnect too long to auto rejoin. Same text in every game. */
export const RECONNECT_EXPIRED_MESSAGE = 'You were disconnected too long. Please rejoin.';

/**
 * Create a Socket.IO client with auto-reconnect from saved session.
 * Each game calls this once with its own session key.
 */
export function createSocket(opts: SocketOptions): {
  socket: Socket;
  autoReconnecting: { current: boolean };
  /** Set to true when a reconnect was suppressed because the disconnect lasted longer than reconnectTimeoutMs. */
  reconnectExpired: { current: boolean };
  /**
   * Runs the handler each time a reconnect is suppressed that way (the saved session is already cleared). Games send the
   * player home with RECONNECT_EXPIRED_MESSAGE so they can rejoin, instead of sitting on a stale screen.
   */
  onReconnectExpired: (handler: () => void) => void;
} {
  const socket: Socket = io(opts.url ?? window.location.origin, {
    transports: ['websocket', 'polling'],
    autoConnect: true,
  });

  const autoReconnecting = { current: false };
  const reconnectExpired = { current: false };
  const expiredHandlers: Array<() => void> = [];
  let disconnectedAt: number | null = null;

  socket.on('connect', () => {
    // Check reconnect timeout before attempting auto-rejoin
    if (opts.reconnectTimeoutMs && disconnectedAt && Date.now() - disconnectedAt > opts.reconnectTimeoutMs) {
      clearSession(opts.sessionKey);
      reconnectExpired.current = true;
      disconnectedAt = null;
      for (const handler of expiredHandlers) handler();
      return;
    }
    reconnectExpired.current = false;
    disconnectedAt = null;

    const session = loadSession(opts.sessionKey);
    if (!session) return;

    // If URL has a room code, only auto-reconnect if it matches the saved session
    const urlPath = window.location.pathname.replace(/^\//, '');
    const urlRoomCode = /^[A-Za-z0-9]{4}$/.test(urlPath) ? urlPath.toUpperCase() : null;
    if (!urlRoomCode) return;
    if (urlRoomCode !== session.roomCode) return;

    autoReconnecting.current = true;
    socket.emit('room:join', {
      roomCode: session.roomCode,
      playerName: session.playerName,
      sessionId: session.playerId,
    });
  });

  socket.on('disconnect', () => {
    if (!disconnectedAt) disconnectedAt = Date.now();
  });

  const onReconnectExpired = (handler: () => void) => {
    expiredHandlers.push(handler);
  };

  return { socket, autoReconnecting, reconnectExpired, onReconnectExpired };
}
