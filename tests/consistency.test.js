import { describe, it, expect } from 'vitest';
import { compareCards } from '../src/lib/game/comparison.js';
import { gatherHints } from '../src/lib/game/hints.js';
import {
  analyzeGuesses,
  conflictTokens,
  countMistakes,
  findGuessConflicts,
  rowForHint,
} from '../src/lib/game/consistency.js';

function card(overrides = {}) {
  return {
    name: 'Test Card',
    oracle_id: 'oracle-1',
    mana_cost: '{1}{R}',
    cmc: 2,
    colors: ['R'],
    type_line: 'Creature — Goblin',
    power: '2',
    toughness: '1',
    released_at: '2019-07-12',
    layout: 'normal',
    rarity: 'common',
    ...overrides,
  };
}

/** Conflict kind (or null) for a single hint against a card. */
const kindOf = (hint, c) => findGuessConflicts(c, [hint])[0]?.kind ?? null;

describe('findGuessConflicts — excluded (guess carries a ruled-out value)', () => {
  it('flags a type the target was shown not to be', () => {
    const hint = { kind: 'type', value: 'Artifact', negated: true };
    expect(kindOf(hint, card({ type_line: 'Artifact Creature — Golem' }))).toBe('excluded');
    expect(kindOf(hint, card({ type_line: 'Creature — Goblin' }))).toBe(null);
  });

  it('a partial colour count cannot be contradicted', () => {
    // "One of W/U is on the target" says nothing about either colour, so no
    // single card can break it (only a 0/all count expands to per-colour facts).
    expect(kindOf({ kind: 'colorCount', set: ['W', 'U'], count: 1 }, card({ colors: ['W'] }))).toBe(null);
    expect(kindOf({ kind: 'colorCount', set: ['W', 'U'], count: 1 }, card({ colors: ['B'] }))).toBe(null);
  });

  it('expands a folded colour set-list into the per-colour facts it implies', () => {
    // Every survivor carries B and G and none carries W, so a guess with W has
    // been shown an impossible colour. U and R are left open (some survivors
    // have them, some do not), so a subset guess is never a contradiction.
    const sets = ['UBG', 'BRG'];
    expect(kindOf({ kind: 'colorSets', sets }, card({ colors: ['B', 'G', 'W'] }))).toBe('excluded');
    expect(kindOf({ kind: 'colorSets', sets }, card({ colors: ['B', 'G', 'U'] }))).toBe(null);
    expect(kindOf({ kind: 'colorSets', sets }, card({ colors: ['B', 'G'] }))).toBe(null);
    // A colour every survivor carries is a value the guess is missing.
    expect(kindOf({ kind: 'colorSets', sets }, card({ colors: ['B', 'U'] }))).toBe('missing');
    // Two colours, one of which is B: only B is certain.
    expect(kindOf({ kind: 'colorSets', sets: ['UB', 'UG', 'BG'] }, card({ colors: ['R'] }))).toBe('excluded');
    expect(kindOf({ kind: 'colorSets', sets: ['UB', 'UG', 'BG'] }, card({ colors: ['U'] }))).toBe(null);
  });

  it('flags an excluded color and an excluded keyword', () => {
    expect(kindOf({ kind: 'color', value: 'U', negated: true }, card({ colors: ['U'] }))).toBe('excluded');
    expect(kindOf({ kind: 'color', value: 'U', negated: true }, card({ colors: ['R'] }))).toBe(null);
    expect(kindOf({ kind: 'keyword', value: 'flying', negated: true }, card({ oracle_text: 'Flying', keywords: ['Flying'] }))).toBe('excluded');
    expect(kindOf({ kind: 'keyword', value: 'flying', negated: true }, card({ oracle_text: 'Vigilance', keywords: ['Vigilance'] }))).toBe(null);
  });

  it('flags the colorless token in both directions', () => {
    // Positive `c:colorless` clue: a colored guess misses it.
    expect(kindOf({ kind: 'color', value: 'colorless' }, card({ colors: ['R'] }))).toBe('missing');
    expect(kindOf({ kind: 'color', value: 'colorless' }, card({ colors: [] }))).toBe(null);
    // Negative `-c:colorless` clue (the target has a color): a colorless guess breaks it.
    expect(kindOf({ kind: 'color', value: 'colorless', negated: true }, card({ colors: [] }))).toBe('excluded');
    expect(kindOf({ kind: 'color', value: 'colorless', negated: true }, card({ colors: ['R'] }))).toBe(null);
  });

  it('flags an excluded oracle token by case-insensitive substring', () => {
    const hint = { kind: 'oracle', value: 'Draw a card', negated: true };
    expect(kindOf(hint, card({ oracle_text: 'Draw a card.' }))).toBe('excluded');
    expect(kindOf(hint, card({ oracle_text: 'Draw two cards.' }))).toBe(null);
  });

  it('flags an excluded mana cost, mana symbol, mana value, stat, layout and rarity', () => {
    expect(kindOf({ kind: 'mana', value: '{4}{R}', negated: true }, card({ mana_cost: '{4}{R}' }))).toBe('excluded');
    expect(kindOf({ kind: 'mana', value: '{4}{R}', negated: true }, card({ mana_cost: '{2}{R}' }))).toBe(null);
    expect(kindOf({ kind: 'manaSymbol', value: '{4}', negated: true }, card({ mana_cost: '{4}{R}' }))).toBe('excluded');
    expect(kindOf({ kind: 'manaSymbol', value: '{4}', negated: true }, card({ mana_cost: '{2}{R}' }))).toBe(null);
    expect(kindOf({ kind: 'manaValue', value: '5', negated: true }, card({ cmc: 5 }))).toBe('excluded');
    expect(kindOf({ kind: 'power', value: '3', negated: true }, card({ power: '3' }))).toBe('excluded');
    expect(kindOf({ kind: 'loyalty', value: '4', negated: true }, card({ loyalty: '4' }))).toBe('excluded');
    expect(kindOf({ kind: 'layout', value: 'transform', negated: true }, card({ layout: 'transform' }))).toBe('excluded');
    expect(kindOf({ kind: 'rarity', value: 'mythic', negated: true }, card({ rarity: 'mythic' }))).toBe('excluded');
    expect(kindOf({ kind: 'set', value: 'isd', negated: true }, card({ set: 'ISD' }))).toBe('excluded');
    expect(kindOf({ kind: 'set', value: 'isd', negated: true }, card({ set: 'm21' }))).toBe(null);
  });

  it('coerces variable stats like the comparison and hint operators do', () => {
    // `pow!=2` excludes a card whose power Scryfall coerces to 2 (`2+*`).
    expect(kindOf({ kind: 'power', value: '2', negated: true }, card({ power: '2+*' }))).toBe('excluded');
    expect(kindOf({ kind: 'power', value: '2', negated: true }, card({ power: '3' }))).toBe(null);
  });

  it('flags a release date on the wrong side of a directional bound', () => {
    expect(kindOf({ kind: 'released', value: '2020-01-01', dir: '>' }, card({ released_at: '2019-07-12' }))).toBe('excluded');
    expect(kindOf({ kind: 'released', value: '2020-01-01', dir: '>' }, card({ released_at: '2021-01-01' }))).toBe(null);
    expect(kindOf({ kind: 'released', value: '2020-01-01', dir: '<' }, card({ released_at: '2021-01-01' }))).toBe('excluded');
    expect(kindOf({ kind: 'released', value: '2020-01-01', dir: '<' }, card({ released_at: '2019-01-01' }))).toBe(null);
  });
});

describe('findGuessConflicts — missing (guess lacks a known target value)', () => {
  it('flags a guess that lacks a property the target was shown to have', () => {
    expect(kindOf({ kind: 'type', value: 'Creature' }, card({ type_line: 'Instant' }))).toBe('missing');
    expect(kindOf({ kind: 'type', value: 'Creature' }, card({ type_line: 'Creature — Elf' }))).toBe(null);
    expect(kindOf({ kind: 'color', value: 'R' }, card({ colors: ['U'] }))).toBe('missing');
    expect(kindOf({ kind: 'keyword', value: 'flying' }, card({ oracle_text: 'Vigilance', keywords: ['Vigilance'] }))).toBe('missing');
    expect(kindOf({ kind: 'mana', value: '{2}{R}' }, card({ mana_cost: '{4}{R}' }))).toBe('missing');
    expect(kindOf({ kind: 'manaSymbol', value: '{1}' }, card({ mana_cost: '{4}{R}' }))).toBe('missing');
    expect(kindOf({ kind: 'manaValue', value: '3' }, card({ cmc: 2 }))).toBe('missing');
    expect(kindOf({ kind: 'power', value: '3' }, card({ power: '2' }))).toBe('missing');
    expect(kindOf({ kind: 'rarity', value: 'rare' }, card({ rarity: 'common' }))).toBe('missing');
    expect(kindOf({ kind: 'set', value: 'isd' }, card({ set: 'm21' }))).toBe('missing');
  });

  it('flags a guess that is not from a known exact release date', () => {
    expect(kindOf({ kind: 'released', value: '2020-01-01' }, card({ released_at: '2019-07-12' }))).toBe('missing');
    expect(kindOf({ kind: 'released', value: '2020-01-01' }, card({ released_at: '2020-01-01' }))).toBe(null);
  });

  it('treats a four-digit release clue as a year, not a day', () => {
    expect(kindOf({ kind: 'released', value: '2019' }, card({ released_at: '2019-07-12' }))).toBe(null);
    expect(kindOf({ kind: 'released', value: '2019' }, card({ released_at: '2020-01-01' }))).toBe('missing');
  });

  it('never flags a "missing" oracle clause: positive oracle hints are not a checklist', () => {
    // A positive oracle hint (a whole rules clause the target has) must not make
    // every differently-worded guess a mistake.
    expect(kindOf({ kind: 'oracle', value: 'Flying' }, card({ oracle_text: 'Vigilance' }))).toBe(null);
    // ...but guessing a clause the target was shown NOT to have still counts.
    expect(kindOf({ kind: 'oracle', value: 'Flying', negated: true }, card({ oracle_text: 'Flying' }))).toBe('excluded');
  });

  it('flags a guess missing the pre-revealed oracle word', () => {
    const clue = { kind: 'oracle', value: 'target', clue: true };
    expect(kindOf(clue, card({ oracle_text: 'Flying' }))).toBe('missing');
    expect(kindOf(clue, card({ oracle_text: 'Destroy target creature.' }))).toBe(null);
  });
});

describe('findGuessConflicts — shape and edge cases', () => {
  it('returns the offending row', () => {
    const [conflict] = findGuessConflicts(card({ type_line: 'Instant' }), [
      { kind: 'type', value: 'Creature' },
    ]);
    expect(conflict).toMatchObject({ kind: 'missing', row: 'type' });
  });

  it('maps every hint kind to its comparison row', () => {
    expect(rowForHint({ kind: 'manaValue' })).toBe('mana');
    expect(rowForHint({ kind: 'power' })).toBe('power');
    expect(rowForHint({ kind: 'toughness' })).toBe('toughness');
    expect(rowForHint({ kind: 'oracle' })).toBe('oracle');
    expect(rowForHint({ kind: 'nonsense' })).toBe(null);
  });

  it('deduplicates identical conflicts', () => {
    const c = card({ type_line: 'Instant' });
    const conflicts = findGuessConflicts(c, [
      { kind: 'type', value: 'Creature' },
      { kind: 'type', value: 'Creature' },
    ]);
    expect(conflicts).toHaveLength(1);
  });

  it('ignores hints it has no operator for', () => {
    expect(kindOf({ kind: 'defense', value: '3' }, card({ defense: '3' }))).toBe(null);
  });
});

describe('analyzeGuesses / countMistakes', () => {
  const target = card({ name: 'Target', oracle_id: 't', type_line: 'Creature — Elf', power: '2', toughness: '2' });
  const entry = (c) => ({ card: c, results: compareCards(c, target) });

  // A reveals the target is a Creature (positive) but not a Goblin (negative).
  const A = entry(card({ name: 'A', oracle_id: 'a', type_line: 'Creature — Goblin' }));
  // B is an Instant: it lacks the known "Creature" property → a mistake.
  const B = entry(card({ name: 'B', oracle_id: 'b', type_line: 'Instant' }));
  // C is a Goblin, which A already ruled out → a mistake.
  const C = entry(card({ name: 'C', oracle_id: 'c', type_line: 'Creature — Goblin' }));

  it('never flags the first guess (nothing is known yet)', () => {
    expect(analyzeGuesses([A])[0]).toEqual([]);
  });

  it('flags a later guess that lacks a property an earlier guess established', () => {
    const conflicts = analyzeGuesses([A, B])[1];
    expect(conflicts).toEqual(
      expect.arrayContaining([expect.objectContaining({ kind: 'missing', row: 'type' })]),
    );
  });

  it('flags a later guess that carries a value an earlier guess ruled out', () => {
    const conflicts = analyzeGuesses([A, C])[1];
    expect(conflicts).toEqual(
      expect.arrayContaining([expect.objectContaining({ kind: 'excluded', row: 'type' })]),
    );
  });

  it('counts one mistake per offending guess, not per contradicting clue', () => {
    expect(countMistakes([A])).toBe(0);
    expect(countMistakes([A, B])).toBe(1);
    expect(countMistakes([A, B, C])).toBe(2);
  });

  it('keeps flagging a colour a folded count already ruled out', () => {
    // Reported game (target Yargle and Multani, B/G): Chromanticore (WUBRG)
    // shows "2 of 5 shared" and Anim Pakal (R,W) shares none. Those clues fold
    // into the set-list UB / UG / BG, which still rules red and white out, so a
    // later red guess must stay a mistake while a green one does not.
    const bg = card({ name: 'Yargle and Multani', oracle_id: 'yargle', colors: ['B', 'G'] });
    const guessOf = (c) => ({ card: c, results: compareCards(c, bg) });
    const settled = [
      guessOf(card({ name: 'Chromanticore', oracle_id: 'g1', colors: ['W', 'U', 'B', 'R', 'G'] })),
      guessOf(card({ name: 'Anim Pakal', oracle_id: 'g2', colors: ['R', 'W'] })),
    ];
    expect(gatherHints(settled).some((h) => h.kind === 'colorSets')).toBe(true);
    expect(countMistakes([...settled, guessOf(card({ oracle_id: 'g3', colors: ['R'] }))])).toBe(1);
    expect(countMistakes([...settled, guessOf(card({ oracle_id: 'g4', colors: ['G'] }))])).toBe(0);
  });

  it('never flags the winning guess (it satisfies every earlier clue)', () => {
    const win = entry(target);
    expect(analyzeGuesses([A, win], target)[1]).toEqual([]);
    expect(countMistakes([A, win], target)).toBe(0);
  });

  it('exempts a guess of the target even when a clue is subtly skewed', () => {
    // The win is a shared oracle_id, so a correct guess must never count as a
    // mistake even if a clue drifted from the card object it was distilled from.
    const skewed = entry(target);
    expect(analyzeGuesses([A, skewed], { oracle_id: 't' })[1]).toEqual([]);
  });
});

describe('analyzeGuesses with the pre-revealed clue (baseHints)', () => {
  const target = card({ name: 'Target', oracle_id: 't', type_line: 'Creature — Kithkin Soldier' });
  const entry = (c) => ({ card: c, results: compareCards(c, target) });
  // The day's clue: the target's type line includes the Kithkin subtype.
  const reveal = [{ kind: 'type', value: 'Kithkin', negated: false }];

  const kithkin = entry(card({ name: 'Kin', oracle_id: 'k', type_line: 'Creature — Kithkin' }));
  const elf = entry(card({ name: 'Elf', oracle_id: 'e', type_line: 'Creature — Elf' }));
  const instant = entry(card({ name: 'Inst', oracle_id: 'i', type_line: 'Instant' }));

  it('flags a FIRST guess that lacks the revealed word (guess 0 is no longer exempt)', () => {
    // Without the clue nothing is known yet, so guess 0 can never conflict.
    expect(analyzeGuesses([elf])[0]).toEqual([]);
    // With it, the same first guess contradicts a fact the player was told.
    expect(analyzeGuesses([elf], null, reveal)[0]).toEqual(
      expect.arrayContaining([expect.objectContaining({ kind: 'missing', row: 'type' })]),
    );
  });

  it('does not flag a first guess that carries the revealed word', () => {
    expect(analyzeGuesses([kithkin], null, reveal)[0]).toEqual([]);
  });

  it('flags a first guess that has no subtype at all, since it lacks the word', () => {
    // An Instant carries no subtypes, so it cannot contain the revealed
    // Kithkin — the same "missing" rule that applies to any known target value.
    expect(analyzeGuesses([instant], null, reveal)[0]).toEqual(
      expect.arrayContaining([expect.objectContaining({ kind: 'missing', row: 'type' })]),
    );
  });

  it('counts the contradicted clue as a mistake', () => {
    expect(countMistakes([elf], null, reveal)).toBe(1);
    expect(countMistakes([kithkin], null, reveal)).toBe(0);
  });

  it('still exempts the winning guess, which satisfies the revealed clue', () => {
    expect(analyzeGuesses([elf, entry(target)], target, reveal)[1]).toEqual([]);
    expect(countMistakes([elf, entry(target)], target, reveal)).toBe(1);
  });

  it('keeps the earlier-clue rules working alongside the reveal', () => {
    // `elf` breaks the clue; a later Goblin breaks the clue too (still one
    // mistake each), so the two mistakes compose.
    const goblin = entry(card({ name: 'Gob', oracle_id: 'g', type_line: 'Creature — Goblin' }));
    expect(countMistakes([elf, goblin], null, reveal)).toBe(2);
  });

  it('flags a first guess that lacks the revealed oracle word', () => {
    const oracleReveal = [{ kind: 'oracle', value: 'target', clue: true }];
    const withWord = entry(card({
      name: 'Bolt',
      oracle_id: 'b',
      type_line: 'Instant',
      oracle_text: 'Destroy target creature.',
    }));
    const withoutWord = entry(card({
      name: 'Fly',
      oracle_id: 'f',
      type_line: 'Creature — Insect',
      oracle_text: 'Flying',
    }));
    expect(analyzeGuesses([withWord], null, oracleReveal)[0]).toEqual([]);
    expect(analyzeGuesses([withoutWord], null, oracleReveal)[0]).toEqual(
      expect.arrayContaining([expect.objectContaining({ kind: 'missing', row: 'oracle' })]),
    );
    expect(countMistakes([withoutWord], null, oracleReveal)).toBe(1);
  });

  it('treats missing base hints as no prior clues', () => {
    expect(countMistakes([elf])).toBe(0);
    expect(analyzeGuesses([elf])[0]).toEqual([]);
  });
});

describe('conflictTokens — locate the exact token that broke a clue', () => {
  const target = card({
    name: 'Target',
    oracle_id: 't',
    mana_cost: '{2}{R}',
    cmc: 3,
    colors: ['R'],
    type_line: 'Creature — Elf',
    power: '2',
    toughness: '2',
    released_at: '2021-01-01',
    keywords: ['Vigilance'],
    oracle_text: 'Vigilance\nDraw a card.',
  });

  /** Marked segment indices for the row the hint maps to. */
  const marked = (guess, hint) => {
    const conflicts = findGuessConflicts(guess, [hint]);
    const tokens = conflictTokens(compareCards(guess, target), conflicts);
    return {
      row: rowForHint(hint),
      indices: [...(tokens[rowForHint(hint)]?.segments ?? [])].sort((a, b) => a - b),
      mv: [...(tokens[rowForHint(hint)]?.mv ?? [])],
      missing: tokens[rowForHint(hint)]?.missing ?? [],
    };
  };

  it('marks only the conflicting type word', () => {
    const guess = card({ type_line: 'Artifact Creature — Golem' });
    const { row, indices } = marked(guess, { kind: 'type', value: 'Artifact', negated: true });
    expect(row).toBe('type');
    const segs = compareCards(guess, target).find((r) => r.key === 'type').segments;
    expect(indices.map((i) => segs[i].text)).toEqual(['Artifact']);
  });

  it('marks the conflicting color letter', () => {
    const guess = card({ colors: ['U'] });
    const { indices } = marked(guess, { kind: 'color', value: 'U', negated: true });
    const segs = compareCards(guess, target).find((r) => r.key === 'colors').segments;
    expect(indices.map((i) => segs[i].text)).toEqual(['U']);
  });

  it('marks the conflicting keyword by canonical name', () => {
    const guess = card({ keywords: ['Flying'], oracle_text: 'Flying' });
    const { row, indices } = marked(guess, { kind: 'keyword', value: 'flying', negated: true });
    expect(row).toBe('keywords');
    const segs = compareCards(guess, target).find((r) => r.key === 'keywords').segments;
    expect(indices.map((i) => segs[i].text)).toEqual(['Flying']);
  });

  it('marks only the conflicting oracle clause', () => {
    const guess = card({ keywords: [], oracle_text: 'Draw a card.\nDiscard a card.' });
    const { row, indices } = marked(guess, { kind: 'oracle', value: 'Draw a card.', negated: true });
    expect(row).toBe('oracle');
    const segs = compareCards(guess, target).find((r) => r.key === 'oracle').segments;
    expect(indices.map((i) => segs[i].text)).toEqual(['Draw a card.']);
  });

  it('marks the conflicting mana cost and mana value', () => {
    const guess = card({ mana_cost: '{4}{R}', cmc: 5 });
    const cost = marked(guess, { kind: 'mana', value: '{4}{R}', negated: true });
    const costSegs = compareCards(guess, target).find((r) => r.key === 'mana').segments;
    expect(cost.indices.map((i) => costSegs[i].text)).toEqual(['{4}{R}']);

    const mv = marked(guess, { kind: 'manaValue', value: '5', negated: true });
    expect(mv.row).toBe('mana');
    expect(mv.mv).toEqual([0]);
  });

  it('marks the conflicting stat and release date', () => {
    const guess = card({ power: '3' });
    const power = marked(guess, { kind: 'power', value: '3', negated: true });
    expect(power.row).toBe('power');
    const powerSegs = compareCards(guess, target).find((r) => r.key === 'power').segments;
    expect(power.indices.map((i) => powerSegs[i].text)).toEqual(['3']);

    const old = card({ released_at: '2019-07-12' });
    const released = marked(old, { kind: 'released', value: '2020-01-01', dir: '>' });
    expect(released.row).toBe('released');
    expect(released.indices).toEqual([0]);
  });

  it('keeps power and toughness marks on their own rows', () => {
    // Same printed value on both axes: only the toughness row may be marked.
    const both = card({ power: '3', toughness: '3' });
    const conflicts = findGuessConflicts(both, [
      { kind: 'toughness', value: '3', negated: true },
    ]);
    const marks = conflictTokens(compareCards(both, target), conflicts);
    expect(marks.power).toBeUndefined();
    expect([...marks.toughness.segments]).toEqual([0]);
  });

  it('reports a missing clue value so the row can show it dashed', () => {
    const guess = card({ type_line: 'Instant' });
    const conflicts = findGuessConflicts(guess, [{ kind: 'type', value: 'Artifact' }]);
    expect(conflicts[0].kind).toBe('missing');
    const tokens = conflictTokens(compareCards(guess, target), conflicts);
    expect(tokens.type.segments.size).toBe(0);
    expect(tokens.type.missing).toEqual([{ kind: 'type', text: 'Artifact' }]);
  });

  it('reports a missing oracle clue word on the oracle row', () => {
    const guess = card({ oracle_text: 'Flying' });
    const conflicts = findGuessConflicts(guess, [
      { kind: 'oracle', value: 'target', clue: true },
    ]);
    expect(conflicts[0]).toMatchObject({ kind: 'missing', row: 'oracle' });
    const tokens = conflictTokens(compareCards(guess, target), conflicts);
    expect(tokens.oracle.missing).toEqual([{ kind: 'oracle', text: 'target' }]);
  });

  it('keeps the printed keyword casing for a missing keyword chip', () => {
    const guess = card({ keywords: [] });
    const conflicts = findGuessConflicts(guess, [
      { kind: 'keyword', value: 'first strike', display: 'First strike' },
    ]);
    const tokens = conflictTokens(compareCards(guess, target), conflicts);
    expect(tokens.keywords.missing).toEqual([{ kind: 'keyword', text: 'First strike' }]);
  });

  it('drops a missing value with no displayable text', () => {
    const guess = card({ type_line: 'Instant' });
    const conflicts = findGuessConflicts(guess, [{ kind: 'type', value: '' }]);
    expect(conflictTokens(compareCards(guess, target), conflicts)).toEqual({});
  });
});

describe('release-date bounds', () => {
  const target = card({ oracle_id: 'o-target', released_at: '1993-08-05' });
  const guessAt = (released) => {
    const guessed = card({ oracle_id: `o-${released}`, released_at: released });
    return { card: guessed, results: compareCards(guessed, target) };
  };
  const boundFrom = (released) => gatherHints([guessAt(released)]);

  it('learns a direction, not an exact date', () => {
    const [hint] = boundFrom('2021-06-18').filter((h) => h.kind === 'released');
    expect(hint).toMatchObject({ kind: 'released', value: '2021-06-18', dir: '<' });
  });

  it('excludes a guess released after the bound and invents no value', () => {
    const hints = boundFrom('2021-06-18');
    const guess = card({ released_at: '2022-01-01' });
    const conflicts = findGuessConflicts(guess, hints);
    expect(conflicts).toMatchObject([{ kind: 'excluded', row: 'released' }]);
    const tokens = conflictTokens(compareCards(guess, target), conflicts);
    expect([...tokens.released.segments]).toEqual([0]);
    expect(tokens.released.missing).toEqual([]);
  });

  it('accepts the allowed side of the bound, and the bound itself is still excluded', () => {
    const hints = boundFrom('2021-06-18');
    expect(findGuessConflicts(card({ released_at: '2020-01-01' }), hints)).toEqual([]);
    expect(findGuessConflicts(card({ released_at: '2021-06-18' }), hints)[0]?.kind).toBe('excluded');
  });

  it('counts only the guess that broke the bound', () => {
    const guesses = ['2021-06-18', '2022-01-01', '2020-01-01'].map(guessAt);
    expect(countMistakes(guesses, target)).toBe(1);
  });

  it('turns an exact known date into a missing value instead', () => {
    const hints = gatherHints([{ card: target, results: compareCards(target, target) }]);
    expect(hints.filter((h) => h.kind === 'released')).toEqual([
      expect.objectContaining({ kind: 'released', value: '1993-08-05' }),
    ]);
    const guess = card({ released_at: '2022-01-01' });
    const conflicts = findGuessConflicts(guess, hints);
    expect(conflicts).toMatchObject([{ kind: 'missing', row: 'released' }]);
    const tokens = conflictTokens(compareCards(guess, target), conflicts);
    expect(tokens.released.missing).toEqual([{ kind: 'released', text: '1993-08-05' }]);
  });
});
