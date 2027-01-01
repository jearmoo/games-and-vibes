import { Server, Socket } from 'socket.io';
import { BaseRoom } from './BaseRoom.js';
import { RoomManager } from './RoomManager.js';
import { SocketContext } from './socketContext.js';
import { MetricsCollector } from './metrics.js';
import { registerConnectionHandlers, ConnectionCallbacks } from './connectionHandlers.js';
import { registerLobbyHandlers, LobbyCallbacks } from './lobbyHandlers.js';
import { logger } from './logger.js';
import { guardSocketHandlers } from './socketErrorGuard.js';

export interface GameConnectionOptions<T extends BaseRoom> {
  rooms: RoomManager<T>;
  metrics: MetricsCollector;

  /** Register game-specific socket handlers */
  registerGameHandlers: (ctx: SocketContext<T>) => void;

  /** Callbacks for generic connection handling */
  connectionCallbacks?: ConnectionCallbacks<T>;

  /** Callbacks for generic lobby handling */
  lobbyCallbacks: LobbyCallbacks<T>;
}

/** Wires one new socket to the lobby, the game and disconnect handling. Shared by every host the game runs on. */
export function handleGameConnection<T extends BaseRoom>({
  io,
  socket,
  rooms,
  metrics,
  registerGameHandlers,
  connectionCallbacks,
  lobbyCallbacks,
}: GameConnectionOptions<T> & { io: Server; socket: Socket }): void {
  let playerId: string | null = null;
  logger.debug('conn', 'Socket connected', { socketId: socket.id });

  guardSocketHandlers({
    socket,
    onError: ({ event, error }) => {
      logger.error('socket', 'Socket handler threw', { event, socketId: socket.id, playerId, error: String(error) });
      metrics.handlerFailed();
      socket.emit('room:error', { message: 'Something went wrong. Please try again.' });
    },
  });

  const ctx: SocketContext<T> = {
    io,
    socket,
    rooms,
    metrics,
    getPlayerId: () => playerId,
    setPlayerId: (id) => {
      playerId = id;
    },
  };

  registerLobbyHandlers(ctx, lobbyCallbacks);
  registerGameHandlers(ctx);
  registerConnectionHandlers(ctx, { ...connectionCallbacks, onPlayerKicked: lobbyCallbacks.onPlayerKicked });
}
