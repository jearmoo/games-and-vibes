import { BaseRoom } from '@games/server-core';
import type { PersistedSeatRules } from '@games/server-core';
import {
  ClueState,
  DEFAULT_SETTINGS,
  InterferenceMode,
  InterferencePhase,
  InterferenceRole,
  MIN_PLAYERS_PER_TEAM,
  MIN_PLAYERS_SOLO,
  MIN_PLAYERS_TOGETHER,
  RESULT_HOLD_MS,
  RoundOutcome,
  SETTINGS_BOUNDS,
  SOLO_POINTS,
  VoidReason,
  cleanClueText,
  collidingClues,
  nearMatchOrder,
  isCorrectGuess,
  normalizeWord,
  ratingFor,
  destructivesFor,
  validateClue,
  type ClueView,
  type InterferenceGameView,
  type InterferencePlayer,
  type InterferencePlayerDTO,
  type InterferenceRoomDTO,
  type InterferenceSettings,
  type NumberBounds,
  type ParticipantStatus,
  type PlayerScore,
  type SettingsUpdatePayload,
  stepVotesNeeded,
  type StepVote,
} from '@games/interference-shared';
import { ALL_CATEGORY_IDS, WORD_CATEGORIES, pickWord } from './words/wordBank.js';

/** Grace delay used when a restored timer already expired while the server was down. */
const RESTORED_TIMER_GRACE_MS = 3000;
/**
 * How long a disconnect alone may hold back a phase advance (last pending clue giver offline, no clue giver connected
 * in REVIEW). Covers a tab reload. Reconnecting cancels it.
 */
export const DISCONNECT_GRACE_MS = 8000;
const MAX_GUESS_LENGTH = 40;

interface ClueRecord {
  authorId: string;
  /** Author's team when the clue was submitted, so later team changes (GAME_OVER) do not rewrite past rounds. */
  authorTeam: number | null;
  text: string;
  cancelled: boolean;
  /** Player id of the last manual toggle in REVIEW. null until someone toggles (the auto cancel sets no one). */
  toggledBy: string | null;
}

/** Everything about the current game. Plain JSON so toJSON and fromJSON are lossless. */
export interface InterferenceGameState {
  mode: InterferenceMode;
  teamCount: number;
  totalRounds: number;
  /** 0 based index of the current round. */
  roundIndex: number;
  guesserId: string;
  guesserTeam: number | null;
  word: string;
  /** Players dealt into this round, guesser excluded. */
  participantIds: string[];
  clues: ClueRecord[];
  skippedIds: string[];
  guess: string | null;
  outcome: RoundOutcome | null;
  voidReason: VoidReason | null;
  scores: number[];
  scoreDeltas: number[];
  timerEnd: number | null;
  timerSeconds: number | null;
  /**
   * Guesser rotation. One queue per team (TOGETHER uses queue 0), shuffled at game start. The picked guesser moves
   * to the back; joiners are appended; removed players drop out; a disconnected player is skipped but keeps their spot.
   */
  guesserQueues: string[][];
  /** TEAMS: team indices in the order they take turns guessing, shuffled at game start. Empty in other modes. */
  teamOrder: number[];
  /** Epoch ms when the disconnect grace ends (see DISCONNECT_GRACE_MS). null = no grace running. */
  graceEnd: number | null;
  /** Epoch ms when ROUND_RESULT began. Next round is held until RESULT_HOLD_MS after it. */
  resultAt: number | null;
  /** Player id of whoever last changed the verdict at ROUND_RESULT. null when unchanged. Reset each round. */
  regradedBy: string | null;
  /** Player ids who voted to end REVIEW or ROUND_RESULT. Emptied when either begins. */
  stepVotes: string[];
  /** SOLO: destructive clue givers this round. Server only: never copied into another player's view before ROUND_RESULT. */
  destructiveIds: string[];
  /** SOLO: destructive clue givers dealt this round (kept so a leaving destructive clue giver does not change the shown count). */
  destructiveCount: number;
  /** SOLO: running individual totals by player id. */
  playerScores: Record<string, number>;
  /** SOLO: this round's points by player id. */
  playerDeltas: Record<string, number>;
  /** SOLO: guessing turns taken by player id (a turn counts when the player is picked). */
  guessTurns: Record<string, number>;
  /** SOLO: copied from settings at start, and again when the host changes it mid game. */
  turnsPerPlayer: number;
}

/** Defaults for fields added after games were first persisted, so an older saved game restores. */
const LATER_GAME_FIELDS: Pick<
  InterferenceGameState,
  | 'teamOrder'
  | 'stepVotes'
  | 'destructiveIds'
  | 'destructiveCount'
  | 'playerScores'
  | 'playerDeltas'
  | 'guessTurns'
  | 'turnsPerPlayer'
> = {
  teamOrder: [],
  stepVotes: [],
  destructiveIds: [],
  destructiveCount: 0,
  playerScores: {},
  playerDeltas: {},
  guessTurns: {},
  turnsPerPlayer: 0,
};

interface PersistedPlayer {
  id: string;
  name: string;
  team?: number | null;
  removed?: boolean;
}

interface PersistedInterferenceRoom extends PersistedSeatRules {
  code: string;
  hostId: string;
  lastActivity?: number;
  settings?: Partial<InterferenceSettings>;
  players?: PersistedPlayer[];
  phase?: InterferencePhase;
  game?: InterferenceGameState | null;
  usedWords?: string[];
}

const ROUND_PHASES: InterferencePhase[] = [
  InterferencePhase.CLUING,
  InterferencePhase.REVIEW,
  InterferencePhase.GUESSING,
];

function clampInt({ value, bounds }: { value: unknown; bounds: NumberBounds }): number | null {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n)) return null;
  return Math.min(bounds.max, Math.max(bounds.min, n));
}

/** Timers accept 0 (off) or a value clamped into bounds. */
function clampTimer({ value, bounds }: { value: unknown; bounds: NumberBounds }): number | null {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n)) return null;
  if (n <= 0) return 0;
  return clampInt({ value: n, bounds });
}

/** Fisher Yates over Math.random (tests stub it with a seeded generator). */
function shuffled<T>(items: T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function byNormalizedText(a: ClueView, b: ClueView): number {
  return normalizeWord(a.text).localeCompare(normalizeWord(b.text));
}

export class InterferenceRoom extends BaseRoom<InterferencePlayer> {
  declare settings: InterferenceSettings;
  phase: InterferencePhase = InterferencePhase.LOBBY;
  game: InterferenceGameState | null = null;
  /** Words dealt in this room, across games. Released per pool once the pool is exhausted. */
  usedWords: string[] = [];

  private timer: ReturnType<typeof setTimeout> | null = null;
  private graceTimer: ReturnType<typeof setTimeout> | null = null;
  /** Wiring set by the handler layer: emits views after changes the room makes on its own (timers, removals). */
  private onStateChanged: (() => void) | null = null;

  constructor(code: string, hostId: string) {
    super(code, hostId, { ...DEFAULT_SETTINGS, categories: [...ALL_CATEGORY_IDS] });
  }

  attach({ onStateChanged }: { onStateChanged: () => void }): void {
    this.onStateChanged = onStateChanged;
  }

  // -------------------------------------------------------------------------
  // Players, DTO, persistence
  // -------------------------------------------------------------------------

  override addPlayer(id: string, name: string, socketId: string): InterferencePlayer {
    const player: InterferencePlayer = { id, name, socketId, connected: true, team: null };
    this.players.set(id, player);
    this.touch();
    return player;
  }

  /** Soft removed players (left or kicked mid game) are not part of the roster. */
  override playerDTOs(): InterferencePlayerDTO[] {
    return this.getActivePlayers().map((p) => ({
      id: p.id,
      name: p.name,
      connected: p.connected,
      team: p.team,
    }));
  }

  override toDTO(): InterferenceRoomDTO {
    return {
      code: this.code,
      hostId: this.hostId,
      players: this.playerDTOs(),
      settings: { ...this.settings, categories: [...this.settings.categories] },
      phase: this.phase,
      categories: WORD_CATEGORIES,
    };
  }

  override toJSON(): object {
    return {
      code: this.code,
      hostId: this.hostId,
      lastActivity: this.lastActivity,
      settings: this.settings,
      players: Array.from(this.players.values()).map((p) => ({
        id: p.id,
        name: p.name,
        team: p.team,
        connected: p.connected,
        disconnectedAt: p.disconnectedAt,
        removed: p.removed,
      })),
      ...this.serializeSeatRules(),
      ...this.serializeGameState(),
    };
  }

  override restorePlayers(data: { players?: PersistedPlayer[] }): void {
    for (const p of data.players ?? []) {
      this.players.set(p.id, {
        id: p.id,
        name: p.name,
        team: p.team ?? null,
        socketId: '',
        connected: false,
        disconnectedAt: Date.now(),
        removed: p.removed ?? false,
      });
    }
  }

  serializeGameState(): object {
    return { phase: this.phase, game: this.game, usedWords: this.usedWords };
  }

  static fromJSON(data: unknown): InterferenceRoom {
    const d = data as PersistedInterferenceRoom;
    const room = new InterferenceRoom(d.code, d.hostId);
    room.lastActivity = d.lastActivity ?? Date.now();
    room.settings = { ...room.settings, ...d.settings };
    room.phase = d.phase ?? InterferencePhase.LOBBY;
    room.usedWords = d.usedWords ?? [];
    room.restorePlayers({ players: d.players });
    room.restoreSeatRules(d);
    room.game = d.game ? { ...LATER_GAME_FIELDS, ...d.game } : null;
    return room;
  }

  isGameActive(): boolean {
    return this.phase !== InterferencePhase.LOBBY && this.phase !== InterferencePhase.GAME_OVER;
  }

  getPhase(): InterferencePhase {
    return this.phase;
  }

  /**
   * Leave or kick during a game (soft remove): re check progress and push fresh views. server-core then hands off the
   * host and broadcasts room:player-left with this room's playerDTOs, which leave out soft removed players.
   */
  protected onPlayerRemoved(_playerId: string): void {
    if (!this.isGameActive()) return;
    this.reconcile();
    this.onStateChanged?.();
  }

  /** Current host hands the host role to another connected, non removed player. Returns whether it applied. */
  transferHost({ playerId, targetId }: { playerId: string; targetId: string }): boolean {
    if (playerId !== this.hostId || targetId === playerId) return false;
    const target = this.players.get(targetId);
    if (!target || target.removed || !target.connected) return false;
    this.transferHostTo(targetId);
    this.touch();
    return true;
  }

  // -------------------------------------------------------------------------
  // Lobby
  // -------------------------------------------------------------------------

  private canEditLobby(): boolean {
    return this.phase === InterferencePhase.LOBBY || this.phase === InterferencePhase.GAME_OVER;
  }

  /** Returns true when the player's team changed. */
  joinTeam({ playerId, team }: { playerId: string; team: number | null }): boolean {
    if (!this.canEditLobby()) return false;
    const player = this.players.get(playerId);
    if (!player) return false;
    if (team !== null && (!Number.isInteger(team) || team < 0 || team >= this.settings.teamCount)) return false;
    if (player.team === team) return false;
    player.team = team;
    this.touch();
    return true;
  }

  /**
   * Applies valid fields, ignores the rest. Returns whether team assignments changed (teamCount lowered).
   * During a game mode and teamCount are ignored, since scores and turn order depend on them. Length changes at once.
   * Everything else is read when it is next needed: timers when they next start, words and destructive clue givers next round.
   */
  updateSettings(payload: SettingsUpdatePayload): { applied: boolean; teamsChanged: boolean } {
    const midGame = this.isGameActive();
    const s = this.settings;
    if (!midGame && payload.mode && Object.values(InterferenceMode).includes(payload.mode)) s.mode = payload.mode;
    const teamCount = clampInt({ value: payload.teamCount, bounds: SETTINGS_BOUNDS.teamCount });
    if (!midGame && payload.teamCount !== undefined && teamCount !== null) s.teamCount = teamCount;
    const rounds = clampInt({ value: payload.rounds, bounds: SETTINGS_BOUNDS.rounds });
    if (payload.rounds !== undefined && rounds !== null) s.rounds = rounds;
    const turns = clampInt({ value: payload.turnsPerTeam, bounds: SETTINGS_BOUNDS.turnsPerTeam });
    if (payload.turnsPerTeam !== undefined && turns !== null) s.turnsPerTeam = turns;
    // Same rule as timers: 0 (or below) means Auto, anything else is clamped into bounds.
    const destructiveCount = clampTimer({ value: payload.destructiveCount, bounds: SETTINGS_BOUNDS.destructiveCount });
    if (payload.destructiveCount !== undefined && destructiveCount !== null) s.destructiveCount = destructiveCount;
    const turnsEach = clampInt({ value: payload.turnsPerPlayer, bounds: SETTINGS_BOUNDS.turnsPerPlayer });
    if (payload.turnsPerPlayer !== undefined && turnsEach !== null) s.turnsPerPlayer = turnsEach;
    const clue = clampTimer({ value: payload.clueTimerSeconds, bounds: SETTINGS_BOUNDS.clueTimerSeconds });
    if (payload.clueTimerSeconds !== undefined && clue !== null) s.clueTimerSeconds = clue;
    const guess = clampTimer({ value: payload.guessTimerSeconds, bounds: SETTINGS_BOUNDS.guessTimerSeconds });
    if (payload.guessTimerSeconds !== undefined && guess !== null) s.guessTimerSeconds = guess;
    if (typeof payload.showClueAuthors === 'boolean') s.showClueAuthors = payload.showClueAuthors;
    if (Array.isArray(payload.categories)) {
      const known = ALL_CATEGORY_IDS.filter((id) => payload.categories!.includes(id));
      if (known.length > 0) s.categories = known;
    }
    if (midGame) this.applyLengthToGame();

    let teamsChanged = false;
    for (const p of this.players.values()) {
      if (p.team !== null && p.team >= s.teamCount) {
        p.team = null;
        teamsChanged = true;
      }
    }
    this.touch();
    return { applied: true, teamsChanged };
  }

  /**
   * Fits the running game to the length settings. The settings are raised to what has already been played (or begun),
   * so shortening ends the game as soon as every team or player has had the same number of turns.
   */
  private applyLengthToGame(): void {
    const game = this.game!;
    const s = this.settings;
    if (game.mode === InterferenceMode.SOLO) {
      s.turnsPerPlayer = Math.max(s.turnsPerPlayer, ...this.getActivePlayers().map((p) => game.guessTurns[p.id] ?? 0));
      game.turnsPerPlayer = s.turnsPerPlayer;
      game.totalRounds = this.soloTotalRounds(game);
    } else if (game.mode === InterferenceMode.TEAMS) {
      s.turnsPerTeam = Math.max(s.turnsPerTeam, Math.floor(game.roundIndex / game.teamCount) + 1);
      game.totalRounds = game.teamCount * s.turnsPerTeam;
    } else {
      s.rounds = Math.max(s.rounds, game.roundIndex + 1);
      game.totalRounds = s.rounds;
    }
  }

  /** Returns an error message, or null when the game can start. */
  canStart(): string | null {
    if (!this.canEditLobby()) return 'Game already in progress.';
    const connected = this.getActivePlayers().filter((p) => p.connected);
    if (this.settings.mode === InterferenceMode.SOLO) {
      if (connected.length < MIN_PLAYERS_SOLO) return `Need at least ${MIN_PLAYERS_SOLO} players to start.`;
      return null;
    }
    if (this.settings.mode !== InterferenceMode.TEAMS) {
      if (connected.length < MIN_PLAYERS_TOGETHER) return `Need at least ${MIN_PLAYERS_TOGETHER} players to start.`;
      return null;
    }
    const teamCount = this.settings.teamCount;
    if (connected.some((p) => p.team === null || p.team >= teamCount)) return 'Every player must join a team.';
    for (let team = 0; team < teamCount; team++) {
      const size = connected.filter((p) => p.team === team).length;
      if (size < MIN_PLAYERS_PER_TEAM) return `Every team needs at least ${MIN_PLAYERS_PER_TEAM} players.`;
    }
    return null;
  }

  /**
   * Starts a game. In TEAMS, active players without a team (offline at start, so canStart did not count them) join the
   * smallest team, so nobody is dealt in teamless. Returns whether that changed any team (callers emit team:updated).
   */
  startGame(): { teamsChanged: boolean } {
    this.clearTimer();
    for (const [id, p] of this.players) {
      if (p.removed) this.players.delete(id);
    }
    const { mode, teamCount, rounds, turnsPerTeam, turnsPerPlayer } = this.settings;
    const teamless =
      mode === InterferenceMode.TEAMS
        ? this.getActivePlayers().filter((p) => p.team === null || p.team >= teamCount)
        : [];
    for (const player of teamless) this.assignSmallestTeam({ player, teamCount });
    const active = this.getActivePlayers();
    const solo = mode === InterferenceMode.SOLO;
    const teams = mode === InterferenceMode.TEAMS;
    const guessOrder = shuffled(active.map((p) => p.id));
    const scoreSlots = teams ? teamCount : solo ? 0 : 1;
    this.game = {
      mode,
      teamCount,
      totalRounds: teams ? teamCount * turnsPerTeam : solo ? active.length * turnsPerPlayer : rounds,
      roundIndex: 0,
      guesserId: '',
      guesserTeam: null,
      word: '',
      participantIds: [],
      clues: [],
      skippedIds: [],
      guess: null,
      outcome: null,
      voidReason: null,
      scores: new Array(scoreSlots).fill(0),
      scoreDeltas: new Array(scoreSlots).fill(0),
      timerEnd: null,
      timerSeconds: null,
      // Every queue starts with everyone: syncGuesserQueues keeps only that team's players in it.
      guesserQueues: Array.from({ length: teams ? teamCount : 1 }, () => guessOrder),
      teamOrder: teams ? shuffled(Array.from({ length: teamCount }, (_, team) => team)) : [],
      graceEnd: null,
      resultAt: null,
      regradedBy: null,
      stepVotes: [],
      destructiveIds: [],
      destructiveCount: 0,
      playerScores: solo ? Object.fromEntries(active.map((p) => [p.id, 0])) : {},
      playerDeltas: {},
      guessTurns: {},
      turnsPerPlayer: solo ? turnsPerPlayer : 0,
    };
    this.startRound();
    return { teamsChanged: teamless.length > 0 };
  }

  protected onResetToLobby(): void {
    this.clearTimer();
    for (const [id, p] of this.players) {
      if (p.removed) this.players.delete(id);
    }
    this.phase = InterferencePhase.LOBBY;
    this.game = null;
    this.touch();
  }

  /** Mid game joiner: spectator this round. In TEAMS they join the smallest team. Returns whether a team was set. */
  handleMidGameJoin({ playerId }: { playerId: string }): boolean {
    const player = this.players.get(playerId);
    if (!player || !this.game || this.game.mode !== InterferenceMode.TEAMS) return false;
    this.assignSmallestTeam({ player, teamCount: this.game.teamCount });
    return true;
  }

  /** Puts the player on the team with the fewest other active players, ties to the lowest index. */
  private assignSmallestTeam({ player, teamCount }: { player: InterferencePlayer; teamCount: number }): void {
    const sizes = new Array(teamCount).fill(0);
    for (const p of this.getActivePlayers()) {
      if (p !== player && p.team !== null && p.team < teamCount) sizes[p.team]++;
    }
    player.team = sizes.indexOf(Math.min(...sizes));
    this.touch();
  }

  // -------------------------------------------------------------------------
  // Round flow
  // -------------------------------------------------------------------------

  /** Queue index for a player: their team in TEAMS (null when unassigned), else the single queue 0. */
  private queueOf({ game, player }: { game: InterferenceGameState; player: InterferencePlayer }): number | null {
    if (game.mode === InterferenceMode.TEAMS) return player.team;
    return 0;
  }

  /** Drops removed players (and anyone no longer on that team) and appends new players, in join order. */
  private syncGuesserQueues(game: InterferenceGameState): void {
    const queueCount = game.mode === InterferenceMode.TEAMS ? game.teamCount : 1;
    const queues = Array.from({ length: queueCount }, (_, q) =>
      (game.guesserQueues[q] ?? []).filter((id) => {
        const p = this.players.get(id);
        return !!p && !p.removed && this.queueOf({ game, player: p }) === q;
      }),
    );
    for (const p of this.getActivePlayers()) {
      const q = this.queueOf({ game, player: p });
      if (q === null || q >= queueCount || queues[q].includes(p.id)) continue;
      queues[q].push(p.id);
    }
    game.guesserQueues = queues;
  }

  /**
   * TEAMS takes the next team in teamOrder, then that team's queue; other modes use the single queue, and SOLO
   * only considers connected players who still owe a guessing turn (never an offline one, who would only burn the
   * turn on clues nobody reads). The first connected candidate guesses (everyone disconnected outside SOLO: the
   * first one) and moves to the back.
   */
  private pickGuesser(game: InterferenceGameState): InterferencePlayer | null {
    this.syncGuesserQueues(game);
    const turn = game.roundIndex % game.teamCount;
    const q = game.mode === InterferenceMode.TEAMS ? (game.teamOrder[turn] ?? turn) : 0;
    const queue = game.guesserQueues[q];
    const candidates =
      game.mode === InterferenceMode.SOLO
        ? queue.filter((id) => this.players.get(id)!.connected && this.turnsOwed({ game, id }) > 0)
        : queue;
    if (candidates.length === 0) return null;
    const pickedId = candidates.find((id) => this.players.get(id)!.connected) ?? candidates[0];
    game.guesserQueues[q] = [...queue.filter((id) => id !== pickedId), pickedId];
    if (game.mode === InterferenceMode.SOLO) game.guessTurns[pickedId] = (game.guessTurns[pickedId] ?? 0) + 1;
    return this.players.get(pickedId)!;
  }

  private turnsOwed({ game, id }: { game: InterferenceGameState; id: string }): number {
    return Math.max(0, game.turnsPerPlayer - (game.guessTurns[id] ?? 0));
  }

  /**
   * SOLO length: this round plus every turn still owed by connected players dealt into it. A leaver's unused turns
   * vanish. An offline player's turns do not count while they are away, so they never keep the game going; they count
   * again when the player reconnects, as long as the game has not ended by then. A player not dealt into this round
   * (a joiner, or a leaver who rejoined by name) counts from the next round start, so coming in during the final
   * round never extends the game.
   */
  private soloTotalRounds(game: InterferenceGameState): number {
    const left = [game.guesserId, ...game.participantIds].reduce((sum, id) => {
      const p = this.players.get(id);
      return !p || p.removed || !p.connected ? sum : sum + this.turnsOwed({ game, id });
    }, 0);
    return game.roundIndex + 1 + left;
  }

  /** SOLO: a uniform random subset of every participant (connected or not, so being offline says nothing). */
  private dealDestructives(game: InterferenceGameState): void {
    game.destructiveIds = [];
    game.destructiveCount = 0;
    if (game.mode !== InterferenceMode.SOLO) return;
    const count = destructivesFor({ givers: game.participantIds.length, setting: this.settings.destructiveCount });
    game.destructiveIds = shuffled(game.participantIds).slice(0, count);
    game.destructiveCount = count;
  }

  private startRound(): void {
    const game = this.game!;
    const picked = pickWord({ categories: this.settings.categories, usedWords: this.usedWords });
    this.usedWords = picked.usedWords;
    game.word = picked.word;
    game.clues = [];
    game.skippedIds = [];
    game.guess = null;
    game.outcome = null;
    game.voidReason = null;
    game.scoreDeltas = game.scores.map(() => 0);
    game.playerDeltas = {};
    game.regradedBy = null;

    const guesser = this.pickGuesser(game);
    game.guesserId = guesser?.id ?? '';
    game.guesserTeam = guesser && game.mode === InterferenceMode.TEAMS ? guesser.team : null;
    game.participantIds = this.getActivePlayers()
      .filter((p) => p.id !== game.guesserId)
      .map((p) => p.id);
    this.dealDestructives(game);
    if (game.mode === InterferenceMode.SOLO) game.totalRounds = this.soloTotalRounds(game);
    this.touch();

    if (!guesser) {
      this.finishRound({ outcome: RoundOutcome.VOID, guess: null, voidReason: VoidReason.NO_GUESSER });
      return;
    }
    this.phase = InterferencePhase.CLUING;
    this.startTimer({ seconds: this.settings.clueTimerSeconds });
    this.reconcile();
  }

  private isRequired({ playerId }: { playerId: string }): boolean {
    const game = this.game!;
    if (game.mode !== InterferenceMode.TEAMS) return true;
    return this.players.get(playerId)?.team === game.guesserTeam;
  }

  private isParticipant({ playerId }: { playerId: string }): boolean {
    if (!this.game) return false;
    const player = this.players.get(playerId);
    return !!player && !player.removed && this.game.participantIds.includes(playerId);
  }

  private clueStateOf({ playerId }: { playerId: string }): ClueState {
    const game = this.game!;
    if (game.clues.some((c) => c.authorId === playerId)) return ClueState.SUBMITTED;
    if (game.skippedIds.includes(playerId)) return ClueState.SKIPPED;
    return ClueState.PENDING;
  }

  /** Returns an error message for the player, or null on success (including ignored invalid actions). */
  submitClue({ playerId, text }: { playerId: string; text: string }): string | null {
    const game = this.game;
    if (!game || this.phase !== InterferencePhase.CLUING || !this.isParticipant({ playerId })) return null;
    if (typeof text !== 'string') return 'Clue cannot be empty.';
    const error = validateClue({ text, secretWord: game.word });
    if (error) return error;
    game.clues = game.clues.filter((c) => c.authorId !== playerId);
    // Teams only matter in TEAMS: a team kept from an earlier TEAMS lobby must not tag clues in other modes.
    const authorTeam = game.mode === InterferenceMode.TEAMS ? this.players.get(playerId)!.team : null;
    game.clues.push({ authorId: playerId, authorTeam, text: cleanClueText(text), cancelled: false, toggledBy: null });
    game.skippedIds = game.skippedIds.filter((id) => id !== playerId);
    this.touch();
    this.checkCluingComplete();
    return null;
  }

  /** Takes back a submitted clue so the giver can think again: they are PENDING (not SKIPPED) until they act. */
  retractClue({ playerId }: { playerId: string }): boolean {
    const game = this.game;
    if (!game || this.phase !== InterferencePhase.CLUING || !this.isParticipant({ playerId })) return false;
    if (!game.clues.some((c) => c.authorId === playerId)) return false;
    game.clues = game.clues.filter((c) => c.authorId !== playerId);
    this.touch();
    this.checkCluingComplete();
    return true;
  }

  /** TEAMS only, optional (other team) participants. Returns whether it applied. */
  skipClue({ playerId }: { playerId: string }): boolean {
    const game = this.game;
    if (!game || this.phase !== InterferencePhase.CLUING || game.mode !== InterferenceMode.TEAMS) return false;
    if (!this.isParticipant({ playerId }) || this.isRequired({ playerId })) return false;
    game.clues = game.clues.filter((c) => c.authorId !== playerId);
    if (!game.skippedIds.includes(playerId)) game.skippedIds.push(playerId);
    this.touch();
    this.checkCluingComplete();
    return true;
  }

  /**
   * CLUING ends at once when every non removed participant is finished (removed participants never block). When the
   * only ones still pending are disconnected, it ends after the disconnect grace, and only if at least one clue
   * exists (otherwise it waits for a clue, a reconnect, the clue timer, or a kick).
   */
  private checkCluingComplete({ graceElapsed = false }: { graceElapsed?: boolean } = {}): void {
    if (this.phase !== InterferencePhase.CLUING) return;
    const game = this.game!;
    const pending = game.participantIds.flatMap((id) => {
      const p = this.players.get(id);
      if (!p || p.removed) return [];
      const state = this.clueStateOf({ playerId: id });
      const finished = this.isRequired({ playerId: id }) ? state === ClueState.SUBMITTED : state !== ClueState.PENDING;
      return finished ? [] : [p];
    });
    if (pending.length === 0) {
      this.endCluing();
      return;
    }
    if (pending.some((p) => p.connected) || game.clues.length === 0) {
      this.clearGrace();
      return;
    }
    if (graceElapsed) {
      this.endCluing();
      return;
    }
    this.startGrace();
  }

  /**
   * Re checks the vote to move on after a disconnect, reconnect or removal, all of which change the votes needed. When that
   * alone settles it, or leaves nobody to lock in, the phase ends after the disconnect grace, so a dropped connection or
   * a server restart never rushes the players who are still coming back.
   */
  private recheckStepVote({ graceElapsed = false }: { graceElapsed?: boolean } = {}): void {
    const nobodyToLockIn = this.phase === InterferencePhase.REVIEW && this.stepVoterIds().length === 0;
    if (!nobodyToLockIn && !this.stepVotePassed()) {
      this.clearGrace();
      return;
    }
    if (graceElapsed) this.passStep();
    else this.startGrace();
  }

  /** The only exit from CLUING, in every mode: identical clues and plurals cancel, then REVIEW. */
  private endCluing(): void {
    const game = this.game!;
    this.clearTimer();
    const colliding = collidingClues(game.clues.map((c) => c.text));
    game.clues.forEach((c, i) => {
      c.cancelled = colliding[i];
      c.toggledBy = null;
    });
    this.phase = InterferencePhase.REVIEW;
    game.stepVotes = [];
    this.touch();
    this.recheckStepVote();
  }

  /**
   * Who votes to move on. ROUND_RESULT: every connected player. REVIEW: connected clue givers on the guessing side
   * (TOGETHER and SOLO: all of them), or every connected clue giver when no guesser teammate is connected.
   */
  private stepVoterIds(): string[] {
    const game = this.game;
    if (!game) return [];
    const present = this.getActivePlayers()
      .filter((p) => p.connected)
      .map((p) => p.id);
    if (this.phase === InterferencePhase.ROUND_RESULT) return present;
    if (this.phase !== InterferencePhase.REVIEW) return [];
    const givers = present.filter((id) => game.participantIds.includes(id));
    const guessingSide = givers.filter((playerId) => this.isRequired({ playerId }));
    return guessingSide.length > 0 ? guessingSide : givers;
  }

  private stepVotePassed(): boolean {
    const voterIds = this.stepVoterIds();
    return voterIds.filter((id) => this.game!.stepVotes.includes(id)).length >= stepVotesNeeded(voterIds.length);
  }

  private stepVoteFor({ playerId }: { playerId: string }): StepVote | null {
    if (this.phase !== InterferencePhase.REVIEW && this.phase !== InterferencePhase.ROUND_RESULT) return null;
    const voterIds = this.stepVoterIds();
    const votes = this.game!.stepVotes;
    return {
      votes: voterIds.filter((id) => votes.includes(id)).length,
      needed: stepVotesNeeded(voterIds.length),
      canVote: voterIds.includes(playerId),
      voted: votes.includes(playerId),
    };
  }

  /** Casts or takes back a vote, and moves on once half of the voters agree. Returns whether anything changed. */
  private castStepVote({ playerId, ready }: { playerId: string; ready: boolean }): boolean {
    const game = this.game!;
    if (!this.stepVoterIds().includes(playerId) || game.stepVotes.includes(playerId) === ready) return false;
    game.stepVotes = ready ? [...game.stepVotes, playerId] : game.stepVotes.filter((id) => id !== playerId);
    this.touch();
    if (this.stepVotePassed()) this.passStep();
    return true;
  }

  private passStep(): void {
    if (this.phase === InterferencePhase.REVIEW) this.enterGuessing();
    else this.advancePastResult();
  }

  /** REVIEW: clue givers on the guessing team toggle (every clue giver in TOGETHER and SOLO). Opponents only watch. */
  canToggle({ playerId }: { playerId: string }): boolean {
    if (!this.game || this.phase !== InterferencePhase.REVIEW || !this.isParticipant({ playerId })) return false;
    return this.isRequired({ playerId });
  }

  toggleClue({ playerId, authorId }: { playerId: string; authorId: string }): boolean {
    const game = this.game;
    if (!game || !this.canToggle({ playerId })) return false;
    const clue = game.clues.find((c) => c.authorId === authorId);
    if (!clue) return false;
    clue.cancelled = !clue.cancelled;
    clue.toggledBy = playerId;
    this.touch();
    return true;
  }

  canLockIn({ playerId }: { playerId: string }): boolean {
    return this.phase === InterferencePhase.REVIEW && this.stepVoterIds().includes(playerId);
  }

  /** REVIEW: votes to lock in the clues. */
  lockIn({ playerId, ready = true }: { playerId: string; ready?: boolean }): boolean {
    if (!this.canLockIn({ playerId })) return false;
    return this.castStepVote({ playerId, ready });
  }

  private enterGuessing(): void {
    this.phase = InterferencePhase.GUESSING;
    this.startTimer({ seconds: this.settings.guessTimerSeconds });
    this.clearGrace();
    this.touch();
  }

  submitGuess({ playerId, text }: { playerId: string; text: string }): boolean {
    const game = this.game;
    if (!game || this.phase !== InterferencePhase.GUESSING || playerId !== game.guesserId) return false;
    if (typeof text !== 'string') return false;
    const guess = text.trim().slice(0, MAX_GUESS_LENGTH);
    if (!guess) return false;
    const outcome = isCorrectGuess({ guess, word: game.word }) ? RoundOutcome.CORRECT : RoundOutcome.WRONG;
    this.finishRound({ outcome, guess, voidReason: null });
    return true;
  }

  private finishRound({
    outcome,
    guess,
    voidReason,
  }: {
    outcome: RoundOutcome;
    guess: string | null;
    voidReason: VoidReason | null;
  }): void {
    const game = this.game!;
    this.clearTimer();
    this.settleScores({ game, outcome });
    game.guess = guess;
    game.voidReason = voidReason;
    game.resultAt = Date.now();
    game.stepVotes = [];
    this.phase = InterferencePhase.ROUND_RESULT;
    this.touch();
  }

  /**
   * The one place round points are applied: takes this round's current deltas back out of the totals (all zero before
   * the first settle), then applies the deltas for `outcome`. finishRound and regrade both use it, so a changed verdict
   * scores exactly as if it had been the verdict all along.
   */
  private settleScores({ game, outcome }: { game: InterferenceGameState; outcome: RoundOutcome }): void {
    game.scores = game.scores.map((s, i) => s - game.scoreDeltas[i]);
    for (const [id, d] of Object.entries(game.playerDeltas)) game.playerScores[id] -= d;
    const deltas = game.scores.map(() => 0);
    if (game.mode === InterferenceMode.SOLO) {
      game.playerDeltas = this.soloDeltas({ game, outcome });
      for (const [id, d] of Object.entries(game.playerDeltas)) game.playerScores[id] = (game.playerScores[id] ?? 0) + d;
    } else if (game.mode !== InterferenceMode.TEAMS) {
      if (outcome === RoundOutcome.CORRECT) deltas[0] = 1;
    } else if (game.guesserTeam !== null) {
      if (outcome === RoundOutcome.CORRECT) deltas[game.guesserTeam] = 1;
      if (outcome === RoundOutcome.WRONG) {
        const staffedTeams = new Set(this.getActivePlayers().map((p) => p.team));
        for (let t = 0; t < deltas.length; t++) if (t !== game.guesserTeam && staffedTeams.has(t)) deltas[t] = 1;
      }
    }
    game.scoreDeltas = deltas;
    game.scores = game.scores.map((s, i) => s + deltas[i]);
    game.outcome = outcome;
  }

  /** ROUND_RESULT of a CORRECT or WRONG round: TOGETHER lets anyone in the room flip it, TEAMS and SOLO only the host. */
  canRegrade({ playerId }: { playerId: string }): boolean {
    const game = this.game;
    if (!game || this.phase !== InterferencePhase.ROUND_RESULT) return false;
    if (game.outcome !== RoundOutcome.CORRECT && game.outcome !== RoundOutcome.WRONG) return false;
    if (game.mode !== InterferenceMode.TOGETHER) return playerId === this.hostId;
    const player = this.players.get(playerId);
    return !!player && !player.removed;
  }

  /** Flips the verdict and re scores the round. Leaves the guess, resultAt and the round index alone. */
  regrade({ playerId, correct }: { playerId: string; correct: boolean }): boolean {
    const game = this.game;
    if (!game || !this.canRegrade({ playerId })) return false;
    const outcome = correct ? RoundOutcome.CORRECT : RoundOutcome.WRONG;
    if (outcome === game.outcome) return false;
    this.settleScores({ game, outcome });
    game.regradedBy = playerId;
    this.touch();
    return true;
  }

  /**
   * SOLO points (SOLO_POINTS): correct pays the guesser and every constructive giver with a clue, wrong pays every destructive clue giver
   * with a clue, a timeout pays nobody. No clue, no points; removed players score nothing.
   */
  private soloDeltas({
    game,
    outcome,
  }: {
    game: InterferenceGameState;
    outcome: RoundOutcome;
  }): Record<string, number> {
    const deltas: Record<string, number> = {};
    for (const id of [game.guesserId, ...game.participantIds]) {
      const p = this.players.get(id);
      if (p && !p.removed) deltas[id] = 0;
    }
    const award = ({ ids, points }: { ids: string[]; points: number }) => {
      for (const id of ids) if (id in deltas) deltas[id] += points;
    };
    const authors = new Set(game.clues.map((c) => c.authorId));
    const cluers = game.participantIds.filter((id) => authors.has(id));
    if (outcome === RoundOutcome.CORRECT) {
      award({ ids: [game.guesserId], points: SOLO_POINTS.correctGuesser });
      award({ ids: cluers.filter((id) => !game.destructiveIds.includes(id)), points: SOLO_POINTS.correctConstructive });
    } else if (outcome === RoundOutcome.WRONG) {
      award({ ids: cluers.filter((id) => game.destructiveIds.includes(id)), points: SOLO_POINTS.wrongDestructive });
    }
    return deltas;
  }

  isLastRound(): boolean {
    return !!this.game && this.game.roundIndex + 1 >= this.game.totalRounds;
  }

  /** SOLO: every active player, highest score first, ties by name. Empty in other modes. */
  private soloStandings(): PlayerScore[] {
    const game = this.game!;
    if (game.mode !== InterferenceMode.SOLO) return [];
    return this.getActivePlayers()
      .map((p) => ({ playerId: p.id, name: p.name, score: game.playerScores[p.id] ?? 0 }))
      .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  }

  /** SOLO: every active player tied for the top score. Empty in other modes. */
  private winnerIds(): string[] {
    const standings = this.soloStandings();
    if (standings.length === 0) return [];
    return standings.filter((s) => s.score === standings[0].score).map((s) => s.playerId);
  }

  /** TEAMS: every team tied for the top score. Other modes: none. */
  private winningTeams(): number[] {
    const game = this.game!;
    if (game.mode !== InterferenceMode.TEAMS) return [];
    const top = Math.max(...game.scores);
    return game.scores.flatMap((s, i) => (s === top ? [i] : []));
  }

  /** ROUND_RESULT: votes for the next round, or the final scores. Ignored (not queued) until RESULT_HOLD_MS has passed. */
  voteNextRound({ playerId, ready = true }: { playerId: string; ready?: boolean }): boolean {
    const game = this.game;
    if (!game || this.phase !== InterferencePhase.ROUND_RESULT) return false;
    if (Date.now() < (game.resultAt ?? 0) + RESULT_HOLD_MS) return false;
    return this.castStepVote({ playerId, ready });
  }

  private advancePastResult(): void {
    const game = this.game!;
    this.clearTimer();
    if (this.isLastRound()) {
      this.phase = InterferencePhase.GAME_OVER;
      this.touch();
      return;
    }
    game.roundIndex += 1;
    this.startRound();
  }

  /**
   * Re checks progress after a disconnect, reconnect, or removal. SOLO first recounts the game length, since only
   * connected players' owed turns count. Voids the round at once only if the guesser was removed (a disconnected
   * guesser stays guesser, and GUESSING waits for them). Advances of any other phase that hinge on disconnected players
   * start (or cancel) the disconnect grace instead of acting at once. Returns whether the phase changed.
   */
  reconcile(): boolean {
    if (this.game && this.isGameActive() && this.game.mode === InterferenceMode.SOLO) {
      this.game.totalRounds = this.soloTotalRounds(this.game);
    }
    const before = this.phase;
    if (this.phase === InterferencePhase.ROUND_RESULT) this.recheckStepVote();
    if (!ROUND_PHASES.includes(this.phase) || !this.game) return this.phase !== before;
    const guesser = this.players.get(this.game.guesserId);
    if (!guesser || guesser.removed) {
      this.finishRound({ outcome: RoundOutcome.VOID, guess: null, voidReason: VoidReason.GUESSER_REMOVED });
      return true;
    }
    if (this.phase === InterferencePhase.CLUING) this.checkCluingComplete();
    else if (this.phase === InterferencePhase.REVIEW) this.recheckStepVote();
    return this.phase !== before;
  }

  /**
   * A player came back: drop any running grace and re evaluate (a grace restarts if others are still away). In SOLO
   * the recount in reconcile gives an offline player their owed turns back if they were dealt into this round; a
   * leaver who rejoins by name, like a joiner, counts from the next round start.
   */
  handlePlayerReconnected(): void {
    this.clearGrace();
    this.reconcile();
  }

  // -------------------------------------------------------------------------
  // Timers
  // -------------------------------------------------------------------------

  private startTimer({ seconds }: { seconds: number }): void {
    const game = this.game!;
    this.clearTimer();
    if (seconds <= 0) return;
    game.timerEnd = Date.now() + seconds * 1000;
    game.timerSeconds = seconds;
    this.scheduleTimer({ delayMs: seconds * 1000 });
  }

  private scheduleTimer({ delayMs }: { delayMs: number }): void {
    this.timer = setTimeout(() => {
      this.timer = null;
      if (!this.handleTimerExpired()) return;
      this.onStateChanged?.();
    }, delayMs);
  }

  /**
   * CLUING expiry ends cluing. GUESSING expiry is a TIMEOUT, whether the guesser is online or not. Returns whether
   * anything changed.
   */
  handleTimerExpired(): boolean {
    if (!this.game) return false;
    if (this.phase === InterferencePhase.CLUING) {
      this.endCluing();
      return true;
    }
    if (this.phase === InterferencePhase.GUESSING) {
      this.finishRound({ outcome: RoundOutcome.TIMEOUT, guess: null, voidReason: null });
      return true;
    }
    return false;
  }

  /**
   * Rebuild the phase timer and any disconnect grace after a server restart. An expired phase timer gets a short
   * grace; a disconnect grace gets at least its full length, since every player has to reconnect after a restart.
   */
  restoreTimer(): void {
    const game = this.game;
    if (!game) return;
    const end = game.timerEnd;
    if (end && (this.phase === InterferencePhase.CLUING || this.phase === InterferencePhase.GUESSING)) {
      const remaining = end - Date.now();
      this.scheduleTimer({ delayMs: remaining > 0 ? remaining : RESTORED_TIMER_GRACE_MS });
    }
    if (game.graceEnd && ROUND_PHASES.includes(this.phase)) {
      const delayMs = Math.max(game.graceEnd - Date.now(), DISCONNECT_GRACE_MS);
      game.graceEnd = Date.now() + delayMs;
      this.scheduleGrace({ delayMs });
    }
  }

  /** Starts the disconnect grace unless one is already running. */
  private startGrace(): void {
    const game = this.game!;
    if (this.graceTimer) return;
    game.graceEnd = Date.now() + DISCONNECT_GRACE_MS;
    this.scheduleGrace({ delayMs: DISCONNECT_GRACE_MS });
  }

  private scheduleGrace({ delayMs }: { delayMs: number }): void {
    this.graceTimer = setTimeout(() => {
      this.graceTimer = null;
      if (this.game) this.game.graceEnd = null;
      const before = this.phase;
      if (this.phase === InterferencePhase.CLUING) this.checkCluingComplete({ graceElapsed: true });
      else this.recheckStepVote({ graceElapsed: true });
      if (this.phase !== before) this.onStateChanged?.();
    }, delayMs);
  }

  private clearGrace(): void {
    if (this.graceTimer) clearTimeout(this.graceTimer);
    this.graceTimer = null;
    if (this.game) this.game.graceEnd = null;
  }

  /** Clears the phase timer and the disconnect grace (every phase change goes through here). */
  override clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.clearGrace();
    if (!this.game) return;
    this.game.timerEnd = null;
    this.game.timerSeconds = null;
  }

  hasRunningGrace(): boolean {
    return this.graceTimer !== null;
  }

  hasRunningTimer(): boolean {
    return this.timer !== null;
  }

  // -------------------------------------------------------------------------
  // Views
  // -------------------------------------------------------------------------

  private clueViewWithAuthor(clue: ClueRecord): ClueView {
    const author = this.players.get(clue.authorId);
    const view: ClueView = {
      text: clue.text,
      cancelled: clue.cancelled,
      authorId: clue.authorId,
      authorName: author?.name ?? '',
      authorTeam: clue.authorTeam,
    };
    if (clue.toggledBy !== null) view.toggledByName = this.players.get(clue.toggledBy)?.name ?? '';
    return view;
  }

  /** The guesser's GUESSING view: author fields only when the setting shows them, and never who toggled what. */
  private guesserClueView(clue: ClueRecord): ClueView {
    if (!this.settings.showClueAuthors) return { text: clue.text, cancelled: false };
    const { toggledByName: _hidden, ...view } = this.clueViewWithAuthor(clue);
    return view;
  }

  private roleOf({ playerId }: { playerId: string }): InterferenceRole {
    const game = this.game!;
    if (playerId === game.guesserId) return InterferenceRole.GUESSER;
    if (game.participantIds.includes(playerId)) return InterferenceRole.CLUE_GIVER;
    return InterferenceRole.SPECTATOR;
  }

  /** Every clue with its author, for the clue givers' review and the reveal: near matches listed together. */
  private cluesWithAuthors(): ClueView[] {
    const clues = this.game!.clues;
    return nearMatchOrder(clues.map((c) => c.text)).map((i) => this.clueViewWithAuthor(clues[i]));
  }

  private cluesFor({ role }: { role: InterferenceRole }): ClueView[] | null {
    const game = this.game!;
    if (this.phase === InterferencePhase.CLUING) return null;
    if (role === InterferenceRole.SPECTATOR && ROUND_PHASES.includes(this.phase)) return null;
    const isGuesser = role === InterferenceRole.GUESSER;
    if (this.phase === InterferencePhase.REVIEW && isGuesser) return null;
    if (this.phase === InterferencePhase.GUESSING && isGuesser) {
      return game.clues
        .filter((c) => !c.cancelled)
        .map((c) => this.guesserClueView(c))
        .sort(byNormalizedText);
    }
    return this.cluesWithAuthors();
  }

  getViewFor({ playerId }: { playerId: string }): InterferenceGameView | null {
    const game = this.game;
    if (!game || this.phase === InterferencePhase.LOBBY) return null;
    const role = this.roleOf({ playerId });
    const isGuesser = role === InterferenceRole.GUESSER;
    const revealed = this.phase === InterferencePhase.ROUND_RESULT || this.phase === InterferencePhase.GAME_OVER;
    const guesser = this.players.get(game.guesserId);
    const myClue = game.clues.find((c) => c.authorId === playerId);

    const participants: ParticipantStatus[] = game.participantIds.flatMap((id) => {
      const p = this.players.get(id);
      if (!p || p.removed) return [];
      return [
        {
          playerId: id,
          name: p.name,
          team: p.team,
          required: this.isRequired({ playerId: id }),
          clueState: this.clueStateOf({ playerId: id }),
          connected: p.connected,
        },
      ];
    });

    return {
      phase: this.phase as InterferenceGameView['phase'],
      mode: game.mode,
      teamCount: game.teamCount,
      roundNumber: game.roundIndex + 1,
      totalRounds: game.totalRounds,
      isLastRound: this.isLastRound(),
      myRole: role,
      guesserId: game.guesserId,
      guesserName: guesser?.name ?? '',
      guesserTeam: game.guesserTeam,
      timerEnd: game.timerEnd,
      timerSeconds: game.timerSeconds,
      scores: [...game.scores],
      isDestructive:
        game.mode === InterferenceMode.SOLO &&
        !revealed &&
        role === InterferenceRole.CLUE_GIVER &&
        game.destructiveIds.includes(playerId),
      destructiveCount: game.destructiveCount,
      standings: this.soloStandings(),
      secretWord: role === InterferenceRole.CLUE_GIVER || revealed ? game.word : null,
      participants,
      myClue: myClue?.text ?? null,
      myClueState: role === InterferenceRole.CLUE_GIVER ? this.clueStateOf({ playerId }) : null,
      clues: this.cluesFor({ role }),
      clueCount: game.clues.length,
      canToggle: this.canToggle({ playerId }),
      canLockIn: this.canLockIn({ playerId }),
      stepVote: this.stepVoteFor({ playerId }),
      canGuess: this.phase === InterferencePhase.GUESSING && isGuesser,
      canRegrade: this.canRegrade({ playerId }),
      result: revealed
        ? {
            word: game.word,
            guess: game.guess,
            outcome: game.outcome!,
            voidReason: game.voidReason,
            clues: this.cluesWithAuthors(),
            scoreDeltas: [...game.scoreDeltas],
            destructiveIds: [...game.destructiveIds],
            playerDeltas: { ...game.playerDeltas },
            regradedByName: game.regradedBy === null ? null : (this.players.get(game.regradedBy)?.name ?? ''),
          }
        : null,
      final:
        this.phase === InterferencePhase.GAME_OVER
          ? {
              scores: [...game.scores],
              rating:
                game.mode === InterferenceMode.TOGETHER
                  ? ratingFor({ score: game.scores[0], rounds: game.totalRounds })
                  : null,
              winningTeams: this.winningTeams(),
              winnerIds: this.winnerIds(),
            }
          : null,
    };
  }
}
