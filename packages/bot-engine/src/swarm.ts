import { HUMAN_TIMING, type BotTiming } from './action-scheduler.js';
import { Bot } from './bot.js';
import { createRng } from './rng.js';
import type { StepQueue } from './step-queue.js';
import type { BotMode, BotStrategy } from './strategy.js';

export interface RunBotsOptions<TState> {
  url: string;
  strategy: BotStrategy<TState>;
  count: number;
  /** fill: join roomCode. solo: bot 0 creates a room and the rest join it. */
  mode: BotMode;
  roomCode?: string;
  seed?: number;
  timing?: BotTiming;
  /** Bots are named `${namePrefix} 1`, `${namePrefix} 2`, ... Names must be unique in the room. */
  namePrefix?: string;
  log?: (line: string) => void;
  /** Step mode: bots hold their actions here until the user releases them. Fill mode only. */
  stepQueue?: StepQueue;
}

export interface BotSwarm<TState> {
  roomCode: string;
  bots: Bot<TState>[];
  /** Epoch ms of the last event any bot received. */
  readonly lastEventAt: number;
  /** Resolves once predicate holds for the swarm. Rejects on timeout or when a bot loses its seat. */
  waitFor(input: { predicate: (bots: Bot<TState>[]) => boolean; timeoutMs: number }): Promise<void>;
  /** Every bot still seated sends `room:leave`, then all disconnect. */
  stop(): Promise<void>;
}

export async function runBots<TState>({
  url,
  strategy,
  count,
  mode,
  roomCode,
  seed = Date.now(),
  timing = HUMAN_TIMING,
  namePrefix = 'Bot',
  log = () => {},
  stepQueue,
}: RunBotsOptions<TState>): Promise<BotSwarm<TState>> {
  if (count < 1) throw new Error('count must be at least 1');
  if (mode === 'fill' && !roomCode) throw new Error('fill mode needs a roomCode');
  if (mode === 'solo' && stepQueue) throw new Error('step mode needs fill mode');

  const listeners = new Set<() => void>();
  let lastEventAt = Date.now();
  const bots = Array.from(
    { length: count },
    (_, index) =>
      new Bot<TState>({
        url,
        strategy,
        name: `${namePrefix} ${index + 1}`,
        index,
        swarmSize: count,
        mode,
        rng: createRng(seed + index),
        timing,
        log,
        stepQueue: stepQueue ?? null,
        onUpdate: () => {
          lastEventAt = Date.now();
          stepQueue?.prune();
          for (const listener of listeners) listener();
        },
      }),
  );

  const stop = async () => {
    await Promise.all(bots.map((bot) => bot.leave()));
  };

  try {
    const code = mode === 'solo' ? (await bots[0].enter({ roomCode: null })).roomCode : (roomCode as string);
    const joiners = mode === 'solo' ? bots.slice(1) : bots;
    // Join one at a time so join order, and therefore any host or turn order, is reproducible.
    for (const bot of joiners) await bot.enter({ roomCode: code });
    log(`${count} bot(s) seated in room ${code}`);

    return {
      roomCode: code,
      bots,
      get lastEventAt() {
        return lastEventAt;
      },
      waitFor: ({ predicate, timeoutMs }) =>
        new Promise<void>((resolve, reject) => {
          const check = () => {
            const lost = bots.find((bot) => bot.fatalError);
            if (lost) return finish(new Error(lost.fatalError as string));
            if (predicate(bots)) finish(null);
          };
          const timer = setTimeout(() => finish(new Error(`waitFor timed out after ${timeoutMs}ms`)), timeoutMs);
          const finish = (error: Error | null) => {
            clearTimeout(timer);
            listeners.delete(check);
            if (error) return reject(error);
            resolve();
          };
          listeners.add(check);
          check();
        }),
      stop,
    };
  } catch (error) {
    await stop();
    throw error;
  }
}

export interface RunSoloOptions<TState> extends Omit<RunBotsOptions<TState>, 'mode' | 'roomCode'> {
  timeoutMs: number;
  /** Fail when no bot receives any event for this long. */
  stallMs: number;
}

/** Creates a room, plays a bots-only game until the strategy reports game over, then every bot leaves. */
export async function runSolo<TState>({
  timeoutMs,
  stallMs,
  ...rest
}: RunSoloOptions<TState>): Promise<{ roomCode: string }> {
  const swarm = await runBots({ ...rest, mode: 'solo' });
  let stallTimer: ReturnType<typeof setInterval> | undefined;
  const stalled = new Promise<never>((_, reject) => {
    stallTimer = setInterval(() => {
      const idleMs = Date.now() - swarm.lastEventAt;
      if (idleMs < stallMs) return;
      reject(new Error(`stalled: no events for ${idleMs}ms in room ${swarm.roomCode}`));
    }, 250);
  });
  try {
    await Promise.race([
      swarm.waitFor({
        predicate: (bots) => bots.some((bot) => rest.strategy.isGameOver(bot.state)),
        timeoutMs,
      }),
      stalled,
    ]);
    return { roomCode: swarm.roomCode };
  } finally {
    clearInterval(stallTimer);
    await swarm.stop();
  }
}
