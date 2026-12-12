const FETCH_COUNT = 5;
const MAX_RETRIES = 3;

async function fetchWordsFromApi(count: number, difficulty: number): Promise<string[]> {
  const res = await fetch(`/api/words?count=${count}&difficulty=${difficulty}`);
  if (!res.ok) throw new Error(`API returned ${res.status}`);
  return (await res.json()) as string[];
}

async function fetchUniqueWords(count: number, difficulty: number, usedWords: Set<string>): Promise<string[]> {
  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    const words = await fetchWordsFromApi(count, difficulty);
    const fresh = words.filter((w) => !usedWords.has(w.toLowerCase()));
    if (fresh.length > 0) return fresh;
  }
  return [];
}

const COMPETITIVE_DIFFICULTY = 4; // very hard
/** Refill in the background once the queue is down to this many words, so consume rarely waits */
const REFILL_THRESHOLD = 1;

export class WordBuffer {
  private queue: string[] = [];
  private fetchPromise: Promise<void> | null = null;
  /** Bumped by reset so a fetch started before the reset cannot write into the new state */
  private generation = 0;
  readonly usedWords = new Set<string>();

  /** Starts a fetch when the queue is low; resolves when the in flight fetch (if any) settles. Never rejects. */
  prefetch(): Promise<void> {
    if (this.queue.length > REFILL_THRESHOLD) return Promise.resolve();
    this.fetchPromise ??= this.fetchBatch(this.generation);
    return this.fetchPromise;
  }

  private async fetchBatch(generation: number): Promise<void> {
    try {
      const words = await fetchUniqueWords(FETCH_COUNT, COMPETITIVE_DIFFICULTY, this.usedWords);
      if (generation !== this.generation) return;
      for (const raw of words) {
        const word = raw.toLowerCase();
        if (this.usedWords.has(word)) continue;
        this.usedWords.add(word);
        this.queue.push(word);
      }
    } catch {
      // Network or API failure: the queue stays as is, consume returns null and callers decide what to do
    } finally {
      if (generation === this.generation) this.fetchPromise = null;
    }
  }

  /** Next unused word, or null when the queue is empty and a fetch could not fill it */
  async consume(): Promise<string | null> {
    if (this.queue.length === 0) await this.prefetch();
    const word = this.queue.shift() ?? null;
    void this.prefetch();
    return word;
  }

  reset() {
    this.generation++;
    this.queue = [];
    this.fetchPromise = null;
    this.usedWords.clear();
  }
}

export async function fetchCasualWords(count: number, difficulty: number, usedWords: Set<string>): Promise<string[]> {
  const words = await fetchUniqueWords(Math.max(count, FETCH_COUNT), difficulty, usedWords);
  const result = words.slice(0, count).map((w) => w.toLowerCase());
  result.forEach((w) => usedWords.add(w));
  return result;
}
