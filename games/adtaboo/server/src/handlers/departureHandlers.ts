import type { SocketContext } from '@games/server-core';
import { GamePhase } from '@games/adtaboo-shared';
import type { AdtabooRoom } from '../AdtabooRoom.js';
import { broadcastTabooMasters } from './setupHandlers.js';

/**
 * Runs after a kick or a room:leave removes the player; onPlayerRemoved has already handed their TM role on (mid game)
 * or cleared it (lobby), so the TMs are announced in every phase.
 */
export function handlePlayerKicked({
  room,
  kickedId,
  io,
}: {
  room: AdtabooRoom;
  kickedId: string;
  io: SocketContext<AdtabooRoom>['io'];
}) {
  broadcastTabooMasters({ room, emitter: io });
  if (!room.game) return;

  // Clear clue-giver if kicked during setup
  if (room.game.phase !== GamePhase.PARALLEL_SETUP) return;
  for (const team of ['A', 'B'] as const) {
    const challenge = room.game.challenges[team];
    if (challenge.clueGiverId === kickedId) {
      challenge.clueGiverId = null;
      io.to(room.code).emit('setup:status', room.getSetupStatus());
      io.to(room.code).emit('setup:clue-giver-set', { team, clueGiverId: null });
    }
  }
}
