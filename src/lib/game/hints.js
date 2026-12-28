/**
 * Hint gathering + Scryfall search-URL building (spec §3).
 *
 * gatherHints(guesses) condenses every piece of feedback the player has
 * collected into a deduplicated list of property hints about the target card:
 * positive ("it's a creature", "mana value is 4") and negative ("it's not
 * an artifact", "it's newer than 2009-01-10"). buildScryfallSearchUrl
 * turns that list into a httpts://scryfall.com/search/ link that filters to the
 * cards still matching everything the player knows, restricted to first
 * printings via not:reprint.
 */

import { statValue } from './comparison.js';

const PLACEHOLDER = '—';

const COLOR_ORDER = ['W', 'U', 'B', 'R', 'G'];

/** All 32 five-colour target sets, as WUBRG-ordered strings (`''` = none). */
function allColorSets() {
  const out = [];
  for (let mask = 0; mask < 32; mask += 1) {
    let s = '';
    for (let i = 0; i < COLOR_ORDER.length; i += 1) {
      if (mask & (1 << i)) s += COLOR_ORDER[i];
    }
    out.push(s);
  }
  return out;
}

function combinations(list, k) {
  const out = [];
  const walk = (start, cur) => {
    if (cur.length === k) {
      out.push([...cur]);
      return;
    }
    for (let i = start; i < list.length; i += 1) {
      cur.push(list[i]);
      walk(i + 1, cur);
      cur.pop();
    }
  };
  walk(0, []);
  return out;
}

/** One exact target colour set: `(c:w c:u -c:b -c:r -c:g)`. */
function colorGroup(setString) {
  const set = new Set(String(setString).toUpperCase());
  return `(${COLOR_ORDER.map((c) => `${set.has(c) ? '' : '-'}c:${c.toLowerCase()}`).join(' ')})`;
}

function colorSetsClause(sets) {
  const groups = (sets ?? []).map(colorGroup);
  if (groups.length === 0) return null;
  return groups.length === 1 ? groups[0] : `(${groups.join(' or ')})`;
}

/** Five-colour target sets on which exactly `count` of `colors` appear. */
function colorSetsForCount(colors, count) {
  const set = new Set(colors);
  return allColorSets().filter((s) => [...set].filter((c) => s.includes(c)).length === count);
}

/**
 * Compact "at least `count` … and at most `count`" form. Each k-subset is a
 * branch, each (k+1)-subset an exclusion. Returns null when it would need more
 * than Scryfall's 20 nested conditions.
 */
function compactColorCount(colors, count) {
  if (colors.length === 0) return null;
  const parts = [];
  let nested = 1; // the whole condition
  if (count > 0) {
    const branches = combinations(colors, count).map((H) => {
      const cl = H.map((c) => `c:${c.toLowerCase()}`);
      return cl.length > 1 ? `(${cl.join(' ')})` : cl[0];
    });
    if (branches.length > 1) {
      parts.push(`(${branches.join(' or ')})`);
      nested += branches.length;
    } else {
      parts.push(branches[0]);
      nested += 1;
    }
  }
  if (count < colors.length) {
    const groups = combinations(colors, count + 1).map(
      (H) => `(${H.map((c) => `-c:${c.toLowerCase()}`).join(' or ')})`,
    );
    parts.push(...groups);
    nested += groups.length;
  }
  return nested <= 20 ? { clause: parts.join(' '), nested } : null;
}

/** Five-colour sets still possible after applying every colour clue. */
function colorSurvivors(clues) {
  let survivors = allColorSets();
  for (const hint of clues) {
    if (hint.kind === 'color') {
      const c = String(hint.value).toUpperCase();
      survivors = survivors.filter((s) => (hint.negated ? !s.includes(c) : s.includes(c)));
    } else {
      const set = new Set((hint.set ?? []).map((t) => String(t).toUpperCase()));
      survivors = survivors.filter(
        (s) => [...set].filter((c) => s.includes(c)).length === hint.count,
      );
    }
  }
  return survivors;
}

/**
 * Per-colour facts a folded `colorSets` hint implies: a colour every survivor
 * carries is known present, one no survivor carries is known absent, and one
 * only some carry stays unknown. They are the per-colour verdicts the fold was
 * built from, so the mistake check can keep using them after the colour clues
 * collapse into one set-list.
 */
export function colorSetVerdicts(sets) {
  const list = (sets ?? []).filter((s) => typeof s === 'string');
  if (list.length === 0) return [];
  const out = [];
  for (const c of COLOR_ORDER) {
    const withColour = list.filter((s) => s.includes(c)).length;
    if (withColour === 0) out.push({ kind: 'color', value: c, negated: true });
    else if (withColour === list.length) out.push({ kind: 'color', value: c, negated: false });
  }
  return out;
}

/** Exact-set OR over the possible five-colour target sets, if it fits. */
function exactColorCount(colors, count) {
  const sets = colorSetsForCount(colors, count);
  const clause = colorSetsClause(sets);
  const nested = sets.length + (sets.length > 1 ? 1 : 0);
  return clause && nested <= 20 ? { clause, nested } : null;
}

/** Shortest valid clause for "exactly `count` of `colors` are on the target". */
function colorCountFor(colors, count) {
  const candidates = [compactColorCount(colors, count), exactColorCount(colors, count)].filter(Boolean);
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => a.clause.length - b.clause.length);
  return candidates[0];
}

/**
 * Clause for a partial colour count. A mixed guess (a colourless face plus
 * colours) counts the colourless token too, so it splits into the
 * "target has a colourless face" and "target has none" branches.
 */
function colorCountClause(setTokens, count) {
  const tokens = (setTokens ?? []).map((t) => String(t));
  const hasColorless = tokens.some((t) => t.toLowerCase() === 'colorless');
  const colors = tokens.filter((t) => t.toLowerCase() !== 'colorless').map((t) => t.toUpperCase());
  if (!hasColorless) return colorCountFor(colors, count);
  const withColorless = count - 1 >= 0 ? colorCountFor(colors, count - 1) : null;
  const withoutColorless = count <= colors.length ? colorCountFor(colors, count) : null;
  const branches = [];
  if (withColorless) branches.push(`(c:colorless ${withColorless.clause})`);
  if (withoutColorless) branches.push(`(-c:colorless ${withoutColorless.clause})`);
  if (branches.length === 0) return null;
  const nested = 1 + (withColorless?.nested ?? 0) + (withoutColorless?.nested ?? 0);
  if (nested > 20) return null;
  return {
    clause: branches.length === 1 ? branches[0] : `(${branches.join(' or ')})`,
    nested,
  };
}

/** Hint-shaped value for a guessed-but-wrong property. */
function negate(hint) {
  return { ...hint, negated: true };
}

/** '2020-06-01' pushed twice from different guesses must collapse to one. */
function pushUnique(hints, seen, hint) {
  const key = `${hint.kind}|${hint.negated ?? false}|${hint.dir ?? ''}|${String(hint.value).toLowerCase()}`;
  if (!seen.has(key)) {
    seen.add(key);
    hints.push(hint);
  }
}

/**
 * Collect deduplicated hints from every result line of every guess.
 *
 * Two rules keep the Scryfall query from over-constraining:
 * - once a property line is fully matched ('correct'), hints from later
 *   wrong lines for the same property carry no extra informationand
 *   are dropped;
 * - same-direction release-date bounds collapse to the tightest one
 *   (e.g. date>2001 AND date>2010 reduces to date>2010).
 * `baseHints` are facts known before the first guess — today's pre-revealed
 * clue (see `reveal.js`). They are seeded into the list, so the Hint link and
 * the match count include them from the start, and a guess that yields the same
 * fact collapses into them instead of duplicating it.
 *
 * @param {Array<{ card: object, results: Array }>} guesses  game-state entries
 * @param {Array<{ kind, value, negated?, dir? }>} [baseHints]  pre-known clues
 * @returns {Array<{ kind, value, negated?, dir? }>} hint list
 */
export function gatherHints(guesses, baseHints = []) {
  // First pass: track which property lines were ever fully matched, so
  // their wrong counterparts elsewhere can be ignored. Exceptions:
  // `type`, `colors`, `keywords` and `oracle` — all set-valued and compared by
  // containment, so a "correct" row only proves the guess's tokens are a
  // SUBSET of the target's, never that the sets are equal. Scryfall's `t:`,
  // `c:`, `kw:` and `o:` are contains-matches with no exact operator, so negated
  // hints from other guesses stay informative even after a fully-matched row
  // (e.g. a B,G guess shows a correct colors row against a B,G,U target).



  const fullyMatched = new Set();
  for (const entry of guesses ?? []) {
    for (const r of entry?.results ?? []) {
      if (r.status === 'correct') fullyMatched.add(r.key);
    }
  }



  let hints = [];
  const seen = new Set();
  const push = (hint) => pushUnique(hints, seen, hint);
  // Pre-known clues first, so they head the list and dedupe the guesses against
  // them (a revealed subtype re-derived by a guess is the same clause).
  for (const hint of baseHints ?? []) push(hint);

  const pushSetValues = (values, kind, negated = false) => {
    for (const v of values ?? []) {
      if (v && v !== PLACEHOLDER) push({ kind, value: v, negated });
    }
  };
  const pushValue = (hint,) => push({ ...hint, negated: hint.negated ?? false });

  for (const entry of guesses ?? []) {
    for (const r of entry?.results ?? []) {
      if (fullyMatched.has(r.key) && r.status !== 'correct' && r.key !== 'type' && r.key !== 'colors' && r.key !== 'oracle' && r.key !== 'keywords') continue; // fully matched property: wrong values are irrelevant (except type/colors/oracle/keywords: see above)
      if (r.absentOnTarget) continue; // guessed-only property: no Scryfall operator for it
      switch (r.key) {
        case 'mana': {
          const mvCorrect = r.mvValues?.find((m) => m.status === 'correct');
          const mvWrong = r.mvValues?.find((m) => m.status === 'wrong');
          if (mvCorrect && mvCorrect.text != null) pushValue({ kind: 'manaValue', value: mvCorrect.text });
          else if (mvWrong && mvWrong.text != null) push(negate({ kind: 'manaValue', value: mvWrong.text }));
          if (r.status === 'correct') {
            const toks = r.correct ?? [];
            // `mana=` pins one exact cost; with multiple matched whole costs (a
            // multi-faced guess whose every face cost is on the target) no single
            // clause can express the union, so rely on the `mv=` hint alone.


            if (toks.length === 1) {
              const full = toks[0];
              if (full && full !== '(no mana cost)') pushValue({ kind: 'mana', value: full });
            }
          } else if (r.status === 'wrong' && !mvWrong) {
            // When the cost differs AND the MV differs, `mv!=` already rules out
            // every card with that cost;, so a cost negation would add nothing.
            // Only negate the exact cost on a same-MV wrong line, where
            // Scryfall's per-face `mana!=` adds a real exclusion. Each wrong
            // whole cost gets its own `mana!=` clause (ANDed, so “neither”). Joining
            // them would re-form the split card's concatenated card-level cost.



            for (const wrongCost of (r.wrong ?? [])) {
              if (wrongCost && wrongCost !== '(no mana cost)') push(negate({ kind: 'mana', value: wrongCost }));
            }
          }
          break;
        }
        case 'colors': {
          // A partial row carries a count, not per-colour verdicts: the player
          // knows how many guessed colours are on the target, not which. It
          // becomes one disjunctive clause over the possible colour sets.
          const cc = r.colorCount;
          const counted = (r.segments ?? []).filter((s) => s.count).map((s) => s.text);
          if (cc && cc.shared > 0 && cc.shared < cc.total && counted.length === cc.total) {
            push({
              kind: 'colorCount',
              value: `${cc.shared}:${[...counted].sort().join('')}`,
              set: counted,
              count: cc.shared,
            });
            break;
          }
          // Fully determined (all guessed colours present or all absent): the
          // per-colour verdicts are derivable, so keep the contains hints that
          // also drive the mistake check. `colorless` is an ordinary token.
          pushSetValues(r.correct ?? [], 'color');
          pushSetValues(r.wrong ?? [], 'color', true);
          break;
        }
        case 'type':
          pushSetValues(r.correct, 'type');
          pushSetValues(r.wrong, 'type', true);
          break;
        case 'power':
        case 'toughness': {
          // Power and toughness are separate rows, so the hint kind is the row
          // key. `statValue` applies Scryfall's own coercion (`1+*` → 1), so a
          // negated clause can never filter out an answer it should match.
          for (const v of (r.correct ?? []).map(statValue)) {
            if (v != null) pushValue({ kind: r.key, value: v });
          }
          for (const v of (r.wrong ?? []).map(statValue)) {
            if (v != null) push(negate({ kind: r.key, value: v }));
          }
          break;
        }
        case 'loyalty':
          pushSetValues((r.correct ?? []).map(statValue).filter(Boolean), 'loyalty');
          pushSetValues((r.wrong ?? []).map(statValue).filter(Boolean), 'loyalty', true);
          break;
        case 'layout':
          pushSetValues(r.correct, 'layout');
          pushSetValues(r.wrong, 'layout', true);
          break;
        case 'released': {
          if (r.status === 'correct') {
            const v = r.correct?.[0];
            if (v) pushValue({ kind: 'released', value: v });
          } else if (r.noteBold) {
            pushValue({ kind: 'released', value: r.correct?.[0] ?? r.wrong?.[0], dir: r.noteBold === 'newer' ? '>' : '<' });
          }
          break;
        }
        case 'keywords':
          // The Keywords row only renders printed keyword abilities, and only
          // those emit a `kw:` filter — a keyword in `card.keywords` that is not
          // a printed keyword line (e.g. `Treasure`, or `Monstrosity` on an
          // activated ability) stays in the oracle text and is never hinted here.
          // `kw:` matches by canonical keyword name, so the printed span's
          // parameters are irrelevant: the row carries the canonical names.
          // The printed span keeps its casing for the feedback card's
          // dashed "missing" chip; only `value` feeds the `kw:` clause.
          const printed = new Map();
          for (const seg of r.segments ?? []) {
            if (seg.kind !== 'keyword' || seg.name == null) continue;
            const name = String(seg.name).toLocaleLowerCase();
            if (!printed.has(name)) printed.set(name, seg.nameText ?? seg.name);
          }
          const pushKeywords = (names, negated = false) => {
            for (const n of names ?? []) {
              if (!n) continue;
              const value = String(n).toLocaleLowerCase();
              push({ kind: 'keyword', value, negated, display: printed.get(value) ?? n });
            }
          };
          pushKeywords(r.correctNames);
          pushKeywords(r.wrongNames, true);
          break;
        case 'oracle':
          // `o:` indexes the oracle text with reminder `(...)` spans removed and
          // the printed keyword abilities still present, so a rules token from
          // the shared tokenizer is a verbatim substring of the target's own
          // stripped text: a positive clause always keeps the answer and a
          // negation only excludes literal occurrences. Dedupe (pushUnique)
          // bounds the clause count across guesses.
          pushSetValues(r.correct, 'oracle');
          pushSetValues(r.wrong, 'oracle', true);
          break;
        case 'rarity':
          pushSetValues(r.correct, 'rarity');
          pushSetValues(r.wrong, 'rarity', true);
          break;
        // Scryfall search has no operator for the defense statistic, so
        // those hints are intentionally dropped rather than silently ignored.
      }
    }
  }

  // Colour clues collapse into one exact set-list when that is the only way to
  // stay inside Scryfall's 20-nested-condition budget (two partial counts) or
  // when it says the same thing in fewer characters. Folding also trims the
  // count's branches with the per-colour verdicts later guesses add — a
  // five-colour count of 2 followed by `-c:r -c:w` keeps only the three sets
  // with neither red nor white. Mixed colourless+colour counts and the
  // `colorless` token cannot be modelled as a five-colour set, so they stay
  // their own clauses (dropping them only broadens the query — the answer is
  // never excluded).
  const colorCounts = hints.filter((h) => h.kind === 'colorCount');
  const colorVerdicts = hints.filter(
    (h) => h.kind === 'color' && String(h.value).toLowerCase() !== 'colorless',
  );
  const setCounts = colorCounts.filter(
    (h) => !(h.set ?? []).some((t) => String(t).toLowerCase() === 'colorless'),
  );
  // A lone count already has a compact form (`(c:w or c:u) (-c:w or -c:u)`,
  // which beats the set-list for small guesses), so it is only replaced when
  // the trimmed list is genuinely shorter.
  const replaced = [...setCounts, ...colorVerdicts];
  const survivors = setCounts.length > 0 ? colorSurvivors(replaced) : [];
  const setList = survivors.length > 0 ? colorSetsClause(survivors) : null;
  const foldColours =
    setList != null &&
    (setCounts.length >= 2 ||
      setList.length < replaced.map((h) => hintToClause(h) ?? '').join(' ').length);
  if (colorCounts.length >= 2) {
    // Two count groups would exceed the nested-condition budget, so a count the
    // set-list cannot hold is dropped rather than left to break the query.
    hints = hints.filter((h) => !colorCounts.includes(h) || setCounts.includes(h));
  }
  if (foldColours) {
    hints = hints.filter((h) => !replaced.includes(h));
    hints.push({ kind: 'colorSets', value: survivors.join('|'), sets: survivors });
  }

  // A pinned scalar (exact mana cost / mana value / power / toughness /
  // loyalty) already equals the target: negated inequalities for the same
  // property carry no extra information (rule 1) and are dropped.

  const pinned = new Set();
  for (const h of hints) {
    if (!h.negated && !h.dir && (h.kind === 'mana' || h.kind === 'manaValue' || h.kind === 'power' || h.kind === 'toughness' || h.kind === 'loyalty')) pinned.add(h.kind);
  }
  if (pinned.size > 0) {
    hints = hints.filter((h) => !(h.negated && pinned.has(h.kind)));
  }

  // Fold same-direction date bounds down to the tightest one (rule 1);and
  // a known exact date subsumes all released hints entirely.

  const released = hints.filter((h) => h.kind === 'released');
  const exact = released.find((h) => !h.negated && !h.dir);
  if (exact) {
    return hints.filter((h) => h.kind !== 'released' || h === exact);
  }
  const best = new Map(); // direction ('>' | '<') → tightest hint
  for (const h of released) {
    if (h.negated || !h.dir) continue;
    const cur = best.get(h.dir);
    if (cur) {
      const tighter = h.dir === '>' ? h.value > cur.value : h.value < cur.value;
      if (tighter) best.set(h.dir, h);
    } else {
      best.set(h.dir, h);
    }
  }
  return hints.filter((h) => h.kind !== 'released' || h.negated || best.get(h.dir) === h);
}

const SAFE_TOKEN = /^[A-Za-z0-9'_-]+$/;

/** Quote a value only when Scryfall would misparse it bare. */
function quoteIfNeeded(value,) {
  return SAFE_TOKEN.test(value) ? value : `"${value}"`;
}

/** Build an ANDed clause for one hint; returns null when unexpressible. */
export function hintToClause(hint,) {
  const { kind, value, negated = false, dir } = hint;
  switch (kind) {
    case 'type':
      return `${negated ? '-' : ''}t:${quoteIfNeeded(String(value).toLowerCase())}`;
    case 'color':
      return `${negated ? '-' : ''}c:${quoteIfNeeded(String(value).toLowerCase())}`;
    case 'colorCount': {
      // Partial colour row: exactly `count` of the guessed tokens are on the
      // target, but not which. Expands to a set-list or a compact at-least /
      // at-most expression, whichever is shorter and fits the nested limit.
      const built = colorCountClause(hint.set, hint.count);
      return built?.clause ?? null;
    }
    case 'colorSets':
      return colorSetsClause(hint.sets);
    case 'keyword':
      // `kw:` matches by keyword name; values come from `card.keywords` (which
      // Scryfall treats as the keyword vocabulary), so they are valid. Guard the
      // characters anyway — an unparseable expression makes Scryfall discard the
      // whole query.
      return `${negated ? '-' : ''}kw:${quoteIfNeeded(String(value).toLowerCase())}`;
    case 'layout':
      return `${negated ? '-' : ''}layout:${quoteIfNeeded(String(value).toLowerCase())}`;
    case 'mana':
      return negated ? `mana!=${value}` : `mana=${value}`;
    case 'manaSymbol':
      // `mana:` accepts a partial cost, so `mana:{1}` matches every cost that
      // contains that symbol (verified against the live API).
      return `${negated ? '-' : ''}mana:${value}`;
    case 'set':
      return `${negated ? '-' : ''}set:${quoteIfNeeded(String(value).toLowerCase())}`;
    case 'manaValue':
      return negated ? `mv!=${value}` : `mv=${value}`;
    case 'power': {
      const v = statValue(value);
      if (v == null) return null;
      return negated ? `pow!=${v}` : `pow=${v}`;
    }
    case 'toughness': {
      const v = statValue(value);
      if (v == null) return null;
      return negated ? `tou!=${v}` : `tou=${v}`;
    }
    case 'loyalty': {
      const v = statValue(value);
      if (v == null) return null;
      return negated ? `loy!=${v}` : `loy=${v}`;
    }
    case 'rarity':
      return `${negated ? '-' : ''}r:${quoteIfNeeded(String(value).toLowerCase())}`;
    case 'oracle':
      // `o:` searches the oracle text with reminder `(...)` spans removed,
      // matching the string the client tokenizes. The tokenizer strips `"`, so
      // the quoted value is well formed; quoteIfNeeded quotes any token with
      // spaces/punctuation.
      return `${negated ? '-' : ''}o:${quoteIfNeeded(String(value))}`;
    case 'released':
      if (negated) return dir === '>' ? `date<=${value}` : dir === '<' ? `date>=${value}` : `date!=${value}`;
      return dir ? `date${dir}${value}` : `date=${value}`;
    default:
      return null;
  }
}

/**
 * Scryfall's `q` limit (docs: `/cards/search`). A longer query is silently
 * truncated mid-clause (producing an "unclosed parentheses" 400 or a bogus
 * 404), so every query we build — the hint link and the count alike — is
 * clamped to fit.
 */
export const MAX_QUERY_LENGTH = 1000;

/** Clauses that must never be dropped: they restrict to spec §3's card set. */
const REQUIRED_CLAUSES = ['f:v', 'not:reprint'];

/**
 * Turn a hint list into Scryfall clauses, all kept when they fit within
 * {@link MAX_QUERY_LENGTH}. Only an over-budget query is pruned: negated `o:`
 * clauses go first (bulky and the least specific hint), then the longest
 * remaining clauses are dropped — never `f:v`/`not:reprint` — one at a time,
 * only until the query fits.
 *
 * @param {Array<{ kind, value, negated?, dir? }>} hints  gatherHints() output
 * @returns {{ clauses: string[], dropped: number, truncated: boolean }}
 */
function clampClauses(hints) {
  const seen = new Set();
  const all = [];
  for (const hint of hints ?? []) {
    const clause = hintToClause(hint);
    if (!clause || seen.has(clause)) continue; // collapse redundant duplicates
    seen.add(clause);
    all.push({
      clause,
      negatedOracle: !!(hint?.negated && hint.kind === 'oracle'),
      // The colour count/set-list is the one clause that carries the whole
      // colour clue; drop other long clauses before it.
      colorGroup: hint?.kind === 'colorCount' || hint?.kind === 'colorSets',
    });
  }
  for (const required of REQUIRED_CLAUSES) {
    if (!seen.has(required)) {
      seen.add(required);
      all.push({ clause: required, negatedOracle: false });
    }
  }

  const joined = (items) => items.map((x) => x.clause).join(' ');
  if (joined(all).length <= MAX_QUERY_LENGTH) {
    return { clauses: all.map((x) => x.clause), dropped: 0, truncated: false };
  }

  const kept = [...all];
  let dropped = 0;
  const dropLongest = (predicate, includeColor = false) => {
    let longestIndex = -1;
    for (let i = 0; i < kept.length; i += 1) {
      const item = kept[i];
      if (REQUIRED_CLAUSES.includes(item.clause) || !predicate(item)) continue;
      if (item.colorGroup && !includeColor) continue;
      if (longestIndex === -1 || item.clause.length > kept[longestIndex].clause.length) {
        longestIndex = i;
      }
    }
    if (longestIndex === -1) return false;
    kept.splice(longestIndex, 1);
    dropped += 1;
    return true;
  };

  // Negated `o:` is the biggest length contributor and the least informative
  // hint, so sacrifice those before anything else — but only as many as needed.
  // The colour group is last: it is the whole colour clue, so drop every other
  // overlong clause before it.
  while (joined(kept).length > MAX_QUERY_LENGTH) {
    if (dropLongest((item) => item.negatedOracle)) continue;
    if (dropLongest(() => true)) continue;
    if (dropLongest(() => true, true)) continue;
    break;
  }
  return { clauses: kept.map((x) => x.clause), dropped, truncated: dropped > 0 };
}

/**
 * Build the raw Scryfall search query (unencoded) from a hint list.
 * Vintage-legal first printings only, always via f:v + not:reprint (spec §3).
 * Shared by the hint link and the API count so both search the same set; the
 * query is kept within Scryfall's 1000-character `q` limit (see
 * {@link MAX_QUERY_LENGTH}).
 * @param {Array<{ kind, value, negated?, dir? }>} hints  gatherHints() output
 * @returns {string}
 */
export function buildScryfallQuery(hints,) {
  return clampClauses(hints).clauses.join(' ');
}

/**
 * Build a Scryfall search URL from a hint list.
 *
 * @param {Array<{ kind, value, negated?, dir? }>} hints  gatherHints() output
 * @returns {{ url: string, truncated: boolean, dropped: number, warning: string|null }}
 */
export function buildScryfallSearchUrl(hints,) {
  const { clauses, dropped, truncated } = clampClauses(hints);
  return {
    url: `https://scryfall.com/search/?q=${encodeURIComponent(clauses.join(' '))}`,
    truncated,
    dropped,
    warning: truncated
      ? `Some longer clues were omitted so the Scryfall link stays under its ${MAX_QUERY_LENGTH}-character limit.`
      : null,
  };
}
