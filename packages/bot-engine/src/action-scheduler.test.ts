import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ActionScheduler, FAST_TIMING, delayFor, type BotTiming } from './action-scheduler.js';
import { createRng } from './rng.js';
import type { BotAction } from './strategy.js';

const FIXED_TIMING: BotTiming = { minDelayMs: 100, maxDelayMs: 100, scale: 1 };

function createScheduler({ timing = FIXED_TIMING }: { timing?: BotTiming } = {}) {
  const emitted: BotAction[] = [];
  const scheduler = new ActionScheduler({ emit: (action) => emitted.push(action), timing, rng: createRng(1) });
  return { scheduler, emitted };
}

describe('ActionScheduler', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('emits after the human delay, not before', () => {
    const { scheduler, emitted } = createScheduler();
    scheduler.schedule([{ event: 'a' }]);
    vi.advanceTimersByTime(99);
    expect(emitted).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(emitted.map((a) => a.event)).toEqual(['a']);
    expect(scheduler.pendingCount).toBe(0);
  });

  it('uses an explicit delayMs scaled by the timing profile', () => {
    const { scheduler, emitted } = createScheduler({ timing: { ...FIXED_TIMING, scale: 0.5 } });
    scheduler.schedule([{ event: 'slow', delayMs: 1000 }]);
    vi.advanceTimersByTime(499);
    expect(emitted).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(emitted.map((a) => a.event)).toEqual(['slow']);
  });

  it('drops an action whose key was already scheduled, even after it was emitted', () => {
    const { scheduler, emitted } = createScheduler();
    expect(scheduler.schedule([{ event: 'start', key: 'start:0' }])).toHaveLength(1);
    expect(scheduler.schedule([{ event: 'start', key: 'start:0' }])).toHaveLength(0);
    vi.advanceTimersByTime(100);
    expect(scheduler.schedule([{ event: 'start', key: 'start:0' }])).toHaveLength(0);
    vi.advanceTimersByTime(1000);
    expect(emitted).toHaveLength(1);
  });

  it('dedupes within a single batch and lets unkeyed and new keys through', () => {
    const { scheduler, emitted } = createScheduler();
    scheduler.schedule([
      { event: 'x', key: 'k' },
      { event: 'x', key: 'k' },
      { event: 'free' },
      { event: 'free' },
      { event: 'y', key: 'k2' },
    ]);
    vi.advanceTimersByTime(100);
    expect(emitted.map((a) => a.event)).toEqual(['x', 'free', 'free', 'y']);
  });

  it('cancelAll prevents pending emits', () => {
    const { scheduler, emitted } = createScheduler();
    scheduler.schedule([{ event: 'a' }, { event: 'b' }]);
    expect(scheduler.pendingCount).toBe(2);
    scheduler.cancelAll();
    vi.advanceTimersByTime(10_000);
    expect(emitted).toEqual([]);
    expect(scheduler.pendingCount).toBe(0);
  });

  it('reset cancels pending actions and lets the same keys be scheduled again', () => {
    const { scheduler, emitted } = createScheduler();
    scheduler.schedule([{ event: 'done', key: 'done' }]);
    vi.advanceTimersByTime(100);
    scheduler.schedule([{ event: 'pending', key: 'pending' }]);
    scheduler.reset();
    expect(scheduler.pendingCount).toBe(0);
    vi.advanceTimersByTime(1000);
    expect(emitted.map((a) => a.event)).toEqual(['done']);
    expect(
      scheduler.schedule([
        { event: 'done', key: 'done' },
        { event: 'pending', key: 'pending' },
      ]),
    ).toHaveLength(2);
    vi.advanceTimersByTime(100);
    expect(emitted.map((a) => a.event)).toEqual(['done', 'done', 'pending']);
  });
});

describe('delayFor', () => {
  it('stays inside the random range', () => {
    const rng = createRng(3);
    for (let i = 0; i < 100; i++) {
      const ms = delayFor({ action: { event: 'a' }, timing: FAST_TIMING, rng });
      expect(ms).toBeGreaterThanOrEqual(FAST_TIMING.minDelayMs);
      expect(ms).toBeLessThanOrEqual(FAST_TIMING.maxDelayMs);
    }
  });

  it('is reproducible for the same seed', () => {
    const run = () => {
      const rng = createRng(11);
      return Array.from({ length: 10 }, () => delayFor({ action: { event: 'a' }, timing: FIXED_TIMING, rng }));
    };
    expect(run()).toEqual(run());
  });

  it('never goes below minDelayMs, which the timing scale does not touch', () => {
    const rng = createRng(5);
    expect(delayFor({ action: { event: 'a', delayMs: 1000, minDelayMs: 3000 }, timing: FAST_TIMING, rng })).toBe(3000);
    expect(delayFor({ action: { event: 'a', minDelayMs: 3000 }, timing: FAST_TIMING, rng })).toBe(3000);
    expect(delayFor({ action: { event: 'a', delayMs: 500_000, minDelayMs: 3000 }, timing: FAST_TIMING, rng })).toBe(
      5000,
    );
  });
});
