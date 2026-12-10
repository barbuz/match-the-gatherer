const NORMAL_WEIGHT = 400;
const LAST_GUESS_WEIGHT = 800;

/**
 * Font weight for the remaining-guesses count. Normal at the start of the game
 * and heaviest on the last guess, so the shrinking budget reads at a glance.
 */
export function remainingWeight(guessesLeft, maxGuesses) {
  if (guessesLeft == null || maxGuesses == null || maxGuesses <= 1) return NORMAL_WEIGHT;
  const clamped = Math.min(maxGuesses, Math.max(0, guessesLeft));
  const t = Math.min(1, (maxGuesses - clamped) / (maxGuesses - 1));
  return Math.round(NORMAL_WEIGHT + t * (LAST_GUESS_WEIGHT - NORMAL_WEIGHT));
}
