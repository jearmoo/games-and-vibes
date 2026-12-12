import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ActionScheduler, type BotTiming } from './action-scheduler.js';
import { createRng } from './rng.js';
import { StepQueue, type StepChange } from './step-queue.js';
import { describeAction, type BotAction } from './strategy.js';

const FIXED_TIMING: BotTiming = { minDelayMs: 100, maxDelayMs: 100, scale: 1 };

/** A swarm of fake bots sharing one queue. A bot wants a key while it is in its `wanted` set. */
function createSwarm() {
  const changes: StepChange[] = [];
  const emitted: string[] = [];
  const queue = new StepQueue({ staggerMs: 0, onChange: (change) => changes.push(change) });
  const bot = (owner: string) => {
    const wanted = new Set<string>();
    const scheduler = new ActionScheduler({
      emit: (action) => emitted.push(`${owner} ${action.event}`),
      timing: FIXED_TIMING,
      rng: createRng(1),
      holder: queue.holderFor({ owner, stillWanted: (action) => wanted.has(action.key as string) }),
    });
    const decide = (actions: BotAction[]) => {
      for (const action of actions) if (action.key) wanted.add(action.key);
      return scheduler.schedule(actions);
    };
    return { scheduler, wanted, decide };
  };
  return { queue, changes, emitted, bot };
}

describe('StepQueue', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('holds actions instead of emitting them, whatever their delay', () => {
    const { queue, emitted, bot, changes } = createSwarm();
    bot('Bot 1').decide([{ event: 'clue', key: 'clue:1', delayMs: 20_000, label: 'submit clue "river"' }]);
    vi.advanceTimersByTime(60_000);
    expect(emitted).toEqual([]);
    expect(queue.pending.map((held) => held.label)).toEqual(['submit clue "river"']);
    expect(changes).toMatchObject([{ type: 'held', held: { owner: 'Bot 1', label: 'submit clue "river"' } }]);
  });

  it('lets auto actions through on the normal timer', () => {
    const { queue, emitted, bot } = createSwarm();
    bot('Bot 1').decide([{ event: 'team:join', key: 'team:0', auto: true }]);
    expect(queue.pending).toEqual([]);
    vi.advanceTimersByTime(100);
    expect(emitted).toEqual(['Bot 1 team:join']);
  });

  it('a release before minDelayMs waits out the rest, then emits once', async () => {
    const { queue, emitted, bot } = createSwarm();
    bot('Bot 1').decide([{ event: 'round:next', key: 'next:1', minDelayMs: 3000 }]);
    vi.advanceTimersByTime(1000);
    const released = queue.release({ count: null });
    await vi.advanceTimersByTimeAsync(1999);
    expect(emitted).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(await released).toMatchObject([{ outcome: 'released' }]);
    expect(emitted).toEqual(['Bot 1 round:next']);
  });

  it('releases everything oldest first, or only the oldest N', async () => {
    const { queue, emitted, bot } = createSwarm();
    const one = bot('Bot 1');
    const two = bot('Bot 2');
    one.decide([{ event: 'a', key: 'a' }]);
    two.decide([{ event: 'b', key: 'b' }]);
    one.decide([{ event: 'c', key: 'c' }]);
    expect(await queue.release({ count: 1 })).toMatchObject([{ held: { owner: 'Bot 1' }, outcome: 'released' }]);
    expect(emitted).toEqual(['Bot 1 a']);
    expect(queue.pending.map((held) => held.action.event)).toEqual(['b', 'c']);
    await queue.release({ count: null });
    expect(emitted).toEqual(['Bot 1 a', 'Bot 2 b', 'Bot 1 c']);
    expect(queue.pending).toEqual([]);
    expect(await queue.release({ count: null })).toEqual([]);
  });

  it('staggers a release so every emit gets its turn', async () => {
    const queue = new StepQueue({ staggerMs: 40, onChange: () => {} });
    const emitted: string[] = [];
    const holder = queue.holderFor({ owner: 'Bot 1', stillWanted: () => true });
    for (const event of ['a', 'b'])
      holder.hold({ action: { event }, emit: () => emitted.push(event), forget: () => {} });
    const released = queue.release({ count: null });
    expect(emitted).toEqual(['a']);
    await vi.advanceTimersByTimeAsync(40);
    expect(emitted).toEqual(['a', 'b']);
    expect(await released).toHaveLength(2);
  });

  it('drops an action that is no longer wanted at release time as stale, and lets its key be decided again', async () => {
    const { queue, emitted, bot } = createSwarm();
    const one = bot('Bot 1');
    one.decide([{ event: 'lock', key: 'lock:1' }]);
    one.wanted.delete('lock:1');
    expect(await queue.release({ count: null })).toMatchObject([{ outcome: 'stale' }]);
    expect(emitted).toEqual([]);
    expect(one.decide([{ event: 'lock', key: 'lock:1' }])).toHaveLength(1);
  });

  it('prune removes held actions a state change made obsolete and reports them', () => {
    const { queue, bot, changes } = createSwarm();
    const one = bot('Bot 1');
    one.decide([
      { event: 'lock', key: 'lock:1' },
      { event: 'other', key: 'other' },
    ]);
    expect(queue.prune()).toEqual([]);
    one.wanted.delete('lock:1');
    expect(queue.prune().map((held) => held.action.key)).toEqual(['lock:1']);
    expect(queue.pending.map((held) => held.action.key)).toEqual(['other']);
    expect(changes.at(-1)).toMatchObject({ type: 'obsolete', held: { owner: 'Bot 1', action: { key: 'lock:1' } } });
  });

  it('a scheduler reset drops only that bot held actions', () => {
    const { queue, bot } = createSwarm();
    const one = bot('Bot 1');
    bot('Bot 2').decide([{ event: 'b', key: 'b' }]);
    one.decide([{ event: 'a', key: 'a' }]);
    one.scheduler.reset();
    expect(queue.pending.map((held) => held.owner)).toEqual(['Bot 2']);
    expect(one.decide([{ event: 'a', key: 'a' }])).toHaveLength(1);
  });
});

describe('describeAction', () => {
  it('uses the label, else the event and payload', () => {
    expect(describeAction({ event: 'clue:submit', payload: { text: 'river' }, label: 'submit clue "river"' })).toBe(
      'submit clue "river"',
    );
    expect(describeAction({ event: 'clue:submit', payload: { text: 'river' } })).toBe('clue:submit {"text":"river"}');
    expect(describeAction({ event: 'review:lock' })).toBe('review:lock');
  });
});
