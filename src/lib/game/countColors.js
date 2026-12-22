/**
 * Shared banding for "how many cards still match the known information".
 * Used by the end-game summary bars, the hint button's gradient bar, and the
 * emoji share text.
 *
 * Five bands: blue = exactly 1, green ≤ 10, yellow ≤ 100, orange ≤ 1000,
 * red > 1000. The bar positions counts on a log scale from 1 to `MAX_COUNT`.
 *
 * Because a log scale spends a full decade on every order of magnitude, the
 * thresholds (1, 10, 100, 1000, max) sit at even intervals — so the blue band,
 * which is a *single value* (exactly 1), collapses to a thin tip, green starts
 * almost immediately, and the top band owns the wide end.
 *
 * The drawn hint bar runs **high → low**: `MAX_COUNT` at the left, 1 at the
 * right, so its pointer starts at the left and travels right as guesses narrow
 * the field. `barPosition()` is the mirrored display position; `logPosition()`
 * and the share rows keep the low → high order.
 *
 * Two presentations share that geometry: the five bright `TIER_COLORS` for
 * emoji text, and the muted five-band `SCALE_COLORS` for anything drawn with
 * CSS. The on-screen bands keep the same hue families as the emoji squares
 * (blue, green, yellow, orange, red), so a count reads as the same band in both
 * places, while the muted tones keep the bar from becoming a rainbow.
 */

/** Minimum possible count: 1, the right edge of the drawn hint bar. */
export const MIN_COUNT = 1;

/** Maximum: 50 000, the left edge of the drawn bar and well past both the red
 *  cutoff and the ~35k name list. */
export const MAX_COUNT = 50000;

/** Ordered low → high; each entry's color fills up to `max` (inclusive). */
const TIERS = [
  { max: 1, color: '#2f6bff' }, // blue — exactly one
  { max: 10, color: '#1f9d55' }, // green — ≤ 10
  { max: 100, color: '#d4b106' }, // yellow — ≤ 100
  { max: 1000, color: '#e07b1a' }, // orange — ≤ 1000
  { max: Infinity, color: '#d64545' }, // red — > 1000
];

/** The tier colors, low → high (blue, green, yellow, orange, red). */
export const TIER_COLORS = TIERS.map((t) => t.color);

/**
 * Index of the tier a count falls in (0 = fewest … 4 = most), or `null` when
 * the count is still unknown. The share text uses this to pick its square.
 */
export function countBand(n) {
  if (n == null) return null;
  for (let i = 0; i < TIERS.length; i++) {
    if (n <= TIERS[i].max) return i;
  }
  return TIERS.length - 1;
}

/** Hex color for a match count (null/undefined → gray, count still unknown). */
export function countColor(n) {
  const band = countBand(n);
  return band == null ? '#8b91a3' : TIER_COLORS[band];
}

/**
 * On-screen count bands: the same five hue families as the emoji export, in
 * muted theme-aware tones. The band order still matches the emoji squares
 * (blue, green, yellow, orange, red), so the bar and the copied text agree;
 * the saturation stays low so the bar does not become a rainbow.
 */
export const SCALE_COLORS = [
  'var(--count-1)',
  'var(--count-2)',
  'var(--count-3)',
  'var(--count-4)',
  'var(--count-5)',
];

/** CSS color for a count on the on-screen ramp (unknown → muted). */
export function scaleColor(n) {
  const band = countBand(n);
  return band == null ? 'var(--muted)' : SCALE_COLORS[band];
}

/**
 * Raw low → high position of a count, in [0, 1], on a log scale from `min` (1)
 * to `max` (50 000). This is the band geometry; the drawn bar mirrors it with
 * `barPosition()`. Counts below `min` clamp to 0, counts at or above `max`
 * clamp to 1.
 */
export function logPosition(n, min = MIN_COUNT, max = MAX_COUNT) {
  const x = Math.min(Math.max(n, min), max);
  return (Math.log(x) - Math.log(min)) / (Math.log(max) - Math.log(min));
}

/**
 * Display position on the hint bar, in [0, 1]. The bar is drawn high → low:
 * `max` (50 000) at the left edge and 1 at the right edge, so the pointer starts
 * at the left and travels right as guesses narrow the field. This is the mirror
 * of `logPosition`; the share rows keep the low → high order.
 */
export function barPosition(n, min = MIN_COUNT, max = MAX_COUNT) {
  return 1 - logPosition(n, min, max);
}

/**
 * Value edges of the five color bands, low → high, as log positions in [0, 1].
 * Six edges delimit five bands: blue (1), green (2–10), yellow (11–100),
 * orange (101–1000), red (> 1000 up to `max`). The blue/green edge is placed at
 * 2 so the single-value blue band still gets a visible sliver at the tip.
 */
export function bandEdges(min = MIN_COUNT, max = MAX_COUNT) {
  return [1, 2, 10, 100, 1000, max].map((v) => logPosition(v, min, max));
}

/**
 * CSS gradient stops (`[color, position]`) that run the five tier colors across
 * the bar in proportion to their band widths. Each color holds flat across the
 * middle of its band and blends to its neighbor over the band's outer fifth,
 * giving a smooth gradient that stays faithful to the boundaries rather than
 * spreading the colors evenly. The hint bar draws these stops right → left
 * (`270deg`), so the low-count blue lands at the right.
 */
export function gradientStops(min = MIN_COUNT, max = MAX_COUNT) {
  const edges = bandEdges(min, max);
  const stops = [];
  for (let i = 0; i < TIER_COLORS.length; i++) {
    const lo = edges[i];
    const hi = edges[i + 1];
    const pad = (hi - lo) / 5;
    stops.push([TIER_COLORS[i], lo + pad]);
    stops.push([TIER_COLORS[i], hi - pad]);
  }
  return stops;
}

/**
 * The same band geometry as `gradientStops`, drawn with the muted on-screen
 * bands. The bands still mark the count thresholds; the hue families match the
 * emoji export. The hint bar draws them right → left (`270deg`).
 */
export function scaleGradientStops(min = MIN_COUNT, max = MAX_COUNT) {
  const edges = bandEdges(min, max);
  const stops = [];
  for (let i = 0; i < SCALE_COLORS.length; i++) {
    const lo = edges[i];
    const hi = edges[i + 1];
    const pad = (hi - lo) / 5;
    stops.push([SCALE_COLORS[i], lo + pad]);
    stops.push([SCALE_COLORS[i], hi - pad]);
  }
  return stops;
}
