import { describe, expect, it } from 'vitest';
import type { ClueRecord } from '@games/decrypto-shared';
import { cluesForSlot } from './shared';

describe('clue bank assignments', () => {
  it('adds miscommunication signals without changing correct clue counts', () => {
    const record: ClueRecord = {
      round: 2,
      team: 'red',
      encryptorId: 'p1',
      encryptorName: 'Rhea',
      code: [1, 2, 3],
      clues: [
        { kind: 'text', text: 'first' },
        { kind: 'text', text: 'second' },
        { kind: 'text', text: 'third' },
      ],
      decryptGuess: [1, 3, 2],
      interceptGuess: [4, 2, 1],
      decryptCorrect: false,
      interceptCorrect: false,
    };

    const slotOne = cluesForSlot([record], 'red', 0);
    expect(slotOne).toHaveLength(1);
    expect(slotOne[0]).toMatchObject({ miscommunication: false });

    const slotTwo = cluesForSlot([record], 'red', 1);
    expect(slotTwo.filter((item) => !item.miscommunication)).toHaveLength(1);
    expect(slotTwo.filter((item) => item.miscommunication)).toEqual([
      expect.objectContaining({ actualSlot: 3, miscommunication: true }),
    ]);
  });

  it('does not create miscommunication copies for a correct decrypt', () => {
    const record: ClueRecord = {
      round: 1,
      team: 'blue',
      encryptorId: 'p2',
      encryptorName: 'Bo',
      code: [4, 2, 1],
      clues: [
        { kind: 'text', text: 'fourth' },
        { kind: 'text', text: 'second' },
        { kind: 'text', text: 'first' },
      ],
      decryptGuess: [4, 2, 1],
      decryptCorrect: true,
      interceptCorrect: false,
    };

    expect(cluesForSlot([record], 'blue', 0).every((item) => !item.miscommunication)).toBe(true);
  });
});
