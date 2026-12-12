import { parseArgs } from 'node:util';
import { defaultServerUrl } from './game-server-ports.js';

export const DEFAULT_BOT_COUNT = 4;
export const DEFAULT_SOLO_TIMEOUT_SECONDS = 120;
export const DEFAULT_STALL_SECONDS = 20;

export interface CliOptions {
  game: string;
  url: string;
  count: number;
  solo: boolean;
  /** Required unless solo. */
  roomCode: string | null;
  fast: boolean;
  seed: number;
  timeoutMs: number;
  stallMs: number;
  namePrefix: string;
  /** Repeated `--opt key=value`, forwarded to the strategy factory. */
  strategyOptions: Record<string, string>;
  /** Hold every bot action until `pnpm run bots:next` (or Enter) releases it. Fill mode only. */
  step: boolean;
  /** Step mode control server port on 127.0.0.1. 0 lets the OS pick one. */
  controlPort: number;
  /** Multiplies every bot delay. 1 is normal speed. */
  slow: number;
}

export const CLI_USAGE = `Usage:
  pnpm run bots -- --game <name> --room ABCD [--count 4] [--url http://localhost:4070] [--fast] [--seed n]
  pnpm run bots -- --game <name> --room ABCD --step [--count 4] [--control-port n]
  pnpm run bots -- --game <name> --solo [--count 4] [--fast] [--seed n] [--timeout 120] [--stall 20]

Flags:
  --game         game name from the strategy registry (required)
  --room         room code to fill (required unless --solo)
  --solo         create a room with a host bot and play a bots-only game to the end
  --count        number of bots (default ${DEFAULT_BOT_COUNT})
  --url          game server url (default: the game's local dev port)
  --fast         near zero delays, for smoke tests
  --seed         RNG seed for reproducible runs (default: current time)
  --timeout      solo only: fail after this many seconds (default ${DEFAULT_SOLO_TIMEOUT_SECONDS})
  --stall        solo only: fail when no event arrives for this many seconds (default ${DEFAULT_STALL_SECONDS})
  --name-prefix  bot name prefix, names are "<prefix> 1", "<prefix> 2", ... (default Bot)
  --opt          strategy option as key=value, repeatable (see the package README per game)
  --step         hold every bot action until \`pnpm run bots:next\` or Enter releases it (not with --solo)
  --control-port step only: port of the 127.0.0.1 control server (default: any free port)
  --slow         multiply every bot delay by this factor, for example 3`;

function positiveInt({ flag, value }: { flag: string; value: string }): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) throw new Error(`--${flag} must be a positive integer, got "${value}"`);
  return parsed;
}

function parseStrategyOptions(pairs: string[]): Record<string, string> {
  const options: Record<string, string> = {};
  for (const pair of pairs) {
    const separator = pair.indexOf('=');
    if (separator < 1) throw new Error(`--opt must look like key=value, got "${pair}"`);
    options[pair.slice(0, separator)] = pair.slice(separator + 1);
  }
  return options;
}

function positiveNumber({ flag, value }: { flag: string; value: string }): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) throw new Error(`--${flag} must be a positive number, got "${value}"`);
  return parsed;
}

/** Parses CLI argv (without the node and script entries). Throws with a readable message on bad input. */
export function parseCliArgs({ argv, now }: { argv: string[]; now: number }): CliOptions {
  // pnpm forwards the `--` separator from `pnpm run bots -- ...`.
  const args = argv[0] === '--' ? argv.slice(1) : argv;
  const { values } = parseArgs({
    args,
    strict: true,
    options: {
      game: { type: 'string' },
      room: { type: 'string' },
      solo: { type: 'boolean', default: false },
      count: { type: 'string', default: String(DEFAULT_BOT_COUNT) },
      url: { type: 'string' },
      fast: { type: 'boolean', default: false },
      seed: { type: 'string' },
      timeout: { type: 'string', default: String(DEFAULT_SOLO_TIMEOUT_SECONDS) },
      stall: { type: 'string', default: String(DEFAULT_STALL_SECONDS) },
      'name-prefix': { type: 'string', default: 'Bot' },
      opt: { type: 'string', multiple: true, default: [] },
      step: { type: 'boolean', default: false },
      'control-port': { type: 'string' },
      slow: { type: 'string', default: '1' },
    },
  });
  if (!values.game) throw new Error('--game is required');
  if (!values.solo && !values.room) throw new Error('--room is required unless --solo is set');
  if (values.solo && values.room) throw new Error('--room and --solo cannot be combined');
  if (values.step && values.solo) throw new Error('--step cannot be combined with --solo');
  if (values['control-port'] !== undefined && !values.step) throw new Error('--control-port needs --step');
  const seed = values.seed === undefined ? now : Number(values.seed);
  if (!Number.isInteger(seed)) throw new Error(`--seed must be an integer, got "${values.seed}"`);

  return {
    game: values.game,
    url: values.url ?? defaultServerUrl(values.game),
    count: positiveInt({ flag: 'count', value: values.count }),
    solo: values.solo,
    roomCode: values.room ? values.room.toUpperCase() : null,
    fast: values.fast,
    seed,
    timeoutMs: positiveInt({ flag: 'timeout', value: values.timeout }) * 1000,
    stallMs: positiveInt({ flag: 'stall', value: values.stall }) * 1000,
    namePrefix: values['name-prefix'],
    strategyOptions: parseStrategyOptions(values.opt),
    step: values.step,
    controlPort:
      values['control-port'] === undefined ? 0 : positiveInt({ flag: 'control-port', value: values['control-port'] }),
    slow: positiveNumber({ flag: 'slow', value: values.slow }),
  };
}
