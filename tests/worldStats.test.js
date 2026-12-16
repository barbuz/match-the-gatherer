import { describe, it, expect } from 'vitest';
import {
  freshestStats,
  WORLD_FULL_AT,
  worldPhase,
  worldSelf,
  worldTotal,
} from '../src/lib/game/worldStats.js';

const STATS = { won: 1106, lost: 252, abandoned: 0 };

describe('worldPhase', () => {
  it('has no block until the sink answers', () => {
    expect(worldPhase(null)).toBe('none');
    expect(worldPhase({ won: 0, lost: 0, abandoned: 0 })).toBe('none');
  });

  it('separates the first player, an early day and a full sample', () => {
    expect(worldPhase({ won: 1 })).toBe('first');
    expect(worldPhase({ won: 2, lost: 1 })).toBe('early');
    expect(worldPhase({ won: WORLD_FULL_AT - 1 })).toBe('early');
    expect(worldPhase({ won: WORLD_FULL_AT })).toBe('full');
  });
});

describe('worldTotal', () => {
  it('counts every concluded outcome', () => {
    expect(worldTotal({ won: 3, lost: 2, abandoned: 1 })).toBe(6);
    expect(worldTotal(null)).toBe(0);
  });
});

describe('worldSelf', () => {
  it('reports the exact result for the first-player state', () => {
    expect(worldSelf({ outcome: 'won', guesses: 4, hintsUsed: 1, mistakes: 1 })).toEqual({
      guesses: '4',
      hints: '1',
      mistakes: '1',
    });
    expect(worldSelf({ outcome: 'lost', guesses: 6, hintsUsed: 0, mistakes: 2 })).toEqual({
      guesses: 'Out',
      hints: '0',
      mistakes: '2',
    });
  });
});

describe('freshestStats', () => {
  const day = (won, lost = 0, abandoned = 0) => ({ won, lost, abandoned });

  it('takes the read when it is at least as fresh', () => {
    expect(freshestStats(day(3), day(5))).toEqual(day(5));
    expect(freshestStats(day(3), day(3))).toEqual(day(3));
  });

  it('keeps the held snapshot when a cached read predates it', () => {
    // The 60 s shared cache can serve a body from before this device's report.
    expect(freshestStats(day(5), day(4))).toEqual(day(5));
  });

  it('counts abandoned games when comparing, so a read cannot lose one', () => {
    expect(freshestStats(day(2, 0, 1), day(2))).toEqual(day(2, 0, 1));
  });

  it('passes through whichever side exists', () => {
    expect(freshestStats(null, day(2))).toEqual(day(2));
    expect(freshestStats(day(2), null)).toEqual(day(2));
  });
});
