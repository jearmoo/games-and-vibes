import { describe, expect, it, vi } from 'vitest';
import { KeyValueStorage, StorageRoomStore } from './storage-stores.js';

function fakeStorage() {
  const entries = new Map<string, unknown>();
  const put = vi.fn((key: string, value: unknown) => void entries.set(key, value));
  const kv = {
    get: (key: string) => entries.get(key),
    put,
    delete: (key: string) => entries.delete(key),
    list: ({ prefix }: { prefix: string }) => [...entries].filter(([key]) => key.startsWith(prefix)),
  } as KeyValueStorage;
  return { kv, put };
}

describe('StorageRoomStore', () => {
  it('restores what was saved and forgets rooms that are gone', () => {
    const { kv } = fakeStorage();
    const store = new StorageRoomStore(kv);
    store.save([{ code: 'AAAA' }, { code: 'BBBB' }]);
    store.save([{ code: 'BBBB', round: 2 }]);
    expect(new StorageRoomStore(kv).restore()).toEqual([{ code: 'BBBB', round: 2 }]);
  });

  it('deletes a restored room that has since closed', () => {
    const { kv } = fakeStorage();
    new StorageRoomStore(kv).save([{ code: 'AAAA' }]);
    const restarted = new StorageRoomStore(kv);
    restarted.restore();
    restarted.save([]);
    expect(new StorageRoomStore(kv).restore()).toEqual([]);
  });

  it('writes a room only when it changed', () => {
    const { kv, put } = fakeStorage();
    const store = new StorageRoomStore(kv);
    store.save([{ code: 'AAAA' }]);
    store.save([{ code: 'AAAA' }]);
    expect(put).toHaveBeenCalledOnce();
  });
});
