/**
 * Data shaping for the endgame position map.
 *
 * The map places every concluded game on two axes — hints used (columns) and
 * mistakes made (rows) — and draws the solve-length split inside each cell.
 * The backend reports the **raw** pairs (`byPosition`, keyed
 * `"<hints>-<mistakes>"`), so the bucket edges live here: `0`, `1`, `2+` on
 * both axes, matching the `byHints` / `byMistakes` distributions the API
 * already publishes. Retuning them is a change to this file alone.
 *
 * Pure and DOM-free so the folding and the copy are unit-testable.
 */
import { MAX_GUESSES } from './gameState.js';

export const POSITION_LABELS = ['0', '1', '2+'];
export const POSITION_OUT = 'out';

const bucketOf = (raw) => (raw >= 2 ? 2 : raw === 1 ? 1 : 0);

/** `"2-0"` → `{ hints: 2, mistakes: 0 }`; anything else → `null`. */
export function parsePositionKey(key) {
  const match = /^(\d+)-(\d+)$/.exec(String(key));
  if (!match) return null;
  return { hints: Number(match[1]), mistakes: Number(match[2]) };
}

/** The seven columns of a cell: one per guess count, then the losses. */
export function positionColumns(max = MAX_GUESSES) {
  const columns = [];
  for (let n = 1; n <= max; n++) columns.push({ key: String(n), label: String(n) });
  columns.push({ key: POSITION_OUT, label: 'Out' });
  return columns;
}

/** The player's own cell and column, for the highlight. */
export function positionOf({ outcome, guesses, hintsUsed, mistakes }) {
  return {
    hi: bucketOf(hintsUsed ?? 0),
    mi: bucketOf(mistakes ?? 0),
    column: outcome === 'won' ? String(guesses) : POSITION_OUT,
  };
}

/**
 * Fold `byPosition` into a 3×3 grid. Every cell exists even when empty, so the
 * map keeps its shape on a quiet day; `maxColumn` is the scale for the marks.
 */
export function gridFromPositions(byPosition, max = MAX_GUESSES) {
  const columns = positionColumns(max);
  const cells = [];
  for (let mi = 0; mi < POSITION_LABELS.length; mi++) {
    for (let hi = 0; hi < POSITION_LABELS.length; hi++) {
      cells.push({
        hi,
        mi,
        hLabel: POSITION_LABELS[hi],
        mLabel: POSITION_LABELS[mi],
        columns: columns.map((column) => ({ ...column, value: 0 })),
        total: 0,
      });
    }
  }
  const byBucket = new Map(cells.map((cell) => [`${cell.hi}-${cell.mi}`, cell]));

  for (const [key, split] of Object.entries(byPosition ?? {})) {
    const position = parsePositionKey(key);
    if (!position) continue;
    const cell = byBucket.get(`${bucketOf(position.hints)}-${bucketOf(position.mistakes)}`);
    if (!cell) continue;
    for (const column of cell.columns) {
      const value = Number(split?.[column.key] ?? 0) || 0;
      column.value += value;
      cell.total += value;
    }
  }

  let maxColumn = 0;
  let maxCell = 0;
  let total = 0;
  for (const cell of cells) {
    for (const column of cell.columns) maxColumn = Math.max(maxColumn, column.value);
    maxCell = Math.max(maxCell, cell.total);
    total += cell.total;
  }
  const rows = POSITION_LABELS.map((_, mi) => cells.filter((cell) => cell.mi === mi));
  return { cells, rows, columns, maxColumn, maxCell, total };
}

/**
 * How the players in one cell got there, in words. The subject ("N players")
 * is named once and then elided, so a cell with four solve lengths stays one
 * sentence instead of four clauses that each repeat it.
 */
export function outcomeSentence(cell) {
  if (!cell || !cell.total) return '';
  const parts = [];
  const subject = (n) =>
    parts.length === 0 ? `${n} ${n === 1 ? 'player' : 'players'}` : String(n);

  for (const column of cell.columns) {
    if (!column.value) continue;
    if (column.key === POSITION_OUT) {
      parts.push(`${subject(column.value)} ran out of guesses`);
      continue;
    }
    // The unit belongs to the guess count, not the player count: seven players
    // still "solved in 1 guess".
    const unit = parts.length === 0 ? (column.key === '1' ? ' guess' : ' guesses') : '';
    parts.push(`${subject(column.value)} solved in ${column.key}${unit}`);
  }

  const last = parts.pop();
  return `${parts.length ? `${parts.join(', ')} and ` : ''}${last}.`;
}
