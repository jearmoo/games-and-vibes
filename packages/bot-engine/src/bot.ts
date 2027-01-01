import { io, type Socket } from 'socket.io-client';
import { ActionScheduler, type BotTiming } from './action-scheduler.js';
import { ROOM_ENTRY_EVENTS, isRoomEntryEvent, type RoomEntryPayload } from './lobby-state.js';
import { createRng, type Rng } from './rng.js';
import { seatLossFor } from './seat-loss.js';
import type { StepQueue } from './step-queue.js';
import type { BotAction, BotIdentity, BotMode, BotStrategy } from './strategy.js';

export interface BotOptions<TState> {
  url: string;
  strategy: BotStrategy<TState>;
  name: string;
  index: number;
  swarmSize: number;
  mode: BotMode;
  rng: Rng;
  timing: BotTiming;
  log: (line: string) => void;
  /** Called after every event this bot receives, once its state is folded in. */
  onUpdate: (bot: Bot<TState>) => void;
  /** Step mode: hold every non auto action in this queue until the user releases it. */
  stepQueue: StepQueue | null;
}

/** How long leave() waits after `room:leave` so the packet reaches the server before the socket closes. */
const LEAVE_FLUSH_MS = 250;

/** One NPC player: a real socket.io client that joins via the server-core lobby protocol and follows a strategy. */
export class Bot<TState> {
  state: TState;
  me: BotIdentity | null = null;
  /** Set when the bot loses its seat or cannot enter the room. */
  fatalError: string | null = null;
  /** Set when the host kicked this bot in fill mode. The bot has stopped; the rest of the swarm plays on. */
  kicked = false;

  private readonly options: BotOptions<TState>;
  private readonly socket: Socket;
  private readonly scheduler: ActionScheduler;
  private targetRoomCode: string | null = null;

  constructor(options: BotOptions<TState>) {
    this.options = options;
    this.state = options.strategy.initialState();
    // A game served under a path (https://arpitr.com/interference) has its socket there too. Passed whole, socket.io would
    // read the path as a namespace.
    const { origin, pathname } = new URL(options.url);
    this.socket = io(origin, {
      path: `${pathname.replace(/\/$/, '')}/socket.io`,
      transports: ['websocket'],
      autoConnect: false,
    });
    this.scheduler = new ActionScheduler({
      emit: (action) => this.emit(action),
      timing: options.timing,
      rng: options.rng,
      holder:
        options.stepQueue?.holderFor({
          owner: options.name,
          // An action without a key cannot be checked against a fresh decision, so it stays wanted.
          stillWanted: (action) => action.key === undefined || this.stillWanted(action),
        }) ?? null,
    });
  }

  get name(): string {
    return this.options.name;
  }

  /** Connects and creates a room (roomCode null) or joins one. Resolves once the server confirms the seat. */
  enter({ roomCode }: { roomCode: string | null }): Promise<BotIdentity> {
    this.targetRoomCode = roomCode;
    return new Promise((resolve, reject) => {
      const onEntry = () => {
        cleanup();
        resolve(this.me as BotIdentity);
      };
      const onError = (payload: { message: string }) => {
        cleanup();
        reject(new Error(`${this.name} could not enter room ${roomCode ?? '(new)'}: ${payload.message}`));
      };
      const onConnectError = (err: Error) => {
        cleanup();
        reject(new Error(`${this.name} could not connect to ${this.options.url}: ${err.message}`));
      };
      const cleanup = () => {
        for (const event of ROOM_ENTRY_EVENTS) {
          this.socket.off(event, onEntry);
        }
        this.socket.off('room:error', onError);
        this.socket.off('connect_error', onConnectError);
      };
      // socket.io-client runs onAny listeners first, so identity is already set when onEntry runs.
      for (const event of ROOM_ENTRY_EVENTS) {
        this.socket.once(event, onEntry);
      }
      this.socket.once('room:error', onError);
      this.socket.once('connect_error', onConnectError);
      this.socket.onAny((event: string, payload: unknown) => this.handleEvent({ event, payload }));
      this.socket.on('connect', () => this.announce());
      this.socket.connect();
    });
  }

  /** Disconnects without leaving: the server keeps this seat as a disconnected player. */
  stop(): void {
    this.detach();
    this.socket.disconnect();
  }

  /** Sends `room:leave` so the server drops this seat, waits briefly for the packet to flush, then disconnects. */
  async leave(): Promise<void> {
    this.detach();
    if (this.socket.connected && this.me) {
      this.socket.emit('room:leave');
      await new Promise((flushed) => setTimeout(flushed, LEAVE_FLUSH_MS));
    }
    this.socket.disconnect();
  }

  private detach(): void {
    this.scheduler.cancelAll();
    this.socket.removeAllListeners();
    this.socket.offAny();
  }

  private announce(): void {
    const { name } = this.options;
    if (this.me) {
      this.socket.emit('room:join', { roomCode: this.me.roomCode, playerName: name, sessionId: this.me.playerId });
      return;
    }
    if (this.targetRoomCode === null) {
      this.socket.emit('room:create', { playerName: name });
      return;
    }
    this.socket.emit('room:join', { roomCode: this.targetRoomCode, playerName: name });
  }

  private handleEvent({ event, payload }: { event: string; payload: unknown }): void {
    const { strategy, log, onUpdate } = this.options;
    if (isRoomEntryEvent(event)) {
      // A reconnect may have lost actions that were pending or in flight. Forget them, decide() below re-issues
      // whatever the fresh snapshot still needs.
      this.scheduler.reset();
      const entry = payload as RoomEntryPayload;
      this.me = {
        playerId: entry.playerId,
        roomCode: entry.roomCode,
        name: this.options.name,
        index: this.options.index,
      };
    }
    const seatLoss = seatLossFor({ event, mode: this.options.mode });
    if (seatLoss === 'kicked') {
      this.kicked = true;
      log(`${this.name} was kicked by the host and stopped`);
      this.stop();
      onUpdate(this);
      return;
    }
    if (seatLoss === 'fatal') {
      this.fatalError = `${this.name} lost its seat (${event}). Is another client using the same name?`;
      log(this.fatalError);
      this.stop();
      onUpdate(this);
      return;
    }
    if (event === 'room:error' && this.me) log(`${this.name} got room:error ${JSON.stringify(payload)}`);
    if (!this.me) return;

    const previous = this.state;
    this.state = strategy.reduce({ state: previous, event, payload, me: this.me });
    if (this.state !== previous) this.decide();
    onUpdate(this);
  }

  private decide(): void {
    if (!this.me) return;
    const { strategy, rng, mode, swarmSize } = this.options;
    const actions = strategy.decide({ state: this.state, me: this.me, rng, mode, swarmSize });
    this.scheduler.schedule(actions);
  }

  private stillWanted(action: BotAction): boolean {
    if (!this.me) return false;
    const { strategy, mode, swarmSize } = this.options;
    // A throwaway rng, so revalidating does not shift the seeded sequence real decisions draw from.
    const fresh = strategy.decide({ state: this.state, me: this.me, rng: createRng(0), mode, swarmSize });
    return fresh.some((candidate) => candidate.key === action.key);
  }

  private emit(action: BotAction): void {
    if (action.revalidate && !this.stillWanted(action)) {
      this.options.log(`${this.name} dropped stale ${action.event} (${action.key})`);
      return;
    }
    // socket.io buffers emits while disconnected and flushes them before the rejoin, when the server cannot place
    // them. Drop instead: re-entering the room resets the scheduler and decide() issues it again.
    if (!this.socket.connected) {
      this.options.log(`${this.name} dropped ${action.event} (${action.key ?? 'no key'}) while disconnected`);
      return;
    }
    this.options.log(`${this.name} -> ${action.event} ${JSON.stringify(action.payload ?? {})}`);
    if (action.payload === undefined) {
      this.socket.emit(action.event);
      return;
    }
    this.socket.emit(action.event, action.payload);
  }
}
