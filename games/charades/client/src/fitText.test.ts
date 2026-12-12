import { describe, it, expect } from 'vitest';
import { largestFittingSize } from './fitText';

describe('largestFittingSize', () => {
  it('finds the largest size that fits', () => {
    expect(largestFittingSize({ minPx: 28, maxPx: 72, fits: (px) => px <= 41 })).toBe(41);
  });

  it('returns the max when everything fits', () => {
    expect(largestFittingSize({ minPx: 28, maxPx: 72, fits: () => true })).toBe(72);
  });

  it('returns the floor when nothing fits', () => {
    expect(largestFittingSize({ minPx: 28, maxPx: 72, fits: () => false })).toBe(28);
  });
});
