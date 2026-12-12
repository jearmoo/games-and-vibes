import type {
  InterferenceClientToServerEvents,
  InterferenceGameView,
  InterferenceRoomDTO,
  InterferenceServerToClientEvents,
  JoinedPayload,
} from '@games/interference-shared';
import { io, type Socket } from 'socket.io-client';

export type InterferenceSocket = Socket<InterferenceServerToClientEvents, InterferenceClientToServerEvents>;

export interface ReceivedEvent {
  event: string;
  payload: unknown;
}

const WAIT_TIMEOUT_MS = 5000;

/** A hand driven Interference player: records every event it receives and waits on its own latest view. */
export class ScriptedClient {
  readonly name: string;
  readonly socket: InterferenceSocket;
  readonly received: ReceivedEvent[] = [];
  playerId = '';
  roomCode = '';
  room: InterferenceRoomDTO | null = null;
  view: InterferenceGameView | null = null;
  private readonly listeners = new Set<() => void>();

  constructor({ url, name }: { url: string; name: string }) {
    this.name = name;
    this.socket = io(url, { transports: ['websocket'], autoConnect: false });
    this.socket.onAny((event: string, payload: unknown) => {
      this.received.push({ event, payload });
      if (event === 'game:state') this.view = payload as InterferenceGameView;
      if (event === 'team:updated' && this.room) {
        this.room = { ...this.room, players: (payload as { players: InterferenceRoomDTO['players'] }).players };
      }
      if (event === 'settings:updated' && this.room) {
        this.room = { ...this.room, settings: (payload as { settings: InterferenceRoomDTO['settings'] }).settings };
      }
      for (const listener of this.listeners) listener();
    });
  }

  /** Creates a room (roomCode null) or joins one. */
  async enter({ roomCode }: { roomCode: string | null }): Promise<void> {
    this.socket.connect();
    const entered = this.next<JoinedPayload>(roomCode === null ? 'room:created' : 'room:joined');
    if (roomCode === null) this.socket.emit('room:create', { playerName: this.name });
    else this.socket.emit('room:join', { roomCode, playerName: this.name });
    const { playerId, roomCode: code, room } = await entered;
    this.playerId = playerId;
    this.roomCode = code;
    this.room = room;
  }

  /** Resolves with the payload of the next `event`. */
  next<T>(event: string): Promise<T> {
    const start = this.received.length;
    return this.until({
      description: `event ${event}`,
      check: () => this.received.slice(start).find((entry) => entry.event === event)?.payload as T | undefined,
    });
  }

  /** Resolves once the latest view satisfies predicate. */
  waitForView({
    description,
    predicate,
    timeoutMs,
  }: {
    description: string;
    predicate: (view: InterferenceGameView) => boolean;
    timeoutMs?: number;
  }): Promise<InterferenceGameView> {
    return this.until({
      description,
      timeoutMs,
      check: () => (this.view && predicate(this.view) ? this.view : undefined),
    });
  }

  /** Resolves once check returns something other than undefined. */
  until<T>({
    description,
    check,
    timeoutMs = WAIT_TIMEOUT_MS,
  }: {
    description: string;
    check: () => T | undefined;
    timeoutMs?: number;
  }): Promise<T> {
    return new Promise((resolve, reject) => {
      const run = () => {
        const value = check();
        if (value === undefined) return;
        done();
        resolve(value);
      };
      const timer = setTimeout(() => {
        done();
        reject(new Error(`${this.name} timed out waiting for ${description}`));
      }, timeoutMs);
      const done = () => {
        clearTimeout(timer);
        this.listeners.delete(run);
      };
      this.listeners.add(run);
      run();
    });
  }

  stop(): void {
    this.socket.removeAllListeners();
    this.socket.offAny();
    this.socket.disconnect();
  }
}
