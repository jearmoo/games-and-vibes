import type { BasePlayer, BasePlayerDTO, RoomDTO, RoomSettings } from '@games/server-core';

/** Display name used by server (gameName) and client (titles, copy). Change it here only. */
export const GAME_DISPLAY_NAME = 'Interference';

export const InterferencePhase = {
  LOBBY: 'LOBBY',
  CLUING: 'CLUING',
  REVIEW: 'REVIEW',
  GUESSING: 'GUESSING',
  ROUND_RESULT: 'ROUND_RESULT',
  GAME_OVER: 'GAME_OVER',
} as const;
export type InterferencePhase = (typeof InterferencePhase)[keyof typeof InterferencePhase];

export const InterferenceMode = {
  TOGETHER: 'TOGETHER',
  TEAMS: 'TEAMS',
  /** Individual scores. One guesser per round, a few clue givers are secretly destructive that round. */
  SOLO: 'SOLO',
} as const;
export type InterferenceMode = (typeof InterferenceMode)[keyof typeof InterferenceMode];

/** Role of the viewing player in the current round. SPECTATOR = joined mid round, plays from the next round, and sees no word or clues until the reveal. */
export const InterferenceRole = {
  GUESSER: 'GUESSER',
  CLUE_GIVER: 'CLUE_GIVER',
  SPECTATOR: 'SPECTATOR',
} as const;
export type InterferenceRole = (typeof InterferenceRole)[keyof typeof InterferenceRole];

export const ClueState = {
  PENDING: 'PENDING',
  SUBMITTED: 'SUBMITTED',
  SKIPPED: 'SKIPPED',
} as const;
export type ClueState = (typeof ClueState)[keyof typeof ClueState];

export const RoundOutcome = {
  CORRECT: 'CORRECT',
  WRONG: 'WRONG',
  /** The guess timer ran out before a guess. No score change in any mode. */
  TIMEOUT: 'TIMEOUT',
  /** Guesser left or was kicked mid round, or nobody could guess. No score change. */
  VOID: 'VOID',
} as const;
export type RoundOutcome = (typeof RoundOutcome)[keyof typeof RoundOutcome];

export const VoidReason = {
  GUESSER_REMOVED: 'GUESSER_REMOVED',
  NO_GUESSER: 'NO_GUESSER',
} as const;
export type VoidReason = (typeof VoidReason)[keyof typeof VoidReason];

// ---------------------------------------------------------------------------
// Teams
// ---------------------------------------------------------------------------

export interface TeamColor {
  name: string;
  hex: string;
}

/** Indexed by team index (0 based). Length is MAX_TEAM_COUNT. */
export const TEAM_COLORS: readonly TeamColor[] = [
  // No red or coral team: in the client coral means destructive, wrong or offline.
  { name: 'Violet', hex: '#a78bfa' },
  { name: 'Teal', hex: '#2dd4bf' },
  { name: 'Amber', hex: '#fbbf24' },
  { name: 'Pink', hex: '#f472b6' },
  { name: 'Lime', hex: '#a3e635' },
  { name: 'Sky', hex: '#38bdf8' },
];

export const MIN_TEAM_COUNT = 2;
export const MAX_TEAM_COUNT = 6;
export const MIN_PLAYERS_PER_TEAM = 2;
/** TOGETHER needs 2+ clue givers, otherwise clues can never cancel. */
export const MIN_PLAYERS_TOGETHER = 3;
/** SOLO needs 3+ clue givers: one destructive and two constructive. */
export const MIN_PLAYERS_SOLO = 4;
/** SOLO always leaves at least this many constructive clue givers. */
export const MIN_CONSTRUCTIVE_GIVERS = 2;
/** How long the round result stays up before anyone can move on, so nobody skips the reveal. */
export const RESULT_HOLD_MS = 3000;

// ---------------------------------------------------------------------------
// SOLO
// ---------------------------------------------------------------------------

/** SOLO points per player per round. One place to retune after playtests. */
export const SOLO_POINTS = {
  correctGuesser: 3,
  correctConstructive: 2,
  wrongDestructive: 2,
} as const;

/** Destructive clue givers dealt in a SOLO round. setting 0 = Auto = ceil(givers / 3). Always leaves MIN_CONSTRUCTIVE_GIVERS constructive. */
export function destructivesFor({ givers, setting }: { givers: number; setting: number }): number {
  const wanted = setting > 0 ? setting : Math.ceil(givers / 3);
  return Math.max(0, Math.min(wanted, givers - MIN_CONSTRUCTIVE_GIVERS));
}

// ---------------------------------------------------------------------------
// Players and settings
// ---------------------------------------------------------------------------

export interface InterferencePlayer extends BasePlayer {
  /** Team index (0 based) in TEAMS mode. null = unassigned. Ignored in TOGETHER and SOLO. */
  team: number | null;
}

export interface InterferencePlayerDTO extends BasePlayerDTO {
  team: number | null;
}

export interface InterferenceSettings extends RoomSettings {
  mode: InterferenceMode;
  /** TEAMS only. MIN_TEAM_COUNT to MAX_TEAM_COUNT. */
  teamCount: number;
  /** TOGETHER only: number of rounds in a game. */
  rounds: number;
  /** TEAMS only: guessing turns each team gets. Total rounds = teamCount * turnsPerTeam. */
  turnsPerTeam: number;
  /** SOLO only. 0 = Auto (ceil(givers / 3)), else a fixed count, clamped each round to leave 2 constructive givers. */
  destructiveCount: number;
  /** SOLO only: guessing turns each player gets. */
  turnsPerPlayer: number;
  /** 0 = no clue timer. */
  clueTimerSeconds: number;
  /** 0 = no guess timer. */
  guessTimerSeconds: number;
  /** When true the guesser sees author name and team color next to each surviving clue. */
  showClueAuthors: boolean;
  /** Word category ids (see InterferenceRoomDTO.categories). Never empty. */
  categories: string[];
}

export interface NumberBounds {
  min: number;
  max: number;
}

/** Inclusive bounds. Timers and destructiveCount also accept 0 (meaning off, and Auto). */
export const SETTINGS_BOUNDS = {
  teamCount: { min: MIN_TEAM_COUNT, max: MAX_TEAM_COUNT },
  rounds: { min: 1, max: 30 },
  turnsPerTeam: { min: 1, max: 10 },
  destructiveCount: { min: 1, max: 5 },
  turnsPerPlayer: { min: 1, max: 5 },
  clueTimerSeconds: { min: 15, max: 300 },
  guessTimerSeconds: { min: 10, max: 300 },
} as const satisfies Record<string, NumberBounds>;

/**
 * categories default to every category the server knows (filled in by the server).
 * Explicit field list: Omit over InterferenceSettings collapses because RoomSettings has an index signature.
 */
export type DefaultInterferenceSettings = Pick<
  InterferenceSettings,
  | 'mode'
  | 'teamCount'
  | 'rounds'
  | 'turnsPerTeam'
  | 'destructiveCount'
  | 'turnsPerPlayer'
  | 'clueTimerSeconds'
  | 'guessTimerSeconds'
  | 'showClueAuthors'
>;

export const DEFAULT_SETTINGS: DefaultInterferenceSettings = {
  mode: InterferenceMode.TOGETHER,
  teamCount: 2,
  rounds: 10,
  turnsPerTeam: 3,
  destructiveCount: 0,
  turnsPerPlayer: 2,
  clueTimerSeconds: 0,
  guessTimerSeconds: 0,
  showClueAuthors: false,
};

export interface WordCategory {
  id: string;
  label: string;
  count: number;
}

export interface InterferenceRoomDTO extends RoomDTO {
  players: InterferencePlayerDTO[];
  settings: InterferenceSettings;
  phase: InterferencePhase | null;
  categories: WordCategory[];
}

// ---------------------------------------------------------------------------
// Per player game view (the only game payload, sent as `game:state`)
// ---------------------------------------------------------------------------

export interface ParticipantStatus {
  playerId: string;
  name: string;
  team: number | null;
  /** TOGETHER and SOLO: always true. TEAMS: true for the guesser's teammates, false for other teams (may skip). */
  required: boolean;
  clueState: ClueState;
  connected: boolean;
}

/**
 * A clue as seen by a viewer. Non guessers always get authorId, authorName, authorTeam.
 * The guesser only gets them when settings.showClueAuthors is on (otherwise the fields are absent).
 */
export interface ClueView {
  text: string;
  cancelled: boolean;
  authorId?: string;
  authorName?: string;
  authorTeam?: number | null;
  /** Name of whoever last toggled this clue by hand in REVIEW. Sent with author fields, never to the guesser before ROUND_RESULT. */
  toggledByName?: string;
}

export interface PlayerScore {
  playerId: string;
  name: string;
  score: number;
}

export interface RoundResult {
  word: string;
  guess: string | null;
  outcome: RoundOutcome;
  voidReason: VoidReason | null;
  /** Every clue (cancelled included) with author fields. */
  clues: ClueView[];
  /** Same shape as InterferenceGameView.scores. */
  scoreDeltas: number[];
  /** SOLO: who the destructive clue givers were. Empty in other modes. */
  destructiveIds: string[];
  /** SOLO: points each player dealt into the round got, by player id (zeros included). Empty in other modes. */
  playerDeltas: Record<string, number>;
  /** Name of whoever last changed the verdict on the result screen. null when it was never changed. */
  regradedByName: string | null;
}

export interface FinalResult {
  /** Same shape as InterferenceGameView.scores. */
  scores: number[];
  /** TOGETHER: rating label from score and rounds. TEAMS and SOLO: null. */
  rating: string | null;
  /** TEAMS: indices of teams with the highest score (ties allowed). Other modes: empty. */
  winningTeams: number[];
  /** SOLO: ids of players with the top score (ties allowed). Other modes: empty. */
  winnerIds: string[];
}

/** REVIEW (lock in) and ROUND_RESULT (next round) end once at least half of the connected voters agree. */
export interface StepVote {
  votes: number;
  needed: number;
  /** Whether the viewer has a vote on this step. */
  canVote: boolean;
  /** Whether the viewer's vote is in. */
  voted: boolean;
}

/** Payload of review:lock and round:next. Casts a vote unless ready is false, which takes it back. */
export interface StepVotePayload {
  ready?: boolean;
}

/** Votes needed to move on: at least half of the connected voters, and never zero. */
export function stepVotesNeeded(voterCount: number): number {
  return Math.max(1, Math.ceil(voterCount / 2));
}

export interface InterferenceGameView {
  phase: Exclude<InterferencePhase, 'LOBBY'>;
  mode: InterferenceMode;
  teamCount: number;
  /** 1 based. */
  roundNumber: number;
  totalRounds: number;
  isLastRound: boolean;
  myRole: InterferenceRole;
  guesserId: string;
  guesserName: string;
  guesserTeam: number | null;
  /** Epoch ms when the current phase timer fires. null = no timer. */
  timerEnd: number | null;
  /** Length of the running timer in seconds, for progress rings. null when no timer. */
  timerSeconds: number | null;
  /** TOGETHER: [sharedScore]. TEAMS: one entry per team index. SOLO: empty (see standings). */
  scores: number[];
  /** SOLO: true only in the viewer's own snapshot, in a round phase, when the viewer is destructive. Else false. */
  isDestructive: boolean;
  /** SOLO: destructive clue givers dealt this round (public, stays as dealt when one leaves). 0 in other modes. */
  destructiveCount: number;
  /** SOLO: every active player, highest score first, ties by name. Empty in other modes. Changes only at ROUND_RESULT. */
  standings: PlayerScore[];
  /** null for the guesser until ROUND_RESULT. */
  secretWord: string | null;
  /** Round participants (everyone dealt into the round except the guesser). */
  participants: ParticipantStatus[];
  /** Viewer's own clue this round (CLUING onward). null if none. */
  myClue: string | null;
  myClueState: ClueState | null;
  /**
   * CLUING: null for everyone (clues are private until REVIEW).
   * REVIEW, GUESSING, ROUND_RESULT, GAME_OVER (non guesser): all clues with cancelled flags and authors.
   * REVIEW (guesser): null.
   * GUESSING (guesser): surviving clues only, sorted alphabetically by normalized text.
   */
  clues: ClueView[] | null;
  /** REVIEW only: number of clues submitted. Visible to everyone including the guesser. */
  clueCount: number;
  /** REVIEW only: whether the viewer may toggle clues. */
  canToggle: boolean;
  /** REVIEW only: whether the viewer may vote to lock in. */
  canLockIn: boolean;
  /** REVIEW and ROUND_RESULT: the vote to move on. null in other phases. */
  stepVote: StepVote | null;
  /** GUESSING only: whether the viewer may guess. */
  canGuess: boolean;
  /** ROUND_RESULT only, CORRECT or WRONG: whether the viewer may flip the verdict (TOGETHER: anyone, else the host). */
  canRegrade: boolean;
  /** ROUND_RESULT and GAME_OVER: the last round's result. */
  result: RoundResult | null;
  /** GAME_OVER only. */
  final: FinalResult | null;
}

// ---------------------------------------------------------------------------
// Socket events
// ---------------------------------------------------------------------------

export const InterferenceEvent = {
  // lobby
  TeamJoin: 'team:join',
  SettingsUpdate: 'settings:update',
  GameStart: 'game:start',
  GameReset: 'game:reset',
  HostTransfer: 'host:transfer',
  // round
  ClueSubmit: 'clue:submit',
  ClueSkip: 'clue:skip',
  ClueRetract: 'clue:retract',
  ReviewToggle: 'review:toggle',
  ReviewLock: 'review:lock',
  GuessSubmit: 'guess:submit',
  RoundNext: 'round:next',
  ResultRegrade: 'result:regrade',
  // server to client
  GameState: 'game:state',
  TeamUpdated: 'team:updated',
  SettingsUpdated: 'settings:updated',
} as const;

export interface TeamJoinPayload {
  /** Team index, or null to leave a team. */
  team: number | null;
}
export type SettingsUpdatePayload = Partial<InterferenceSettings>;
export interface HostTransferPayload {
  /** Connected, non removed player who becomes host. */
  targetId: string;
}
export interface ClueSubmitPayload {
  text: string;
}
export interface ReviewTogglePayload {
  /** Clues are keyed by author (one clue per player per round). */
  authorId: string;
}
export interface GuessSubmitPayload {
  text: string;
}
export interface ResultRegradePayload {
  /** The verdict to switch to. */
  correct: boolean;
}

export interface JoinedPayload {
  roomCode: string;
  playerId: string;
  room: InterferenceRoomDTO;
}
export interface RejoinedPayload extends JoinedPayload {
  game: InterferenceGameView | null;
}

export interface InterferenceClientToServerEvents {
  'room:create': (payload: { playerName: string }) => void;
  'room:join': (payload: { roomCode: string; playerName: string; sessionId?: string }) => void;
  'room:leave': () => void;
  'player:kick': (payload: { targetId: string }) => void;
  'team:join': (payload: TeamJoinPayload) => void;
  'settings:update': (payload: SettingsUpdatePayload) => void;
  'game:start': () => void;
  'game:reset': () => void;
  'host:transfer': (payload: HostTransferPayload) => void;
  'clue:submit': (payload: ClueSubmitPayload) => void;
  'clue:skip': () => void;
  'clue:retract': () => void;
  'review:toggle': (payload: ReviewTogglePayload) => void;
  'review:lock': (payload?: StepVotePayload) => void;
  'guess:submit': (payload: GuessSubmitPayload) => void;
  'round:next': (payload?: StepVotePayload) => void;
  'result:regrade': (payload: ResultRegradePayload) => void;
}

export interface InterferenceServerToClientEvents {
  'room:created': (payload: JoinedPayload) => void;
  'room:joined': (payload: JoinedPayload) => void;
  'room:rejoined': (payload: RejoinedPayload) => void;
  'room:mid-game-joined': (payload: RejoinedPayload) => void;
  'room:player-joined': (payload: { player: InterferencePlayerDTO }) => void;
  'room:player-left': (payload: { playerId: string; hostId: string; players: InterferencePlayerDTO[] }) => void;
  'room:player-disconnected': (payload: { playerId: string }) => void;
  'room:player-reconnected': (payload: { playerId: string; players: InterferencePlayerDTO[] }) => void;
  'room:host-updated': (payload: { hostId: string }) => void;
  'room:kicked': () => void;
  'room:error': (payload: { message: string }) => void;
  'session:taken-over': () => void;
  'team:updated': (payload: { players: InterferencePlayerDTO[] }) => void;
  'settings:updated': (payload: { settings: InterferenceSettings }) => void;
  'game:state': (view: InterferenceGameView) => void;
  'game:reset': (payload: { room: InterferenceRoomDTO }) => void;
}

// ---------------------------------------------------------------------------
// Word rules (shared so clients and bots can pre validate)
// ---------------------------------------------------------------------------

export {
  MAX_CLUE_LENGTH,
  cleanClueText,
  cleanGuess,
  collidingClues,
  isCorrectGuess,
  isNearMatch,
  isSameWord,
  nearMatchOrder,
  normalizeWord,
  validateClue,
} from './word-rules.js';

// ---------------------------------------------------------------------------
// TOGETHER rating
// ---------------------------------------------------------------------------

/** Checked top down: first tier whose minRatio <= score / rounds wins. */
const RATING_TIERS: readonly { minRatio: number; label: string }[] = [
  { minRatio: 1, label: 'Perfect Signal' },
  { minRatio: 0.8, label: 'Crystal Clear' },
  { minRatio: 0.6, label: 'Strong Signal' },
  { minRatio: 0.4, label: 'Faint Signal' },
  { minRatio: 0.2, label: 'Mostly Static' },
  { minRatio: 0, label: 'Radio Silence' },
];

export function ratingFor({ score, rounds }: { score: number; rounds: number }): string {
  const ratio = rounds > 0 ? score / rounds : 0;
  return RATING_TIERS.find((tier) => ratio >= tier.minRatio)!.label;
}
