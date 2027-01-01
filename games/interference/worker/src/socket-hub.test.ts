import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { HubSocket, HubWebSocket, SocketHub } from './socket-hub.js';

class FakeWebSocket implements HubWebSocket {
  sent: string[] = [];
  closed = false;
  private listeners = new Map<string, Array<(event: { data: unknown }) => void>>();
  send(message: string) {
    this.sent.push(message);
  }
  close() {
    this.closed = true;
  }
  addEventListener(type: string, listener: (event: { data: unknown }) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  fire(type: string, data?: unknown) {
    for (const listener of this.listeners.get(type) ?? []) listener({ data });
  }
}

function connect({ hub }: { hub: SocketHub }) {
  const ws = new FakeWebSocket();
  let socket!: HubSocket;
  hub.accept({ ws, onConnect: (s) => (socket = s) });
  ws.fire('message', '40');
  ws.sent = [];
  return { ws, socket };
}

describe('SocketHub', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('completes the handshake', () => {
    const ws = new FakeWebSocket();
    const onConnect = vi.fn();
    new SocketHub().accept({ ws, onConnect });
    expect(ws.sent[0]).toMatch(/^0\{"sid":/);
    expect(onConnect).not.toHaveBeenCalled();
    ws.fire('message', '40');
    expect(ws.sent[1]).toMatch(/^40\{"sid":/);
    expect(onConnect).toHaveBeenCalledOnce();
  });

  it('delivers events, and ignores malformed or faked ones', () => {
    const { ws, socket } = connect({ hub: new SocketHub() });
    const onClue = vi.fn();
    const onDisconnect = vi.fn();
    socket.on('clue', onClue);
    socket.on('disconnect', onDisconnect);
    ws.fire('message', '42["clue",{"text":"sun"}]');
    ws.fire('message', '42not json');
    ws.fire('message', '42["disconnect"]');
    expect(onClue.mock.calls).toEqual([[{ text: 'sun' }]]);
    expect(onDisconnect).not.toHaveBeenCalled();
  });

  it('sends to a room, a single socket, and everyone but the sender', () => {
    const hub = new SocketHub();
    const a = connect({ hub });
    const b = connect({ hub });
    const outsider = connect({ hub });
    a.socket.join('ABCD');
    b.socket.join('ABCD');
    hub.to('ABCD').emit('all');
    hub.to(a.socket.id).emit('only-a');
    a.socket.to('ABCD').emit('not-a');
    expect(a.ws.sent).toEqual(['42["all"]', '42["only-a"]']);
    expect(b.ws.sent).toEqual(['42["all"]', '42["not-a"]']);
    expect(outsider.ws.sent).toEqual([]);
  });

  it('runs disconnect handlers once, before a server side disconnect returns', () => {
    const hub = new SocketHub();
    const { ws, socket } = connect({ hub });
    const onDisconnect = vi.fn();
    socket.on('disconnect', onDisconnect);
    socket.disconnect(true);
    expect(onDisconnect).toHaveBeenCalledOnce();
    expect(ws.sent).toEqual(['41']);
    expect(ws.closed).toBe(true);
    ws.fire('close');
    expect(onDisconnect).toHaveBeenCalledOnce();
    expect(hub.isEmpty()).toBe(true);
  });

  it('pings quiet clients and drops the ones that stop answering', () => {
    const hub = new SocketHub();
    const alive = connect({ hub });
    const dead = connect({ hub });
    for (let elapsed = 0; elapsed < 60_000; elapsed += 5_000) {
      vi.advanceTimersByTime(5_000);
      hub.heartbeat();
      if (alive.ws.sent.at(-1) === '2') alive.ws.fire('message', '3');
    }
    expect(alive.ws.closed).toBe(false);
    expect(dead.ws.sent).toContain('2');
    expect(dead.ws.closed).toBe(true);
  });

  it('counts as idle when tabs only answer pings, and lets every one of them go', () => {
    const hub = new SocketHub();
    const { ws } = connect({ hub });
    vi.advanceTimersByTime(60_000);
    ws.fire('message', '42["clue"]');
    vi.advanceTimersByTime(59_000);
    ws.fire('message', '3');
    expect(hub.isIdle(60_000)).toBe(false);
    vi.advanceTimersByTime(1_000);
    expect(hub.isIdle(60_000)).toBe(true);
    hub.disconnectAll();
    expect(ws.sent.at(-1)).toBe('41');
    expect(ws.closed).toBe(true);
    expect(hub.isEmpty()).toBe(true);
  });
});
