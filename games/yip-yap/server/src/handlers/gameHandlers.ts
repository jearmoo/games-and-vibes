import type { Server } from 'socket.io';
import type { MetricsCollector, SocketContext } from '@games/server-core';
import { logger } from '@games/server-core';
import {
  YipYapEvent,
  YipYapPhase,
  type ActionResult,
  type ClapperGuessWordPayload,
  type PickWordPayload,
  type SetReadyPayload,
  type ToggleTeammatePayload,
  type UpdateSettingsPayload,
} from '@games/yip-yap-shared';
import type { YipYapRoom } from '../YipYapRoom.js';

const NOT_IN_ROOM: ActionResult = { ok: false, message: 'You are not in a room. Rejoin with the room code.' };

function emitRoundStarted({ room, io }: { room: YipYapRoom; io: Server }) {
  const publicState = room.getPublicRoundState();
  if (!publicState) return;
  const players = room.playerDTOs();
  for (const player of room.players.values()) {
    if (!player.team || !player.socketId) continue;
    const privateState = room.getPrivateRoundStateFor({ playerId: player.id });
    if (!privateState) continue;
    io.to(player.socketId).emit(YipYapEvent.RoundStarted, {
      public: publicState,
      private: privateState,
      players,
      roundsPlayed: room.roundsPlayed,
    });
  }
}

/**
 * Broadcasts the round after any change: the new public state mid round, or the reveal once it ended. Arms the guess
 * timer when a guess has just opened.
 */
export function broadcastRound({
  room,
  io,
  metrics,
}: {
  room: YipYapRoom;
  io: Server;
  metrics: MetricsCollector;
}): void {
  if (room.phase === YipYapPhase.GAME_OVER) {
    metrics.gameCompleted();
    io.to(room.code).emit(YipYapEvent.RoundEnded, { reveal: room.getFullReveal(), players: room.playerDTOs() });
    return;
  }
  const publicState = room.getPublicRoundState();
  if (!publicState) return;
  if (room.guessing && !room.hasGuessTimer()) armGuessTimer({ room, io, metrics });
  io.to(room.code).emit(YipYapEvent.RoundUpdated, { public: publicState, players: room.playerDTOs() });
}

/** Arms (or re arms after a restart) the guess timer; on expiry the guess fails and the reveal goes out. */
export function armGuessTimer({ room, io, metrics }: { room: YipYapRoom; io: Server; metrics: MetricsCollector }) {
  room.armGuessTimer(() => {
    logger.info('game', 'Guess timer ran out', { room: room.code });
    broadcastRound({ room, io, metrics });
  });
}

function startRoundAndBroadcast({ room, io, metrics }: { room: YipYapRoom; io: Server; metrics: MetricsCollector }) {
  room.startRound();
  metrics.gameStarted();
  emitRoundStarted({ room, io });
  logger.info('game', 'Round started', {
    room: room.code,
    players: room.getActivePlayers().length,
    claimSize: room.roundClaimSize,
  });
}

/**
 * Roster changed (join, leave, kick, disconnect): reset an explicit claim size once a join or leave changes the head count,
 * apply the change to an open round, and deal the next round if the ready majority is now reached.
 */
export function handleRosterChange({
  room,
  io,
  metrics,
}: {
  room: YipYapRoom;
  io: Server;
  metrics: MetricsCollector;
}): void {
  if (room.syncClaimSize()) io.to(room.code).emit(YipYapEvent.SettingsUpdated, { settings: room.settings });
  if (room.phase === YipYapPhase.ROUND) {
    room.reconcileRoster();
    broadcastRound({ room, io, metrics });
    return;
  }
  if (room.readyToDeal()) startRoundAndBroadcast({ room, io, metrics });
}

export function registerGameHandlers(ctx: SocketContext<YipYapRoom>) {
  const { io, socket, rooms, metrics } = ctx;

  /**
   * Every game action answers its ack with ok or a message; nothing is rejected silently. The ack is optional
   * because bots emit without one.
   */
  function onAction<T>({
    event,
    run,
  }: {
    event: string;
    run: (args: { room: YipYapRoom; playerId: string; payload: T }) => ActionResult;
  }) {
    socket.on(event, (payload: T, ack?: unknown) => {
      const reply = (result: ActionResult) => {
        if (!result.ok)
          logger.warn('game', `${event} rejected`, { player: ctx.getPlayerId(), message: result.message });
        if (typeof ack === 'function') ack(result);
      };
      const playerId = ctx.getPlayerId();
      const room = playerId ? rooms.getRoomForPlayer(playerId) : undefined;
      if (!playerId || !room) {
        reply(NOT_IN_ROOM);
        return;
      }
      reply(run({ room, playerId, payload: (payload ?? {}) as T }));
    });
  }

  /** Round actions: on success the round goes out to everyone. */
  function onRoundAction<T>({
    event,
    act,
  }: {
    event: string;
    act: (args: { room: YipYapRoom; playerId: string; payload: T }) => ActionResult;
  }) {
    onAction<T>({
      event,
      run: (args) => {
        const result = act(args);
        if (result.ok) broadcastRound({ room: args.room, io, metrics });
        return result;
      },
    });
  }

  onAction({
    event: YipYapEvent.StartRound,
    run: ({ room }) => {
      if (room.phase !== YipYapPhase.LOBBY) return { ok: false, message: 'A round is already under way.' };
      const canStart = room.canStartRound();
      if (!canStart.ok) return canStart;
      startRoundAndBroadcast({ room, io, metrics });
      return canStart;
    },
  });

  onAction({
    event: YipYapEvent.RedealRound,
    run: ({ room, playerId }) => {
      const result = room.voidRoundForRedeal({ playerId });
      if (result.ok) startRoundAndBroadcast({ room, io, metrics });
      return result;
    },
  });

  onRoundAction({ event: YipYapEvent.Clap, act: ({ room, playerId }) => room.clapFor({ playerId }) });

  onRoundAction<ToggleTeammatePayload>({
    event: YipYapEvent.ToggleTeammate,
    act: ({ room, playerId, payload }) => room.toggleTeammate({ playerId, targetId: payload.playerId }),
  });

  onRoundAction({ event: YipYapEvent.LockClap, act: ({ room, playerId }) => room.lockClap({ playerId }) });

  onRoundAction<ClapperGuessWordPayload>({
    event: YipYapEvent.ClapperGuessWord,
    act: ({ room, playerId, payload }) => room.clapperGuessWord({ playerId, word: payload.word }),
  });

  onRoundAction<PickWordPayload>({
    event: YipYapEvent.PickWord,
    act: ({ room, playerId, payload }) => room.pickWord({ playerId, word: payload.word }),
  });

  onRoundAction({ event: YipYapEvent.LockGuess, act: ({ room, playerId }) => room.lockGuess({ playerId }) });

  onAction<SetReadyPayload>({
    event: YipYapEvent.SetReady,
    run: ({ room, playerId, payload }) => {
      const result = room.setReady({ playerId, ready: payload.ready });
      if (!result.ok) return result;
      if (room.readyToDeal()) {
        startRoundAndBroadcast({ room, io, metrics });
        return result;
      }
      io.to(room.code).emit(YipYapEvent.ReadyUpdated, { readyIds: [...room.readyIds] });
      return result;
    },
  });

  onAction({
    event: YipYapEvent.BackToLobby,
    run: ({ room, playerId }) => {
      const result = room.backToLobby({ playerId });
      if (!result.ok) return result;
      io.to(room.code).emit(YipYapEvent.NewRound);
      logger.info('game', 'Back to lobby', { room: room.code });
      return result;
    },
  });

  onAction<UpdateSettingsPayload>({
    event: YipYapEvent.UpdateSettings,
    run: ({ room, playerId, payload }) => {
      const result = room.updateSettings({
        playerId,
        timerSeconds: payload.timerSeconds,
        claimSize: payload.claimSize,
      });
      if (result.ok) io.to(room.code).emit(YipYapEvent.SettingsUpdated, { settings: room.settings });
      return result;
    },
  });

  /**
   * Roster changes. Lobby handlers run before these (join, kick), connection handlers after (leave, disconnect), so the
   * room is looked up now and the change applied on the next tick, once server-core has updated the roster.
   */
  for (const event of ['room:join', 'room:leave', 'player:kick', 'disconnect']) {
    socket.on(event, () => {
      const playerId = ctx.getPlayerId();
      const room = playerId ? rooms.getRoomForPlayer(playerId) : undefined;
      if (!room) return;
      setImmediate(() => {
        if (rooms.getRoom(room.code) !== room) return;
        handleRosterChange({ room, io, metrics });
      });
    });
  }
}
