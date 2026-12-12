import { describe, it, expect, vi } from 'vitest';

type Listener = () => void;
const listeners = new Map<string, Listener[]>();
const fakeSocket = {
  on: (event: string, fn: Listener) => listeners.set(event, [...(listeners.get(event) ?? []), fn]),
  emit: vi.fn(),
};
const fire = (event: string) => listeners.get(event)?.forEach((fn) => fn());

vi.mock('socket.io-client', () => ({ io: () => fakeSocket }));

const storage: Record<string, string> = {};
// @ts-expect-error: node has no window; createSocket reads origin and pathname
globalThis.window = { location: { origin: 'http://test', pathname: '/ABCD' } };
// @ts-expect-error: minimal localStorage for sessionStore
globalThis.localStorage = {
  getItem: (key: string) => storage[key] ?? null,
  setItem: (key: string, value: string) => (storage[key] = value),
  removeItem: (key: string) => delete storage[key],
};

const { createSocket } = await import('./socket.js');

describe('createSocket reconnect expiry', () => {
  it('runs onReconnectExpired handlers and clears the session when a disconnect outlasts the timeout', () => {
    vi.useFakeTimers();
    storage.key = JSON.stringify({ roomCode: 'ABCD', playerId: 'p1', playerName: 'Alice' });
    const { onReconnectExpired, reconnectExpired } = createSocket({ sessionKey: 'key', reconnectTimeoutMs: 1000 });
    const expired = vi.fn();
    onReconnectExpired(expired);

    fire('disconnect');
    vi.advanceTimersByTime(500);
    fire('connect');
    expect(expired).not.toHaveBeenCalled();
    expect(fakeSocket.emit).toHaveBeenCalledWith('room:join', {
      roomCode: 'ABCD',
      playerName: 'Alice',
      sessionId: 'p1',
    });

    fire('disconnect');
    vi.advanceTimersByTime(1500);
    fire('connect');
    expect(expired).toHaveBeenCalledTimes(1);
    expect(reconnectExpired.current).toBe(true);
    expect(storage.key).toBeUndefined();
    vi.useRealTimers();
  });
});
