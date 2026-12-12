import { useState } from 'react';
import { create } from 'zustand';
import type { CastlefallPhase } from '@games/castlefall-shared';
import type {
  ActionResult,
  CastlefallPlayerDTO,
  CastlefallRoomDTO,
  CastlefallSettings,
  FullReveal,
  PrivateRoundState,
  PublicRoundState,
} from '@games/castlefall-shared';
import { clientLogger } from '@games/client-core';
import { socket } from './socket';
import { SESSION_KEY } from './constants';

export { SESSION_KEY };

/** How long an action waits for the server's answer before the control frees up again with an error. */
const ACTION_TIMEOUT_MS = 6000;
const TIMEOUT_MESSAGE = 'No answer from the server. Check your connection and try again.';
const OFFLINE_MESSAGE = 'Reconnecting. Try again in a moment.';

export interface GameStore {
  connected: boolean;
  /** True once the server has (re)seated this socket in its room. Actions wait for it after a reconnect. */
  synced: boolean;
  playerId: string | null;
  playerName: string;

  roomCode: string | null;
  room: CastlefallRoomDTO | null;
  publicRound: PublicRoundState | null;
  privateRound: PrivateRoundState | null;
  reveal: FullReveal | null;
  readyIds: string[];

  error: string | null;
  kickReason: string | null;

  setPlayerName: (name: string) => void;
  setError: (msg: string | null) => void;

  createRoom: (args: { playerName: string }) => void;
  joinRoom: (args: { roomCode: string; playerName: string }) => void;
  leaveRoom: () => void;
}

export const initialState = {
  connected: false,
  synced: false,
  playerId: null as string | null,
  playerName: '',
  roomCode: null as string | null,
  room: null as CastlefallRoomDTO | null,
  publicRound: null as PublicRoundState | null,
  privateRound: null as PrivateRoundState | null,
  reveal: null as FullReveal | null,
  readyIds: [] as string[],
  error: null as string | null,
  kickReason: null as string | null,
};

export const useGameStore = create<GameStore>((set, get) => ({
  ...initialState,
  setPlayerName: (name) => set({ playerName: name }),
  setError: (msg) => set({ error: msg }),

  createRoom: ({ playerName }) => {
    set({ error: null });
    socket.emit('room:create', { playerName });
  },
  joinRoom: ({ roomCode, playerName }) => {
    set({ error: null });
    socket.emit('room:join', { roomCode, playerName });
  },
  leaveRoom: () => {
    socket.emit('room:leave');
    localStorage.removeItem(SESSION_KEY);
    set({ ...initialState, connected: get().connected, playerName: get().playerName });
    window.history.replaceState(null, '', '/');
  },
}));

/**
 * Sends one game action and waits for the server's ack. A timeout or a refusal shows its message in the error toast.
 * Never throws, so a caller's pending state always clears.
 */
export function sendAction({ event, payload }: { event: string; payload: object }): Promise<ActionResult> {
  const { connected, synced } = useGameStore.getState();
  if (!connected || !synced) {
    useGameStore.setState({ error: OFFLINE_MESSAGE });
    return Promise.resolve({ ok: false, message: OFFLINE_MESSAGE });
  }
  return new Promise((resolve) => {
    socket.timeout(ACTION_TIMEOUT_MS).emit(event, payload, (err: Error | null, result: ActionResult) => {
      const outcome: ActionResult = err ? { ok: false, message: TIMEOUT_MESSAGE } : result;
      if (!outcome.ok) {
        clientLogger.warn('game', 'Action refused', { event, message: outcome.message });
        useGameStore.setState({ error: outcome.message });
      }
      resolve(outcome);
    });
  });
}

/**
 * One pending action at a time per component: `pending` names the running action (for its spinner text) and every
 * control disables while it runs. It always clears on the ack, a refusal or the timeout.
 */
export function useAction(): {
  pending: string | null;
  run: (args: { key: string; event: string; payload?: object }) => Promise<boolean>;
} {
  const [pending, setPending] = useState<string | null>(null);
  const run = async ({ key, event, payload = {} }: { key: string; event: string; payload?: object }) => {
    if (pending) return false;
    setPending(key);
    const result = await sendAction({ event, payload });
    setPending(null);
    return result.ok;
  };
  return { pending, run };
}

/** False while the socket is down or not yet re-seated: game controls show "Reconnecting..." instead. */
export function useOnline(): boolean {
  return useGameStore((s) => s.connected && s.synced);
}

export function usePhase(): CastlefallPhase | null {
  return useGameStore((s) => s.room?.phase ?? null);
}

export function useMyPlayer(): CastlefallPlayerDTO | undefined {
  const playerId = useGameStore((s) => s.playerId);
  const room = useGameStore((s) => s.room);
  if (!playerId || !room) return undefined;
  return room.players.find((p) => p.id === playerId);
}

export function useIsHost(): boolean {
  const playerId = useGameStore((s) => s.playerId);
  const hostId = useGameStore((s) => s.room?.hostId ?? null);
  return playerId !== null && playerId === hostId;
}

export function useSettings(): CastlefallSettings | null {
  return useGameStore((s) => s.room?.settings ?? null);
}

export function getRoomCodeFromUrl(): string | null {
  const path = window.location.pathname.replace(/^\//, '').toUpperCase();
  if (/^[A-Z0-9]{4}$/.test(path)) return path;
  return null;
}
