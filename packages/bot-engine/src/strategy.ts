import type { Rng } from './rng.js';

/** One socket emit a strategy wants a bot to make. */
export interface BotAction {
  event: string;
  payload?: unknown;
  /** Think time before emitting. Scaled by the timing profile. Omit for a random human delay. */
  delayMs?: number;
  /** Real time floor for the delay, never scaled by the timing profile. Use it to wait out a server side hold. */
  minDelayMs?: number;
  /** Decision key. An action whose key this bot already scheduled is dropped, so decide() can be called freely. */
  key?: string;
  /**
   * Re-run decide() on the latest state right before emitting, and drop the action unless that fresh decision still
   * contains this key. Use it for long delays a phase change can outdate. Needs a key.
   */
  revalidate?: boolean;
  /** Setup step (for example joining a team) that step mode emits right away instead of holding. */
  auto?: boolean;
  /** Human readable description for step mode, like `submit clue "river"`. Defaults to the event and payload. */
  label?: string;
}

/** What step mode prints for an action: its label, or the event and payload. */
export function describeAction(action: BotAction): string {
  if (action.label !== undefined) return action.label;
  if (action.payload === undefined) return action.event;
  return `${action.event} ${JSON.stringify(action.payload)}`;
}

/** fill: bots join a room a human is playing in. solo: bots create the room and play it alone. */
export type BotMode = 'fill' | 'solo';

export interface BotIdentity {
  playerId: string;
  name: string;
  roomCode: string;
  /** Position of this bot in its swarm, starting at 0. In solo mode bot 0 created the room. */
  index: number;
}

export interface BotEventInput<TState> {
  state: TState;
  event: string;
  payload: unknown;
  me: BotIdentity;
}

export interface BotDecisionInput<TState> {
  state: TState;
  me: BotIdentity;
  rng: Rng;
  mode: BotMode;
  /** Number of bots in the swarm. In solo mode this is the full player count. */
  swarmSize: number;
}

export interface BotStrategy<TState> {
  initialState(): TState;
  /** Fold one incoming socket event (lobby or game) into state. Return the same reference to ignore it. */
  reduce(input: BotEventInput<TState>): TState;
  /** Called after every state change. Must be safe to call repeatedly: give actions a key. */
  decide(input: BotDecisionInput<TState>): BotAction[];
  /** Solo runs end successfully once any bot reports game over. */
  isGameOver(state: TState): boolean;
}

/** Raw `--opt key=value` pairs from the CLI. */
export type StrategyOptions = Record<string, string>;

/**
 * Builds a strategy from CLI options. Called once per run, so every bot in a swarm shares the returned instance.
 * Throws on unknown or invalid options.
 */
export type StrategyFactory = (options: StrategyOptions) => BotStrategy<unknown>;

/** Factory for strategies that take no options. */
export function withoutOptions<TState>(strategy: BotStrategy<TState>): StrategyFactory {
  return (options) => {
    const keys = Object.keys(options);
    if (keys.length > 0) throw new Error(`This strategy takes no --opt options, got: ${keys.join(', ')}`);
    return strategy as BotStrategy<unknown>;
  };
}
