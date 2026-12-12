import type { BotAction } from './strategy.js';
import type { Rng } from './rng.js';
import type { ActionHolder } from './step-queue.js';

export interface BotTiming {
  /** Random human delay range used when an action has no delayMs. */
  minDelayMs: number;
  maxDelayMs: number;
  /** Multiplier applied to an action's explicit delayMs. */
  scale: number;
}

export const HUMAN_TIMING: BotTiming = { minDelayMs: 600, maxDelayMs: 2500, scale: 1 };
export const FAST_TIMING: BotTiming = { minDelayMs: 5, maxDelayMs: 30, scale: 0.01 };

/** Multiplies every delay of a timing profile, for `--slow`. */
export function slowTiming({ timing, factor }: { timing: BotTiming; factor: number }): BotTiming {
  return {
    minDelayMs: Math.round(timing.minDelayMs * factor),
    maxDelayMs: Math.round(timing.maxDelayMs * factor),
    scale: timing.scale * factor,
  };
}

export function delayFor({ action, timing, rng }: { action: BotAction; timing: BotTiming; rng: Rng }): number {
  const delayMs =
    action.delayMs !== undefined
      ? Math.round(action.delayMs * timing.scale)
      : rng.int({ min: timing.minDelayMs, max: timing.maxDelayMs });
  return Math.max(delayMs, action.minDelayMs ?? 0);
}

/**
 * Emits actions after a delay and drops any action whose key was already scheduled. With a holder (step mode) every
 * action that is not `auto` is handed to the holder instead, and its delay is ignored.
 */
export class ActionScheduler {
  private readonly scheduledKeys = new Set<string>();
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();
  private readonly emit: (action: BotAction) => void;
  private readonly timing: BotTiming;
  private readonly rng: Rng;
  private readonly holder: ActionHolder | null;

  constructor({
    emit,
    timing,
    rng,
    holder = null,
  }: {
    emit: (action: BotAction) => void;
    timing: BotTiming;
    rng: Rng;
    holder?: ActionHolder | null;
  }) {
    this.emit = emit;
    this.timing = timing;
    this.rng = rng;
    this.holder = holder;
  }

  /** Returns the actions that were actually scheduled. */
  schedule(actions: BotAction[]): BotAction[] {
    const accepted = actions.filter((action) => {
      if (action.key === undefined) return true;
      if (this.scheduledKeys.has(action.key)) return false;
      this.scheduledKeys.add(action.key);
      return true;
    });
    for (const action of accepted) {
      if (this.holder && !action.auto) {
        this.holder.hold({ action, emit: () => this.emit(action), forget: () => this.forget(action) });
        continue;
      }
      const timer = setTimeout(
        () => {
          this.timers.delete(timer);
          this.emit(action);
        },
        delayFor({ action, timing: this.timing, rng: this.rng }),
      );
      this.timers.add(timer);
    }
    return accepted;
  }

  get pendingCount(): number {
    return this.timers.size;
  }

  cancelAll(): void {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
    this.holder?.cancel();
  }

  private forget(action: BotAction): void {
    if (action.key !== undefined) this.scheduledKeys.delete(action.key);
  }

  /**
   * Cancels pending actions and forgets every key, so the next decide() can issue them again. Call it when the bot
   * re-enters its room: anything scheduled before may have been lost with the old connection.
   */
  reset(): void {
    this.cancelAll();
    this.scheduledKeys.clear();
  }
}
