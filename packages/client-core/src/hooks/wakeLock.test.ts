import { describe, it, expect } from 'vitest';
import { keepScreenAwake } from './wakeLock.js';

function fakeDocument() {
  const listeners = new Set<() => void>();
  return {
    visibilityState: 'visible' as DocumentVisibilityState,
    addEventListener: (_type: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_type: string, fn: () => void) => listeners.delete(fn),
    fire() {
      for (const fn of listeners) fn();
    },
    listenerCount: () => listeners.size,
  };
}

function fakeWakeLock({ refuse = false }: { refuse?: boolean } = {}) {
  const state = { requests: 0, held: 0 };
  const wakeLock = {
    request: async () => {
      state.requests++;
      if (refuse) throw new Error('NotAllowedError');
      state.held++;
      return {
        release: async () => {
          state.held--;
        },
      };
    },
  };
  return { wakeLock, state };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('keepScreenAwake', () => {
  it('requests on start, again on return to visible, and releases on stop', async () => {
    const doc = fakeDocument();
    const { wakeLock, state } = fakeWakeLock();
    const stop = keepScreenAwake({ wakeLock, doc: doc as unknown as Document });
    await flush();
    expect(state).toEqual({ requests: 1, held: 1 });

    doc.visibilityState = 'hidden';
    doc.fire();
    await flush();
    expect(state.requests).toBe(1);

    doc.visibilityState = 'visible';
    doc.fire();
    await flush();
    expect(state).toEqual({ requests: 2, held: 1 });

    stop();
    await flush();
    expect(state.held).toBe(0);
    expect(doc.listenerCount()).toBe(0);
  });

  it('releases a lock granted after stop', async () => {
    const doc = fakeDocument();
    const { wakeLock, state } = fakeWakeLock();
    const stop = keepScreenAwake({ wakeLock, doc: doc as unknown as Document });
    stop();
    await flush();
    expect(state.held).toBe(0);
  });

  it('tolerates a refused request and a missing API', async () => {
    const doc = fakeDocument();
    const { wakeLock } = fakeWakeLock({ refuse: true });
    const stop = keepScreenAwake({ wakeLock, doc: doc as unknown as Document });
    await flush();
    stop();
    keepScreenAwake({ wakeLock: undefined, doc: doc as unknown as Document })();
  });
});
