/**
 * UTC day key (spec §5).
 *
 * The backend is the source of truth for the served card and its clue. The
 * client only needs the canonical UTC date string for the API path, the
 * per-day game key, stats and the streak calendar.
 */

/** 'YYYY-MM-DD' for the given instant, in UTC (date only, no time). */
export function utcDateKey(date = new Date()) {
  return date.toISOString().slice(0, 10);
}
