import type { SocketContext } from '@games/server-core';
import { dealStatus, TwoRoomsEvent, TwoRoomsPhase, type UpdateRolesPayload } from '@games/two-rooms-and-a-boom-shared';
import { TwoRoomsRoom } from '../TwoRoomsRoom.js';

/** Keep only string ids. The room's resolveSelection drops unknown and locked ids, dedupes and resolves requirements. */
function stringIds(raw: unknown): string[] {
  return Array.isArray(raw) ? raw.filter((value): value is string => typeof value === 'string') : [];
}

export function registerGameHandlers(ctx: SocketContext<TwoRoomsRoom>): void {
  const { io, socket, rooms, metrics } = ctx;

  socket.on(TwoRoomsEvent.UpdateRoles, (payload: UpdateRolesPayload) => {
    const playerId = ctx.getPlayerId();
    if (!playerId) return;
    const room = rooms.getRoomForPlayer(playerId);
    if (!room) return;
    if (room.hostId !== playerId) return;
    if (room.getPhase() !== TwoRoomsPhase.LOBBY) return;

    room.setSelection(stringIds(payload?.selectedItemIds));
    io.to(room.code).emit(TwoRoomsEvent.RolesUpdated, { selectedItemIds: room.settings.selectedItemIds });
  });

  socket.on(TwoRoomsEvent.StartGame, () => {
    const playerId = ctx.getPlayerId();
    if (!playerId) return;
    const room = rooms.getRoomForPlayer(playerId);
    if (!room) return;
    if (room.hostId !== playerId) return;
    if (room.getPhase() !== TwoRoomsPhase.LOBBY) return;

    const players = room.dealablePlayers();
    const status = dealStatus({ deck: room.currentDeck(), playerCount: players.length });
    if (!status.canDeal) {
      socket.emit('room:error', { message: `Cannot deal yet: ${status.reason}.` });
      return;
    }

    room.startGame();
    metrics.gameStarted();

    const assignedCount = room.assignedCount();
    const composition = room.composition();
    // Each card goes only to its own socket. Offline players get theirs from buildGameState when they reconnect.
    for (const player of players) {
      const target = player.connected ? io.sockets.sockets.get(player.socketId) : undefined;
      if (!target) continue;
      target.emit(TwoRoomsEvent.GameStarted, {
        phase: TwoRoomsPhase.REVEAL,
        role: room.getRoleFor(player.id),
        assignedCount,
        composition,
      });
    }
  });

  socket.on(TwoRoomsEvent.ReturnToLobby, () => {
    const playerId = ctx.getPlayerId();
    if (!playerId) return;
    const room = rooms.getRoomForPlayer(playerId);
    if (!room) return;
    if (room.hostId !== playerId) return;
    if (room.getPhase() !== TwoRoomsPhase.REVEAL) return;

    room.resetToLobby();
    io.to(room.code).emit(TwoRoomsEvent.BackToLobby);
  });
}
