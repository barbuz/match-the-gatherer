import { describe, expect, it } from 'vitest';
import {
  buildClueCandidates,
  cardFeatures,
  clueHints,
  indexUniverse,
  matchesHint,
  matchesHints,
  mulberry32,
  pickClue,
  poolFor,
  selectClue,
  simulateRandom,
} from '../src/lib/game/clueSelection.js';

const GOBLIN = {
  oracle_id: 'goblin-1',
  name: 'Goblin Guide',
  type_line: 'Legendary Creature — Goblin Artificer',
  colors: ['R'],
  color_identity: ['R'],
  mana_cost: '{2}{R}',
  cmc: 3,
  power: '2',
  toughness: '2',
  rarity: 'rare',
  released_at: '2011-09-30',
  set: 'isd',
  layout: 'normal',
  keywords: ['Flying'],
  oracle_text: 'Flying\nWhen Goblin Guide enters, it deals 3 damage to any target.',
};

const SOL_RING = {
  oracle_id: 'sol-1',
  name: 'Sol Ring',
  type_line: 'Artifact',
  colors: [],
  color_identity: [],
  mana_cost: '{1}',
  cmc: 1,
  rarity: 'uncommon',
  released_at: '1993-08-05',
  set: 'lea',
  layout: 'normal',
  keywords: [],
  oracle_text: '{T}: Add {C}{C}.',
};

const ELVES = {
  oracle_id: 'elves-1',
  name: 'Llanowar Elves',
  type_line: 'Creature — Elf Druid',
  colors: ['G'],
  color_identity: ['G'],
  mana_cost: '{G}',
  cmc: 1,
  power: '1',
  toughness: '1',
  rarity: 'common',
  released_at: '1993-08-05',
  set: 'lea',
  layout: 'normal',
  keywords: [],
  oracle_text: '{T}: Add {G}.',
};

describe('buildClueCandidates', () => {
  it('offers type-line words, keywords, text words and numbers', () => {
    const candidates = buildClueCandidates(GOBLIN);
    const has = (property, value) => candidates.some((c) => c.property === property && c.value === value);
    expect(has('supertype', 'Legendary')).toBe(true);
    expect(has('type', 'Creature')).toBe(true);
    expect(has('subtype', 'Goblin')).toBe(true);
    expect(has('subtype', 'Artificer')).toBe(true);
    expect(has('keyword', 'Flying')).toBe(true);
    expect(has('oracle', 'damage')).toBe(true);
    // Any number of digits is a number clue.
    expect(has('oracle', '3')).toBe(true);
    expect(buildClueCandidates({ ...GOBLIN, oracle_text: 'Deals 13 damage.' }).some(
      (c) => c.property === 'oracle' && c.value === '13'
    )).toBe(true);
  });

  it('offers p/t words without also emitting their digits as numbers', () => {
    const candidates = buildClueCandidates({
      ...GOBLIN,
      oracle_text: 'Target creature gets +2/+2. Put a -1/-1 counter on it. {1}{G}: Draw a card.',
    });
    const oracle = candidates.filter((c) => c.property === 'oracle').map((c) => c.value);
    expect(oracle).toContain('+2/+2');
    expect(oracle).toContain('-1/-1');
    expect(oracle).toContain('{1}{G}');
    expect(oracle).not.toContain('2');
    expect(oracle).not.toContain('1');
  });

  it('offers standalone numbers but not digits inside brace symbols', () => {
    const candidates = buildClueCandidates({
      ...GOBLIN,
      oracle_text: 'Deals 3 damage. {1}{G}: Draw 2 cards.',
    });
    const oracle = candidates.filter((c) => c.property === 'oracle').map((c) => c.value);
    expect(oracle).toContain('3');
    expect(oracle).toContain('2');
    expect(oracle).toContain('{1}{G}');
    expect(oracle).not.toContain('1');
  });

  it('offers a run of adjacent brace symbols as one oracle token', () => {
    const candidates = buildClueCandidates({
      ...GOBLIN,
      oracle_text: '{2}{U}{W}: Draw a card. {T}: Add {G}.',
    });
    const oracle = candidates.filter((c) => c.property === 'oracle').map((c) => c.value);
    expect(oracle).toContain('{2}{U}{W}');
    expect(oracle).toContain('{T}');
    expect(oracle).toContain('{G}');
    expect(oracle).not.toContain('{2}');
    expect(oracle).not.toContain('{U}');
    expect(oracle).not.toContain('{W}');
  });

  it('ignores brace symbols inside reminder text', () => {
    const candidates = buildClueCandidates({
      ...GOBLIN,
      oracle_text: 'Flying (This creature has {T}.)',
    });
    expect(candidates.some((c) => c.property === 'oracle' && c.value === '{T}')).toBe(false);
  });

  it('never offers color or color identity', () => {
    const candidates = buildClueCandidates(GOBLIN);
    expect(candidates.every((c) => c.property !== 'color' && c.property !== 'colorIdentity')).toBe(true);
    expect(candidates.some((c) => c.property === 'manaSymbol')).toBe(false);
  });

  it('never offers the mechanical clue families', () => {
    const candidates = buildClueCandidates(GOBLIN);
    for (const property of ['manaSymbol', 'manaValue', 'rarity', 'released', 'layout', 'set']) {
      expect(candidates.some((c) => c.property === property)).toBe(false);
    }
    const dfc = { ...GOBLIN, layout: 'transform' };
    expect(buildClueCandidates(dfc).some((c) => c.property === 'layout')).toBe(false);
  });

  it('never emits a multi-word oracle phrase', () => {
    const candidates = buildClueCandidates({
      ...GOBLIN,
      oracle_text: 'Say "hello there friend". Deals 13 damage.',
    });
    const oracle = candidates.filter((c) => c.property === 'oracle');
    expect(oracle.every((c) => !/\s/.test(c.value))).toBe(true);
    expect(oracle.some((c) => c.value.includes('"'))).toBe(false);
  });

  it('bans the broad oracle words but keeps the type-line word', () => {
    const card = {
      ...GOBLIN,
      oracle_text:
        'Creature creatures create beginning step black white blue green red ' +
        'card cards library owner dealt turn reveal long spell unless opponent ' +
        'player lose gains maximum hand control cost costs mana value spend ' +
        'order rest play cast controls becomes doesn pays instead didn puts ' +
        'turns otherwise though number activate except',
    };
    const candidates = buildClueCandidates(card);
    const banned = [
      'activate', 'becomes', 'beginning', 'black', 'blue', 'card', 'cards',
      'cast', 'control', 'controls', 'cost', 'costs', 'create', 'creature',
      'creatures', 'dealt', 'didn', 'doesn', 'except', 'gains', 'green',
      'hand', 'instead', 'library', 'long', 'lose', 'mana', 'maximum',
      'number', 'opponent', 'order', 'otherwise', 'owner', 'pays', 'play',
      'player', 'puts', 'red', 'rest', 'reveal', 'spell', 'spend', 'step',
      'though', 'turn', 'turns', 'unless', 'value', 'white',
    ];
    for (const word of banned) {
      expect(candidates.some((c) => c.property === 'oracle' && c.value === word)).toBe(false);
    }
    expect(candidates.some((c) => c.property === 'type' && c.value === 'Creature')).toBe(true);
  });

  it('drops stop words and the card name words from text candidates', () => {
    const card = {
      ...GOBLIN,
      name: 'Goblin Guide',
      oracle_text: 'Goblin Guide attacks with the team and deals damage.',
    };
    const words = buildClueCandidates(card)
      .filter((c) => c.property === 'oracle')
      .map((c) => c.value);
    expect(words).toContain('attacks');
    expect(words).toContain('damage');
    expect(words).not.toContain('goblin');
    expect(words).not.toContain('guide');
    expect(words).not.toContain('with');
    expect(words).not.toContain('and');
  });
});

describe('clueHints', () => {
  it('maps type-line words to type hints and lowercases keyword hints', () => {
    expect(clueHints({ property: 'subtype', value: 'Kithkin' })).toEqual([
      { kind: 'type', value: 'Kithkin', negated: false },
    ]);
    expect(clueHints({ property: 'keyword', value: 'Flying' })).toEqual([
      { kind: 'keyword', value: 'flying', negated: false },
    ]);
    expect(clueHints({ property: 'manaSymbol', value: '{1}' })).toEqual([
      { kind: 'manaSymbol', value: '{1}', negated: false },
    ]);
  });
});

describe('cardFeatures / matchesHint', () => {
  const features = cardFeatures(GOBLIN);

  it('matches type, keyword, oracle, mana, symbol, mana value and rarity hints', () => {
    expect(matchesHint(features, { kind: 'type', value: 'goblin' })).toBe(true);
    expect(matchesHint(features, { kind: 'keyword', value: 'flying' })).toBe(true);
    expect(matchesHint(features, { kind: 'oracle', value: 'damage' })).toBe(true);
    expect(matchesHint(features, { kind: 'mana', value: '{2}{R}' })).toBe(true);
    expect(matchesHint(features, { kind: 'manaSymbol', value: '{R}' })).toBe(true);
    expect(matchesHint(features, { kind: 'manaValue', value: '3' })).toBe(true);
    expect(matchesHint(features, { kind: 'rarity', value: 'rare' })).toBe(true);
    expect(matchesHint(cardFeatures(SOL_RING), { kind: 'oracle', value: '{T}' })).toBe(true);
    expect(matchesHint(cardFeatures(SOL_RING), { kind: 'oracle', value: '{C}{C}' })).toBe(true);
    expect(matchesHint(cardFeatures(SOL_RING), { kind: 'oracle', value: '{T}{T}' })).toBe(false);
  });

  it('matches stats, layout, set and release-date bounds', () => {
    expect(matchesHint(features, { kind: 'power', value: '2' })).toBe(true);
    expect(matchesHint(features, { kind: 'toughness', value: '2' })).toBe(true);
    expect(matchesHint(features, { kind: 'layout', value: 'normal' })).toBe(true);
    expect(matchesHint(features, { kind: 'set', value: 'ISD' })).toBe(true);
    expect(matchesHint(features, { kind: 'released', value: '2011' })).toBe(true);
    expect(matchesHint(features, { kind: 'released', value: '2010-01-01', dir: '>' })).toBe(true);
    expect(matchesHint(features, { kind: 'released', value: '2012-01-01', dir: '>' })).toBe(false);
  });

  it('honours negation', () => {
    expect(matchesHint(features, { kind: 'type', value: 'Elf', negated: true })).toBe(true);
    expect(matchesHint(features, { kind: 'type', value: 'Goblin', negated: true })).toBe(false);
    expect(matchesHint(features, { kind: 'oracle', value: 'graveyard', negated: true })).toBe(true);
    expect(matchesHint(features, { kind: 'oracle', value: 'damage', negated: true })).toBe(false);
  });

  it('matches the per-face color tokens the hints use', () => {
    expect(matchesHint(features, { kind: 'color', value: 'r' })).toBe(true);
    expect(matchesHint(features, { kind: 'color', value: 'u' })).toBe(false);
    expect(matchesHint(cardFeatures(SOL_RING), { kind: 'color', value: 'colorless' })).toBe(true);
  });

  it('requires every hint for matchesHints', () => {
    expect(matchesHints(features, [{ kind: 'type', value: 'Goblin' }, { kind: 'keyword', value: 'flying' }])).toBe(true);
    expect(matchesHints(features, [{ kind: 'type', value: 'Goblin' }, { kind: 'keyword', value: 'trample' }])).toBe(false);
  });
});

describe('indexUniverse / poolFor', () => {
  const index = indexUniverse([GOBLIN, SOL_RING, ELVES]);

  it('builds pools for each candidate family', () => {
    expect(poolFor({ property: 'type', value: 'Creature' }, index)).toHaveLength(2);
    expect(poolFor({ property: 'subtype', value: 'Elf' }, index).map((f) => f.card.name)).toEqual([
      'Llanowar Elves',
    ]);
    expect(poolFor({ property: 'keyword', value: 'Flying' }, index).map((f) => f.card.name)).toEqual([
      'Goblin Guide',
    ]);
    expect(poolFor({ property: 'oracle', value: 'add' }, index)).toHaveLength(2);
    expect(poolFor({ property: 'oracle', value: '{T}' }, index).map((f) => f.card.name)).toEqual([
      'Sol Ring',
      'Llanowar Elves',
    ]);
    expect(poolFor({ property: 'oracle', value: '{C}{C}' }, index).map((f) => f.card.name)).toEqual([
      'Sol Ring',
    ]);
    expect(poolFor({ property: 'manaSymbol', value: '{G}' }, index).map((f) => f.card.name)).toEqual([
      'Llanowar Elves',
    ]);
    expect(poolFor({ property: 'released', value: '1993' }, index)).toHaveLength(2);
    expect(poolFor({ property: 'set', value: 'LEA' }, index)).toHaveLength(2);
  });
});

describe('simulateRandom', () => {
  it('always wins on the first guess when the clue leaves only the target', () => {
    const result = simulateRandom({
      target: GOBLIN,
      pool: [GOBLIN],
      simulations: 50,
      rng: mulberry32(1),
    });
    expect(result.pWin6).toBe(1);
    expect(result.mode).toBe(1);
    expect(result.mean).toBe(1);
    expect(result.median).toBe(1);
  });

  it('narrows a distinguishable two-card pool to a certain win', () => {
    const result = simulateRandom({
      target: GOBLIN,
      pool: [GOBLIN, SOL_RING],
      simulations: 200,
      rng: mulberry32(2),
    });
    expect(result.pWin6).toBe(1);
  });

  it('never narrows a pool of identical cards, so the win rate follows random draws', () => {
    const clone = {
      ...GOBLIN,
      oracle_id: 'goblin-2',
      name: 'Goblin Guide Clone',
    };
    const result = simulateRandom({
      target: GOBLIN,
      pool: [GOBLIN, clone],
      simulations: 4000,
      rng: mulberry32(3),
    });
    // Two indistinguishable cards: 1 - (1/2)^6 = 0.984375.
    expect(result.pWin6).toBeGreaterThan(0.96);
    expect(result.pWin6).toBeLessThan(0.995);
  });

  it('is reproducible with a seeded RNG', () => {
    const args = { target: GOBLIN, pool: [GOBLIN, SOL_RING, ELVES], simulations: 100 };
    const a = simulateRandom({ ...args, rng: mulberry32(99) });
    const b = simulateRandom({ ...args, rng: mulberry32(99) });
    expect(a).toEqual(b);
  });
});

describe('mulberry32', () => {
  it('is deterministic for a seed and differs across seeds', () => {
    const a = mulberry32(7);
    const b = mulberry32(7);
    const c = mulberry32(8);
    const seqA = [a(), a(), a()];
    const seqB = [b(), b(), b()];
    expect(seqA).toEqual(seqB);
    expect(seqA).not.toEqual([c(), c(), c()]);
    for (const n of seqA) {
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThan(1);
    }
  });
});

describe('pickClue', () => {
  const row = (value, pWin6, poolSize, mode = 1) => ({ value, pWin6, poolSize, mode });

  it('picks among the candidates over the threshold, weighted by pool size', () => {
    const rows = [row('big', 0.5, 100), row('middle', 0.99, 50), row('small', 0.99, 10)];
    const { selected, audit } = pickClue(rows, { threshold: 0.98, rng: () => 0 });
    expect(selected.value).toBe('middle');
    expect(audit.map((r) => r.value)).toEqual(['big', 'middle', 'small']);
    // A draw near the top of the eligible mass lands in the small pool.
    expect(pickClue(rows, { threshold: 0.98, rng: () => 0.99 }).selected.value).toBe('small');
  });

  it('treats the threshold as strict', () => {
    const { selected } = pickClue([row('exact', 0.98, 100), row('over', 0.981, 10)], {
      threshold: 0.98,
      rng: () => 0,
    });
    expect(selected.value).toBe('over');
  });

  it('falls back to the highest win rate, then mode, then pool size', () => {
    expect(pickClue([row('a', 0.5, 10), row('b', 0.7, 5)], { threshold: 0.98 }).selected.value).toBe('b');
    expect(pickClue([row('a', 0.7, 10, 2), row('b', 0.7, 5, 3)], { threshold: 0.98 }).selected.value).toBe('b');
    expect(pickClue([row('a', 0.7, 10, 2), row('b', 0.7, 5, 2)], { threshold: 0.98 }).selected.value).toBe('a');
  });

  it('stops simulating once the next pool is below 1% of the eligible pool mass', () => {
    const { audit } = pickClue([row('big', 0.99, 1000), row('tiny', 0.99, 5)], {
      threshold: 0.9,
      rng: () => 0,
    });
    expect(audit.map((r) => r.value)).toEqual(['big']);
  });

  it('does not cut before an eligible pool exists', () => {
    const { audit, selected } = pickClue([row('small', 0.5, 5), row('tiny', 0.99, 1)], {
      threshold: 0.9,
      rng: () => 0,
    });
    expect(audit.map((r) => r.value)).toEqual(['small', 'tiny']);
    expect(selected.value).toBe('tiny');
  });

  it('returns null for an empty candidate list', () => {
    expect(pickClue([])).toEqual({ selected: null, audit: [] });
  });
});

describe('selectClue', () => {
  const universe = [GOBLIN, SOL_RING, ELVES];

  it('simulates candidates from the largest pool to the smallest', () => {
    const sizes = [];
    selectClue(GOBLIN, universe, {
      threshold: 1.1,
      simulate: ({ pool }) => {
        sizes.push(pool.length);
        return { pWin6: 0.5, mode: 1, mean: 1, median: 1 };
      },
    });
    expect(sizes.length).toBeGreaterThan(1);
    expect([...sizes].sort((a, b) => b - a)).toEqual(sizes);
  });

  it('simulates candidates over the threshold and picks one', () => {
    let calls = 0;
    const result = selectClue(GOBLIN, universe, {
      threshold: 0.9,
      rng: () => 0,
      simulate: () => {
        calls += 1;
        return { pWin6: 0.99, mode: 1, mean: 1, median: 1 };
      },
    });
    expect(calls).toBeGreaterThanOrEqual(1);
    expect(result.selected.pWin6).toBeGreaterThan(0.9);
    expect(result.audit.length).toBeGreaterThanOrEqual(1);
    expect(result.candidates.length).toBeGreaterThanOrEqual(result.audit.length);
  });

  it('keeps only the N smallest oracle-text-word pools', () => {
    const card = {
      ...GOBLIN,
      name: 'Wordy Card',
      oracle_text: 'alpha beta gamma delta epsilon zeta eta theta',
      keywords: [],
    };
    const big = Array.from({ length: 20 }, (_, i) => ({
      ...SOL_RING,
      oracle_id: `filler-${i}`,
      name: `Filler ${i}`,
      oracle_text: `alpha beta gamma delta epsilon zeta eta theta ${'filler '.repeat(i)}`,
    }));
    const { audit } = selectClue(card, [card, ...big], {
      threshold: 1.1,
      textWordLimit: 2,
      simulate: () => ({ pWin6: 0.5, mode: 1, mean: 1, median: 1 }),
    });
    const oracleWords = audit.filter(
      (r) => r.property === 'oracle' && !/^\d+$/.test(r.value) && !/\s/.test(r.value)
    );
    expect(oracleWords.length).toBeLessThanOrEqual(2);
  });

  it('excludes color and color identity from the audit', () => {
    const { audit } = selectClue(GOBLIN, universe, {
      threshold: 1.1,
      simulate: () => ({ pWin6: 0.5, mode: 1, mean: 1, median: 1 }),
    });
    expect(audit.every((r) => r.property !== 'color' && r.property !== 'colorIdentity')).toBe(true);
  });
});
