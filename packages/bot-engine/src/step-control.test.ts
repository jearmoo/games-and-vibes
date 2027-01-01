import { describe, expect, it } from 'vitest';
import { NOTHING_PENDING, pickStepSession, releaseLines, statusLine, type StepSession } from './step-control.js';
import { parseStepNextArgs } from './step-next-args.js';

const session = (roomCode: string): StepSession => ({ game: 'interference', roomCode, port: 5000, pid: 1 });

describe('pickStepSession', () => {
  it('takes the only session, or the one for --room', () => {
    expect(pickStepSession({ sessions: [session('ABCD')], roomCode: null }).roomCode).toBe('ABCD');
    expect(pickStepSession({ sessions: [session('ABCD'), session('WXYZ')], roomCode: 'WXYZ' }).roomCode).toBe('WXYZ');
  });

  it('lists the sessions when it cannot choose', () => {
    expect(() => pickStepSession({ sessions: [], roomCode: null })).toThrow('no stepping bots are running');
    expect(() => pickStepSession({ sessions: [session('ABCD'), session('WXYZ')], roomCode: null })).toThrow(
      /--room CODE:\n {2}interference room ABCD .*\n {2}interference room WXYZ/,
    );
    expect(() => pickStepSession({ sessions: [session('ABCD')], roomCode: 'QQQQ' })).toThrow('no stepping session');
  });
});

describe('step report lines', () => {
  it('prints released and stale actions, or that the humans are up', () => {
    expect(
      releaseLines({
        results: [
          { owner: 'Bot 2', label: 'submit clue "river"', outcome: 'released' },
          { owner: 'Bot 1', label: 'lock in round 1', outcome: 'stale' },
        ],
        pending: [],
      }),
    ).toEqual(['[released] Bot 2: submit clue "river"', '[stale, dropped] Bot 1: lock in round 1']);
    expect(releaseLines({ results: [], pending: [] })).toEqual([NOTHING_PENDING]);
    expect(statusLine([])).toBe(`[step] ${NOTHING_PENDING}`);
    expect(statusLine([{ owner: 'Bot 1', label: 'skip clue' }])).toMatch(/^\[step\] 1 held: Bot 1 skip clue\. /);
  });
});

describe('parseStepNextArgs', () => {
  it('releases all by default, a count when given, and takes --room', () => {
    expect(parseStepNextArgs([])).toEqual({ count: null, roomCode: null });
    expect(parseStepNextArgs(['--', '1'])).toEqual({ count: 1, roomCode: null });
    expect(parseStepNextArgs(['3', '--room', 'abcd'])).toEqual({ count: 3, roomCode: 'ABCD' });
    expect(() => parseStepNextArgs(['0'])).toThrow('positive integer');
    expect(() => parseStepNextArgs(['1', '2'])).toThrow('at most one count');
  });
});
