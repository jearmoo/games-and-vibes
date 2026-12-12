import type { BasePlayer, BasePlayerDTO, RoomSettings } from '@games/server-core';

export type TeamId = 'A' | 'B';

export interface CavePlayer extends BasePlayer {
  team: TeamId | null;
}

export interface CavePlayerDTO extends BasePlayerDTO {
  team: TeamId | null;
}

export const GamePhase = {
  LOBBY: 'LOBBY',
  READY: 'READY',
  PLAYING: 'PLAYING',
  REVIEW: 'REVIEW',
  ROUND_RESULT: 'ROUND_RESULT',
  GAME_OVER: 'GAME_OVER',
} as const;

export type GamePhase = (typeof GamePhase)[keyof typeof GamePhase];

/** An opponent may BONK at most once per this many ms. The server enforces it, the button counts it down. */
export const BONK_COOLDOWN_MS = 3000;

export interface WordCard {
  word1: string;
  word3: string;
  points: number;
  result: 'correct' | 'skipped' | 'bonked' | 'timeout' | null;
}

/** Cluer's `word:resolve` payload. `index` is the word the cluer saw, so a repeated tap cannot resolve the next one. */
export interface WordResolvePayload {
  result: 'correct' | 'skipped' | 'bonked';
  points: number;
  index: number;
}

export interface CaveSettings extends RoomSettings {
  rounds: number | null;
  timerSeconds: number;
}

export interface GameState {
  phase: GamePhase;
  round: number;
  scores: { A: number; B: number };
  playingTeam: TeamId;
  cluedA: string[];
  cluedB: string[];
  cluerId: string | null;
  currentWordIndex: number;
  words: WordCard[];
  timerEnd: number | null;
}

export interface CaveTurnData {
  words: WordCard[];
  cluerName: string;
  score: number;
}

export interface CaveRoundArchiveEntry {
  round: number;
  teams: { A: CaveTurnData | null; B: CaveTurnData | null };
}

export interface CaveRoomDTO {
  code: string;
  hostId: string;
  players: CavePlayerDTO[];
  settings: CaveSettings;
  teamNames: { A: string; B: string };
  phase: GamePhase | null;
  scores: { A: number; B: number };
}
