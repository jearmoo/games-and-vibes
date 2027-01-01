import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { createWriteStream, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import {
  InterferenceMode,
  InterferencePhase,
  RoundOutcome,
  SOLO_POINTS,
  destructivesFor,
  type InterferenceGameView,
} from '@games/interference-shared';
import {
  createInterferenceStrategy,
  type InterferenceBotOptions,
  type InterferenceBotState,
} from '../strategies/interference.js';
import type { BotStrategy } from '../strategy.js';
import { FAST_TIMING } from '../action-scheduler.js';
import { runSolo } from '../swarm.js';
import { runScriptedScoring } from './interference-scripted-scoring.js';

/**
 * REQ-18 end to end smoke: builds the Interference server, starts it on a spare port with temp data, runs the scripted
 * scoring check (TOGETHER, TEAMS, SOLO) and five bots only solo games, prints a summary, and exits nonzero on any failure.
 * Run with `pnpm run smoke:interference` from the repo root.
 */

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const SERVER_DIR = join(REPO_ROOT, 'games/interference/server');
const HEALTH_TIMEOUT_MS = 30_000;
const SOLO_TIMEOUT_MS = 120_000;
const SOLO_STALL_MS = 15_000;

const log = (line: string) => process.stdout.write(`[smoke:interference] ${line}\n`);

interface SoloCase {
  name: string;
  count: number;
  options: Partial<InterferenceBotOptions>;
}

/** Timers off, so only bots move the game and the stall check catches a bot that stops acting. */
const TIMERS_OFF: Partial<InterferenceBotOptions> = { clueTimerSeconds: 0, guessTimerSeconds: 0 };

const SOLO_CASES: SoloCase[] = [
  { name: 'TOGETHER', count: 4, options: { ...TIMERS_OFF, gameMode: InterferenceMode.TOGETHER, rounds: 4 } },
  { name: 'TEAMS x2', count: 4, options: { ...TIMERS_OFF, gameMode: InterferenceMode.TEAMS, teamCount: 2, rounds: 2 } },
  { name: 'TEAMS x3', count: 6, options: { ...TIMERS_OFF, gameMode: InterferenceMode.TEAMS, teamCount: 3, rounds: 1 } },
  { name: 'SOLO x5', count: 5, options: { ...TIMERS_OFF, gameMode: InterferenceMode.SOLO, rounds: 1 } },
  { name: 'SOLO x7', count: 7, options: { ...TIMERS_OFF, gameMode: InterferenceMode.SOLO, rounds: 2 } },
];

interface SummaryRow {
  check: string;
  status: 'PASS' | 'FAIL';
  detail: string;
}

function freePort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, () => {
      const address = probe.address();
      if (address === null || typeof address === 'string') return reject(new Error('no port'));
      probe.close(() => resolvePort(address.port));
    });
  });
}

async function waitForHealth({ url, server }: { url: string; server: ChildProcess }): Promise<void> {
  const deadline = Date.now() + HEALTH_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) throw new Error(`server exited with code ${server.exitCode}`);
    const healthy = await fetch(`${url}/api/health`)
      .then((response) => response.ok)
      .catch(() => false);
    if (healthy) return;
    await new Promise((wake) => setTimeout(wake, 250));
  }
  throw new Error(`server not healthy after ${HEALTH_TIMEOUT_MS}ms`);
}

/** Wraps a strategy to record each round's result (with its guesser and givers) as bots see it, without changing behavior. */
function observeRounds(strategy: BotStrategy<InterferenceBotState>): {
  strategy: BotStrategy<InterferenceBotState>;
  rounds: Map<number, ObservedRound>;
  phases: Set<string>;
  finalScores: () => number[] | null;
  finalView: () => InterferenceGameView | null;
} {
  const rounds = new Map<number, ObservedRound>();
  const phases = new Set<string>();
  let final: InterferenceGameView | null = null;
  return {
    rounds,
    phases,
    finalScores: () => final?.final?.scores ?? null,
    finalView: () => final,
    strategy: {
      ...strategy,
      reduce: (input) => {
        const next = strategy.reduce(input);
        const { view } = next;
        if (view) phases.add(view.phase);
        if (view?.result) {
          rounds.set(view.roundNumber, {
            result: view.result,
            guesserId: view.guesserId,
            giverIds: view.participants.map((p) => p.playerId),
          });
        }
        if (view?.phase === InterferencePhase.GAME_OVER && view.final) final = view;
        return next;
      },
    },
  };
}

interface ObservedRound {
  result: NonNullable<InterferenceGameView['result']>;
  guesserId: string;
  giverIds: string[];
}

/** SOLO checks over a bots only game: REVIEW every round, deal sizes, exact points, totals, equal turns, winners. */
function checkSolo({
  observed,
  count,
  turnsPerPlayer,
}: {
  observed: ReturnType<typeof observeRounds>;
  count: number;
  turnsPerPlayer: number;
}): string {
  assert.ok(observed.phases.has(InterferencePhase.REVIEW), 'SOLO goes through REVIEW');
  const totals = new Map<string, number>();
  const turns = new Map<string, number>();
  const outcomes = new Map<string, number>();
  for (const [round, { result, guesserId, giverIds }] of observed.rounds) {
    assert.equal(
      result.destructiveIds.length,
      destructivesFor({ givers: giverIds.length, setting: 0 }),
      `round ${round} deal`,
    );
    assert.ok(!result.destructiveIds.includes(guesserId), `round ${round}: the guesser is not destructive`);
    const authors = new Set(result.clues.map((clue) => clue.authorId));
    const expected: Record<string, number> = Object.fromEntries([guesserId, ...giverIds].map((id) => [id, 0]));
    const cluers = giverIds.filter((id) => authors.has(id));
    if (result.outcome === RoundOutcome.CORRECT) {
      expected[guesserId] = SOLO_POINTS.correctGuesser;
      for (const id of cluers) if (!result.destructiveIds.includes(id)) expected[id] = SOLO_POINTS.correctConstructive;
    }
    if (result.outcome === RoundOutcome.WRONG) {
      for (const id of cluers) if (result.destructiveIds.includes(id)) expected[id] = SOLO_POINTS.wrongDestructive;
    }
    assert.deepEqual(result.playerDeltas, expected, `round ${round} points`);
    for (const [id, delta] of Object.entries(result.playerDeltas)) totals.set(id, (totals.get(id) ?? 0) + delta);
    turns.set(guesserId, (turns.get(guesserId) ?? 0) + 1);
    outcomes.set(result.outcome, (outcomes.get(result.outcome) ?? 0) + 1);
  }
  assert.equal(observed.rounds.size, count * turnsPerPlayer, 'rounds = players x turns each');
  assert.equal(turns.size, count, 'everyone guessed');
  for (const [id, n] of turns) assert.equal(n, turnsPerPlayer, `${id} guessed ${turnsPerPlayer} times`);
  const over = observed.finalView();
  assert.ok(over, 'reached GAME_OVER');
  for (const row of over.standings) assert.equal(row.score, totals.get(row.playerId), `${row.name} total`);
  const top = Math.max(...over.standings.map((row) => row.score));
  const winners = over.standings.filter((row) => row.score === top).map((row) => row.playerId);
  assert.deepEqual([...over.final!.winnerIds].sort(), winners.sort(), 'winners are the top scorers');
  const standings = over.standings.map((row) => `${row.name.replace(/\D+/g, '')}:${row.score}`).join(' ');
  return `outcomes ${JSON.stringify(Object.fromEntries(outcomes))}, standings ${standings}`;
}

async function runSoloCase({ url, soloCase, seed }: { url: string; soloCase: SoloCase; seed: number }) {
  const observed = observeRounds(createInterferenceStrategy(soloCase.options));
  const started = Date.now();
  const { roomCode } = await runSolo({
    url,
    strategy: observed.strategy,
    count: soloCase.count,
    seed,
    timing: FAST_TIMING,
    timeoutMs: SOLO_TIMEOUT_MS,
    stallMs: SOLO_STALL_MS,
    namePrefix: soloCase.name.replace(/\W+/g, ''),
  });
  const results = [...observed.rounds.entries()].sort(([a], [b]) => a - b).map(([, round]) => round.result);
  const outcomes = results.map((result) => result.outcome).join(',');
  const cancelled = results.reduce((sum, result) => sum + result.clues.filter((clue) => clue.cancelled).length, 0);
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  if (soloCase.options.gameMode === InterferenceMode.SOLO) {
    const solo = checkSolo({ observed, count: soloCase.count, turnsPerPlayer: soloCase.options.rounds ?? 1 });
    return `room ${roomCode}, ${results.length} rounds [${outcomes}], ${cancelled} cancelled clues, ${solo}, ${seconds}s`;
  }
  return `room ${roomCode}, ${results.length} rounds [${outcomes}], ${cancelled} cancelled clues, final scores ${JSON.stringify(observed.finalScores())}, ${seconds}s`;
}

function printSummary(rows: SummaryRow[]): void {
  const width = Math.max(...rows.map((row) => row.check.length));
  process.stdout.write('\nInterference smoke summary\n');
  for (const row of rows) process.stdout.write(`  ${row.status}  ${row.check.padEnd(width)}  ${row.detail}\n`);
  process.stdout.write('\n');
}

async function main(): Promise<number> {
  log('building @games/interference-server and its workspace dependencies');
  execFileSync('pnpm', ['--filter', '@games/interference-server...', 'build'], { cwd: REPO_ROOT, stdio: 'inherit' });

  const port = await freePort();
  const url = `http://localhost:${port}`;
  const dataDir = mkdtempSync(join(tmpdir(), 'interference-smoke-'));
  const serverLogPath = join(dataDir, 'server.log');
  const serverLog = createWriteStream(serverLogPath);
  const server = spawn('node', ['dist/index.js'], {
    cwd: SERVER_DIR,
    env: {
      ...process.env,
      PORT: String(port),
      ROOMS_PATH: join(dataDir, 'rooms.json'),
      METRICS_PATH: join(dataDir, 'metrics.json'),
      LOG_LEVEL: process.env.LOG_LEVEL ?? 'warn',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stdout?.pipe(serverLog);
  server.stderr?.pipe(serverLog);
  // A harness that signals only this process must not orphan the server child.
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => {
      server.kill('SIGTERM');
      log(`${signal}: server stopped, data kept in ${dataDir}`);
      process.exit(1);
    });
  }

  const rows: SummaryRow[] = [];
  const record = async ({ check, run }: { check: string; run: () => Promise<string> }) => {
    try {
      rows.push({ check, status: 'PASS', detail: await run() });
    } catch (error) {
      rows.push({ check, status: 'FAIL', detail: (error as Error).message });
    }
  };

  try {
    await waitForHealth({ url, server });
    log(`server healthy at ${url}, data in ${dataDir}`);
    await record({
      check: 'scripted scoring',
      run: async () => {
        const reports = await runScriptedScoring({ url, log });
        return reports
          .map((r) => `${r.scenario} r${r.round} ${r.outcome} ${JSON.stringify(r.playerDeltas ?? r.scoreDeltas)}`)
          .join('; ');
      },
    });
    for (const [index, soloCase] of SOLO_CASES.entries()) {
      await record({
        check: `solo ${soloCase.name} (${soloCase.count} bots)`,
        run: () => runSoloCase({ url, soloCase, seed: index + 1 }),
      });
    }
  } catch (error) {
    rows.push({ check: 'server', status: 'FAIL', detail: (error as Error).message });
  } finally {
    server.kill('SIGTERM');
    await new Promise((done) => (server.exitCode === null ? server.once('exit', done) : done(null)));
    serverLog.end();
  }

  printSummary(rows);
  const failed = rows.some((row) => row.status === 'FAIL');
  if (failed) {
    log(`FAILED. Server log kept at ${serverLogPath}`);
    return 1;
  }
  rmSync(dataDir, { recursive: true, force: true });
  log('all checks passed, server stopped');
  return 0;
}

main().then(
  (code) => process.exit(code),
  (error: Error) => {
    log(`FAILED: ${error.message}`);
    process.exit(1);
  },
);
