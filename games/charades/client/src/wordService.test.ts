import { describe, it, expect, vi, beforeEach } from 'vitest';
import { WordBuffer } from './wordService';

// Mock fetch globally
const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

function mockFetchResponse(words: string[]) {
  mockFetch.mockResolvedValueOnce({
    ok: true,
    json: async () => words,
  });
}

/** A fetch response the test resolves by hand, to hold a fetch in flight */
function mockPendingFetchResponse() {
  let resolve: (words: string[]) => void = () => {};
  mockFetch.mockReturnValueOnce(
    new Promise((r) => {
      resolve = (words) => r({ ok: true, json: async () => words });
    }),
  );
  return (words: string[]) => resolve(words);
}

describe('WordBuffer', () => {
  let buffer: WordBuffer;

  beforeEach(() => {
    buffer = new WordBuffer();
    mockFetch.mockReset();
  });

  it('serves every word of a fetched batch before fetching again', async () => {
    mockFetchResponse(['elephant', 'giraffe', 'penguin', 'dolphin', 'kangaroo']);
    await buffer.prefetch();
    expect(await buffer.consume()).toBe('elephant');
    expect(await buffer.consume()).toBe('giraffe');
    expect(await buffer.consume()).toBe('penguin');
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('starts the next fetch while the last word is still queued', async () => {
    mockFetchResponse(['elephant', 'giraffe']);
    await buffer.prefetch();
    mockFetchResponse(['dolphin', 'kangaroo']);
    expect(await buffer.consume()).toBe('elephant');
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(await buffer.consume()).toBe('giraffe');
    expect(await buffer.consume()).toBe('dolphin');
  });

  it('skips words that were already served or repeat within a batch', async () => {
    mockFetchResponse(['elephant']);
    mockFetchResponse(['Elephant', 'penguin', 'penguin']);
    mockFetchResponse(['dolphin']);
    expect(await buffer.consume()).toBe('elephant');
    expect(await buffer.consume()).toBe('penguin');
    expect(await buffer.consume()).toBe('dolphin');
  });

  it('waits for the in flight fetch instead of returning nothing', async () => {
    const resolveFetch = mockPendingFetchResponse();
    void buffer.prefetch();
    const first = buffer.consume();
    const second = buffer.consume();
    resolveFetch(['elephant', 'giraffe', 'penguin']);
    expect(await first).toBe('elephant');
    expect(await second).toBe('giraffe');
  });

  it('returns null without throwing when the fetch fails, then retries on the next consume', async () => {
    mockFetch.mockRejectedValueOnce(new Error('offline'));
    await expect(buffer.prefetch()).resolves.toBeUndefined();
    mockFetchResponse(['elephant']);
    expect(await buffer.consume()).toBe('elephant');
  });

  it('returns null when every retry fails', async () => {
    mockFetch.mockRejectedValue(new Error('offline'));
    expect(await buffer.consume()).toBeNull();
  });

  it('ignores a fetch that finishes after reset', async () => {
    const resolveStale = mockPendingFetchResponse();
    void buffer.prefetch();
    buffer.reset();
    mockFetchResponse(['dolphin']);
    const fresh = buffer.consume();
    resolveStale(['elephant']);
    expect(await fresh).toBe('dolphin');
    expect(buffer.usedWords.has('elephant')).toBe(false);
  });

  it('reset clears used words', async () => {
    mockFetchResponse(['elephant']);
    await buffer.consume();
    buffer.reset();
    expect(buffer.usedWords.size).toBe(0);
  });

  it('does not duplicate prefetch calls', async () => {
    mockFetchResponse(['elephant', 'giraffe']);
    const p1 = buffer.prefetch();
    const p2 = buffer.prefetch();
    await Promise.all([p1, p2]);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });
});
