/** How many letters shape a wave. More than this only adds fine wiggle nobody can tell apart. */
const LETTERS_USED = 6;
const SAMPLES = 200;

export type Wave = (x: number) => number;

const cache = new Map<string, Wave>();

/**
 * The wave that belongs to a name or a word: one overtone per letter, where the letter sets how strong the overtone is
 * and where it starts. The same text gives the same wave on every phone. Repeats every 1, peaks at 1.
 */
export function nameWave(text: string): Wave {
  const key = text.trim().toLowerCase();
  const cached = cache.get(key);
  if (cached) return cached;
  const letters = [...key].filter((ch) => ch !== ' ').slice(0, LETTERS_USED);
  const parts = (letters.length > 0 ? letters : ['a']).map((ch, i) => {
    const code = ch.codePointAt(0)!;
    return {
      harmonic: i + 1,
      amp: (0.35 + (0.65 * (code % 26)) / 25) / Math.pow(i + 1, 0.7),
      phase: (code * 2.399) % (Math.PI * 2),
    };
  });
  const raw = (x: number) =>
    parts.reduce((sum, p) => sum + p.amp * Math.sin(p.harmonic * x * Math.PI * 2 + p.phase), 0);
  let peak = 0.001;
  for (let i = 0; i < SAMPLES; i++) peak = Math.max(peak, Math.abs(raw(i / SAMPLES)));
  const wave: Wave = (x) => raw(x) / peak;
  cache.set(key, wave);
  return wave;
}
