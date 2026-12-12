import { create } from 'zustand';
import { WordBuffer, fetchCasualWords } from './wordService';

export type GameMode = 'casual' | 'competitive';
export type CompPhase = 'setup' | 'playing' | 'round-result' | 'game-over';

export interface Team {
  name: string;
  score: number;
}

export interface RoundEntry {
  teamIndex: number;
  teamName: string;
  correct: number;
  passes: number;
  score: number;
}

export function calcRoundScore(correct: number, passes: number): number {
  return correct - Math.floor(passes / 2);
}

export const WORDS_FAILED_MESSAGE = 'Could not load words. Check your connection and try again.';
export const ROUND_ENDED_EARLY_MESSAGE = 'Could not load the next word, so the round ended early.';

const wordBuffer = new WordBuffer();
const casualUsedWords = new Set<string>();
/** Bumped on every round start so a word fetch from an earlier round never lands in a later one */
let roundToken = 0;

export interface CharadesStore {
  // Mode
  mode: GameMode | null;

  // Casual
  casualDifficulty: number;
  casualWordCount: number;
  casualWords: string[];
  casualLoading: boolean;

  // Competitive
  teams: [Team, Team];
  timerDuration: number;
  phase: CompPhase | null;
  currentTeamIndex: number;
  currentWord: string | null;
  timerEnd: number | null;
  /** Set while the round is paused: the time left when Pause was tapped. timerEnd is null meanwhile. */
  pausedRemainingMs: number | null;
  roundCorrect: number;
  roundPasses: number;
  roundHistory: RoundEntry[];
  swipeFeedback: 'correct' | 'pass' | null;
  /** Short message for a failed word load, shown next to the control that loads words */
  error: string | null;

  // Actions
  setMode: (mode: GameMode) => void;
  setCasualDifficulty: (d: number) => void;
  setCasualWordCount: (n: number) => void;
  generateCasualWords: () => Promise<void>;
  setTeamName: (index: number, name: string) => void;
  setTimerDuration: (seconds: number) => void;
  /** Resolves false when no word could be fetched, so the caller can let the user retry */
  startRound: (teamIndex: number) => Promise<boolean>;
  markCorrect: () => Promise<void>;
  markPass: () => Promise<void>;
  pauseRound: () => void;
  resumeRound: () => void;
  endRound: () => void;
  endGame: () => void;
  resetToSetup: () => void;
  resetAll: () => void;
  clearSwipeFeedback: () => void;
}

export const useCharadesStore = create<CharadesStore>((set, get) => ({
  mode: null,

  casualDifficulty: 2,
  casualWordCount: 3,
  casualWords: [],
  casualLoading: false,

  teams: [
    { name: 'Team 1', score: 0 },
    { name: 'Team 2', score: 0 },
  ],
  timerDuration: 60,
  phase: null,
  currentTeamIndex: 0,
  currentWord: null,
  timerEnd: null,
  pausedRemainingMs: null,
  roundCorrect: 0,
  roundPasses: 0,
  roundHistory: [],
  swipeFeedback: null,
  error: null,

  setMode: (mode) => {
    if (mode === 'competitive') {
      set({ mode, phase: 'setup', error: null });
      wordBuffer.reset();
      wordBuffer.prefetch();
    } else {
      casualUsedWords.clear();
      set({ mode, phase: null, error: null });
    }
  },

  setCasualDifficulty: (d) => set({ casualDifficulty: d }),
  setCasualWordCount: (n) => set({ casualWordCount: n }),

  generateCasualWords: async () => {
    set({ casualLoading: true, error: null });
    try {
      const { casualWordCount, casualDifficulty } = get();
      const words = await fetchCasualWords(casualWordCount, casualDifficulty, casualUsedWords);
      set({ casualWords: words, casualLoading: false });
    } catch {
      set({ casualLoading: false, error: WORDS_FAILED_MESSAGE });
    }
  },

  setTeamName: (index, name) => {
    const teams = [...get().teams] as [Team, Team];
    teams[index] = { ...teams[index], name };
    set({ teams });
  },

  setTimerDuration: (seconds) => set({ timerDuration: seconds }),

  startRound: async (teamIndex) => {
    set({ error: null });
    const word = await wordBuffer.consume();
    if (!word) {
      set({ error: WORDS_FAILED_MESSAGE });
      return false;
    }
    roundToken++;
    set({
      phase: 'playing',
      currentTeamIndex: teamIndex,
      currentWord: word,
      timerEnd: Date.now() + get().timerDuration * 1000,
      pausedRemainingMs: null,
      roundCorrect: 0,
      roundPasses: 0,
    });
    return true;
  },

  // A null currentWord means the next word is still loading: input is ignored until it arrives,
  // so taps during the wait neither score twice nor score a blank card. Input is also ignored while paused.
  markCorrect: async () => {
    const { roundCorrect, currentWord, pausedRemainingMs } = get();
    if (!currentWord || pausedRemainingMs !== null) return;
    set({ roundCorrect: roundCorrect + 1, swipeFeedback: 'correct', currentWord: null });
    await showNextWord();
  },

  markPass: async () => {
    const { roundPasses, currentWord, pausedRemainingMs } = get();
    if (!currentWord || pausedRemainingMs !== null) return;
    set({ roundPasses: roundPasses + 1, swipeFeedback: 'pass', currentWord: null });
    await showNextWord();
  },

  pauseRound: () => {
    const { phase, timerEnd } = get();
    if (phase !== 'playing' || timerEnd === null) return;
    set({ pausedRemainingMs: Math.max(0, timerEnd - Date.now()), timerEnd: null });
  },

  resumeRound: () => {
    const { phase, pausedRemainingMs } = get();
    if (phase !== 'playing' || pausedRemainingMs === null) return;
    set({ timerEnd: Date.now() + pausedRemainingMs, pausedRemainingMs: null });
  },

  endRound: () => {
    const { roundCorrect, roundPasses, teams, currentTeamIndex, roundHistory } = get();
    const score = calcRoundScore(roundCorrect, roundPasses);
    const updatedTeams = [...teams] as [Team, Team];
    updatedTeams[currentTeamIndex] = {
      ...updatedTeams[currentTeamIndex],
      score: updatedTeams[currentTeamIndex].score + score,
    };
    set({
      phase: 'round-result',
      teams: updatedTeams,
      timerEnd: null,
      pausedRemainingMs: null,
      roundHistory: [
        ...roundHistory,
        {
          teamIndex: currentTeamIndex,
          teamName: teams[currentTeamIndex].name,
          correct: roundCorrect,
          passes: roundPasses,
          score,
        },
      ],
    });
    wordBuffer.prefetch();
  },

  endGame: () => set({ phase: 'game-over', timerEnd: null, pausedRemainingMs: null, error: null }),

  resetToSetup: () => {
    wordBuffer.reset();
    wordBuffer.prefetch();
    set({
      phase: 'setup',
      teams: [
        { name: get().teams[0].name, score: 0 },
        { name: get().teams[1].name, score: 0 },
      ],
      currentTeamIndex: 0,
      currentWord: null,
      timerEnd: null,
      pausedRemainingMs: null,
      roundCorrect: 0,
      roundPasses: 0,
      roundHistory: [],
      swipeFeedback: null,
      error: null,
    });
  },

  resetAll: () => {
    wordBuffer.reset();
    casualUsedWords.clear();
    set({
      mode: null,
      casualDifficulty: 2,
      casualWordCount: 3,
      casualWords: [],
      casualLoading: false,
      teams: [
        { name: 'Team 1', score: 0 },
        { name: 'Team 2', score: 0 },
      ],
      timerDuration: 60,
      phase: null,
      currentTeamIndex: 0,
      currentWord: null,
      timerEnd: null,
      pausedRemainingMs: null,
      roundCorrect: 0,
      roundPasses: 0,
      roundHistory: [],
      swipeFeedback: null,
      error: null,
    });
  },

  clearSwipeFeedback: () => set({ swipeFeedback: null }),
}));

/**
 * Fills the card after a correct or pass. When no word can be fetched the round ends with the score so far,
 * because input is ignored while currentWord is null and the round would otherwise sit on a blank card.
 * Does nothing if the round already ended (or another round started) while the fetch was in flight.
 */
async function showNextWord() {
  const round = roundToken;
  const word = await wordBuffer.consume();
  const state = useCharadesStore.getState();
  if (state.phase !== 'playing' || round !== roundToken) return;
  if (!word) {
    state.endRound();
    useCharadesStore.setState({ error: ROUND_ENDED_EARLY_MESSAGE });
    return;
  }
  useCharadesStore.setState({ currentWord: word });
}
