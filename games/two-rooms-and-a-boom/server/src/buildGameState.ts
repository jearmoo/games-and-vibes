import { TwoRoomsPhase, type GameStartedPayload } from '@games/two-rooms-and-a-boom-shared';
import type { TwoRoomsRoom } from './TwoRoomsRoom.js';

/** State a reconnecting player needs to rebuild their screen. */
export function buildGameState(room: TwoRoomsRoom, playerId: string): GameStartedPayload | null {
  if (room.getPhase() !== TwoRoomsPhase.REVEAL) return null;
  return {
    phase: TwoRoomsPhase.REVEAL,
    role: room.getRoleFor(playerId),
    assignedCount: room.assignedCount(),
    composition: room.composition(),
  };
}
