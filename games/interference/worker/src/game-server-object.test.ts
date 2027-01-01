import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GameServerObject } from './game-server-object.js';

vi.mock('cloudflare:workers', () => ({
  DurableObject: class {
    constructor(
      readonly ctx: unknown,
      readonly env: unknown,
    ) {}
  },
}));

class FakeWebSocket {
  sent: string[] = [];
  private readonly listeners = new Map<string, Array<(event: { data: unknown }) => void>>();
  accept() {}
  close() {}
  send(message: string) {
    this.sent.push(message);
  }
  addEventListener(type: string, listener: (event: { data: unknown }) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  fire(type: string, data?: unknown) {
    for (const listener of this.listeners.get(type) ?? []) listener({ data });
  }
}

let server: FakeWebSocket;

function createObject() {
  const saved = new Map<string, unknown>();
  const kv = {
    get: (key: string) => saved.get(key),
    put: (key: string, value: unknown) => void saved.set(key, value),
    delete: (key: string) => saved.delete(key),
    list: ({ prefix }: { prefix: string }) => [...saved].filter(([key]) => key.startsWith(prefix)),
  };
  const ctx = { id: { name: 'ABCD' }, storage: { kv, setAlarm: async () => {} }, waitUntil: () => {} };
  return { object: new GameServerObject(ctx as unknown as DurableObjectState, {} as Env), saved };
}

async function joinRoom(object: GameServerObject) {
  await object.fetch(new Request('https://game.test/', { headers: { Upgrade: 'websocket' } }));
  server.fire('message', '40');
  server.fire('message', '42["room:create",{"playerName":"Ana","roomCode":"ABCD"}]');
  expect(server.sent.some((packet) => packet.includes('room:created'))).toBe(true);
}

// A pending timer keeps a Durable Object in memory, and Cloudflare bills it by the second for that.
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal(
    'WebSocketPair',
    class {
      0 = {};
      1 = (server = new FakeWebSocket());
    },
  );
  // Node refuses to build a 101 response.
  vi.stubGlobal('Response', class {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('starts no timers when it wakes without a player', () => {
  createObject();
  expect(vi.getTimerCount()).toBe(0);
});

it('leaves no timers running, and nothing unsaved, once the last player disconnects', async () => {
  const { object, saved } = createObject();
  await joinRoom(object);
  expect(vi.getTimerCount()).toBeGreaterThan(0);
  server.fire('close');
  vi.advanceTimersByTime(5_000);
  expect(vi.getTimerCount()).toBe(0);
  expect(saved.get('metrics')).toContain('"roomsCreated":1');
});

it('lets a forgotten tab go after 30 minutes, but not a table where someone is playing', async () => {
  const { object } = createObject();
  await joinRoom(object);
  const answerPingsFor = (minutes: number) => {
    for (let tick = 0; tick < minutes * 12; tick++) {
      vi.advanceTimersByTime(5_000);
      server.fire('message', '3');
    }
  };
  answerPingsFor(29);
  server.fire('message', '42["settings:update",{}]');
  answerPingsFor(29);
  expect(server.sent).not.toContain('41');
  answerPingsFor(2);
  expect(server.sent).toContain('41');
  expect(vi.getTimerCount()).toBe(0);
});
