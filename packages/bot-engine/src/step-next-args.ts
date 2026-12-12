import { parseArgs } from 'node:util';

export interface StepNextOptions {
  /** How many held actions to release, oldest first. null releases all of them. */
  count: number | null;
  /** Which stepping session to talk to when several run. */
  roomCode: string | null;
}

export const STEP_NEXT_USAGE = `Usage:
  pnpm run bots:next              release every held bot action
  pnpm run bots:next -- 1         release only the oldest held action (any number works)
  pnpm run bots:next -- --room ABCD   pick the session when several stepping bots processes run`;

/** Parses `bots:next` argv (without the node and script entries). */
export function parseStepNextArgs(argv: string[]): StepNextOptions {
  const args = argv[0] === '--' ? argv.slice(1) : argv;
  const { values, positionals } = parseArgs({
    args,
    strict: true,
    allowPositionals: true,
    options: { room: { type: 'string' } },
  });
  if (positionals.length > 1) throw new Error(`expected at most one count, got: ${positionals.join(' ')}`);
  const roomCode = values.room ? values.room.toUpperCase() : null;
  if (positionals.length === 0) return { count: null, roomCode };
  const count = Number(positionals[0]);
  if (!Number.isInteger(count) || count < 1)
    throw new Error(`count must be a positive integer, got "${positionals[0]}"`);
  return { count, roomCode };
}
