/**
 * Anonymous stats sink client (backend spec §4).
 *
 * Reports a concluded daily game and returns the day's aggregates so the
 * end-of-game summary can show the worldwide distribution. Reporting is
 * best-effort telemetry: a failure (offline, 400, 429) is never surfaced and
 * never blocks play (backend spec §8).
 */
import { dbGet, dbSet } from '../storage/db.js';
import { utcDateKey } from '../game/dailySeed.js';
import { APP_VERSION } from '../version.js';
import { API_BASE } from './config.js';

const DEVICE_KEY = 'mtg:device-id';
/**
 * How many UTC days of IDs to keep. The backend accepts a report for today or
 * yesterday, so two days cover a game concluded just before midnight and
 * reported on reload. Older IDs are dropped so a device cannot be followed
 * across days.
 */
const DEVICE_DAYS = 2;

/** RFC 4122 v4 UUID; `crypto.randomUUID` when the browser has it. */
function newDeviceId() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * A random ID for one UTC day, generated fresh each day and persisted locally.
 *
 * The server only needs it to dedupe a single `(date, deviceId)` result, so a
 * daily rotation is enough. A bare string under `mtg:device-id` is the old
 * install-wide id: ignore it and overwrite it, or an upgrade would keep the
 * cross-day identifier this change is meant to remove.
 */
export async function getDeviceId(dayKey = utcDateKey()) {
  const stored = await dbGet(DEVICE_KEY);
  const ids = stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {};
  if (typeof ids[dayKey] === 'string' && ids[dayKey]) return ids[dayKey];

  const id = newDeviceId();
  const next = { ...ids, [dayKey]: id };
  // Keep the newest days plus the requested one, so a late report still
  // dedupes without letting the map grow.
  const keep = new Set([...Object.keys(next).sort().slice(-DEVICE_DAYS), dayKey]);
  const trimmed = Object.fromEntries([...keep].sort().map((day) => [day, next[day]]));
  await dbSet(DEVICE_KEY, trimmed);
  return id;
}

/**
 * Report a concluded daily game. Resolves to the day's aggregates
 * (`{ date, won, lost, abandoned, byPosition }`)
 * or null when the sink is unavailable. Never throws.
 *
 * `mistakes` is the number of guesses that contradicted an earlier clue and is
 * required: the backend rejects a report without it (400) rather than counting
 * it as a clean solve, so an outdated client simply doesn't report.
 *
 * The `deviceId` is scoped to the reported `date`; the backend prunes its
 * dedupe rows to the same one-day window it accepts, so neither side keeps a
 * cross-day identifier.
 *
 * `byPosition` is the endgame map's source: raw `"<hints>-<mistakes>"` pairs,
 * each holding the guess-count split. The display buckets live in
 * `game/positionGrid.js`.
 *
 * The response never carries the card name (backend spec §4.5): the stats
 * surface is unauthenticated, so neither this nor `fetchDailyStats` returns a
 * `target`. Nothing here needs one — the summary takes the answer from the
 * game's own state.
 */
export async function reportDailyResult({ date, outcome, guesses, hintsUsed, mistakes }) {
  try {
    const deviceId = await getDeviceId(date);
    const res = await fetch(`${API_BASE}/api/stats`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        date,
        outcome,
        guesses,
        hintsUsed,
        mistakes,
        clientVersion: APP_VERSION,
        deviceId,
      }),
    });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

/**
 * Read a concluded day's aggregates without posting a result (backend spec
 * §4.4), so reloading a finished game can show the latest worldwide
 * distribution while staying within the request budget. Identical shape to
 * `reportDailyResult` — no `target` for any date (§4.5); the summary already
 * knows the card.
 *
 * Best-effort like the sink: a failure resolves to null and the caller keeps
 * whatever aggregates it already had. Never throws.
 */
export async function fetchDailyStats(date) {
  try {
    const res = await fetch(`${API_BASE}/api/stats/${date}`);
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}