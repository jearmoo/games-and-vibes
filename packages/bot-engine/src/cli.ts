import { createInterface } from 'node:readline';
import { FAST_TIMING, HUMAN_TIMING, slowTiming } from './action-scheduler.js';
import { CLI_USAGE, parseCliArgs, type CliOptions } from './cli-args.js';
import {
  heldLine,
  releaseLines,
  startStepControl,
  statusLine,
  writeStepSession,
  type ReleaseResponse,
} from './step-control.js';
import { StepQueue } from './step-queue.js';
import { strategies } from './strategies/index.js';
import { runBots, runSolo } from './swarm.js';

const log = (line: string) => process.stdout.write(`[bots] ${line}\n`);
const print = (line: string) => process.stdout.write(`${line}\n`);

/** Gap between actions of one release, so the server sees them in the order they were held. */
const STEP_RELEASE_STAGGER_MS = 40;
/** After a release, how long the game gets to react before bots:next is told what the bots hold next. */
const STEP_SETTLE_MS = 400;
/** Quiet time after the last hold before the status line prints, so a burst of holds prints one line. */
const STEP_STATUS_QUIET_MS = 250;

function fail(message: string): never {
  console.error(`[bots] ${message}`);
  process.exit(1);
}

interface Stepping {
  queue: StepQueue;
  /** Removes the session file and stops the control server. */
  close: () => void;
  release: (count: number | null) => Promise<ReleaseResponse>;
}

/** Step mode: a queue the bots hold their actions in, a control server for bots:next, and the session file. */
async function startStepping(options: CliOptions): Promise<Stepping> {
  let statusTimer: ReturnType<typeof setTimeout> | undefined;
  let lastStatus = '';
  const printStatusSoon = () => {
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => {
      const status = statusLine(queue.pending);
      if (status !== lastStatus) print(status);
      lastStatus = status;
    }, STEP_STATUS_QUIET_MS);
  };
  const queue = new StepQueue({
    staggerMs: STEP_RELEASE_STAGGER_MS,
    onChange: (change) => {
      if (change.type === 'held') print(heldLine(change.held));
      else print(`[dropped] ${change.held.owner}: ${change.held.label} (no longer needed)`);
      printStatusSoon();
    },
  });
  const release = async (count: number | null): Promise<ReleaseResponse> => {
    const results = await queue.release({ count });
    const response: ReleaseResponse = {
      results: results.map(({ held, outcome }) => ({ owner: held.owner, label: held.label, outcome })),
      pending: [],
    };
    for (const line of releaseLines(response)) print(line);
    await new Promise((settled) => setTimeout(settled, STEP_SETTLE_MS));
    response.pending = queue.pending.map(({ owner, label }) => ({ owner, label }));
    printStatusSoon();
    return response;
  };
  const control = await startStepControl({ port: options.controlPort, release });
  const removeSession = writeStepSession({
    game: options.game,
    roomCode: options.roomCode as string,
    port: control.port,
    pid: process.pid,
  });
  // Covers every exit path, including fail() and the kicked exit below.
  process.on('exit', removeSession);
  log(`step mode: control server on 127.0.0.1:${control.port}`);
  return {
    queue,
    release,
    close: () => {
      removeSession();
      control.close();
    },
  };
}

/** Enter releases every held action, a number releases that many. Only when stdin is a terminal. */
function listenForKeys(stepping: Stepping): void {
  if (!process.stdin.isTTY) return;
  // No output stream: the terminal stays in line mode, so Ctrl+C still arrives as SIGINT.
  const keys = createInterface({ input: process.stdin });
  keys.on('line', (line) => {
    const text = line.trim();
    if (text === '') return void stepping.release(null);
    const count = Number(text);
    if (Number.isInteger(count) && count > 0) return void stepping.release(count);
    print('[step] press Enter to release every held action, or type a number to release that many');
  });
  log('press Enter to release every held action, or type a number and Enter to release that many');
}

async function main(options: CliOptions): Promise<void> {
  const createStrategy = strategies[options.game];
  if (!createStrategy) fail(`No bot strategy for "${options.game}". Known: ${Object.keys(strategies).join(', ')}`);
  const strategy = createStrategy(options.strategyOptions);
  const flags = [options.fast && 'fast', options.step && 'step', options.slow !== 1 && `slow x${options.slow}`];
  log(
    `${options.game} at ${options.url}, ${options.count} bot(s), seed ${options.seed}${flags
      .filter(Boolean)
      .map((flag) => `, ${flag}`)
      .join('')}`,
  );

  const baseTiming = options.fast || options.step ? FAST_TIMING : HUMAN_TIMING;
  const common = {
    url: options.url,
    strategy,
    count: options.count,
    seed: options.seed,
    namePrefix: options.namePrefix,
    timing: slowTiming({ timing: baseTiming, factor: options.slow }),
    log,
  };

  if (options.solo) {
    const { roomCode } = await runSolo({
      ...common,
      timeoutMs: options.timeoutMs,
      stallMs: options.stallMs,
    });
    log(`solo game in room ${roomCode} reached game over`);
    process.exit(0);
  }

  const stepping = options.step ? await startStepping(options) : null;
  const swarm = await runBots({
    ...common,
    mode: 'fill',
    roomCode: options.roomCode as string,
    stepQueue: stepping?.queue,
  });
  log(`filling room ${swarm.roomCode}. Ctrl+C to remove the bots.`);
  if (stepping) log('bots hold their actions. Release them with: pnpm run bots:next (all) or pnpm run bots:next -- 1');

  let stopping = false;
  const shutdown = async () => {
    // pnpm forwards a SIGTERM after the terminal's SIGINT: one shutdown is enough.
    if (stopping) return;
    stopping = true;
    log('removing the bots from the room');
    stepping?.close();
    await swarm.stop();
    process.exit(0);
  };
  // once: a second Ctrl+C falls through to the default handler and exits at once.
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  if (stepping) listenForKeys(stepping);
  // A kicked bot stops on its own. Exit once the host has kicked them all; a lost seat (for example a second bots
  // process using the same names) is a failure.
  await swarm
    .waitFor({ predicate: (bots) => bots.every((bot) => bot.kicked), timeoutMs: 2 ** 31 - 1 })
    .catch((error: Error) => fail(error.message));
  log('every bot was kicked, exiting');
  process.exit(0);
}

let options: CliOptions;
try {
  options = parseCliArgs({ argv: process.argv.slice(2), now: Date.now() });
} catch (error) {
  fail(`${(error as Error).message}\n\n${CLI_USAGE}`);
}
main(options).catch((error: Error) => fail(error.message));
