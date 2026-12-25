import type { WordCategory } from '@games/interference-shared';
import categoryLabels from './index.json' with { type: 'json' };
import animals from './animals.json' with { type: 'json' };
import aroundTheHouse from './around-the-house.json' with { type: 'json' };
import artsAndCulture from './arts-and-culture.json' with { type: 'json' };
import food from './food.json' with { type: 'json' };
import nature from './nature.json' with { type: 'json' };
import objects from './objects.json' with { type: 'json' };
import peopleAndJobs from './people-and-jobs.json' with { type: 'json' };
import places from './places.json' with { type: 'json' };
import scienceAndTech from './science-and-tech.json' with { type: 'json' };
import sportsAndGames from './sports-and-games.json' with { type: 'json' };

// Imported, not read from disk, so the same code also runs on Cloudflare Workers.
const WORDS_BY_CATEGORY = new Map<string, string[]>(
  Object.entries({
    animals,
    food,
    places,
    objects,
    nature,
    'people-and-jobs': peopleAndJobs,
    'sports-and-games': sportsAndGames,
    'science-and-tech': scienceAndTech,
    'arts-and-culture': artsAndCulture,
    'around-the-house': aroundTheHouse,
  }),
);

export const WORD_CATEGORIES: WordCategory[] = categoryLabels.map((c) => ({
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
