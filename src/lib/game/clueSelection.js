/**
 * Daily clue selection by simulation (spec §3, backend spec §3.7).
 *
 * The daily clue starts the player with one fact about the target card. Its job
 * is to make a 6-guess random strategy winnable without giving the answer away,
 * so a clue is chosen by measuring how often a random player wins *after* being
 * told it:
 *
 * 1. Build candidate clues from the target card's own properties.
 * 2. Give each candidate its card pool (every card in the universe carrying it).
 * 3. Sort candidates by pool size, largest first, and simulate the random
 *    strategy on each pool, stopping once the next pool is below 1% of the
 *    eligible pool mass found so far.
 * 4. Among the simulated candidates whose random player wins more than
 *    `threshold` of the time, pick one at random with probability proportional
 *    to its pool size. If none clears it, return the highest win rate (ties:
 *    higher histogram mode, then larger pool).
 *
 * Color and color identity are deliberately **not** candidate families. The
 * board's Colors row keeps its per-face `colors` semantics, and neither a
 * card's colors nor its color identity is a daily clue.
 *
 * The simulation mirrors the game: a guess is compared with the target by
 * `compareCards`, distilled into hints by `gatherHints`, and every card that
 * contradicts a hint is removed from the pool. That is the same narrowing the
 * player experiences, so the measured win rate reflects the real game rather
 * than a toy model.
 *
 * Pure and DOM-free: the offline generator (`scripts/generate-clues.mjs`) runs
 * it over Scryfall's bulk data; the Worker only reads the stored result.
 */

import {
  NO_MANA_COST,
  colorTokens,
  compareCards,
  keywordTokens,
  manaCostTokens,
  normalizeManaCost,
  parseTypeLine,
  scalarTokens,
  searchableOracleText,
  statValue,
  stripReminderText,
  typeTokens,
} from './comparison.js';
import { gatherHints } from './hints.js';

/** Guess limit, mirrored from `gameState.js` (backend spec §1). */
export const MAX_GUESSES = 6;

/** A candidate clears the bar at strictly more than this win rate. */
export const DEFAULT_THRESHOLD = 0.9;

/** Stop simulating once the next pool is below this share of the eligible pool mass. */
export const MIN_POOL_PROBABILITY = 0.01;

/** Text-word candidates kept per card (the N smallest pools, for runtime). */
export const DEFAULT_TEXT_WORD_LIMIT = 40;

/** Clue property → the `gatherHints`/`hintToClause` kind it becomes. */
const HINT_KIND = {
  supertype: 'type',
  type: 'type',
  subtype: 'type',
  keyword: 'keyword',
  oracle: 'oracle',
  manaSymbol: 'manaSymbol',
  manaValue: 'manaValue',
  rarity: 'rarity',
  released: 'released',
  layout: 'layout',
  set: 'set',
};

/**
 * Common English words that carry no clue value. Kept small: the universe
 * itself already filters a word down to the cards that print it, so a stop
 * list only removes words whose pool is effectively the whole universe.
 */
const STOP_WORDS = new Set([
  'about', 'above', 'after', 'again', 'against', 'all', 'also', 'among', 'another',
  'any', 'are', 'around', 'back', 'been', 'before', 'being', 'below', 'between',
  'both', 'but', 'can', 'cannot', 'could', 'does', 'doing', 'done', 'down', 'during',
  'each', 'either', 'else', 'even', 'ever', 'every', 'from', 'further', 'get',
  'gets', 'give', 'gives', 'had', 'has', 'have', 'having', 'her', 'here', 'hers',
  'him', 'his', 'how', 'into', 'its', 'itself', 'just', 'least', 'less', 'like',
  'made', 'make', 'many', 'may', 'more', 'most', 'much', 'must', 'near', 'need',
  'needs', 'never', 'next', 'none', 'nor', 'not', 'now', 'off', 'often', 'once',
  'one', 'only', 'onto', 'other', 'our', 'ours', 'out', 'over', 'own', 'per',
  'put', 'rather', 'same', 'shall', 'she', 'should', 'since', 'some', 'such',
  'than', 'that', 'the', 'their', 'theirs', 'them', 'then', 'there', 'these',
  'they', 'this', 'those', 'through', 'thus', 'too', 'under', 'until', 'upon',
  'use', 'used', 'using', 'very', 'was', 'were', 'what', 'when', 'where', 'which',
  'while', 'who', 'whom', 'whose', 'why', 'will', 'with', 'within', 'without',
  'would', 'you', 'your', 'yours',
]);

/**
 * Oracle-text words banned as clues even though they are not stop words.
 * These are the broadest or most mechanical words in the pool, so they crowd
 * out the more flavourful candidates; the type-line `Creature` word remains a
 * separate, legitimate clue.
 */
const BANNED_ORACLE_WORDS = new Set([
  'activate',
  'becomes',
  'beginning',
  'black',
  'blue',
  'card',
  'cards',
  'cast',
  'control',
  'controls',
  'cost',
  'costs',
  'create',
  'creature',
  'creatures',
  'dealt',
  'didn',
  'doesn',
  'except',
  'gains',
  'green',
  'hand',
  'instead',
  'library',
  'long',
  'lose',
  'mana',
  'maximum',
  'number',
  'opponent',
  'order',
  'otherwise',
  'owner',
  'pays',
  'play',
  'player',
  'puts',
  'red',
  'rest',
  'reveal',
  'spell',
  'spend',
  'step',
  'though',
  'turn',
  'turns',
  'unless',
  'value',
  'white',
]);

const lower = (value) => String(value ?? '').toLocaleLowerCase();

/**
 * A run of adjacent `{...}` symbols (`{T}`, `{R}`, `{2}{U}{W}`) as one token,
 * so a mana cost is never split into its individual symbols.
 */
const SYMBOL_RUN = /\{[^{}]+\}(?:\{[^{}]+\})*/g;

/** A printed power/toughness word (`2/2`, `+1/+1`, `-1/-1`) as one token. */
const PT_TOKEN = /(?<![\w])[+-]?\d+\/[+-]?\d+(?![\w])/g;

/** True when `[start, end)` intersects any span in `spans`. */
function overlapsSpan(spans, start, end) {
  return spans.some(([s, e]) => start < e && s < end);
}

function facesOf(card) {
  const faces = card?.card_faces;
  return Array.isArray(faces) && faces.length > 0 ? faces : [card ?? {}];
}

/** Reminder-stripped oracle text with its printed casing, so symbols stay `{T}`. */
function printedOracleText(card) {
  return facesOf(card)
    .map((f) => stripReminderText(f.oracle_text ?? ''))
    .join('\n');
}

/** True when `a` and `b` are the same card (oracle id, else name). */
export function sameCard(a, b) {
  if (a?.oracle_id && b?.oracle_id) return a.oracle_id === b.oracle_id;
  return a?.name != null && a.name === b?.name;
}

/**
 * Precomputed comparison features for one card. `cardFeatures` memoizes, so the
 * offline generator can build the universe once and reuse it across candidates
 * and simulations.
 */
const FEATURE_CACHE = new WeakMap();

export function cardFeatures(card) {
  if (card == null || typeof card !== 'object') return null;
  const cached = FEATURE_CACHE.get(card);
  if (cached) return cached;

  const manaSymbols = new Set();
  for (const face of facesOf(card)) {
    for (const m of String(face.mana_cost ?? '').matchAll(/\{[^{}]+\}/g)) manaSymbols.add(m[0]);
  }

  const stats = (key) => {
    const values = new Set();
    for (const raw of scalarTokens(card, key)) {
      const v = statValue(raw);
      if (v != null) values.add(v);
    }
    return values;
  };

  const features = {
    card,
    types: new Set(typeTokens(card).map(lower)),
    colors: new Set(colorTokens(card).map(lower)),
    keywords: new Set(keywordTokens(card).map(lower)),
    oracle: searchableOracleText(card),
    manaCosts: new Set(manaCostTokens(card).map((c) => (c === NO_MANA_COST ? c : normalizeManaCost(c)))),
    manaSymbols,
    manaValue: card.cmc == null ? null : String(card.cmc),
    powers: stats('power'),
    toughnesses: stats('toughness'),
    loyalties: stats('loyalty'),
    layout: lower(card.layout ?? 'normal'),
    rarity: lower(String(card.rarity ?? '').trim()),
    releasedAt: card.released_at ?? null,
    set: lower(card.set ?? ''),
  };

  FEATURE_CACHE.set(card, features);
  return features;
}

function hasValue(set, value) {
  return set.has(lower(value));
}

function hasStat(set, value) {
  const v = statValue(value);
  return v != null && set.has(v);
}

/**
 * Does one hint hold for a card's features? Mirrors the semantics of the
 * Scryfall operators the hints use, so a pool filtered here is the pool the
 * Hint link would search.
 */
export function matchesHint(features, hint) {
  if (!features || !hint) return true;
  const { kind, value, negated = false, dir } = hint;
  const answer = (has) => (negated ? !has : has);
  switch (kind) {
    case 'type':
      return answer(hasValue(features.types, value));
    case 'color':
      return answer(hasValue(features.colors, value));
    case 'keyword':
      return answer(hasValue(features.keywords, value));
    case 'oracle':
      return answer(features.oracle.includes(lower(value)));
    case 'mana': {
      const key = value === NO_MANA_COST ? NO_MANA_COST : normalizeManaCost(value);
      return answer(features.manaCosts.has(key));
    }
    case 'manaSymbol':
      return answer(features.manaSymbols.has(String(value)));
    case 'manaValue':
      return answer(features.manaValue === String(value));
    case 'power':
      return answer(hasStat(features.powers, value));
    case 'toughness':
      return answer(hasStat(features.toughnesses, value));
    case 'loyalty':
      return answer(hasStat(features.loyalties, value));
    case 'layout':
      return answer(features.layout === lower(value));
    case 'rarity':
      return answer(features.rarity === lower(value));
    case 'set':
      return answer(features.set === lower(value));
    case 'released': {
      const date = features.releasedAt;
      if (date == null) return true;
      if (dir === '>') return answer(date > value);
      if (dir === '<') return answer(date < value);
      // A four-digit value is a year clue (`date=2011`); Scryfall accepts it,
      // and the board's exact-date comparison does not apply.
      const exact = String(value).length === 4 ? date.startsWith(String(value)) : date === value;
      return answer(exact);
    }
    default:
      return true;
  }
}

/** Does a card satisfy every hint? */
export function matchesHints(features, hints) {
  return (hints ?? []).every((hint) => matchesHint(features, hint));
}

/** The hint a candidate clue contributes before the first guess. */
export function clueHints(candidate) {
  const kind = HINT_KIND[candidate?.property];
  if (!kind) return [];
  let value = String(candidate.value ?? '').trim();
  if (!value) return [];
  if (kind === 'keyword' || kind === 'rarity' || kind === 'layout' || kind === 'set') value = lower(value);
  return [{ kind, value, negated: false }];
}

/**
 * Build every candidate clue from the target's own properties. No candidate
 * ever names the card: type-line words, keywords, single oracle-text words,
 * standalone numbers of any length, printed p/t words (`2/2`, `+1/+1`), and
 * runs of adjacent `{...}` symbols (`{T}`, `{2}{U}{W}`). The more mechanical
 * families (mana value, rarity, release year, layout, set code) and multi-word
 * oracle phrases are deliberately excluded to keep the clue flavourful.
 */
export function buildClueCandidates(card) {
  const out = [];
  const seen = new Set();
  const add = (property, value) => {
    const v = value == null ? '' : String(value).trim();
    if (!v) return;
    const key = `${property}|${lower(v)}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ property, value: v });
  };

  for (const face of facesOf(card)) {
    const parsed = parseTypeLine(face.type_line ?? '');
    for (const t of parsed.supertypes) add('supertype', t);
    for (const t of parsed.types) add('type', t);
    for (const t of parsed.subtypes) add('subtype', t);
  }

  for (const k of Array.isArray(card?.keywords) ? card.keywords : []) add('keyword', k);

  const text = searchableOracleText(card);
  const printed = printedOracleText(card);

  // Brace runs and p/t words are their own tokens; a digit inside either one is
  // part of that token and must not also become a number clue.
  const symbolSpans = [];
  for (const m of printed.matchAll(SYMBOL_RUN)) {
    add('oracle', m[0]);
    symbolSpans.push([m.index, m.index + m[0].length]);
  }

  const ptSpans = [];
  for (const m of printed.matchAll(PT_TOKEN)) {
    if (overlapsSpan(symbolSpans, m.index, m.index + m[0].length)) continue;
    add('oracle', m[0]);
    ptSpans.push([m.index, m.index + m[0].length]);
  }

  for (const m of printed.matchAll(/\b\d+\b/g)) {
    const start = m.index;
    const end = start + m[0].length;
    if (overlapsSpan(symbolSpans, start, end) || overlapsSpan(ptSpans, start, end)) continue;
    add('oracle', m[0]);
  }

  const nameWords = new Set(
    String(card?.name ?? '')
      .toLocaleLowerCase()
      .split(/[^a-z]+/)
      .filter(Boolean)
  );
  for (const m of text.matchAll(/[a-z]{4,}/g)) {
    const word = m[0];
    if (STOP_WORDS.has(word) || BANNED_ORACLE_WORDS.has(word) || nameWords.has(word)) continue;
    add('oracle', word);
  }

  return out;
}

/**
 * Index a universe of cards by the properties candidates are built from, so a
 * pool is a map lookup instead of a full scan. Oracle-text candidates still
 * scan (substring matching has no cheap key).
 */
export function indexUniverse(cards) {
  const features = [];
  for (const card of cards ?? []) {
    const f = cardFeatures(card);
    if (f) features.push(f);
  }
  const index = {
    type: new Map(),
    keyword: new Map(),
    manaSymbol: new Map(),
    rarity: new Map(),
    manaValue: new Map(),
    released: new Map(),
    layout: new Map(),
    set: new Map(),
  };
  const push = (map, key, f) => {
    const k = String(key ?? '');
    if (!k) return;
    const list = map.get(k);
    if (list) list.push(f);
    else map.set(k, [f]);
  };
  for (const f of features) {
    for (const t of f.types) push(index.type, t, f);
    for (const k of f.keywords) push(index.keyword, k, f);
    for (const s of f.manaSymbols) push(index.manaSymbol, s, f);
    push(index.rarity, f.rarity, f);
    push(index.manaValue, f.manaValue, f);
    push(index.released, f.releasedAt ? f.releasedAt.slice(0, 4) : '', f);
    push(index.layout, f.layout, f);
    push(index.set, f.set, f);
  }
  return { features, index };
}

/** Every card in the universe that carries a candidate clue. */
export function poolFor(candidate, universeIndex) {
  const kind = HINT_KIND[candidate?.property];
  const { features, index } = universeIndex;
  switch (kind) {
    case 'type':
      return index.type.get(lower(candidate.value)) ?? [];
    case 'keyword':
      return index.keyword.get(lower(candidate.value)) ?? [];
    case 'manaSymbol':
      return index.manaSymbol.get(String(candidate.value)) ?? [];
    case 'rarity':
      return index.rarity.get(lower(candidate.value)) ?? [];
    case 'manaValue':
      return index.manaValue.get(String(candidate.value)) ?? [];
    case 'released':
      return index.released.get(String(candidate.value)) ?? [];
    case 'layout':
      return index.layout.get(lower(candidate.value)) ?? [];
    case 'set':
      return index.set.get(lower(candidate.value)) ?? [];
    case 'oracle': {
      const needle = lower(candidate.value);
      return features.filter((f) => f.oracle.includes(needle));
    }
    default:
      return [];
  }
}

/** Deterministic 32-bit PRNG, so a day's clue is reproducible. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function summarize(wins, maxGuesses) {
  if (wins.length === 0) return { mode: null, mean: null, median: null };
  const counts = new Array(maxGuesses + 1).fill(0);
  for (const w of wins) counts[w] += 1;
  let mode = 1;
  for (let g = 2; g <= maxGuesses; g += 1) if (counts[g] > counts[mode]) mode = g;
  const sorted = [...wins].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const mean = wins.reduce((sum, w) => sum + w, 0) / wins.length;
  const median = sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
  return { mode, mean, median };
}

/**
 * Simulate the random strategy on one candidate pool.
 *
 * A random player guesses uniformly from the cards still consistent with every
 * clue seen so far. After each miss the guess's feedback (via `compareCards` →
 * `gatherHints`) removes every card that contradicts a hint, exactly as the
 * board would. A win is guessing the target within `maxGuesses`.
 *
 * @param {object} args
 * @param {object} args.target  target card (or its features)
 * @param {Array} args.pool  cards (or features) the clue leaves possible
 * @param {number} [args.simulations]
 * @param {number} [args.maxGuesses]
 * @param {() => number} [args.rng]
 * @returns {{ wins: number[], pWin6: number, mode: number|null, mean: number|null, median: number|null }}
 */
export function simulateRandom({
  target,
  pool,
  simulations = 3000,
  maxGuesses = MAX_GUESSES,
  rng = Math.random,
}) {
  const targetFeatures = target?.types instanceof Set ? target : cardFeatures(target);
  const poolFeatures = (pool ?? []).map((c) => (c?.types instanceof Set ? c : cardFeatures(c))).filter(Boolean);
  const wins = [];

  for (let sim = 0; sim < simulations; sim += 1) {
    let remaining = poolFeatures;
    let wonAt = 0;
    for (let guessNo = 1; guessNo <= maxGuesses; guessNo += 1) {
      if (remaining.length === 0) break;
      const guess = remaining[Math.floor(rng() * remaining.length)];
      if (sameCard(guess.card, targetFeatures.card)) {
        wonAt = guessNo;
        break;
      }
      const results = compareCards(guess.card, targetFeatures.card);
      const hints = gatherHints([{ card: guess.card, results }], []);
      remaining = remaining.filter((f) => matchesHints(f, hints));
    }
    if (wonAt > 0) wins.push(wonAt);
  }

  return { wins, pWin6: simulations > 0 ? wins.length / simulations : 0, ...summarize(wins, maxGuesses) };
}

/** True when `a` beats `b` under the issue's fallback ordering. */
function isBetter(a, b) {
  if (a.pWin6 !== b.pWin6) return a.pWin6 > b.pWin6;
  const am = a.mode ?? 0;
  const bm = b.mode ?? 0;
  if (am !== bm) return am > bm;
  return a.poolSize > b.poolSize;
}

/** Choose one row with probability proportional to its pool size. */
function weightedPick(rows, rng) {
  const total = rows.reduce((sum, row) => sum + row.poolSize, 0);
  if (total <= 0) return rows[rows.length - 1] ?? null;
  let target = rng() * total;
  for (const row of rows) {
    target -= row.poolSize;
    if (target < 0) return row;
  }
  return rows[rows.length - 1];
}

/**
 * The selection decision, split from the simulation so it is testable without
 * stochastic results. `rows` must already be in simulation order (largest pool
 * first). Simulates until the next pool is below `minProbability` of the
 * eligible pool mass found so far (no cutoff until an eligible row exists),
 * then picks randomly among the rows over `threshold`, weighted by pool size.
 * If none clears it, the best fallback wins.
 */
export function pickClue(rows, {
  threshold = DEFAULT_THRESHOLD,
  rng = Math.random,
  minProbability = MIN_POOL_PROBABILITY,
} = {}) {
  let best = null;
  let eligiblePoolSize = 0;
  const audit = [];
  for (const row of rows ?? []) {
    if (eligiblePoolSize > 0 && row.poolSize / eligiblePoolSize < minProbability) {
      break;
    }
    audit.push(row);
    if (best == null || isBetter(row, best)) best = row;
    if (row.pWin6 > threshold) eligiblePoolSize += row.poolSize;
  }
  const eligible = audit.filter((row) => row.pWin6 > threshold);
  if (eligible.length === 0) return { selected: best, audit };
  return { selected: weightedPick(eligible, rng), audit };
}

/**
 * Pick the day's clue.
 *
 * Candidates are sorted by pool size, largest first. Each is simulated until
 * the next pool carries less than 1% of the eligible pool mass found so far.
 * Among the simulated candidates that clear `threshold`, one is chosen at
 * random with probability proportional to its pool size. If none clears it,
 * the highest win rate wins, with the issue's tie-breaks.
 *
 * @param {object} card  target card
 * @param {Array<object>} universe  the game's card universe
 * @param {object} [options]
 * @returns {{ selected: object|null, audit: object[], universeSize: number }}
 */
export function selectClue(card, universe, {
  simulations = 3000,
  threshold = DEFAULT_THRESHOLD,
  maxGuesses = MAX_GUESSES,
  rng = Math.random,
  textWordLimit = DEFAULT_TEXT_WORD_LIMIT,
  minPoolSize = 1,
  universeIndex = null,
  simulate = simulateRandom,
} = {}) {
  const index = universeIndex ?? indexUniverse(universe);
  const targetFeatures = cardFeatures(card);
  let candidates = buildClueCandidates(card);

  // Keep only the N smallest pools for each expensive oracle-text family.
  // Numbers are cheap and always kept. Sorting needs a pool count first.
  const limitOracleFamily = (predicate, limit) => {
    const family = candidates.filter((c) => c.property === 'oracle' && predicate(c));
    if (family.length <= limit) return;
    const ranked = family
      .map((c) => ({ c, size: poolFor(c, index).length }))
      .sort((a, b) => a.size - b.size);
    const keep = new Set(ranked.slice(0, limit).map((x) => x.c));
    candidates = candidates.filter((c) => !family.includes(c) || keep.has(c));
  };
  limitOracleFamily((c) => !/^\d+$/.test(c.value), textWordLimit);

  const withPools = [];
  for (const candidate of candidates) {
    const pool = poolFor(candidate, index);
    if (pool.length < minPoolSize) continue;
    if (!pool.some((f) => sameCard(f.card, card))) continue;
    withPools.push({ ...candidate, pool, poolSize: pool.length });
  }

  withPools.sort(
    (a, b) =>
      b.poolSize - a.poolSize ||
      String(a.property).localeCompare(String(b.property)) ||
      String(a.value).localeCompare(String(b.value))
  );

  // A generator keeps the early stop: `pickClue` stops iterating as soon as a
  // candidate clears the threshold, so smaller pools are never simulated.
  function* simulatedRows() {
    for (const candidate of withPools) {
      const result = simulate({
        target: targetFeatures,
        pool: candidate.pool,
        simulations,
        maxGuesses,
        rng,
      });
      yield {
        property: candidate.property,
        value: candidate.value,
        poolSize: candidate.poolSize,
        pWin6: result.pWin6,
        mode: result.mode,
        mean: result.mean,
        median: result.median,
      };
    }
  }

  const picked = pickClue(simulatedRows(), { threshold, rng });
  return {
    ...picked,
    universeSize: index.features.length,
    // The full candidate set with its pool sizes; `audit` is the subset the
    // early stop actually simulated.
    candidates: withPools.map(({ pool, ...candidate }) => candidate),
  };
}
