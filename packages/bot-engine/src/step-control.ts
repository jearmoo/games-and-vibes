import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { HeldAction, ReleaseResult } from './step-queue.js';

/**
 * Step mode plumbing between the stepping bots process and `pnpm run bots:next`: a state file per session under
 * os.tmpdir() so bots:next finds the session with no arguments, and a control server on 127.0.0.1 that releases held
 * actions.
 */

export const STEP_STATE_DIR = join(tmpdir(), 'games-bot-engine-step');
const CONTROL_HOST = '127.0.0.1';

export interface StepSession {
  game: string;
  roomCode: string;
  port: number;
  pid: number;
}

/** What one release returns to bots:next: what happened, then what the bots hold once the game reacted. */
export interface ReleaseResponse {
  results: { owner: string; label: string; outcome: ReleaseResult['outcome'] }[];
  pending: { owner: string; label: string }[];
}

export const NOTHING_PENDING = 'nothing pending: the game is waiting on you';

export function heldLine(held: Pick<HeldAction, 'owner' | 'label'>): string {
  return `[held] ${held.owner}: ${held.label}`;
}

export function releaseLines(response: ReleaseResponse): string[] {
  if (response.results.length === 0) return [NOTHING_PENDING];
  return response.results.map(({ owner, label, outcome }) =>
    outcome === 'released' ? `[released] ${owner}: ${label}` : `[stale, dropped] ${owner}: ${label}`,
  );
}

/** One line naming what every bot is waiting to do, or that the humans are up. */
export function statusLine(pending: Pick<HeldAction, 'owner' | 'label'>[]): string {
  if (pending.length === 0) return `[step] ${NOTHING_PENDING}`;
  const waiting = pending.map(({ owner, label }) => `${owner} ${label}`).join(', ');
  return `[step] ${pending.length} held: ${waiting}. Release with pnpm run bots:next (all) or pnpm run bots:next -- 1 (oldest)`;
}

function sessionPath({ game, roomCode }: { game: string; roomCode: string }): string {
  return join(STEP_STATE_DIR, `${game}-${roomCode}.json`);
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** Every stepping session still running. Files left behind by a process that died are removed. */
export function readStepSessions(): StepSession[] {
  mkdirSync(STEP_STATE_DIR, { recursive: true });
  const sessions: StepSession[] = [];
  for (const file of readdirSync(STEP_STATE_DIR).filter((name) => name.endsWith('.json'))) {
    const path = join(STEP_STATE_DIR, file);
    const session = JSON.parse(readFileSync(path, 'utf8')) as StepSession;
    if (isAlive(session.pid)) sessions.push(session);
    else rmSync(path, { force: true });
  }
  return sessions;
}

/** Writes this process's session file and returns a remover. Throws when a live session already steps this room. */
export function writeStepSession(session: StepSession): () => void {
  const existing = readStepSessions().find((s) => s.game === session.game && s.roomCode === session.roomCode);
  if (existing) {
    throw new Error(
      `a stepping session for ${session.game} room ${session.roomCode} already runs (pid ${existing.pid})`,
    );
  }
  const path = sessionPath(session);
  writeFileSync(path, JSON.stringify(session));
  return () => rmSync(path, { force: true });
}

/** Picks the session bots:next talks to: the only one, or the one for roomCode. */
export function pickStepSession({
  sessions,
  roomCode,
}: {
  sessions: StepSession[];
  roomCode: string | null;
}): StepSession {
  if (sessions.length === 0) {
    throw new Error(
      'no stepping bots are running. Start them with: pnpm run bots -- --game interference --room ABCD --step',
    );
  }
  const describe = (s: StepSession) => `  ${s.game} room ${s.roomCode} (pid ${s.pid})`;
  if (roomCode !== null) {
    const match = sessions.find((s) => s.roomCode === roomCode);
    if (match) return match;
    throw new Error(`no stepping session for room ${roomCode}. Running:\n${sessions.map(describe).join('\n')}`);
  }
  if (sessions.length === 1) return sessions[0];
  throw new Error(
    `several stepping sessions are running, pick one with --room CODE:\n${sessions.map(describe).join('\n')}`,
  );
}

/** Starts the control server. POST /release?count=N releases the oldest N held actions, no count releases all. */
export function startStepControl({
  port,
  release,
}: {
  port: number;
  release: (count: number | null) => Promise<ReleaseResponse>;
}): Promise<{ port: number; close: () => void }> {
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', `http://${CONTROL_HOST}`);
    if (request.method !== 'POST' || url.pathname !== '/release') {
      response.writeHead(404).end();
      return;
    }
    const raw = url.searchParams.get('count');
    const count = raw === null ? null : Number(raw);
    if (count !== null && (!Number.isInteger(count) || count < 1)) {
      response.writeHead(400).end(`count must be a positive integer, got "${raw}"`);
      return;
    }
    release(count).then((body) => {
      response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, CONTROL_HOST, () => {
      const address = server.address();
      if (address === null || typeof address === 'string') return reject(new Error('control server has no port'));
      resolve({ port: address.port, close: () => server.close() });
    });
  });
}

/** bots:next side: asks the session to release `count` held actions (null = all). */
export async function requestRelease({
  session,
  count,
}: {
  session: StepSession;
  count: number | null;
}): Promise<ReleaseResponse> {
  const query = count === null ? '' : `?count=${count}`;
  const response = await fetch(`http://${CONTROL_HOST}:${session.port}/release${query}`, { method: 'POST' });
  if (!response.ok) throw new Error(`control server answered ${response.status}: ${await response.text()}`);
  return (await response.json()) as ReleaseResponse;
}
