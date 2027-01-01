import {
  ClueState,
  InterferenceEvent,
  InterferenceMode,
  InterferencePhase,
  InterferenceRole,
  MIN_PLAYERS_PER_TEAM,
  RESULT_HOLD_MS,
  SETTINGS_BOUNDS,
  validateClue,
  type InterferenceGameView,
  type InterferencePlayerDTO,
  type InterferenceRoomDTO,
  type InterferenceSettings,
  type NumberBounds,
  type ParticipantStatus,
  type RejoinedPayload,
} from '@games/interference-shared';
import { applyLobbyEvent, isRoomEntryEvent } from '../lobby-state.js';
import type { Rng } from '../rng.js';
import type { BotAction, BotDecisionInput, BotIdentity, BotStrategy, StrategyOptions } from '../strategy.js';

/** Generic one word clues. Never the secret word: each pick is checked with validateClue first. */
export const INTERFERENCE_CLUE_POOL = [
  'big',
  'small',
  'round',
  'old',
  'new',
  'fast',
  'slow',
  'soft',
  'hard',
  'bright',
  'dark',
  'loud',
  'quiet',
  'warm',
  'cold',
  'wet',
  'dry',
  'heavy',
  'light',
  'tall',
  'outside',
  'inside',
  'home',
  'city',
  'water',
  'metal',
  'wood',
  'paper',
  'food',
  'tool',
  'game',
  'music',
  'color',
  'animal',
  'machine',
  'party',
  'summer',
  'winter',
  'morning',
  'night',
] as const;

export interface InterferenceBotOptions {
  /** Solo host only: game mode it sets in the lobby. */
  gameMode: InterferenceMode;
  /** Solo host only: team count in TEAMS mode. */
  teamCount: number;
  /** Solo host only: rounds in TOGETHER mode, turns per team in TEAMS mode, turns each in SOLO (capped at its max). */
  rounds: number;
  /** Solo host only: SOLO destructive clue givers per round, 0 = Auto. */
  destructiveCount: number;
  /** Solo host only: clue timer seconds (0 = off). */
  clueTimerSeconds: number;
  /** Solo host only: guess timer seconds (0 = off). */
  guessTimerSeconds: number;
  /** Fill only: how long bots wait before locking in when a human could lock in. */
  reviewDelayMs: number;
  /** Fill only: how long a bot waits on the result screen before advancing when a human is in the room. */
  resultDelayMs: number;
}

export const DEFAULT_INTERFERENCE_BOT_OPTIONS: InterferenceBotOptions = {
  gameMode: InterferenceMode.TOGETHER,
  teamCount: 2,
  rounds: 2,
  destructiveCount: 0,
  clueTimerSeconds: SETTINGS_BOUNDS.clueTimerSeconds.min,
  guessTimerSeconds: SETTINGS_BOUNDS.guessTimerSeconds.min,
  reviewDelayMs: 20_000,
  resultDelayMs: 12_000,
};

/** Some clue givers copy a shared clue so the human sees pre cancelled duplicates in REVIEW. */
const DUPLICATE_CLUE_CHANCE = 0.35;
/** Optional opponents (TEAMS) skip this often, so both skip and submit show up. */
const OPPONENT_SKIP_CHANCE = 0.3;
/** SOLO destructive bots copy the shared clue this often (to cancel it), else plant a decoy. */
const DESTRUCTIVE_COPY_CHANCE = 0.5;

export interface InterferenceBotState {
  room: InterferenceRoomDTO | null;
  /** Latest per player view. null in LOBBY. */
  view: InterferenceGameView | null;
  /** Count of `settings:updated` events seen. Part of the team join key, so a team count changed and changed back
   * (which unassigns bots) gets a fresh key instead of colliding with the first join. */
  settingsVersion: number;
  /** Count of host changes seen. Part of the host handback key, so a second handback to the same human is not deduped. */
  hostVersion: number;
  /** Count of changes to this bot's own team. Part of the team join key, so a rejoin after any move gets a fresh key. */
  teamVersion: number;
  /**
   * Count of games seen starting in this room (a view arriving after LOBBY or GAME_OVER). Scopes every per round key,
   * because the scheduler only forgets keys on room entry and Play Again restarts at round 1.
   */
  gameNumber: number;
}

/** Stable string hash, so every bot that sees the same word picks the same shared clue. */
function hashWord(text: string): number {
  let hash = 0;
  for (const char of text) hash = (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0;
  return hash;
}

/** A pool clue that is valid for the word. Sometimes the shared one, so several bots collide. */
export function chooseClue({ secretWord, rng }: { secretWord: string; rng: Rng }): string {
  const valid = validPoolClues(secretWord);
  if (rng.chance(DUPLICATE_CLUE_CHANCE)) return sharedClue({ secretWord, valid });
  return rng.pick(valid);
}

function validPoolClues(secretWord: string): string[] {
  return INTERFERENCE_CLUE_POOL.filter((text) => validateClue({ text, secretWord }) === null);
}

/** The clue constructive bots copy for this word, so a match cancels it. */
function sharedClue({ secretWord, valid }: { secretWord: string; valid: string[] }): string {
  return valid[hashWord(secretWord.toLowerCase()) % valid.length];
}

/**
 * SOLO destructive bot: half the time copy the shared clue constructive bots also use, so it cancels; otherwise a random pool word
 * as a decoy. Either way it is a valid clue, sent with the same label a constructive clue gets.
 */
export function chooseDestructiveClue({ secretWord, rng }: { secretWord: string; rng: Rng }): string {
  const valid = validPoolClues(secretWord);
  if (rng.chance(DESTRUCTIVE_COPY_CHANCE)) return sharedClue({ secretWord, valid });
  return rng.pick(valid);
}

function hasValidTeam({ player, teamCount }: { player: InterferencePlayerDTO; teamCount: number }): boolean {
  return player.team !== null && player.team < teamCount;
}

/**
 * Team for every connected bot. Humans keep the team they picked. The ideal deal puts bots greedily into the smallest
 * team in join order (ties to the lowest index), which fixes how many bots each team gets. Bots then keep their current
 * team while it still has room in that count (join order), and the rest take their ideal team, or the first team with
 * room. So joins that land in any order, or a human picking a team late, move a bot only when balance needs it.
 */
export function planTeams({
  players,
  teamCount,
  botIds,
}: {
  players: InterferencePlayerDTO[];
  teamCount: number;
  botIds: Set<string>;
}): Map<string, number> {
  const connected = players.filter((p) => p.connected);
  const humans = connected.filter((p) => !botIds.has(p.id) && hasValidTeam({ player: p, teamCount }));
  const bots = connected.filter((p) => botIds.has(p.id));
  const sizes = Array.from({ length: teamCount }, (_, team) => humans.filter((p) => p.team === team).length);
  const ideal = new Map<string, number>();
  const room = new Array<number>(teamCount).fill(0);
  for (const bot of bots) {
    const team = sizes.indexOf(Math.min(...sizes));
    sizes[team] += 1;
    room[team] += 1;
    ideal.set(bot.id, team);
  }
  const plan = new Map<string, number>();
  for (const bot of bots) {
    if (!hasValidTeam({ player: bot, teamCount }) || room[bot.team as number] === 0) continue;
    room[bot.team as number] -= 1;
    plan.set(bot.id, bot.team as number);
  }
  for (const bot of bots.filter((p) => !plan.has(p.id))) {
    const preferred = ideal.get(bot.id) as number;
    const team = room[preferred] > 0 ? preferred : room.findIndex((left) => left > 0);
    room[team] -= 1;
    plan.set(bot.id, team);
  }
  return plan;
}

function desiredSettings(options: InterferenceBotOptions): Partial<InterferenceSettings> {
  return {
    mode: options.gameMode,
    teamCount: options.teamCount,
    rounds: options.rounds,
    turnsPerTeam: options.rounds,
    // Clamped, or settingsApplied would never match for rounds above the SOLO max and the host would never start.
    turnsPerPlayer: Math.min(options.rounds, SETTINGS_BOUNDS.turnsPerPlayer.max),
    destructiveCount: options.destructiveCount,
    clueTimerSeconds: options.clueTimerSeconds,
    guessTimerSeconds: options.guessTimerSeconds,
  };
}

function settingsApplied({
  settings,
  options,
}: {
  settings: InterferenceSettings;
  options: InterferenceBotOptions;
}): boolean {
  return Object.entries(desiredSettings(options)).every(
    ([field, value]) => settings[field as keyof InterferenceSettings] === value,
  );
}

function readyToStart({ room, swarmSize }: { room: InterferenceRoomDTO; swarmSize: number }): boolean {
  const connected = room.players.filter((p) => p.connected);
  if (connected.length < swarmSize) return false;
  const { mode, teamCount } = room.settings;
  if (mode !== InterferenceMode.TEAMS) return true;
  if (!connected.every((player) => hasValidTeam({ player, teamCount }))) return false;
  return Array.from({ length: teamCount }, (_, team) => connected.filter((p) => p.team === team).length).every(
    (size) => size >= MIN_PLAYERS_PER_TEAM,
  );
}

/** Participants whose vote counts for lock in: anyone outside TEAMS, the guesser's team in TEAMS unless none is connected. */
export function lockInEligible(view: InterferenceGameView): ParticipantStatus[] {
  const connected = view.participants.filter((p) => p.connected);
  if (view.mode !== InterferenceMode.TEAMS) return connected;
  const team = connected.filter((p) => p.team === view.guesserTeam);
  return team.length > 0 ? team : connected;
}

interface DecideContext extends BotDecisionInput<InterferenceBotState> {
  room: InterferenceRoomDTO;
  options: InterferenceBotOptions;
  botIds: Set<string>;
}

/** In TEAMS mode a bot moves to its planned team. Runs in LOBBY and GAME_OVER, where team:join is allowed. */
function decideTeamJoin({ room, me, botIds, state }: DecideContext): BotAction[] {
  if (room.settings.mode !== InterferenceMode.TEAMS) return [];
  const { teamCount } = room.settings;
  const team = planTeams({ players: room.players, teamCount, botIds }).get(me.playerId);
  const current = room.players.find((p) => p.id === me.playerId)?.team ?? null;
  if (team === undefined || team === current) return [];
  const { gameNumber, settingsVersion, teamVersion } = state;
  return [
    {
      event: InterferenceEvent.TeamJoin,
      payload: { team },
      // Any move of this bot bumps teamVersion, so a plan that flips and flips back always gets a fresh key.
      key: `team:${gameNumber}:${settingsVersion}:${teamVersion}:${current}>${team}`,
      auto: true,
      label: `join team ${team + 1}`,
    },
  ];
}

/**
 * Fill mode: the server hands host to a bot when the human host reloads and never gives it back. A bot that finds
 * itself host hands it to the earliest joined connected human, so the human can start the next game.
 */
export function decideHostHandback({ room, me, mode, botIds, state }: DecideContext): BotAction[] {
  if (mode !== 'fill' || room.hostId !== me.playerId) return [];
  const human = room.players.find((p) => p.connected && !botIds.has(p.id));
  if (!human) return [];
  return [
    {
      event: InterferenceEvent.HostTransfer,
      payload: { targetId: human.id },
      key: `host:${human.id}:${state.hostVersion}`,
      auto: true,
      label: `hand host back to ${human.name}`,
    },
  ];
}

function decideLobby(context: DecideContext): BotAction[] {
  const { room, me, mode, swarmSize, options, state } = context;
  const isSoloHost = mode === 'solo' && room.hostId === me.playerId;
  if (isSoloHost && !settingsApplied({ settings: room.settings, options })) {
    return [
      {
        event: InterferenceEvent.SettingsUpdate,
        payload: desiredSettings(options),
        key: 'settings',
        label: 'apply settings',
      },
    ];
  }
  const teamJoin = decideTeamJoin(context);
  if (teamJoin.length > 0) return teamJoin;
  if (!isSoloHost || !readyToStart({ room, swarmSize })) return [];
  return [{ event: InterferenceEvent.GameStart, key: `start:${state.gameNumber}`, label: 'start the game' }];
}

/** Key for a once per round action, scoped to the game so Play Again does not dedupe round 1 of the next game. */
function roundKey({
  action,
  state,
  view,
}: {
  action: string;
  state: InterferenceBotState;
  view: InterferenceGameView;
}): string {
  return `${action}:${state.gameNumber}:${view.roundNumber}`;
}

function decideCluing({ view, me, rng, state }: DecideContext & { view: InterferenceGameView }): BotAction[] {
  if (view.myRole !== InterferenceRole.CLUE_GIVER || view.myClueState !== ClueState.PENDING) return [];
  const key = roundKey({ action: 'clue', state, view });
  const mine = view.participants.find((p) => p.playerId === me.playerId) as ParticipantStatus;
  if (!mine.required && rng.chance(OPPONENT_SKIP_CHANCE))
    return [{ event: InterferenceEvent.ClueSkip, key, label: 'skip clue' }];
  const secretWord = view.secretWord as string;
  const text = view.isDestructive ? chooseDestructiveClue({ secretWord, rng }) : chooseClue({ secretWord, rng });
  return [{ event: InterferenceEvent.ClueSubmit, payload: { text }, key, label: `submit clue "${text}"` }];
}

/**
 * Bots never toggle. Every eligible bot votes to lock in: promptly when no connected human is in the round or once
 * anyone has voted, else after reviewDelayMs, so a human gets to use the toggles first.
 */
function decideReview({ view, options, botIds, state }: DecideContext & { view: InterferenceGameView }): BotAction[] {
  if (!view.canLockIn) return [];
  if (view.stepVote!.voted) return [];
  const voting = view.stepVote!.votes > 0;
  const humanCanLock = lockInEligible(view).some((p) => !botIds.has(p.playerId));
  // Clue givers toggle in REVIEW (TOGETHER and SOLO: all of them; TEAMS: the guessing team). Waiting for any connected human
  // participant covers both.
  const humanCanToggle = view.participants.some((p) => p.connected && !botIds.has(p.playerId));
  const delayMs = humanCanToggle && !voting ? options.reviewDelayMs : undefined;
  const label = `vote to lock in round ${view.roundNumber}${humanCanLock ? ' (or vote yourself in the browser)' : ''}`;
  const key = roundKey({ action: voting ? 'lock-along' : 'lock', state, view });
  return [{ event: InterferenceEvent.ReviewLock, key, delayMs, revalidate: true, label }];
}

/** What a bot guesser says when no clue survived: there is no pass, so it takes a shot in the dark. */
export const NO_CLUE_GUESS = 'static';

/** Bot guessers cannot see the word: they guess the first surviving clue, or NO_CLUE_GUESS when none survived. */
function decideGuessing({ view, state }: DecideContext & { view: InterferenceGameView }): BotAction[] {
  if (!view.canGuess) return [];
  const key = roundKey({ action: 'guess', state, view });
  const text = view.clues?.[0]?.text ?? NO_CLUE_GUESS;
  return [{ event: InterferenceEvent.GuessSubmit, payload: { text }, key, label: `guess "${text}"` }];
}

/** Slack on top of RESULT_HOLD_MS, so a bot's Next never lands just before the server stops ignoring it. */
const RESULT_HOLD_SLACK_MS = 250;

/**
 * Every bot votes to move on: promptly when no human is connected or once anyone has voted, else after resultDelayMs.
 * Never before the result hold ends: the server ignores an earlier vote.
 */
function decideRoundResult({
  view,
  room,
  options,
  botIds,
  state,
}: DecideContext & { view: InterferenceGameView }): BotAction[] {
  const connected = room.players.filter((p) => p.connected);
  const vote = view.stepVote!;
  if (!vote.canVote || vote.voted) return [];
  const voting = vote.votes > 0;
  const humanPresent = connected.some((p) => !botIds.has(p.id));
  const delayMs = humanPresent && !voting ? options.resultDelayMs : undefined;
  const label = `vote for next round${humanPresent ? ' (or vote yourself in the browser)' : ''}`;
  const key = roundKey({ action: voting ? 'next-along' : 'next', state, view });
  const minDelayMs = RESULT_HOLD_MS + RESULT_HOLD_SLACK_MS;
  return [{ event: InterferenceEvent.RoundNext, key, delayMs, minDelayMs, revalidate: true, label }];
}

function decideInterference(context: DecideContext): BotAction[] {
  return [...decideHostHandback(context), ...decidePhase(context)];
}

function decidePhase(context: DecideContext): BotAction[] {
  const { view } = context.state;
  if (!view) return decideLobby(context);
  switch (view.phase) {
    case InterferencePhase.CLUING:
      return decideCluing({ ...context, view });
    case InterferencePhase.REVIEW:
      return decideReview({ ...context, view });
    case InterferencePhase.GUESSING:
      return decideGuessing({ ...context, view });
    case InterferencePhase.ROUND_RESULT:
      return decideRoundResult({ ...context, view });
    case InterferencePhase.GAME_OVER:
      return decideTeamJoin(context);
  }
}

function reduceInterferenceEvent({
  state,
  event,
  payload,
}: {
  state: InterferenceBotState;
  event: string;
  payload: unknown;
}): InterferenceBotState {
  if (event === 'room:rejoined' || event === 'room:mid-game-joined') {
    return { ...state, view: (payload as RejoinedPayload).game };
  }
  if (isRoomEntryEvent(event)) return { ...state, view: null };
  switch (event) {
    case InterferenceEvent.TeamUpdated: {
      if (!state.room) return state;
      const { players } = payload as { players: InterferencePlayerDTO[] };
      return { ...state, room: { ...state.room, players } };
    }
    case InterferenceEvent.GameState:
      return { ...state, view: payload as InterferenceGameView };
    case InterferenceEvent.SettingsUpdated:
      return { ...state, settingsVersion: state.settingsVersion + 1 };
    case InterferenceEvent.GameReset:
      return { ...state, room: (payload as { room: InterferenceRoomDTO }).room, view: null };
    default:
      return state;
  }
}

function teamOf({ state, me }: { state: InterferenceBotState; me: BotIdentity }): number | null {
  return state.room?.players.find((p) => p.id === me.playerId)?.team ?? null;
}

/** A game view arriving when there was none (LOBBY, fresh seat) or the last one was GAME_OVER: a new game began. */
function gameStarted({
  before,
  after,
}: {
  before: InterferenceGameView | null;
  after: InterferenceGameView | null;
}): boolean {
  if (!after || after.phase === InterferencePhase.GAME_OVER) return false;
  return !before || before.phase === InterferencePhase.GAME_OVER;
}

/**
 * Minimal Interference bots: they put in input wherever the game waits on a non human, so one person can walk the whole
 * flow. Clues, skips, guesses and team joins happen promptly. Steps a human can do (toggle, lock in, next round)
 * are left to the human: bots step in only when no human is eligible, or after a generous delay. In solo mode the
 * host bot applies the options as settings and the swarm plays to GAME_OVER.
 */
export function createInterferenceStrategy(
  overrides: Partial<InterferenceBotOptions> = {},
): BotStrategy<InterferenceBotState> {
  const options = { ...DEFAULT_INTERFERENCE_BOT_OPTIONS, ...overrides };
  /** Player ids of every bot sharing this instance (one per run), to tell bots from humans. */
  const botIds = new Set<string>();

  return {
    initialState: () => ({ room: null, view: null, settingsVersion: 0, hostVersion: 0, teamVersion: 0, gameNumber: 0 }),

    reduce: ({ state, event, payload, me }) => {
      botIds.add(me.playerId);
      const room = applyLobbyEvent({ room: state.room, event, payload });
      const next = reduceInterferenceEvent({ state: room === state.room ? state : { ...state, room }, event, payload });
      if (next === state) return state;
      return {
        ...next,
        hostVersion: next.hostVersion + (next.room?.hostId === state.room?.hostId ? 0 : 1),
        teamVersion: next.teamVersion + (teamOf({ state: next, me }) === teamOf({ state, me }) ? 0 : 1),
        gameNumber: next.gameNumber + (gameStarted({ before: state.view, after: next.view }) ? 1 : 0),
      };
    },

    decide: (input) => {
      const { room } = input.state;
      if (!room) return [];
      return decideInterference({ ...input, room, options, botIds });
    },

    isGameOver: (state) => state.view?.phase === InterferencePhase.GAME_OVER,
  };
}

// ---------------------------------------------------------------------------
// CLI options: --opt key=value
// ---------------------------------------------------------------------------

export const INTERFERENCE_OPTION_KEYS = [
  'mode',
  'teams',
  'rounds',
  'destructive',
  'clueTimer',
  'guessTimer',
  'reviewDelay',
  'resultDelay',
] as const;

function intInBounds({ key, value, bounds }: { key: string; value: string; bounds: NumberBounds }): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < bounds.min || parsed > bounds.max) {
    throw new Error(`--opt ${key} must be an integer from ${bounds.min} to ${bounds.max}, got "${value}"`);
  }
  return parsed;
}

function timerSeconds({ key, value, bounds }: { key: string; value: string; bounds: NumberBounds }): number {
  if (value === '0') return 0;
  return intInBounds({ key, value, bounds });
}

function seconds({ key, value }: { key: string; value: string }): number {
  return intInBounds({ key, value, bounds: { min: 0, max: 600 } }) * 1000;
}

/** Turns raw CLI pairs into options. Keys: see INTERFERENCE_OPTION_KEYS and the package README. */
export function parseInterferenceOptions(raw: StrategyOptions): Partial<InterferenceBotOptions> {
  const options: Partial<InterferenceBotOptions> = {};
  for (const [key, value] of Object.entries(raw)) {
    switch (key) {
      case 'mode': {
        const mode = Object.values(InterferenceMode).find((m) => m === value.toUpperCase());
        if (!mode) throw new Error(`--opt mode must be together, teams or solo, got "${value}"`);
        options.gameMode = mode;
        break;
      }
      case 'teams':
        options.teamCount = intInBounds({ key, value, bounds: SETTINGS_BOUNDS.teamCount });
        break;
      case 'rounds':
        options.rounds = intInBounds({ key, value, bounds: SETTINGS_BOUNDS.turnsPerTeam });
        break;
      case 'destructive':
        options.destructiveCount =
          value === '0' ? 0 : intInBounds({ key, value, bounds: SETTINGS_BOUNDS.destructiveCount });
        break;
      case 'clueTimer':
        options.clueTimerSeconds = timerSeconds({ key, value, bounds: SETTINGS_BOUNDS.clueTimerSeconds });
        break;
      case 'guessTimer':
        options.guessTimerSeconds = timerSeconds({ key, value, bounds: SETTINGS_BOUNDS.guessTimerSeconds });
        break;
      case 'reviewDelay':
        options.reviewDelayMs = seconds({ key, value });
        break;
      case 'resultDelay':
        options.resultDelayMs = seconds({ key, value });
        break;
      default:
        throw new Error(`Unknown interference option "${key}". Known: ${INTERFERENCE_OPTION_KEYS.join(', ')}`);
    }
  }
  return options;
}
