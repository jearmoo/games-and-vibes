import { Socket } from 'socket.io';
import { SocketContext } from './socketContext.js';
import { BaseRoom } from './BaseRoom.js';
import { logger } from './logger.js';
import type { LobbyCallbacks } from './lobbyHandlers.js';

export interface ConnectionCallbacks<T extends BaseRoom> {
  /** Called when a player disconnects during an active game. Use for game-specific cleanup. */
  onPlayerDisconnect?: (room: T, playerId: string, io: SocketContext<T>['io']) => void;
  /**
   * Chooses the next host when the host disconnects. Return undefined to keep the current host. Without this callback
   * host moves to the first connected player.
   */
  onHostReassign?: (room: T, oldHostId: string) => string | undefined;
  /** Called before a player leaves, for cleaning up extra socket rooms (e.g., team rooms). */
  onBeforePlayerLeave?: (room: T, playerId: string, socket: Socket) => void;
}

/** Leave runs the game's kick callback too: a Leave is a player removing themself, the same departure a kick is. */
type ConnectionHandlerCallbacks<T extends BaseRoom> = ConnectionCallbacks<T> &
  Pick<LobbyCallbacks<T>, 'onPlayerKicked'>;

export function registerConnectionHandlers<T extends BaseRoom>(
  ctx: SocketContext<T>,
  callbacks?: ConnectionHandlerCallbacks<T>,
) {
  const { io, socket, rooms } = ctx;

  socket.on('room:leave', () => handleLeave(ctx, callbacks));

  socket.on('disconnect', () => {
    const playerId = ctx.getPlayerId();
    if (!playerId) return;
    const room = rooms.getRoomForPlayer(playerId);
    if (!room) return;
    const player = room.getPlayer(playerId);
    if (!player) return;

    // Player already reconnected with a different socket — ignore this stale disconnect
    if (player.socketId !== socket.id) {
      socket.leave(room.code);
      return;
    }

    player.connected = false;
    player.disconnectedAt = Date.now();
    io.to(room.code).emit('room:player-disconnected', { playerId });
    logger.info('conn', 'Player disconnected', { room: room.code, player: player.name });

    // Game-specific disconnect handling
    if (room.isGameActive() && callbacks?.onPlayerDisconnect) {
      callbacks.onPlayerDisconnect(room, playerId, io);
    }

    room.touch();
    if (room.hostId !== playerId) return;
    const newHost = callbacks?.onHostReassign
      ? handHostToChosenPlayer({ room, chosenId: callbacks.onHostReassign(room, playerId), oldHostId: playerId })
      : handHostToConnectedPlayer(room);
    if (!newHost) return;
    io.to(room.code).emit('room:host-updated', { hostId: newHost.id });
    logger.info('conn', 'Host auto-reassigned', { room: room.code, oldHost: player.name, newHost: newHost.name });
  });
}

/** Moves host to the first connected, non removed player. Returns that player, or undefined if nobody is connected. */
function handHostToConnectedPlayer(room: BaseRoom) {
  const next = room.getActivePlayers().find((p) => p.connected);
  if (next) room.handOffHost(next.id);
  return next;
}

/** Moves host to the player a game's onHostReassign picked, unless that player is gone or is the outgoing host. */
function handHostToChosenPlayer({
  room,
  chosenId,
  oldHostId,
}: {
  room: BaseRoom;
  chosenId: string | undefined;
  oldHostId: string;
}) {
  const chosen = chosenId ? room.getPlayer(chosenId) : undefined;
  if (!chosen || chosen.removed || chosen.id === oldHostId) return undefined;
  room.handOffHost(chosen.id);
  return chosen;
}

function handleLeave<T extends BaseRoom>(ctx: SocketContext<T>, callbacks?: ConnectionHandlerCallbacks<T>) {
  const { io, socket, rooms } = ctx;
  const playerId = ctx.getPlayerId();
  if (!playerId) return;
  const room = rooms.getRoomForPlayer(playerId);
  if (!room) return;
  callbacks?.onBeforePlayerLeave?.(room, playerId, socket);
  socket.leave(room.code);
  room.removePlayer(playerId);
  ctx.setPlayerId(null);
  const softRemoved = !!room.getPlayer(playerId);
  if (!softRemoved) {
    rooms.untrackPlayer(playerId);
  }

  if (room.getActivePlayers().length === 0) {
    rooms.deleteRoom(room.code);
    logger.info('room', 'Room deleted (empty)', { room: room.code });
    return;
  }

  // Mid game the leaver is only soft removed, so without this a leaving host would keep host for good
  if (room.hostId === playerId) handHostToConnectedPlayer(room);
  callbacks?.onPlayerKicked?.(room, playerId, io);
  // Same broadcast as a kick: hostId carries any host change, players shows a soft removed leaver as not connected
  io.to(room.code).emit('room:player-left', {
    playerId,
    hostId: room.hostId,
    players: room.playerDTOs(),
  });
}
