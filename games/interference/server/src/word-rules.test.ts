import { describe, expect, it } from 'vitest';
import {
  cleanClueText,
  cleanGuess,
  collidingClues,
  isCorrectGuess,
  isNearMatch,
  isSameWord,
  nearMatchOrder,
  normalizeWord,
  validateClue,
} from '@games/interference-shared';

describe('normalizeWord', () => {
  it('folds width, case, spaces, apostrophes and hyphens', () => {
    expect(normalizeWord('  Sun-Flower ')).toBe('sunflower');
    expect(normalizeWord('ｓｕｎｆｌｏｗｅｒ')).toBe('sunflower');
    expect(normalizeWord('don’t')).toBe('dont');
    expect(normalizeWord("don't")).toBe('dont');
    expect(normalizeWord('éclair')).toBe('éclair');
  });
});

describe('isSameWord', () => {
  const same = (a: string, b: string) => isSameWord({ a, b }) && isSameWord({ a: b, b: a });

  it('matches regular plurals both ways', () => {
    expect(same('dogs', 'dog')).toBe(true);
    expect(same('foxes', 'fox')).toBe(true);
    expect(same('buses', 'bus')).toBe(true);
    expect(same('glass', 'glasses')).toBe(true);
    expect(same('brushes', 'brush')).toBe(true);
    expect(same('potatoes', 'potato')).toBe(true);
    expect(same('dominoes', 'domino')).toBe(true);
    expect(same('keys', 'key')).toBe(true);
    expect(same('shoes', 'shoe')).toBe(true);
  });

  it('matches ies to y and ves to f or fe', () => {
    expect(same('strawberries', 'strawberry')).toBe(true);
    expect(same('cherries', 'cherry')).toBe(true);
    expect(same('knives', 'knife')).toBe(true);
    expect(same('leaves', 'leaf')).toBe(true);
    expect(same('wolves', 'wolf')).toBe(true);
    expect(same('bookshelves', 'bookshelf')).toBe(true);
    expect(same('scarves', 'scarf')).toBe(true);
  });

  it('matches irregular plurals, including compounds', () => {
    expect(same('mice', 'mouse')).toBe(true);
    expect(same('geese', 'goose')).toBe(true);
    expect(same('men', 'man')).toBe(true);
    expect(same('women', 'woman')).toBe(true);
    expect(same('children', 'child')).toBe(true);
    expect(same('teeth', 'tooth')).toBe(true);
    expect(same('feet', 'foot')).toBe(true);
    expect(same('people', 'person')).toBe(true);
    expect(same('cavemen', 'caveman')).toBe(true);
    expect(same('mailmen', 'mailman')).toBe(true);
    expect(same('cacti', 'cactus')).toBe(true);
  });

  it('matches after normalization', () => {
    expect(same('Sun-Flower', 'sunflower')).toBe(true);
    expect(same('ＣＨＥＲＲＩＥＳ', 'cherry')).toBe(true);
  });

  it('rejects arbitrary suffix stripping', () => {
    expect(same('bu', 'bus')).toBe(false);
    expect(same('glas', 'glass')).toBe(false);
    expect(same('princes', 'princess')).toBe(false);
    expect(same('canva', 'canvas')).toBe(false);
    expect(same('cactu', 'cactus')).toBe(false);
    expect(same('sho', 'shoes')).toBe(false);
    expect(same('humen', 'human')).toBe(false);
    expect(same('fox', 'fix')).toBe(false);
    expect(same('foxs', 'fox')).toBe(false);
    expect(same('cherrys', 'cherry')).toBe(false);
  });
});

describe('validateClue', () => {
  it('rejects plural and spelling variants of the secret word', () => {
    for (const [text, secretWord] of [
      ['strawberries', 'strawberry'],
      ['knives', 'knife'],
      ['leaves', 'leaf'],
      ['mice', 'mouse'],
      ['sun-flower', 'sunflower'],
      ['ｓｕｎｆｌｏｗｅｒ', 'sunflower'],
      ['glass', 'glasses'],
    ]) {
      expect(validateClue({ text, secretWord })).toMatch(/secret word/);
    }
  });

  it('accepts typographic apostrophes and combining accents', () => {
    expect(validateClue({ text: 'don’t', secretWord: 'elephant' })).toBeNull();
    expect(validateClue({ text: 'éclair', secretWord: 'elephant' })).toBeNull();
    expect(validateClue({ text: 'não', secretWord: 'elephant' })).toBeNull();
    expect(validateClue({ text: 'bus', secretWord: 'bu' })).toBeNull();
  });

  it('cleans clue text for storage', () => {
    expect(cleanClueText('  ｄｏｇ ')).toBe('dog');
  });
});

describe('collidingClues', () => {
  it('cancels identical clues and plural pairs, in either order', () => {
    expect(collidingClues(['dog', 'dogs', 'cat'])).toEqual([true, true, false]);
    expect(collidingClues(['Dogs', 'DOG'])).toEqual([true, true]);
    expect(collidingClues(['berries', 'berry', 'leaf', 'leaves'])).toEqual([true, true, true, true]);
    expect(collidingClues(['mouse', 'mice', 'men', 'man'])).toEqual([true, true, true, true]);
    expect(collidingClues(['box', 'boxes', 'boxes'])).toEqual([true, true, true]);
    expect(collidingClues(['ｄｏｇ', 'dog'])).toEqual([true, true]);
    expect(collidingClues(['éclair', 'éclairs', 'eclair'])).toEqual([true, true, false]);
  });

  it('does not pair words that only look like a plural of each other', () => {
    expect(collidingClues(['bus', 'bu'])).toEqual([false, false]);
    expect(collidingClues(['glass', 'glas'])).toEqual([false, false]);
    expect(collidingClues(['news', 'new'])).toEqual([false, false]);
    expect(collidingClues(['lens', 'len'])).toEqual([false, false]);
    expect(collidingClues(['iris', 'iri'])).toEqual([false, false]);
    expect(collidingClues(['princess', 'princes'])).toEqual([false, false]);
    expect(collidingClues(['shoes', 'sho'])).toEqual([false, false]);
    expect(collidingClues(['human', 'humen'])).toEqual([false, false]);
    expect(collidingClues(['cat', 'cart', 'dog'])).toEqual([false, false, false]);
  });

  it('handles empty and single lists', () => {
    expect(collidingClues([])).toEqual([]);
    expect(collidingClues(['dog'])).toEqual([false]);
  });
});

describe('cleanGuess and isCorrectGuess', () => {
  it('drops punctuation, a leading article and extra spaces', () => {
    expect(cleanGuess('cat!')).toBe('cat');
    expect(cleanGuess('  A   Cat. ')).toBe('cat');
    expect(cleanGuess('the "cat"?')).toBe('cat');
    expect(cleanGuess('an apple')).toBe('apple');
    expect(cleanGuess('¿éclair?')).toBe('éclair');
    expect(cleanGuess('ice cream!')).toBe('ice cream');
    expect(cleanGuess('a')).toBe('a');
    expect(cleanGuess('the')).toBe('the');
    expect(cleanGuess('theater')).toBe('theater');
    expect(cleanGuess('another')).toBe('another');
  });

  it('accepts what a person would call the word', () => {
    for (const guess of ['cat!', 'a cat', 'The Cat.', 'CATS?', "'cat'", 'cat’s', 'ｃａｔ!']) {
      expect(isCorrectGuess({ guess, word: 'cat' })).toBe(true);
    }
    expect(isCorrectGuess({ guess: 'Sun-Flower!', word: 'sunflower' })).toBe(true);
    expect(isCorrectGuess({ guess: 'an éclair', word: 'éclair' })).toBe(true);
    expect(isCorrectGuess({ guess: 'the buses', word: 'bus' })).toBe(true);
  });

  it('rejects other words, including look alike suffixes and articles glued on', () => {
    for (const guess of ['cart', 'acat', 'thecat', 'ca t', 'cat dog', 'a', '!!!']) {
      expect(isCorrectGuess({ guess, word: 'cat' })).toBe(false);
    }
    expect(isCorrectGuess({ guess: 'bu', word: 'bus' })).toBe(false);
    expect(isCorrectGuess({ guess: 'a bu', word: 'bus' })).toBe(false);
    expect(isCorrectGuess({ guess: 'theater', word: 'ater' })).toBe(false);
  });
});

describe('isNearMatch', () => {
  const near = (a: string, b: string) => isNearMatch({ a, b }) && isNearMatch({ a: b, b: a });

  it('pairs word families, compounds and typos', () => {
    expect(near('dog', 'dogs')).toBe(true);
    expect(near('run', 'running')).toBe(true);
    expect(near('running', 'runner')).toBe(true);
    expect(near('snow', 'Snowman')).toBe(true);
    expect(near('man', 'fireman')).toBe(true);
    expect(near('happy', 'happiness')).toBe(true);
    expect(near('receive', 'recieve')).toBe(true);
    expect(near('swim', 'swam')).toBe(true);
    expect(near('sun-flower', 'sunflowers')).toBe(true);
  });

  it('leaves unrelated and merely short words apart', () => {
    expect(near('cat', 'car')).toBe(false);
    expect(near('sea', 'ocean')).toBe(false);
    expect(near('river', 'bridge')).toBe(false);
    expect(near('at', 'cat')).toBe(false);
    expect(near('table', 'cable')).toBe(true); // one letter apart: listed together, a person decides
  });
});

describe('nearMatchOrder', () => {
  const ordered = (texts: string[]) => nearMatchOrder(texts).map((i) => texts[i]);

  it('is alphabetical when nothing is alike', () => {
    expect(ordered(['Mango', 'apple', 'kiwi'])).toEqual(['apple', 'kiwi', 'Mango']);
    expect(ordered([])).toEqual([]);
  });

  it('lists near matches together under their first word', () => {
    expect(ordered(['water', 'boat', 'running', 'apple', 'runner', 'waterfall'])).toEqual([
      'apple',
      'boat',
      'runner',
      'running',
      'water',
      'waterfall',
    ]);
    expect(ordered(['zoo', 'snowman', 'bridge', 'man', 'snow'])).toEqual(['bridge', 'man', 'snow', 'snowman', 'zoo']);
  });

  it('keeps identical clues in the order given', () => {
    expect(nearMatchOrder(['dog', 'cat', 'dog'])).toEqual([1, 0, 2]);
  });
});
