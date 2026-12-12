import { create } from 'zustand';
import { leaveRoom } from '@games/client-core';
import {
  TwoRoomsEvent,
  TwoRoomsPhase,
  type PrivateRole,
  type TwoRoomsRoomDTO,
} from '@games/two-rooms-and-a-boom-shared';
import { SESSION_KEY } from './constants';
import { socket } from './socket';

interface GameStore {
  // Connection
  connected: boolean;
  playerId: string | null;
  playerName: string;

  // Room
  roomCode: string | null;
  room: TwoRoomsRoomDTO | null;

  // Reveal
  myRole: PrivateRole | null;

  // UI
  error: string | null;
  kickReason: string | null;

  // Setters
  setConnected: (connected: boolean) => void;
  setError: (message: string | null) => void;
  reset: () => void;

  // Actions
  createRoom: (args: { playerName: string }) => void;
  joinRoom: (args: { roomCode: string; playerName: string }) => void;
  leaveRoom: () => void;
  updateSelection: (selectedItemIds: string[]) => void;
  startGame: () => void;
  returnToLobby: () => void;
}

export const useGameStore = create<GameStore>((set, get) => ({
  connected: socket.connected,
  playerId: null,
  playerName: '',
  roomCode: null,
  room: null,
  myRole: null,
  error: null,
  kickReason: null,

  setConnected: (connected) => set({ connected }),
  setError: (error) => set({ error }),

  reset: () =>
    set({
      playerId: null,
      roomCode: null,
      room: null,
      myRole: null,
      error: null,
    }),

  createRoom: ({ playerName }) => {
    set({ playerName });
    socket.emit('room:create', { playerName });
  },

  joinRoom: ({ roomCode, playerName }) => {
    set({ playerName });
    socket.emit('room:join', { roomCode: roomCode.toUpperCase(), playerName });
  },

  leaveRoom: () => leaveRoom({ socket, sessionKey: SESSION_KEY, resetStore: get().reset }),

  updateSelection: (selectedItemIds) => {
    // Optimistic local update so the host's UI is snappy; the server echoes RolesUpdated.
    set((s) => (s.room ? { room: { ...s.room, settings: { ...s.room.settings, selectedItemIds } } } : {}));
    socket.emit(TwoRoomsEvent.UpdateRoles, { selectedItemIds });
  },

  startGame: () => {
    socket.emit(TwoRoomsEvent.StartGame);
  },

  returnToLobby: () => {
    socket.emit(TwoRoomsEvent.ReturnToLobby);
  },
}));

// --- Derived hooks ---

export function usePhase(): TwoRoomsPhase | null {
  return useGameStore((s) => (s.room?.phase as TwoRoomsPhase | null) ?? null);
}

export function useIsHost(): boolean {
  return useGameStore((s) => !!s.playerId && s.room?.hostId === s.playerId);
}

export function useSelection(): string[] {
  return useGameStore((s) => s.room?.settings.selectedItemIds ?? []);
}

export function getRoomCodeFromUrl(): string | null {
  const match = window.location.pathname.match(/^\/([A-Za-z0-9]{4})$/);
  return match ? match[1].toUpperCase() : null;
}

export { TwoRoomsPhase };
