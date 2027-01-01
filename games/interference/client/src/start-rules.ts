import {
  InterferenceMode,
  MIN_PLAYERS_PER_TEAM,
  MIN_PLAYERS_SOLO,
  MIN_PLAYERS_TOGETHER,
} from '@games/interference-shared';
import type { InterferenceRoomDTO } from '@games/interference-shared';
import { teamName } from './store';

/**
 * Mirrors the server's start rules from the protocol so the host sees why Start is not ready yet.
 * The server still validates and answers with room:error, which the error toast shows.
 */
export function startBlockers(room: InterferenceRoomDTO): string[] {
  const connected = room.players.filter((p) => p.connected);
  if (room.settings.mode !== InterferenceMode.TEAMS) {
    const solo = room.settings.mode === InterferenceMode.SOLO;
    const min = solo ? MIN_PLAYERS_SOLO : MIN_PLAYERS_TOGETHER;
    if (connected.length >= min) return [];
    return [`${solo ? 'Solo' : 'Together'} needs at least ${min} connected players.`];
  }

  const blockers: string[] = [];
  const { teamCount } = room.settings;
  const unassigned = connected.filter((p) => p.team === null || p.team >= teamCount);
  if (unassigned.length > 0) {
    // The player list marks who, so this only says how many.
    blockers.push(`${unassigned.length} not on a team yet.`);
  }
  for (let team = 0; team < teamCount; team++) {
    const size = connected.filter((p) => p.team === team).length;
    if (size < MIN_PLAYERS_PER_TEAM) {
      blockers.push(`${teamName(team)} needs ${MIN_PLAYERS_PER_TEAM - size} more.`);
    }
  }
  return blockers;
}
