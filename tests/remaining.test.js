import { describe, it, expect } from 'vitest';
import { remainingWeight } from '../src/lib/game/remaining.js';

describe('remainingWeight', () => {
  it('starts at normal weight', () => {
    expect(remainingWeight(6, 6)).toBe(400);
  });

  it('grows bolder as the remaining guesses approach zero', () => {
    const weights = [6, 5, 4, 3, 2, 1].map((n) => remainingWeight(n, 6));
    for (let i = 1; i < weights.length; i++) {
      expect(weights[i]).toBeGreaterThan(weights[i - 1]);
    }
  });

  it('is heaviest on the last guess', () => {
    expect(remainingWeight(1, 6)).toBe(800);
  });

  it('clamps out-of-range values', () => {
    expect(remainingWeight(-3, 6)).toBe(800);
    expect(remainingWeight(99, 6)).toBe(400);
  });

  it('falls back to normal weight without a usable budget', () => {
    expect(remainingWeight(null, 6)).toBe(400);
    expect(remainingWeight(1, null)).toBe(400);
    expect(remainingWeight(1, 1)).toBe(400);
  });
});
