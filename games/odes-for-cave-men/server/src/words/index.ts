import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));

export interface WordEntry {
  word1: string;
  word3: string;
}

function loadList(filename: string): WordEntry[] {
  const raw = readFileSync(join(__dirname, filename), 'utf-8');
  const data = JSON.parse(raw);
  const entries: Array<{ '1': string; '3': string }> = Array.isArray(data) ? data : data.game_data;
  return entries.map((e) => ({ word1: e['1'], word3: e['3'] }));
}

const ALL_WORDS: WordEntry[] = [
  ...loadList('base_game_gray.json'),
  ...loadList('base_game_red.json'),
  ...loadList('expansion_gray.json'),
  ...loadList('expansion_red.json'),
  ...loadList('generated.json'),
];

export const TOTAL_WORD_COUNT = ALL_WORDS.length;

/**
 * Returns `count` random words, excluding any indices in `usedIndices`.
 * Returns the words along with their indices so the caller can track usage.
 */
export function getRandomWords(count: number, usedIndices: Set<number>): Array<WordEntry & { index: number }> {
  const allIndices = ALL_WORDS.map((_, i) => i);
  const available = allIndices.filter((i) => !usedIndices.has(i));

  // If not enough unused words remain, reset (draw from the full pool)
  const pool = available.length >= count ? available : allIndices;
  const take = Math.min(count, pool.length);

  // Partial Fisher Yates: uniform, and only shuffles the `take` slots we return
  for (let i = 0; i < take; i++) {
    const j = i + Math.floor(Math.random() * (pool.length - i));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, take).map((index) => ({ ...ALL_WORDS[index], index }));
}
