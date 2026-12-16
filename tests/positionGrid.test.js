import { describe, it, expect } from 'vitest';
import {
  MARK_ADVANCE,
  MARK_DOT,
  MARK_HEIGHT,
  MARK_PITCH,
  POSITION_OUT,
  gridFromPositions,
  markMode,
  outcomeSentence,
  parsePositionKey,
  positionColumns,
  positionOf,
} from '../src/lib/game/positionGrid.js';

const cell = (grid, hi, mi) => grid.cells.find((c) => c.hi === hi && c.mi === mi);
const value = (grid, hi, mi, column) =>
  cell(grid, hi, mi).columns.find((c) => c.key === column).value;

describe('gridFromPositions', () => {
  it('always returns the full 3x3 grid, empty cells included', () => {
    const grid = gridFromPositions({});
    expect(grid.cells).toHaveLength(9);
    expect(grid.rows.map((row) => row.length)).toEqual([3, 3, 3]);
    expect(grid.rows[0].map((c) => c.mLabel)).toEqual(['0', '0', '0']);
    expect(grid.rows[2].map((c) => c.hLabel)).toEqual(['0', '1', '2+']);
    expect(grid.total).toBe(0);
  });

  it('buckets raw pairs into 0 / 1 / 2+ on both axes', () => {
    const grid = gridFromPositions({ '2-5': { '4': 2 }, '1-1': { '3': 1 } });
    expect(value(grid, 2, 2, '4')).toBe(2);
    expect(value(grid, 1, 1, '3')).toBe(1);
    expect(grid.total).toBe(3);
  });

  it('merges every raw pair that lands in the same bucket cell', () => {
    const grid = gridFromPositions({
      '2-0': { '3': 1 },
      '3-0': { '3': 2 },
      '4-0': { out: 1 },
    });
    expect(cell(grid, 2, 0).total).toBe(4);
    expect(value(grid, 2, 0, '3')).toBe(3);
    expect(value(grid, 2, 0, POSITION_OUT)).toBe(1);
  });

  it('ignores malformed keys and guess counts beyond the game', () => {
    const grid = gridFromPositions({ nope: { '3': 5 }, '1-1': { '3': 1, '9': 7 } });
    expect(grid.total).toBe(1);
    expect(value(grid, 1, 1, '3')).toBe(1);
  });

  it('reports the widest column and the biggest cell for the scale', () => {
    const grid = gridFromPositions({ '0-0': { '2': 1, '3': 4 }, '1-0': { '5': 2 } });
    expect(grid.maxColumn).toBe(4);
    expect(grid.maxCell).toBe(5);
    expect(grid.total).toBe(7);
  });
});

describe('positionColumns', () => {
  it('has one column per guess count plus the losses', () => {
    expect(positionColumns(6).map((c) => c.key)).toEqual(['1', '2', '3', '4', '5', '6', 'out']);
    expect(positionColumns(6).at(-1).label).toBe('Out');
  });
});

describe('positionOf', () => {
  it('places a win on its guess count and a loss in the out column', () => {
    expect(positionOf({ outcome: 'won', guesses: 4, hintsUsed: 1, mistakes: 0 })).toEqual({
      hi: 1,
      mi: 0,
      column: '4',
    });
    expect(positionOf({ outcome: 'lost', guesses: 6, hintsUsed: 3, mistakes: 2 })).toEqual({
      hi: 2,
      mi: 2,
      column: 'out',
    });
  });
});

describe('parsePositionKey', () => {
  it('parses the raw pair and rejects anything else', () => {
    expect(parsePositionKey('2-1')).toEqual({ hints: 2, mistakes: 1 });
    expect(parsePositionKey('0-0')).toEqual({ hints: 0, mistakes: 0 });
    expect(parsePositionKey('2:1')).toBeNull();
    expect(parsePositionKey(undefined)).toBeNull();
  });
});

describe('outcomeSentence', () => {
  const sentenceFor = (split) => outcomeSentence(cell(gridFromPositions({ '0-0': split }), 0, 0));

  it('names the subject once and elides it afterwards', () => {
    expect(sentenceFor({ '3': 2, '4': 189, '5': 155, out: 115 })).toBe(
      '2 players solved in 3 guesses, 189 solved in 4, 155 solved in 5 and 115 ran out of guesses.'
    );
  });

  it('keeps the unit on a single clause and singularises it', () => {
    expect(sentenceFor({ '1': 1 })).toBe('1 player solved in 1 guess.');
    expect(sentenceFor({ '1': 7 })).toBe('7 players solved in 1 guess.');
    expect(sentenceFor({ '2': 3 })).toBe('3 players solved in 2 guesses.');
    expect(sentenceFor({ out: 1 })).toBe('1 player ran out of guesses.');
  });

  it('returns nothing for an empty cell', () => {
    expect(sentenceFor({})).toBe('');
    expect(outcomeSentence(null)).toBe('');
  });
});

/** The last column size drawn as dots, derived so retuning the geometry can't
 *  leave a stale number in here. */
const lastDotColumn = () => Math.ceil((MARK_HEIGHT - MARK_DOT) / MARK_ADVANCE) + 1;

describe('markMode', () => {
  it('keeps the full pitch while the stack fits', () => {
    expect(markMode(1)).toEqual({ pitch: MARK_PITCH, barMode: false });
    expect(markMode(5)).toEqual({ pitch: MARK_PITCH, barMode: false });
  });

  it('keeps the dots at full size so they overlap and fuse', () => {
    const overlapping = markMode(8);
    expect(overlapping.pitch).toBeLessThan(MARK_DOT);
    expect(overlapping.barMode).toBe(false);
    expect(markMode(lastDotColumn()).barMode).toBe(false);
  });

  it('switches to the bar only once the stack has fused', () => {
    const last = lastDotColumn();
    expect(markMode(last).pitch).toBeGreaterThanOrEqual(MARK_ADVANCE);
    expect(markMode(last + 1).pitch).toBeLessThan(MARK_ADVANCE);
    expect(markMode(last + 1).barMode).toBe(true);
  });

  it('never returns a pitch that overflows the mark area', () => {
    for (const maxColumn of [1, 8, 16, 100, 1400]) {
      const { pitch } = markMode(maxColumn);
      expect((maxColumn - 1) * pitch + MARK_DOT).toBeLessThanOrEqual(MARK_HEIGHT + 0.001);
    }
  });
});
