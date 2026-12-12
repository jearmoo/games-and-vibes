import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import type { WordCategory } from '@games/interference-shared';

const wordsDir = dirname(fileURLToPath(import.meta.url));

function readJson<T>(filename: string): T {
  return JSON.parse(readFileSync(join(wordsDir, filename), 'utf-8')) as T;
}

const CATEGORY_LABELS = readJson<Omit<WordCategory, 'count'>[]>('index.json');

const WORDS_BY_CATEGORY = new Map<string, string[]>(
  CATEGORY_LABELS.map((c) => [c.id, readJson<string[]>(`${c.id}.json`)]),
);

export const WORD_CATEGORIES: WordCategory[] = CATEGORY_LABELS.map((c) => ({
  ...c,
  count: WORDS_BY_CATEGORY.get(c.id)!.length,
}));

export const ALL_CATEGORY_IDS: string[] = WORD_CATEGORIES.map((c) => c.id);

export function wordPool({ categories }: { categories: string[] }): string[] {
  const pool = new Set<string>();
  for (const id of categories) {
    for (const word of WORDS_BY_CATEGORY.get(id) ?? []) pool.add(word);
  }
  return [...pool];
}

/**
 * Picks a random unused word from the selected categories. When every word in the pool has been used,
 * the pool's words are released and picking starts over. Returns the new used list (the input is not mutated).
 */
export function pickWord({ categories, usedWords }: { categories: string[]; usedWords: string[] }): {
  word: string;
  usedWords: string[];
} {
  const pool = wordPool({ categories });
  const used = new Set(usedWords);
  let available = pool.filter((w) => !used.has(w));
  let nextUsed = usedWords;
  if (available.length === 0) {
    const poolSet = new Set(pool);
    nextUsed = usedWords.filter((w) => !poolSet.has(w));
    available = pool;
  }
  const word = available[Math.floor(Math.random() * available.length)];
  return { word, usedWords: [...nextUsed, word] };
}
