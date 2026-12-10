/**
 * Font weight for the remaining-guesses count. Normal at the start of the game
 * and heaviest on the last guess, so the shrinking budget reads at a glance.
 */
export function remainingWeight(remaining, max) {
  if (remaining == null || max == null || max <= 1) return 400;
  const clamped = Math.min(max, Math.max(0, remaining));
  const t = Math.min(1, (max - clamped) / (max - 1));
  return Math.round(400 + t * 400);
}
