import { describe, it, expect } from 'vitest';
import {
  WORLD_FULL_AT,
  worldPhase,
  worldRows,
  worldSelf,
  worldTotal,
} from '../src/lib/game/worldStats.js';

const STATS = {
  won: 1106,
  lost: 252,
  abandoned: 0,
  byGuesses: {
    1: { plain: 40, hint: 0 },
    2: { plain: 120, hint: 14 },
    3: { plain: 250, hint: 71 },
    4: { plain: 220, hint: 83 },
    5: { plain: 130, hint: 64 },
    6: { plain: 80, hint: 34 },
  },
  byMistakes: { '0': 877, '1': 300, '2': 140, '3+': 41, unknown: 0 },
  byHints: { '0': 1072, '1': 200, '2+': 86 },
};

const rowsByKey = (view) => Object.fromEntries(view.rows.map((row) => [row.key, row]));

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

describe('worldRows', () => {
  it('places a win, its hints and its mistakes on the right buckets', () => {
    const view = worldRows({
      stats: STATS,
      outcome: 'won',
      guesses: 4,
      hintsUsed: 1,
      mistakes: 1,
    });
    const rows = rowsByKey(view);

    expect(view.total).toBe(1358);
    expect(view.missingSelf).toBe(false);
    expect(rows.guesses.you).toBe('4');
    expect(rows.guesses.highlight).toBe(3);
    expect(rows.guesses.segments.map((s) => s.label)).toEqual(['1', '2', '3', '4', '5', '6', 'Out']);
    expect(rows.guesses.caption.pct).toBe("41% needed more guesses or didn't finish.");
    expect(rows.guesses.caption.raw).toBe(
      "560 of 1358 players needed more guesses or didn't finish.",
    );

    expect(rows.hints.you).toBe('1');
    expect(rows.hints.highlight).toBe(1);
    expect(rows.hints.caption.pct).toBe('21% used at least one hint.');
    expect(rows.hints.caption.raw).toBe('286 of 1358 players used at least one hint.');

    expect(rows.mistakes.you).toBe('1');
    expect(rows.mistakes.highlight).toBe(1);
    expect(rows.mistakes.caption.pct).toBe('35% made at least one mistake.');
    expect(rows.mistakes.caption.raw).toBe(
      '481 of 1358 players made at least one mistake.',
    );
  });

  it('puts a loss in the explicit Out segment instead of inventing a solve length', () => {
    const rows = rowsByKey(
      worldRows({ stats: STATS, outcome: 'lost', guesses: 6, hintsUsed: 2, mistakes: 2 }),
    );
    expect(rows.guesses.you).toBe('Out');
    expect(rows.guesses.highlight).toBe(rows.guesses.segments.length - 1);
    expect(rows.guesses.caption.pct).toBe('81% solved it; you ran out.');
    expect(rows.guesses.caption.raw).toBe('1106 of 1358 players solved it; you ran out.');
  });

  it('uses raw counts on an early day', () => {
    const small = {
      won: 4,
      lost: 1,
      byGuesses: { 3: { plain: 4, hint: 0 } },
      byHints: { '0': 4, '1': 1, '2+': 0 },
      byMistakes: { '0': 3, '1': 2, '2': 0, '3+': 0, unknown: 0 },
    };
    expect(worldPhase(small)).toBe('early');
    const rows = rowsByKey(
      worldRows({ stats: small, outcome: 'won', guesses: 3, hintsUsed: 0, mistakes: 1 }),
    );
    expect(rows.guesses.caption.raw).toBe('1 of 5 players needed more guesses or didn\'t finish.');
    expect(rows.hints.caption.raw).toBe('4 of 5 players played without a hint.');
    expect(rows.mistakes.caption.raw).toBe('2 of 5 players made at least one mistake.');
  });

  it('uses the reported hint sample when older reports lack hint data', () => {
    const view = worldRows({
      stats: {
        won: 10,
        lost: 2,
        byGuesses: { 4: { plain: 10, hint: 0 } },
        byHints: { '0': 5, '1': 1, '2+': 0 },
      },
      outcome: 'won',
      guesses: 4,
      hintsUsed: 0,
      mistakes: 0,
    });
    const hints = rowsByKey(view).hints;
    expect(view.hintTotal).toBe(6);
    expect(view.partialHints).toBe(true);
    expect(hints.segmentTotal).toBe(6);
    expect(hints.caption.pct).toBe('83% played without a hint.');
    expect(hints.caption.raw).toBe('5 of 6 players played without a hint.');
  });

  it('excludes unknown mistake reports from the mistake denominator', () => {
    const view = worldRows({
      stats: {
        won: 19,
        lost: 1,
        byGuesses: { 4: { plain: 19, hint: 0 } },
        byHints: { '0': 15, '1': 5, '2+': 0 },
        byMistakes: { '0': 15, '1': 3, '2': 1, '3+': 0, unknown: 1 },
      },
      outcome: 'won',
      guesses: 4,
      hintsUsed: 0,
      mistakes: 0,
    });
    const mistake = rowsByKey(view).mistakes;
    expect(view.unknownMistakes).toBe(1);
    expect(mistake.segmentTotal).toBe(19);
    expect(mistake.caption.pct).toBe('21% made at least one mistake.');
    expect(mistake.caption.raw).toBe('4 of 19 players made at least one mistake.');
  });

  it('flags a row whose bucket has no count, so a stale read never highlights a ghost', () => {
    const view = worldRows({
      stats: {
        won: 5,
        lost: 0,
        byGuesses: { 3: { plain: 5, hint: 0 } },
        byHints: { '0': 5, '1': 0, '2+': 0 },
        byMistakes: { '0': 5, '1': 0, '2': 0, '3+': 0, unknown: 0 },
      },
      outcome: 'won',
      guesses: 4,
      hintsUsed: 1,
      mistakes: 1,
    });
    const rows = rowsByKey(view);
    expect(view.missingSelf).toBe(true);
    expect(rows.guesses.missing).toBe(true);
    expect(rows.hints.missing).toBe(true);
    expect(rows.mistakes.missing).toBe(true);
  });

  it('hides distributions an older backend did not return', () => {
    const view = worldRows({
      stats: { won: 3, lost: 1, byGuesses: { 3: { plain: 3, hint: 0 } } },
      outcome: 'won',
      guesses: 3,
      hintsUsed: 0,
      mistakes: 0,
    });
    expect(view.rows.map((row) => row.key)).toEqual(['guesses']);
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
