import { describe, expect, it } from 'vitest';
import { completeGuessCode, emptyGuessSlots, moveGuessDigit, placeGuessDigit } from './guessSlots';

describe('guess slots', () => {
  it('places digits into any slot without requiring sequence order', () => {
    const slots = moveGuessDigit(emptyGuessSlots(), 2, null, 1);
    expect(slots).toEqual([null, 2, null]);
  });

  it('moves, swaps, and removes placed digits', () => {
    let slots = moveGuessDigit(emptyGuessSlots(), 1, null, 0);
    slots = moveGuessDigit(slots, 2, null, 1);
    slots = moveGuessDigit(slots, 2, 1, 0);
    expect(slots).toEqual([2, 1, null]);

    slots = moveGuessDigit(slots, 2, 0, null);
    expect(slots).toEqual([null, 1, null]);
  });

  it('fills the first empty slot on tap and advances to the next one', () => {
    let placement = placeGuessDigit(emptyGuessSlots(), 2, null);
    expect(placement).toEqual({ slots: [2, null, null], selectedSlot: 1 });

    placement = placeGuessDigit(placement.slots, 4, placement.selectedSlot);
    expect(placement).toEqual({ slots: [2, 4, null], selectedSlot: 2 });

    placement = placeGuessDigit(placement.slots, 1, placement.selectedSlot);
    expect(placement).toEqual({ slots: [2, 4, 1], selectedSlot: null });
  });

  it('only replaces a filled slot when that slot is explicitly selected', () => {
    const placement = placeGuessDigit([2, null, 1], 4, 0);
    expect(placement).toEqual({ slots: [4, null, 1], selectedSlot: 1 });
  });

  it('only returns a final code when all slots are filled', () => {
    expect(completeGuessCode([1, null, 3])).toBeNull();
    expect(completeGuessCode([1, 4, 3])).toEqual([1, 4, 3]);
  });
});
