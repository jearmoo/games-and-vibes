import { Socket } from 'socket.io';
import { SocketContext } from './socketContext.js';
import { BaseRoom } from './BaseRoom.js';
import { logger } from './logger.js';
import { randomUUID } from 'crypto';

export interface LobbyCallbacks<T extends BaseRoom> {
  /** Build full game state for reconnecting player. Return null if no game in progress. */
  buildGameState: (room: T, playerId: string) => object | null;
  /** Called after a player reconnects to an active game (optional). */
  onPlayerReconnect?: (room: T, playerId: string, io: SocketContext<T>['io']) => void;
  /** Called when a player joins/rejoins, after socket joins the room. Use for extra socket room assignments (e.g., team rooms). */
  onPlayerSocketJoin?: (room: T, playerId: string, socket: Socket) => void;
  /** Called when a new player joins an active game. If not provided, mid-game joins are rejected. */
  onMidGameJoin?: (room: T, playerId: string, io: SocketContext<T>['io']) => void;
  /** Called after a player is kicked by the host or leaves with room:leave. Use for game-specific role reassignment. */
  onPlayerKicked?: (room: T, playerId: string, io: SocketContext<T>['io']) => void;
  /** Called after lobby host ownership is manually transferred. */
  onHostTransferred?: (room: T, oldHostId: string, newHostId: string, io: SocketContext<T>['io']) => void;
}

function validatePlayerName(name: unknown): string | null {
  if (typeof name !== 'string') return null;
  const trimmed = name.trim().slice(0, 20);
  return trimmed || null;
}

/**
 * A joiner takes host when the current host is gone or offline. Disconnect only hands host to someone connected, so a
 * room where nobody was connected (every room after a server restart) would otherwise never get a usable host.
 */
function claimHostIfOffline({ io, room, playerId }: { io: SocketContext['io']; room: BaseRoom; playerId: string }) {
  if (room.getPlayer(room.hostId)?.connected) return;
  room.handOffHost(playerId);
  io.to(room.code).emit('room:host-updated', { hostId: playerId });
  logger.info('room', 'Host claimed by joiner (previous host offline)', { room: room.code, playerId });
}

function validateCustomRoomCode(roomCode: unknown): string | null {
  if (roomCode === undefined || roomCode === null || roomCode === '') return null;
  if (typeof roomCode !== 'string') return null;
  const normalized = roomCode.trim().toUpperCase();
  return /^[A-Z0-9]{4}$/.test(normalized) ? normalized : null;
}

export const NAME_TAKEN_MESSAGE = 'That name is taken in this room. Pick another name.';
export const KICKED_REJOIN_MESSAGE =
  'The host removed you from this game. You can rejoin once the room is back in the lobby.';

export function registerLobbyHandlers<T extends BaseRoom>(ctx: SocketContext<T>, callbacks: LobbyCallbacks<T>) {
  const { io, socket, rooms, metrics } = ctx;

  socket.on('room:create', ({ playerName, roomCode }: { playerName: string; roomCode?: string }) => {
    const validName = validatePlayerName(playerName);
    if (!validName) {
      socket.emit('room:error', { message: 'Player name is required' });
      return;
    }
    const validRoomCode = validateCustomRoomCode(roomCode);
    if (roomCode && !validRoomCode) {
      socket.emit('room:error', { message: 'Custom room code must be 4 letters or numbers.' });
      return;
    }
    if (validRoomCode && rooms.getRoom(validRoomCode)) {
      socket.emit('room:error', { message: 'That room code is already taken.' });
      return;
    }
    const playerId = randomUUID();
    ctx.setPlayerId(playerId);
    const room = rooms.createRoom(playerId, validRoomCode ?? undefined);
    room.addPlayer(playerId, validName, socket.id);
    rooms.trackPlayer(playerId, room.code);
    socket.join(room.code);
    socket.emit('room:created', { roomCode: room.code, playerId, room: room.toDTO() });
    metrics.roomCreated();
    metrics.playerJoined();
    logger.info('room', 'Room created', { room: room.code, player: validName });
  });

  socket.on(
    'room:join',
    ({ roomCode, playerName, sessionId }: { roomCode: string; playerName: string; sessionId?: string }) => {
      const validName = validatePlayerName(playerName);
      if (!validName) {
        socket.emit('room:error', { message: 'Player name is required' });
        return;
      }
      const room = rooms.getRoom(roomCode);
      if (!room) {
        logger.warn('room', 'Join failed: room not found', { room: roomCode, player: validName });
        socket.emit('room:error', { message: 'Room not found' });
        return;
      }

      // 1. Reconnection: match by sessionId first, then by name. A name only claims a seat whose player is offline.
      const existingBySession = sessionId ? room.getPlayer(sessionId) : undefined;
      const existing = existingBySession ?? room.getPlayerByName(validName);
      if (existing && room.isKicked(existing.id)) {
        logger.warn('room', 'Join rejected: kicked this game', { room: room.code, player: validName });
        socket.emit('room:error', { message: KICKED_REJOIN_MESSAGE });
        return;
      }
      if (existing && !existingBySession && existing.connected && existing.socketId !== socket.id) {
        logger.warn('room', 'Join rejected: name taken', { room: room.code, player: validName });
        socket.emit('room:error', { message: NAME_TAKEN_MESSAGE });
        return;
      }

      if (existing) {
        // Take the seat before dropping the old socket: its disconnect runs synchronously and must see itself as stale
        const oldSocketId = existing.socketId;
        const wasDisconnected = !existing.connected;
        const wasRemoved = existing.removed;
        existing.connected = true;
        existing.socketId = socket.id;
        existing.disconnectedAt = undefined;
        existing.removed = false;
        existing.removedReason = undefined;
        room.touch();
        if (oldSocketId && oldSocketId !== socket.id) {
          const oldSocket = io.sockets.sockets.get(oldSocketId);
          if (oldSocket) {
            oldSocket.emit('session:taken-over');
            oldSocket.disconnect(true);
          }
        }
        // The original host coming back after going offline gets host back from the interim host
        if (room.reclaimHost(existing.id)) {
          io.to(room.code).emit('room:host-updated', { hostId: existing.id });
          logger.info('room', 'Host handed back to original host', { room: room.code, playerId: existing.id });
        }
        // A departed player coming back does not outrank anyone still at the table for host
        const connectedOther = wasRemoved
          ? room.getActivePlayers().find((p) => p.connected && p.id !== existing.id)
          : undefined;
        claimHostIfOffline({ io, room, playerId: connectedOther?.id ?? existing.id });
        ctx.setPlayerId(existing.id);
        rooms.trackPlayer(existing.id, room.code);
        socket.join(room.code);
        callbacks.onPlayerSocketJoin?.(room, existing.id, socket);

        socket.emit('room:rejoined', {
          roomCode: room.code,
          playerId: existing.id,
          room: room.toDTO(),
          game: callbacks.buildGameState(room, existing.id),
        });
        if (wasDisconnected) {
          io.to(room.code).emit('room:player-reconnected', {
            playerId: existing.id,
            players: room.playerDTOs(),
          });
          callbacks.onPlayerReconnect?.(room, existing.id, io);
        }
        logger.info('room', wasDisconnected ? 'Player reconnected' : 'Player re-attached', {
          room: room.code,
          player: validName,
        });
        return;
      }

      // 2. Game-in-progress check
      if (room.isGameActive()) {
        if (!callbacks.onMidGameJoin) {
          logger.warn('room', 'Join rejected: game in progress', { room: room.code, player: validName });
          socket.emit('room:error', { message: 'Game in progress. Use the same name to reconnect.' });
          return;
        }
        const playerId = randomUUID();
        ctx.setPlayerId(playerId);
        room.addPlayer(playerId, validName, socket.id);
        claimHostIfOffline({ io, room, playerId });
        rooms.trackPlayer(playerId, room.code);
        socket.join(room.code);
        callbacks.onPlayerSocketJoin?.(room, playerId, socket);
        const playerDTO = room.playerDTOs().find((p) => p.id === playerId);
        socket.emit('room:mid-game-joined', {
          roomCode: room.code,
          playerId,
          room: room.toDTO(),
          game: callbacks.buildGameState(room, playerId),
        });
        socket.to(room.code).emit('room:player-joined', { player: playerDTO });
        callbacks.onMidGameJoin(room, playerId, io);
        metrics.playerJoined();
        logger.info('room', 'Player joined mid-game', { room: room.code, player: validName });
        return;
      }

      const playerId = randomUUID();
      ctx.setPlayerId(playerId);
      room.addPlayer(playerId, validName, socket.id);
      claimHostIfOffline({ io, room, playerId });
      rooms.trackPlayer(playerId, room.code);
      socket.join(room.code);
      const playerDTO = room.playerDTOs().find((p) => p.id === playerId);
      socket.emit('room:joined', { roomCode: room.code, playerId, room: room.toDTO() });
      socket.to(room.code).emit('room:player-joined', { player: playerDTO });
      metrics.playerJoined();
      logger.info('room', 'Player joined', { room: room.code, player: validName });
    },
  );

  socket.on('player:kick', ({ targetId }: { targetId: string }) => {
    const playerId = ctx.getPlayerId();
    if (!playerId) return;
    const room = rooms.getRoomForPlayer(playerId);
    if (!room) return;
    if (room.hostId !== playerId) return;
    if (targetId === playerId) return;

    const target = room.getPlayer(targetId);
    if (!target) return;

    const targetName = target.name;
    const targetSocketId = target.socketId;

    room.kickPlayer(targetId);
    const softRemoved = !!room.getPlayer(targetId);
    if (!softRemoved) {
      rooms.untrackPlayer(targetId);
    }

    // Notify the kicked player and disconnect their socket
    if (targetSocketId) {
      const targetSocket = io.sockets.sockets.get(targetSocketId);
      if (targetSocket) {
        targetSocket.emit('room:kicked');
        targetSocket.leave(room.code);
        targetSocket.disconnect(true);
      }
    }

    callbacks.onPlayerKicked?.(room, targetId, io);

    io.to(room.code).emit('room:player-left', {
      playerId: targetId,
      hostId: room.hostId,
      players: room.playerDTOs(),
    });
    logger.info('room', 'Player kicked by host', { room: room.code, player: targetName });
  });

  socket.on('host:transfer', ({ targetId }: { targetId: string }) => {
    const playerId = ctx.getPlayerId();
    if (!playerId) return;
    const room = rooms.getRoomForPlayer(playerId);
    if (!room) return;
    if (room.isGameActive()) return;
    if (room.hostId !== playerId) return;
    if (targetId === playerId) return;

    const target = room.getPlayer(targetId);
    if (!target || target.removed) return;

    const oldHostId = playerId;
    room.transferHostTo(target.id);
    room.touch();
    io.to(room.code).emit('room:host-updated', { hostId: target.id, room: room.toDTO() });
    callbacks.onHostTransferred?.(room, oldHostId, target.id, io);
    logger.info('room', 'Host transferred room ownership', {
      room: room.code,
      from: room.getPlayer(playerId)?.name,
      to: target.name,
    });
  });
}
