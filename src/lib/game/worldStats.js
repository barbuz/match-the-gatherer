/**
 * Data shaping for the endgame "You vs. the world" block.
 *
 * The block has four states:
 * - `none`  — no aggregates yet (POST pending/failed/offline): render nothing.
 * - `first` — exactly one player (you): show your result, no comparison.
 * - `early` — fewer than `WORLD_FULL_AT` players: show the strips but describe
 *   them with raw counts, never percentages.
 * - `full`  — enough players for percentages.
 *
 * Pure and DOM-free so every gate and caption is unit-testable.
 */
import { MAX_GUESSES } from './gameState.js';
import { histogramRows } from './histogramRows.js';

/** Below this many players, percentages overstate what the sample can say. */
export const WORLD_FULL_AT = 20;

export const HINT_BUCKETS = ['0', '1', '2+'];
export const MISTAKE_BUCKETS = ['0', '1', '2', '3+'];

const sum = (values) => values.reduce((total, value) => total + value, 0);
const pct = (part, whole) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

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

function caption(pctText, rawText) {
  return { pct: pctText, raw: rawText };
}

/**
 * Build the three comparison rows.
 *
 * `byGuesses` is wins-only, so a loss is placed in an explicit `Out` segment;
 * `byMistakes`/`byHints` cover every concluded game. A row whose aggregate is
 * missing (an older backend) is marked unavailable and the component hides it.
 * A row whose bucket for the player is empty is marked `missing`: the player's
 * report is not in this cached aggregate yet, so it must not be highlighted.
 */
export function worldRows({ stats, outcome, guesses, hintsUsed, mistakes }) {
  const total = worldTotal(stats);
  const byGuesses = stats?.byGuesses ?? {};

  const guessSegments = [];
  for (let n = 1; n <= histogramRows(byGuesses, MAX_GUESSES); n++) {
    const bucket = byGuesses[String(n)] ?? {};
    guessSegments.push({
      label: String(n),
      value: (bucket.plain ?? 0) + (bucket.hint ?? 0),
    });
  }
  const out = (stats?.lost ?? 0) + (stats?.abandoned ?? 0);
  guessSegments.push({ label: 'Out', value: out });

  const won = outcome === 'won';
  const guessIndex = won
    ? guessSegments.findIndex((segment) => segment.label === String(guesses))
    : guessSegments.length - 1;
  const more = guessIndex >= 0 ? sum(guessSegments.slice(guessIndex + 1).map((s) => s.value)) : 0;
  const solved = total - out;
  const guessCaption = won
    ? caption(
        `${pct(more, total)}% needed more guesses or didn't finish.`,
        `${more} of ${total} players needed more guesses or didn't finish.`,
      )
    : caption(
        `${pct(solved, total)}% solved it; you ran out.`,
        `${solved} of ${total} players solved it; you ran out.`,
      );
  const guessRow = {
    key: 'guesses',
    title: 'Guesses',
    you: won ? String(guesses) : 'Out',
    segments: guessSegments,
    segmentTotal: total,
    highlight: guessIndex,
    caption: guessCaption,
    available: true,
    missing: won ? guessIndex < 0 || (guessSegments[guessIndex]?.value ?? 0) === 0 : out === 0,
  };

  const byHints = stats?.byHints;
  const hintSegments = HINT_BUCKETS.map((label) => ({
    label,
    value: byHints?.[label] ?? 0,
  }));
  const hintIndex = hintsUsed <= 0 ? 0 : hintsUsed === 1 ? 1 : 2;
  const hintTotal = sum(hintSegments.map((s) => s.value));
  const withoutHint = byHints?.['0'] ?? 0;
  const withHint = hintTotal - withoutHint;
  const hintRow = {
    key: 'hints',
    title: 'Hints used',
    you: String(hintsUsed),
    segments: hintSegments,
    segmentTotal: hintTotal,
    highlight: hintIndex,
    available: !!byHints && hintTotal > 0,
    missing: (hintSegments[hintIndex]?.value ?? 0) === 0,
    caption:
      hintsUsed <= 0
        ? caption(
            `${pct(withoutHint, hintTotal)}% played without a hint.`,
            `${withoutHint} of ${hintTotal} players played without a hint.`,
          )
        : caption(
            `${pct(withHint, hintTotal)}% used at least one hint.`,
            `${withHint} of ${hintTotal} players used at least one hint.`,
          ),
  };

  const byMistakes = stats?.byMistakes;
  const mistakeSegments = MISTAKE_BUCKETS.map((label) => ({
    label,
    value: byMistakes?.[label] ?? 0,
  }));
  const mistakeIndex = mistakes <= 0 ? 0 : mistakes === 1 ? 1 : mistakes === 2 ? 2 : 3;
  const unknown = byMistakes?.unknown ?? 0;
  const knownTotal = total - unknown;
  const withoutMistake = byMistakes?.['0'] ?? 0;
  const withMistake = knownTotal - withoutMistake;
  const mistakeRow = {
    key: 'mistakes',
    title: 'Mistakes',
    you: String(mistakes),
    segments: mistakeSegments,
    segmentTotal: knownTotal,
    highlight: mistakeIndex,
    available: !!byMistakes && knownTotal > 0 && sum(mistakeSegments.map((s) => s.value)) > 0,
    missing: (mistakeSegments[mistakeIndex]?.value ?? 0) === 0,
    unknown,
    caption: caption(
      `${pct(withMistake, knownTotal)}% made at least one mistake.`,
      `${withMistake} of ${knownTotal} players made at least one mistake.`,
    ),
  };

  const rows = [guessRow, hintRow, mistakeRow].filter((row) => row.available);
  return {
    total,
    rows,
    missingSelf: rows.some((row) => row.missing),
    unknownMistakes: unknown,
    hintTotal,
    partialHints: hintTotal > 0 && hintTotal < total,
  };
}
