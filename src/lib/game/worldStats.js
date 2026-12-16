/**
 * Data shaping for the endgame "You vs. the world" block.
 *
 * The block has four states:
 * - `none`  — no aggregates yet (POST pending/failed/offline): render nothing.
 * - `first` — exactly one player (you): show your result, no comparison.
 * - `early` — fewer than `WORLD_FULL_AT` players: show the map but describe it
 *   with raw counts, never percentages.
 * - `full`  — enough players for percentages.
 *
 * The map itself is shaped by `positionGrid.js`. Pure and DOM-free so every
 * gate and caption is unit-testable.
 */

/** Below this many players, percentages overstate what the sample can say. */
export const WORLD_FULL_AT = 20;

export function worldTotal(stats) {
  if (!stats) return 0;
  return (stats.won ?? 0) + (stats.lost ?? 0) + (stats.abandoned ?? 0);
}

export function worldPhase(stats) {
  const total = worldTotal(stats);
  if (total <= 0) return 'none';
  if (total === 1) return 'first';
  if (total < WORLD_FULL_AT) return 'early';
  return 'full';
}

/** Exact self values for the first-player state. */
export function worldSelf({ outcome, guesses, hintsUsed, mistakes }) {
  return {
    guesses: outcome === 'won' ? String(guesses) : 'Out',
    hints: String(hintsUsed),
    mistakes: String(mistakes),
  };
}
