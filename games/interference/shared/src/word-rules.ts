// Word rules shared by server (clue validation, duplicate pre cancel, guess check), client (inline validation) and
// bots, so every side agrees on what counts as the same word.

export const MAX_CLUE_LENGTH = 20;

/** Letters (any script, combining marks allowed), with optional inner apostrophes (straight or typographic) or hyphens. */
const CLUE_PATTERN = /^\p{L}[\p{L}\p{M}]*(?:['’-][\p{L}\p{M}]+)*$/u;

/** Apostrophes (straight, typographic, modifier letter) and hyphens (ascii, unicode hyphen, non breaking hyphen). */
const IGNORED_MARKS = /['‘’ʼ\-‐‑]/g;

/** Canonical comparison key: NFKC (folds fullwidth and compatibility forms), lowercase, trimmed, no apostrophes or hyphens. */
export function normalizeWord(text: string): string {
  return text.normalize('NFKC').toLowerCase().trim().replace(IGNORED_MARKS, '');
}

/** Whole word irregular plurals: [singular, plural]. */
const IRREGULAR_WORDS: readonly (readonly [string, string])[] = [
  ['person', 'people'],
  ['ox', 'oxen'],
  ['die', 'dice'],
  ['cactus', 'cacti'],
  ['fungus', 'fungi'],
  ['octopus', 'octopi'],
];

/** Irregular endings that also apply inside compounds (caveman, mailman, dormouse): [singular, plural]. */
const IRREGULAR_ENDINGS: readonly (readonly [string, string])[] = [
  ['woman', 'women'],
  ['man', 'men'],
  ['mouse', 'mice'],
  ['louse', 'lice'],
  ['goose', 'geese'],
  ['tooth', 'teeth'],
  ['foot', 'feet'],
  ['child', 'children'],
];

/** Shortest prefix before an irregular ending that still reads as a compound ("snow" in snowman, not "hu" in human). */
const MIN_COMPOUND_PREFIX = 3;

/** Singular nouns that end in s but are not "+s" plurals of anything. */
const SINGULAR_S_WORDS = new Set(['canvas', 'atlas', 'gas', 'lens', 'bias', 'news', 'pancreas', 'christmas']);

const VOWELS = 'aeiou';

function endsWithAny({ word, endings }: { word: string; endings: readonly string[] }): boolean {
  return endings.some((ending) => word.endsWith(ending));
}

/** Endings that take "es" rather than "s" (box, bus, glass, brush, church, potato). */
const ES_STEM_ENDINGS = ['s', 'x', 'z', 'ch', 'sh', 'o'];
/** Stems that never take a bare "s" (foxs, glasss, brushs). "ch" is allowed: stomachs, monarchs. */
const NO_BARE_S_STEM_ENDINGS = ['s', 'x', 'z', 'sh'];
const MIN_O_ES_STEM = 4;

function isConsonantY(stem: string): boolean {
  return stem.length >= 2 && stem.endsWith('y') && !VOWELS.includes(stem[stem.length - 2]);
}

/** Candidate singulars of `word` under regular English plural rules. Each candidate is a real transform of `word`. */
function regularSingulars(word: string): string[] {
  const out: string[] = [];
  if (word.endsWith('ies') && word.length > 4) {
    const stem = word.slice(0, -3);
    if (!VOWELS.includes(stem[stem.length - 1])) out.push(`${stem}y`);
  }
  if (word.endsWith('ves') && word.length > 4) {
    const stem = word.slice(0, -3);
    out.push(`${stem}f`, `${stem}fe`);
  }
  if (word.endsWith('es') && word.length > 3) {
    const stem = word.slice(0, -2);
    // "o" stems are only "es" plurals when long enough (potatoes, heroes), so "shoes" never yields "sho".
    const shortOStem = stem.endsWith('o') && stem.length < MIN_O_ES_STEM;
    if (endsWithAny({ word: stem, endings: ES_STEM_ENDINGS }) && !shortOStem) out.push(stem);
  }
  // Bare "s": not when the word itself looks singular (bus, iris, glass) or the stem would need "es" or "ies".
  if (word.endsWith('s') && word.length > 2 && !endsWithAny({ word, endings: ['ss', 'us', 'is'] })) {
    const stem = word.slice(0, -1);
    const needsOtherSuffix = endsWithAny({ word: stem, endings: NO_BARE_S_STEM_ENDINGS }) || isConsonantY(stem);
    if (!needsOtherSuffix && !SINGULAR_S_WORDS.has(word)) out.push(stem);
  }
  return out;
}

function irregularSingulars(word: string): string[] {
  const out: string[] = [];
  for (const [singular, plural] of IRREGULAR_WORDS) {
    if (word === plural) out.push(singular);
  }
  for (const [singular, plural] of IRREGULAR_ENDINGS) {
    if (!word.endsWith(plural)) continue;
    const prefix = word.slice(0, -plural.length);
    if (prefix.length === 0 || prefix.length >= MIN_COMPOUND_PREFIX) out.push(`${prefix}${singular}`);
  }
  return out;
}

/** True when `singular` is a real singular form of `plural` (regular rules or the irregular tables). */
function isPluralOf({ plural, singular }: { plural: string; singular: string }): boolean {
  return regularSingulars(plural).includes(singular) || irregularSingulars(plural).includes(singular);
}

/** Same word after normalization, or one is a real plural of the other (either direction). */
export function isSameWord({ a, b }: { a: string; b: string }): boolean {
  const x = normalizeWord(a);
  const y = normalizeWord(b);
  if (x === y) return true;
  return isPluralOf({ plural: x, singular: y }) || isPluralOf({ plural: y, singular: x });
}

/**
 * For each clue, whether it matches another clue in the list (same word, or a plural of it), so it is auto cancelled
 * and labelled a duplicate. Uses the same rule as guesses: "dog" and "dogs" cancel, "bus" and "bu" do not.
 */
export function collidingClues(texts: readonly string[]): boolean[] {
  return texts.map((text, i) => texts.some((other, j) => j !== i && isSameWord({ a: text, b: other })));
}

/** Anything that is not a letter, mark, digit, space, apostrophe or hyphen (marks normalizeWord already drops). */
const GUESS_PUNCTUATION = /[^\p{L}\p{M}\p{N}\s'‘’ʼ\-‐‑]/gu;
const LEADING_ARTICLE = /^(?:a|an|the)\s+/;

/** A guess as a person means it: punctuation dropped ("cat!"), spaces collapsed, a leading article dropped ("a cat"). */
export function cleanGuess(text: string): string {
  const words = text.normalize('NFKC').toLowerCase().replace(GUESS_PUNCTUATION, ' ').trim().replace(/\s+/g, ' ');
  return words.replace(LEADING_ARTICLE, '');
}

/** True when the guess names the secret word, ignoring punctuation, a leading article, case and plurals. */
export function isCorrectGuess({ guess, word }: { guess: string; word: string }): boolean {
  return isSameWord({ a: cleanGuess(guess), b: word });
}

/** Returns an error message, or null when the clue is valid. */
export function validateClue({ text, secretWord }: { text: string; secretWord: string }): string | null {
  const trimmed = text.normalize('NFKC').trim();
  if (!trimmed) return 'Clue cannot be empty.';
  if (/\s/.test(trimmed)) return 'Clue must be a single word.';
  if ([...trimmed].length > MAX_CLUE_LENGTH) return `Clue must be at most ${MAX_CLUE_LENGTH} letters.`;
  if (!CLUE_PATTERN.test(trimmed)) return 'Clue can only use letters, with an optional apostrophe or hyphen.';
  if (isSameWord({ a: trimmed, b: secretWord })) return 'Clue cannot be the secret word.';
  return null;
}

/** Clue text as stored and shown: NFKC normalized and trimmed (case and marks kept as typed). */
export function cleanClueText(text: string): string {
  return text.normalize('NFKC').trim();
}
