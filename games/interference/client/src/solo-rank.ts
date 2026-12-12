import type { PlayerScore } from '@games/interference-shared';

/** Shared ranks: tied scores share a place, the next place skips (5, 5, 3 gives 1st, 1st, 3rd). */
export function rankOf({ standings, playerId }: { standings: PlayerScore[]; playerId: string }): number | null {
  const mine = standings.find((s) => s.playerId === playerId);
  if (!mine) return null;
  return standings.filter((s) => s.score > mine.score).length + 1;
}

export function ordinal(n: number): string {
  const lastTwo = n % 100;
  if (lastTwo >= 11 && lastTwo <= 13) return `${n}th`;
  const suffix = { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] ?? 'th';
  return `${n}${suffix}`;
}
