/**
 * Daily answer client (backend spec §3).
 *
 * The daily card is server-authoritative: the backend precomputes one card per
 * UTC day so every player worldwide gets the same target. There is deliberately
 * no client-side fallback — a local pick would split players across different
 * answers on the same day (backend spec §3.5).
 */
import { utcDateKey } from '../game/dailySeed.js';
import { dbGet, dbSet } from '../storage/db.js';
import { API_BASE } from './config.js';

const DATE_IN_URL = /\/api\/daily\/(\d{4}-\d{2}-\d{2})$/;
// One slot, rewritten per day: the answer only matters until the date rolls.
// Versioned because the envelope gained `reveal` (backend spec §3.7): an answer
// cached by an older build has no clue, so it must not be reused for the rest
// of the day.
const CACHE_KEY = 'mtg:daily-card:v2';
// A request that never settles would leave the board stuck on "Loading game…"
// with no way out, so give up and fall into the retry state instead.
const REQUEST_TIMEOUT_MS = 12_000;

/** `fetch` with a hard deadline; a timeout rejects like any other network error. */
async function fetchWithTimeout(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export class DailyApiError extends Error {
  constructor(message) {
    super(message);
    this.name = 'DailyApiError';
  }
}

/**
 * Decode the answer envelope. The backend serves a **pre-gzipped** body with
 * **no `Content-Encoding`** (anti-casual-cheat obfuscation, backend spec §3.4),
 * so the browser never inflates it and `res.json()` would choke on the raw
 * bytes — the client inflates it itself. A plaintext copy is still parsed
 * as-is so a non-gzipped response keeps working.
 */
async function readEnvelope(res) {
  const buf = await res.arrayBuffer();
  const bytes = new Uint8Array(buf);
  const gzipped = bytes[0] === 0x1f && bytes[1] === 0x8b;
  let text;
  if (gzipped) {
    if (typeof DecompressionStream === 'undefined') {
      throw new DailyApiError('this browser cannot decompress the game server response');
    }
    const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
    text = await new Response(stream).text();
  } else {
    text = new TextDecoder().decode(bytes);
  }
  return JSON.parse(text);
}

/**
 * The date the response actually describes. The backend 302s a non-today date
 * to `/api/daily/<today>`, so reading the final URL lets a clock-skewed client
 * persist the game under the day the server served.
 */
function servedDateKey(res, requested) {
  return DATE_IN_URL.exec(res.url ?? '')?.[1] ?? requested;
}

/**
 * The day's pre-revealed clue (backend spec §3.7): a `{property, value}` fact,
 * or null when the server sent none (an older backend) or sent something
 * unusable. Parsed defensively — a malformed clue must never stop the game
 * from loading.
 */
function readReveal(body) {
  const reveal = body?.reveal;
  if (!reveal || typeof reveal !== 'object') return null;
  const value = typeof reveal.value === 'string' ? reveal.value.trim() : '';
  if (!value) return null;
  return { property: String(reveal.property ?? ''), value };
}

/**
 * Fetch the authoritative card for a UTC day (default: today), reusing the
 * cached answer for that day so a reload doesn't re-request it (backend spec
 * §3.4). The cache only ever holds a card the server served for that same day,
 * so it can never resurrect a locally-picked answer (§3.5).
 * @param {string} [dateKey] 'YYYY-MM-DD', computed fresh at game start.
 * @returns {Promise<{ card: object, dayKey: string, reveal: object|null }>}
 * @throws {DailyApiError} on network failure or a non-2xx / card-less response.
 */
export async function fetchDailyCard(dateKey = utcDateKey()) {
  const cached = await dbGet(CACHE_KEY);
  if (cached?.dayKey === dateKey && cached.card?.name) {
    return { card: cached.card, dayKey: cached.dayKey, reveal: cached.reveal ?? null };
  }

  let res;
  try {
    res = await fetchWithTimeout(`${API_BASE}/api/daily/${dateKey}`);
  } catch (err) {
    throw new DailyApiError(`couldn't reach the game server (${err?.message ?? err})`);
  }
  if (!res.ok) throw new DailyApiError(`game server responded HTTP ${res.status}`);
  let body;
  try {
    body = await readEnvelope(res);
  } catch (err) {
    if (err instanceof DailyApiError) throw err;
    throw new DailyApiError('game server returned an unreadable response');
  }
  const card = body?.card;
  if (!card?.name) throw new DailyApiError('game server returned no card for today');
  const dayKey = servedDateKey(res, dateKey);
  const reveal = readReveal(body);
  await dbSet(CACHE_KEY, { dayKey, card, reveal });
  return { card, dayKey, reveal };
}
