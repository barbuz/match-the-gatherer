/**
 * The endgame share-link choice: no link, the normal app link, or the
 * challenger link. Stored once per install so the next game opens with the same
 * choice; a fresh install defaults to the normal link, or to a challenge link
 * when the player arrived from a challenge.
 */
export const SHARE_MODE_KEY = 'mtg:share-mode';
export const SHARE_MODES = ['none', 'normal', 'challenge'];

export function normalizeShareMode(value, fallback = 'normal') {
  return SHARE_MODES.includes(value) ? value : fallback;
}

export function readShareMode(fallback = 'normal') {
  try {
    return normalizeShareMode(localStorage.getItem(SHARE_MODE_KEY), fallback);
  } catch {
    return normalizeShareMode(fallback);
  }
}

export function writeShareMode(mode) {
  try {
    localStorage.setItem(SHARE_MODE_KEY, normalizeShareMode(mode));
  } catch {
    /* storage unavailable — the in-memory choice still works for this game */
  }
}
