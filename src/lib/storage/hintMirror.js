/**
 * Synchronous mirror of the day's hint markers.
 *
 * `markHintUsed()` persists the game to IndexedDB, but that write is async and
 * nothing waits for it. Pressing Hint is the only action that can navigate the
 * page away immediately afterwards (a `_blank` open that the browser turns into
 * a same-tab navigation), and a document torn down before the transaction
 * commits loses the marker silently: the reload restores the game from the
 * older snapshot and the endgame reports zero hints. localStorage is
 * synchronous, so the marker survives even when the page does not.
 *
 * One slot, rewritten per day (like the daily answer cache): the mirror only
 * matters until the game concludes, and a per-day key would grow forever.
 */
const HINT_MIRROR_KEY = 'mtg:hints:v1';

/** Union of hint indices from several sources, deduped and sorted. */
export function mergeHintIndices(...lists) {
  const seen = new Set();
  for (const list of lists) {
    for (const index of Array.isArray(list) ? list : []) {
      if (Number.isInteger(index) && index >= 0) seen.add(index);
    }
  }
  return [...seen].sort((a, b) => a - b);
}

/** Record the day's markers. Synchronous by design; storage may be unavailable. */
export function writeHintMirror(dayKey, hintsUsed) {
  try {
    localStorage.setItem(
      HINT_MIRROR_KEY,
      JSON.stringify({ day: dayKey, indices: mergeHintIndices(hintsUsed) }),
    );
  } catch {
    /* storage unavailable — the IDB write is still the primary record */
  }
}

/** The day's mirrored markers, or [] when the slot is missing or belongs to another day. */
export function readHintMirror(dayKey) {
  try {
    const raw = localStorage.getItem(HINT_MIRROR_KEY);
    if (!raw) return [];
    const stored = JSON.parse(raw);
    if (stored?.day !== dayKey) return [];
    return mergeHintIndices(stored.indices);
  } catch {
    return [];
  }
}
