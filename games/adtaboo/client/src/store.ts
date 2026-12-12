import { create } from 'zustand';
import type {
  WordCard,
  AdtabooBuzzes,
  TurnScoreData,
  TeamRoundData,
  RoundArchiveEntry,
  TeamId,
  AdtabooPlayerDTO as Player,
} from '@games/adtaboo-shared';
import { GamePhase } from '@games/adtaboo-shared';
export { SESSION_KEY } from './constants';
export { GamePhase };
export type { WordCard, AdtabooBuzzes, TurnScoreData, TeamRoundData, RoundArchiveEntry, TeamId, Player };

export interface SetupStatus {
  A: { ready: boolean; tabooCount: number; hasClueGiver: boolean };
  B: { ready: boolean; tabooCount: number; hasClueGiver: boolean };
}

export interface GameStore {
  connected: boolean;
  playerId: string | null;
  playerName: string;

  roomCode: string | null;
  players: Player[];
  hostId: string | null;
  settings: { rounds: number | null; timerSeconds: number; wordsPerTurn: number; maxTabooWords: number };
  tabooMasters: { A: string | null; B: string | null };
  teamNames: { A: string; B: string };

  phase: GamePhase | 'TEAM_SELECT' | null;
  round: number;
  scores: { A: number; B: number };

  challengeCards: WordCard[];
  tabooSuggestions: string[];
  ownClueGiverId: string | null;
  setupStatus: SetupStatus;

  cluingTeam: TeamId | null;
  activeCluingClueGiverId: string | null;
  cards: WordCard[];
  tabooWords: string[];
  tabooBuzzes: AdtabooBuzzes;
  timerEnd: number | null;

  turnResults: { A: TurnScoreData | null; B: TurnScoreData | null };
  roundHistory: RoundArchiveEntry[];

  error: string | null;
  kickReason: string | null;

  setPlayerName: (name: string) => void;
  setError: (msg: string | null) => void;
  reset: () => void;
}

export const initialState = {
  connected: false,
  playerId: null,
  playerName: '',
  roomCode: null,
  players: [],
  hostId: null,
  settings: { rounds: null, timerSeconds: 60, wordsPerTurn: 5, maxTabooWords: 20 },
  tabooMasters: { A: null, B: null },
  teamNames: { A: 'Team A', B: 'Team B' },
  phase: null,
  round: 1,
  scores: { A: 0, B: 0 },
  challengeCards: [],
  tabooSuggestions: [],
  ownClueGiverId: null,
  setupStatus: {
    A: { ready: false, tabooCount: 0, hasClueGiver: false },
    B: { ready: false, tabooCount: 0, hasClueGiver: false },
  },
  cluingTeam: null,
  activeCluingClueGiverId: null,
  cards: [],
  tabooWords: [],
  tabooBuzzes: {},
  timerEnd: null,
  turnResults: { A: null, B: null },
  roundHistory: [],
  error: null,
  kickReason: null,
};

let errorTimer: ReturnType<typeof setTimeout> | null = null;

export const useGameStore = create<GameStore>((set) => ({
  ...initialState,
  setPlayerName: (name) => set({ playerName: name }),
  setError: (msg) => {
    if (errorTimer) clearTimeout(errorTimer);
    errorTimer = null;
    set({ error: msg });
    if (msg) {
      errorTimer = setTimeout(() => {
        errorTimer = null;
        set({ error: null });
      }, 4000);
    }
  },
  reset: () => set(initialState),
}));

// Expose store on window for e2e tests, which run against the vite dev server. Production builds leave it out.
if (import.meta.env.DEV) (window as any).__store = useGameStore;

export function useMyPlayer(): Player | undefined {
  const playerId = useGameStore((s) => s.playerId);
  const players = useGameStore((s) => s.players);
  return players.find((p) => p.id === playerId);
}

export function useMyRole(): 'clue-giver' | 'taboo-master' | 'taboo-watcher' | 'guesser' | null {
  const playerId = useGameStore((s) => s.playerId);
  const players = useGameStore((s) => s.players);
  const phase = useGameStore((s) => s.phase);
  const cluingTeam = useGameStore((s) => s.cluingTeam);
  const tabooMasters = useGameStore((s) => s.tabooMasters);
  const activeCGId = useGameStore((s) => s.activeCluingClueGiverId);

  const me = players.find((p) => p.id === playerId);
  if (!me?.team) return null;

  if (phase === 'PARALLEL_SETUP') {
    return me.id === tabooMasters[me.team] ? 'taboo-master' : 'taboo-watcher';
  }

  if (!cluingTeam) return null;

  if (me.team === cluingTeam) {
    return me.id === activeCGId ? 'clue-giver' : 'guesser';
  } else {
    return me.id === tabooMasters[me.team] ? 'taboo-master' : 'taboo-watcher';
  }
}

export function useLiveScore() {
  const cards = useGameStore((s) => s.cards);
  const tabooBuzzes = useGameStore((s) => s.tabooBuzzes);

  const buzzedWords = Object.entries(tabooBuzzes).filter(([_, c]) => c > 0);
  const totalBuzzes = buzzedWords.reduce((sum, [_, c]) => sum + c, 0);
  const correctCount = cards.filter((c) => c.result === 'correct').length;
  const remaining = cards.filter((c) => c.result === null).length;
  const liveScore = correctCount * 3 - totalBuzzes;

  return { correctCount, totalBuzzes, buzzedWords, liveScore, remaining };
}

/** A cluer who left is missing from players (the server lists only seated players), which counts as gone. */
export function useClueGiverInfo(): { disconnected: boolean; name: string | undefined } {
  const cgId = useGameStore((s) => s.activeCluingClueGiverId);
  const players = useGameStore((s) => s.players);
  const cg = players.find((p) => p.id === cgId);
  return { disconnected: cgId !== null && !cg?.connected, name: cg?.name };
}

export function useIsHost(): boolean {
  return useGameStore((s) => s.playerId) === useGameStore((s) => s.hostId);
}

export function useTeamPlayers(team: TeamId): Player[] {
  return useGameStore((s) => s.players).filter((p) => p.team === team);
}

export function useTeamName(team: TeamId): string {
  return useGameStore((s) => s.teamNames[team]);
}

export function getRoomCodeFromUrl(): string | null {
  const path = window.location.pathname.replace(/^\//, '').toUpperCase();
  if (/^[A-Z0-9]{4}$/.test(path)) return path;
  return null;
}
