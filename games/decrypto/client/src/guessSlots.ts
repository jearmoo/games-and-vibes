import type { Code, CodeDigit } from '@games/decrypto-shared';

export type GuessSlots = [CodeDigit | null, CodeDigit | null, CodeDigit | null];

export function emptyGuessSlots(): GuessSlots {
  return [null, null, null];
}

export function codeToGuessSlots(code: Code): GuessSlots {
  return [...code];
}

export function completeGuessCode(slots: GuessSlots): Code | null {
  if (slots.some((digit) => digit === null)) return null;
  return slots as Code;
}

export function nextEmptyGuessSlot(slots: GuessSlots, afterSlot = -1): number | null {
  for (let offset = 1; offset <= slots.length; offset += 1) {
    const slotIndex = (afterSlot + offset) % slots.length;
    if (slots[slotIndex] === null) return slotIndex;
  }
  return null;
}

export function placeGuessDigit(
  slots: GuessSlots,
  digit: CodeDigit,
  selectedSlot: number | null,
): { slots: GuessSlots; selectedSlot: number | null } {
  if (slots.includes(digit)) return { slots, selectedSlot };
  const targetSlot = selectedSlot ?? nextEmptyGuessSlot(slots);
  if (targetSlot === null || targetSlot < 0 || targetSlot >= slots.length) return { slots, selectedSlot };

  const nextSlots = moveGuessDigit(slots, digit, null, targetSlot);
  return {
    slots: nextSlots,
    selectedSlot: nextEmptyGuessSlot(nextSlots, targetSlot),
  };
}

export function moveGuessDigit(
  slots: GuessSlots,
  digit: CodeDigit,
  sourceSlot: number | null,
  targetSlot: number | null,
): GuessSlots {
  const next = [...slots] as GuessSlots;
  const existingSlot = next.indexOf(digit);
  if (existingSlot >= 0) next[existingSlot] = null;

  if (targetSlot === null) return next;

  const displaced = next[targetSlot];
  next[targetSlot] = digit;
  if (sourceSlot !== null && sourceSlot !== targetSlot && displaced !== null) {
    next[sourceSlot] = displaced;
  }
  return next;
}
