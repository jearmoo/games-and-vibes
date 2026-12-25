import type { MetricsStore, RoomStore } from '@games/server-core';

const ROOM_PREFIX = 'room:';
const METRICS_KEY = 'metrics';

/** The part of a Durable Object's synchronous storage these stores use. */
export interface KeyValueStorage {
  get<T>(key: string): T | undefined;
  put<T>(key: string, value: T): void;
  delete(key: string): boolean;
  list<T>(options: { prefix: string }): Iterable<[string, T]>;
}

/** One entry per room, written only when that room changed. */
export class StorageRoomStore implements RoomStore {
  private readonly saved = new Map<string, string>();

  constructor(private readonly kv: KeyValueStorage) {}

  save(data: object[]): void {
    const gone = new Set(this.saved.keys());
    for (const room of data) {
      const key = ROOM_PREFIX + (room as { code: string }).code;
      const json = JSON.stringify(room);
      gone.delete(key);
      if (this.saved.get(key) === json) continue;
      this.kv.put(key, json);
      this.saved.set(key, json);
    }
    for (const key of gone) {
      this.kv.delete(key);
      this.saved.delete(key);
    }
  }

  restore(): object[] {
    for (const [key, json] of this.kv.list<string>({ prefix: ROOM_PREFIX })) this.saved.set(key, json);
    return [...this.saved.values()].map((json) => JSON.parse(json) as object);
  }

  clear(): void {
    this.save([]);
  }
}

export class StorageMetricsStore implements MetricsStore {
  private saved = '';

  constructor(private readonly kv: KeyValueStorage) {}

  load(): object | null {
    this.saved = this.kv.get<string>(METRICS_KEY) ?? '';
    return this.saved ? (JSON.parse(this.saved) as object) : null;
  }

  async flush(data: object): Promise<void> {
    this.flushSync(data);
  }

  flushSync(data: object): void {
    const json = JSON.stringify(data);
    if (json === this.saved) return;
    this.kv.put(METRICS_KEY, json);
    this.saved = json;
  }
}
