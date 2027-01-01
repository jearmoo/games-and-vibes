import type { Server } from 'socket.io';
import { InterferenceEvent } from '@games/interference-shared';
import type { InterferenceRoom } from './InterferenceRoom.js';

/** Sends every connected player their own view. Never a room broadcast: views hold secrets. */
export function broadcastState({ room, io }: { room: InterferenceRoom; io: Server }): void {
  for (const player of room.players.values()) {
    if (player.removed || !player.socketId) continue;
    const view = room.getViewFor({ playerId: player.id });
    if (!view) continue;
    io.to(player.socketId).emit(InterferenceEvent.GameState, view);
  }
}

/** Binds the room's self triggered changes (timers, removals) to per player emits. server-core broadcasts the roster. */
export function attachRoom({ room, io }: { room: InterferenceRoom; io: Server }): void {
  room.attach({ onStateChanged: () => broadcastState({ room, io }) });
}
