import type { SocketContext } from '@games/server-core';
import { logger } from '@games/server-core';
import {
  InterferenceEvent,
  InterferencePhase,
  type HostTransferPayload,
  type SettingsUpdatePayload,
  type TeamJoinPayload,
} from '@games/interference-shared';
import type { InterferenceRoom } from '../InterferenceRoom.js';
import { attachRoom, broadcastState } from '../broadcastState.js';
import { actingPlayer } from './handlerContext.js';

export function registerLobbyHandlers(ctx: SocketContext<InterferenceRoom>): void {
  const { io, socket, metrics } = ctx;

  socket.on(InterferenceEvent.TeamJoin, (payload: TeamJoinPayload) => {
    const acting = actingPlayer(ctx);
    if (!acting) return;
    const { room, playerId } = acting;
    const team = payload?.team;
    if (team !== null && typeof team !== 'number') return;
    if (!room.joinTeam({ playerId, team })) return;
    io.to(room.code).emit(InterferenceEvent.TeamUpdated, { players: room.playerDTOs() });
  });

  socket.on(InterferenceEvent.SettingsUpdate, (payload: SettingsUpdatePayload) => {
    const acting = actingPlayer(ctx);
    if (!acting) return;
    const { room, playerId } = acting;
    if (playerId !== room.hostId) {
      logger.warn('game', 'Non-host attempted to update settings', { room: room.code, player: playerId });
      return;
    }
    if (!payload || typeof payload !== 'object') return;
    const { applied, teamsChanged } = room.updateSettings(payload);
    if (!applied) return;
    io.to(room.code).emit(InterferenceEvent.SettingsUpdated, { settings: room.settings });
    if (teamsChanged) io.to(room.code).emit(InterferenceEvent.TeamUpdated, { players: room.playerDTOs() });
    broadcastState({ room, io });
  });

  socket.on(InterferenceEvent.GameStart, () => {
    const acting = actingPlayer(ctx);
    if (!acting) return;
    const { room, playerId } = acting;
    if (playerId !== room.hostId) {
      logger.warn('game', 'Non-host attempted to start', { room: room.code, player: playerId });
      return;
    }
    const error = room.canStart();
    if (error) {
      socket.emit('room:error', { message: error });
      return;
    }
    attachRoom({ room, io });
    const { teamsChanged } = room.startGame();
    if (teamsChanged) io.to(room.code).emit(InterferenceEvent.TeamUpdated, { players: room.playerDTOs() });
    metrics.gameStarted();
    broadcastState({ room, io });
    logger.info('game', 'Game started', { room: room.code, mode: room.settings.mode });
  });

  socket.on(InterferenceEvent.HostTransfer, (payload: HostTransferPayload) => {
    const acting = actingPlayer(ctx);
    if (!acting) return;
    const { room, playerId } = acting;
    if (typeof payload?.targetId !== 'string') return;
    if (!room.transferHost({ playerId, targetId: payload.targetId })) return;
    io.to(room.code).emit('room:host-updated', { hostId: room.hostId });
    logger.info('room', 'Host transferred', { room: room.code, from: playerId, to: room.hostId });
  });

  socket.on(InterferenceEvent.GameReset, () => {
    const acting = actingPlayer(ctx);
    if (!acting) return;
    const { room, playerId } = acting;
    if (playerId !== room.hostId) return;
    if (room.phase === InterferencePhase.LOBBY) return;
    room.resetToLobby();
    io.to(room.code).emit(InterferenceEvent.GameReset, { room: room.toDTO() });
  });
}
