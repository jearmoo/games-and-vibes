import { useRef } from 'react';
import { create } from 'zustand';
import { leaveRoom } from '@games/client-core';
import { InterferenceEvent, InterferencePhase, TEAM_COLORS } from '@games/interference-shared';
import type {
  InterferenceGameView,
  InterferencePlayerDTO,
  InterferenceRoomDTO,
  InterferenceSettings,
} from '@games/interference-shared';
import { socket } from './socket';
import { SESSION_KEY } from './constants';

export interface RoomNotice {
  id: number;
  text: string;
}

export interface GameStore {
  connected: boolean;
  playerId: string | null;
  playerName: string;
  roomCode: string | null;
  /** Lobby level state: roster, host, settings, categories. Never contains the word or clues. */
  room: InterferenceRoomDTO | null;
  /** Latest per player snapshot from the server. null in LOBBY. */
  game: InterferenceGameView | null;
  error: string | null;
  kickReason: string | null;
  /** Brief non blocking room notice (someone left). id changes per notice so the same text shows again. */
  notice: RoomNotice | null;

  setError: (msg: string | null) => void;
  /** Leave the kicked screen. The socket was closed on sign out, so reconnect to reach a working home screen. */
  dismissKick: () => void;

  createRoom: (args: { playerName: string }) => void;
  joinRoom: (args: { roomCode: string; playerName: string }) => void;
  leaveRoom: () => void;
  kickPlayer: (args: { targetId: string }) => void;
  transferHost: (args: { targetId: string }) => void;
  joinTeam: (args: { team: number | null }) => void;
  updateSettings: (patch: Partial<InterferenceSettings>) => void;
  startGame: () => void;
  resetGame: () => void;
  submitClue: (args: { text: string }) => void;
  skipClue: () => void;
  retractClue: () => void;
  toggleClue: (args: { authorId: string }) => void;
  /** Votes to lock in, or takes the vote back with ready false. */
  lockIn: (args: { ready: boolean }) => void;
  submitGuess: (args: { text: string }) => void;
  /** Votes for the next round, or takes the vote back with ready false. */
  nextRound: (args: { ready: boolean }) => void;
  regrade: (args: { correct: boolean }) => void;
}

export const initialState = {
  connected: false,
  playerId: null as string | null,
  playerName: '',
  roomCode: null as string | null,
  room: null as InterferenceRoomDTO | null,
  game: null as InterferenceGameView | null,
  error: null as string | null,
  kickReason: null as string | null,
  notice: null as RoomNotice | null,
};

export const useGameStore = create<GameStore>((set, get) => ({
  ...initialState,
  setError: (msg) => set({ error: msg }),
  dismissKick: () => {
    set({ kickReason: null });
    socket.connect();
  },

  createRoom: ({ playerName }) => {
    set({ playerName });
    socket.emit('room:create', { playerName });
  },
  joinRoom: ({ roomCode, playerName }) => {
    set({ playerName });
    socket.emit('room:join', { roomCode, playerName });
  },
  leaveRoom: () =>
    leaveRoom({
      socket,
      sessionKey: SESSION_KEY,
      resetStore: () => set({ ...initialState, connected: get().connected, playerName: get().playerName }),
    }),
  kickPlayer: ({ targetId }) => socket.emit('player:kick', { targetId }),
  transferHost: ({ targetId }) => socket.emit(InterferenceEvent.HostTransfer, { targetId }),
  joinTeam: ({ team }) => socket.emit(InterferenceEvent.TeamJoin, { team }),
  updateSettings: (patch) => socket.emit(InterferenceEvent.SettingsUpdate, patch),
  startGame: () => socket.emit(InterferenceEvent.GameStart),
  resetGame: () => socket.emit(InterferenceEvent.GameReset),
  submitClue: ({ text }) => socket.emit(InterferenceEvent.ClueSubmit, { text }),
  skipClue: () => socket.emit(InterferenceEvent.ClueSkip),
  retractClue: () => socket.emit(InterferenceEvent.ClueRetract),
  toggleClue: ({ authorId }) => socket.emit(InterferenceEvent.ReviewToggle, { authorId }),
  lockIn: ({ ready }) => socket.emit(InterferenceEvent.ReviewLock, { ready }),
  submitGuess: ({ text }) => socket.emit(InterferenceEvent.GuessSubmit, { text }),
  nextRound: ({ ready }) => socket.emit(InterferenceEvent.RoundNext, { ready }),
  regrade: ({ correct }) => socket.emit(InterferenceEvent.ResultRegrade, { correct }),
}));

/**
 * null means not in a room. In a room with no game snapshot we are in the lobby.
 * The snapshot is the source of truth for every in game phase.
 */
export function usePhase(): InterferencePhase | null {
  return useGameStore((s) => {
    if (!s.room) return null;
    return s.game?.phase ?? InterferencePhase.LOBBY;
  });
}

/**
 * The current room, for screens shown only inside one. Leaving clears the room while its screen is still fading out, so
 * this keeps returning the last room until the screen unmounts.
 */
export function useRoom(): InterferenceRoomDTO {
  const room = useGameStore((s) => s.room);
  const lastRoom = useRef(room);
  if (room) lastRoom.current = room;
  return lastRoom.current!;
}

export function useIsHost(): boolean {
  return useGameStore((s) => s.playerId !== null && s.playerId === s.room?.hostId);
}

export function useMyPlayer(): InterferencePlayerDTO | undefined {
  const playerId = useGameStore((s) => s.playerId);
  const players = useGameStore((s) => s.room?.players);
  return players?.find((p) => p.id === playerId);
}

export function teamName(team: number): string {
  return `${TEAM_COLORS[team].name} team`;
}

export function teamHex(team: number): string {
  return TEAM_COLORS[team].hex;
}
