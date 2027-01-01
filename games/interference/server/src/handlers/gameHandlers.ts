import type { SocketContext } from '@games/server-core';
import {
  InterferenceEvent,
  InterferencePhase,
  type ClueSubmitPayload,
  type GuessSubmitPayload,
  type ResultRegradePayload,
  type ReviewTogglePayload,
  type StepVotePayload,
} from '@games/interference-shared';
import type { InterferenceRoom } from '../InterferenceRoom.js';
import { broadcastState } from '../broadcastState.js';
import { actingPlayer } from './handlerContext.js';
import { registerLobbyHandlers } from './lobbyHandlers.js';

export function registerRoundHandlers(ctx: SocketContext<InterferenceRoom>): void {
  const { io, socket, metrics } = ctx;

  socket.on(InterferenceEvent.ClueSubmit, (payload: ClueSubmitPayload) => {
    const acting = actingPlayer(ctx);
    if (!acting) return;
    const { room, playerId } = acting;
    if (room.phase !== InterferencePhase.CLUING) return;
    const error = room.submitClue({ playerId, text: payload?.text });
    if (error) {
      socket.emit('room:error', { message: error });
      return;
    }
    broadcastState({ room, io });
  });

  socket.on(InterferenceEvent.ClueSkip, () => {
    const acting = actingPlayer(ctx);
    if (!acting) return;
    const { room, playerId } = acting;
    if (!room.skipClue({ playerId })) return;
    broadcastState({ room, io });
  });

  socket.on(InterferenceEvent.ClueRetract, () => {
    const acting = actingPlayer(ctx);
    if (!acting) return;
    const { room, playerId } = acting;
    if (!room.retractClue({ playerId })) return;
    broadcastState({ room, io });
  });

  socket.on(InterferenceEvent.ReviewToggle, (payload: ReviewTogglePayload) => {
    const acting = actingPlayer(ctx);
    if (!acting) return;
    const { room, playerId } = acting;
    if (typeof payload?.authorId !== 'string') return;
    if (!room.toggleClue({ playerId, authorId: payload.authorId })) return;
    broadcastState({ room, io });
  });

  socket.on(InterferenceEvent.ReviewLock, (payload?: StepVotePayload) => {
    const acting = actingPlayer(ctx);
    if (!acting) return;
    const { room, playerId } = acting;
    if (!room.lockIn({ playerId, ready: payload?.ready !== false })) return;
    broadcastState({ room, io });
  });

  socket.on(InterferenceEvent.GuessSubmit, (payload: GuessSubmitPayload) => {
    const acting = actingPlayer(ctx);
    if (!acting) return;
    const { room, playerId } = acting;
    if (!room.submitGuess({ playerId, text: payload?.text })) return;
    broadcastState({ room, io });
  });

  socket.on(InterferenceEvent.ResultRegrade, (payload: ResultRegradePayload) => {
    const acting = actingPlayer(ctx);
    if (!acting) return;
    const { room, playerId } = acting;
    if (typeof payload?.correct !== 'boolean') return;
    if (!room.regrade({ playerId, correct: payload.correct })) return;
    broadcastState({ room, io });
  });

  socket.on(InterferenceEvent.RoundNext, (payload?: StepVotePayload) => {
    const acting = actingPlayer(ctx);
    if (!acting) return;
    const { room, playerId } = acting;
    if (!room.voteNextRound({ playerId, ready: payload?.ready !== false })) return;
    if (room.phase === InterferencePhase.GAME_OVER) metrics.gameCompleted();
    broadcastState({ room, io });
  });
}

export function registerGameHandlers(ctx: SocketContext<InterferenceRoom>): void {
  registerLobbyHandlers(ctx);
  registerRoundHandlers(ctx);
}
