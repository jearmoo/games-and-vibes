import type { SocketContext } from '@games/server-core';
import type { InterferenceRoom } from '../InterferenceRoom.js';

/** Resolves the acting player and their room, or null when the socket is not in a room. */
export function actingPlayer(
  ctx: SocketContext<InterferenceRoom>,
): { playerId: string; room: InterferenceRoom } | null {
  const playerId = ctx.getPlayerId();
  if (!playerId) return null;
  const room = ctx.rooms.getRoomForPlayer(playerId);
  if (!room) return null;
  return { playerId, room };
}
