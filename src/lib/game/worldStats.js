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

/**
 * Pick the fresher of two aggregate snapshots.
 *
 * Results only accumulate within a day (the backend dedupes per `(date,
 * deviceId)` and never deletes), so a snapshot with fewer results than the one
 * we already hold predates it. That is not hypothetical: `GET /api/stats/<date>`
 * is shared-cached for 60 s, so a reload right after playing can be served a
 * body from before this device's own report — which would drop the player out
 * of the counts they are looking at. Keeping the larger snapshot keeps their
 * result in the numbers, and never counts it twice: the two are alternatives,
 * not a merge.
 */
export function freshestStats(prev, next) {
  if (!prev) return next;
  if (!next) return prev;
  return worldTotal(next) >= worldTotal(prev) ? next : prev;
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
