import type { BasePlayerDTO, RoomDTO } from '@games/server-core';

/** Events whose payload carries a full room snapshot plus the receiver's playerId. */
export const ROOM_ENTRY_EVENTS = ['room:created', 'room:joined', 'room:rejoined', 'room:mid-game-joined'] as const;

export interface RoomEntryPayload<R extends RoomDTO = RoomDTO> {
  roomCode: string;
  playerId: string;
  room: R;
  game?: unknown;
}

export function isRoomEntryEvent(event: string): boolean {
  return (ROOM_ENTRY_EVENTS as readonly string[]).includes(event);
}

/**
 * Applies the generic server-core lobby events (plus the shared `settings:updated` convention) to a room snapshot.
 * Returns the same reference for events it does not handle, so strategies can chain their own reducer after it.
 */
export function applyLobbyEvent<R extends RoomDTO>({
  room,
  event,
  payload,
}: {
  room: R | null;
  event: string;
  payload: unknown;
}): R | null {
  if (isRoomEntryEvent(event)) return (payload as RoomEntryPayload<R>).room;
  if (!room) return room;
  switch (event) {
    case 'room:player-joined': {
      const { player } = payload as { player: R['players'][number] };
      const others = room.players.filter((p) => p.id !== player.id);
      return { ...room, players: [...others, player] };
    }
    case 'room:player-left': {
      const { hostId, players } = payload as { hostId: string; players: BasePlayerDTO[] };
      return { ...room, hostId, players: players as R['players'] };
    }
    case 'room:player-reconnected': {
      const { players } = payload as { players: BasePlayerDTO[] };
      return { ...room, players: players as R['players'] };
    }
    case 'room:player-disconnected': {
      const { playerId } = payload as { playerId: string };
      return { ...room, players: room.players.map((p) => (p.id === playerId ? { ...p, connected: false } : p)) };
    }
    case 'room:host-updated': {
      const { hostId } = payload as { hostId: string };
      return { ...room, hostId };
    }
    case 'settings:updated': {
      const { settings } = payload as { settings: R['settings'] };
      return { ...room, settings };
    }
    default:
      return room;
  }
}
