import { describe, expect, it } from 'vitest';
import {
  buildUniverse,
  clueRow,
  dateRange,
  isUniverseCard,
  passesQualityGate,
  resolveDailyTarget,
  toSql,
} from '../scripts/generate-clues.mjs';

const card = (overrides = {}) => ({
  object: 'card',
  oracle_id: 'oracle-1',
  name: 'Goblin Guide',
  lang: 'en',
  reprint: false,
  layout: 'normal',
  legalities: { vintage: 'legal' },
  image_uris: { small: 'x' },
  released_at: '2011-09-30',
  type_line: 'Creature — Goblin',
  colors: ['R'],
  color_identity: ['R'],
  mana_cost: '{2}{R}',
  cmc: 3,
  power: '2',
  toughness: '2',
  rarity: 'rare',
  set: 'isd',
  keywords: ['Flying'],
  oracle_text: 'Flying\nWhen this enters, it deals 3 damage.',
  ...overrides,
});

describe('isUniverseCard', () => {
  it('accepts a vintage-legal first printing', () => {
    expect(isUniverseCard(card())).toBe(true);
    expect(isUniverseCard(card({ legalities: { vintage: 'restricted' } }))).toBe(true);
  });

  it('rejects non-English, reprints, A- names, illegal cards and non-playable layouts', () => {
    expect(isUniverseCard(card({ lang: 'ja' }))).toBe(false);
    expect(isUniverseCard(card({ reprint: true }))).toBe(false);
    expect(isUniverseCard(card({ name: 'A-Broken Card' }))).toBe(false);
    expect(isUniverseCard(card({ name: 'A-Broken Card' }), { filterAPrefix: false })).toBe(true);
    expect(isUniverseCard(card({ legalities: { vintage: 'banned' } }))).toBe(false);
    expect(isUniverseCard(card({ layout: 'token' }))).toBe(false);
    expect(isUniverseCard(card({ layout: 'art_series' }))).toBe(false);
  });
});

describe('passesQualityGate', () => {
  it('requires an image, an oracle id, a release date and legality', () => {
    expect(passesQualityGate(card())).toBe(true);
    expect(passesQualityGate(card({ image_uris: null }))).toBe(false);
    expect(passesQualityGate(card({ image_uris: null, card_faces: [{ image_uris: { small: 'x' } }] }))).toBe(true);
    expect(passesQualityGate(card({ oracle_id: '' }))).toBe(false);
    expect(passesQualityGate(card({ released_at: '2011' }))).toBe(false);
    expect(passesQualityGate(card({ legalities: { vintage: 'banned' } }))).toBe(false);
    expect(passesQualityGate(card({ reprint: true }))).toBe(false);
  });
});

describe('buildUniverse', () => {
  it('filters and deduplicates by oracle id', () => {
    const universe = buildUniverse([
      card(),
      card({ name: 'Reprint', reprint: true }),
      card({ name: 'Other Language', lang: 'fr' }),
      card({ oracle_id: 'oracle-2', name: 'Sol Ring', type_line: 'Artifact' }),
      card({ name: 'Goblin Guide Again' }),
    ]);
    expect(universe.map((c) => c.name)).toEqual(['Goblin Guide', 'Sol Ring']);
  });
});

describe('resolveDailyTarget', () => {
  const names = ['Goblin Guide', 'Sol Ring'];
  const byName = new Map([
    ['goblin guide', card()],
    ['sol ring', card({ oracle_id: 'oracle-2', name: 'Sol Ring', type_line: 'Artifact' })],
  ]);

  it('picks deterministically and only returns a quality-gated card', () => {
    const a = resolveDailyTarget('2026-12-01', names, byName);
    const b = resolveDailyTarget('2026-12-01', names, byName);
    expect(a?.name).toBe(b?.name);
    expect(['Goblin Guide', 'Sol Ring']).toContain(a?.name);
  });

  it('rerolls past a name that is missing or fails the quality gate', () => {
    const broken = new Map([
      ['goblin guide', card({ image_uris: null })],
      ['sol ring', card({ oracle_id: 'oracle-2', name: 'Sol Ring', type_line: 'Artifact' })],
    ]);
    for (let day = 1; day <= 10; day += 1) {
      const key = `2026-12-${String(day).padStart(2, '0')}`;
      expect(resolveDailyTarget(key, names, broken)?.name).toBe('Sol Ring');
    }
  });

  it('returns null when no name resolves', () => {
    expect(resolveDailyTarget('2026-12-01', names, new Map())).toBeNull();
  });
});

describe('dateRange', () => {
  it('returns consecutive UTC dates', () => {
    expect(dateRange('2026-12-30', 3)).toEqual(['2026-12-30', '2026-12-31', '2027-01-01']);
  });
});

describe('clueRow', () => {
  const universe = [
    card(),
    card({ oracle_id: 'oracle-2', name: 'Sol Ring', type_line: 'Artifact', colors: [], color_identity: [], mana_cost: '{1}', cmc: 1, rarity: 'uncommon', set: 'lea', keywords: [], oracle_text: '{T}: Add {C}{C}.', released_at: '1993-08-05' }),
  ];

  it('records the selected clue and its metrics', () => {
    const row = clueRow('2026-12-01', universe[0], universe, { simulations: 20 });
    expect(row).toMatchObject({
      date: '2026-12-01',
      target: 'Goblin Guide',
      oracle_id: 'oracle-1',
      second_type: null,
      second_value: null,
      policy_version: 'clue-v4',
    });
    expect(typeof row.clue_type).toBe('string');
    expect(typeof row.clue_value).toBe('string');
    expect(row.pool_size).toBeGreaterThan(0);
    expect(row.random_win_rate).toBeGreaterThanOrEqual(0);
    expect(row.random_win_rate).toBeLessThanOrEqual(1);
    expect(row.audit.length).toBeGreaterThan(0);
    expect(row.candidates.length).toBeGreaterThanOrEqual(row.audit.length);
  });

  it('never selects a color or color identity clue', () => {
    const row = clueRow('2026-12-01', universe[0], universe, { simulations: 20 });
    expect(row.clue_type).not.toBe('color');
    expect(row.clue_type).not.toBe('colorIdentity');
  });
});

describe('toSql', () => {
  it('emits an upsert with escaped values', () => {
    const sql = toSql([
      {
        date: '2026-12-01',
        oracle_id: 'o-1',
        clue_type: 'oracle',
        clue_value: "Urza's",
        second_type: null,
        second_value: null,
        random_win_rate: 0.99,
        mode_guess: 2,
        mean_guess: 2.5,
        median_guess: 2,
        pool_size: 10,
        policy_version: 'clue-v4',
        bulk_version: '2026-11-29',
        generated_at: '2026-11-29T00:00:00.000Z',
      },
    ]);
    expect(sql).toContain("INSERT INTO daily_clues (date, oracle_id, clue_type, clue_value");
    expect(sql).toContain("'Urza''s'");
    expect(sql).toContain('NULL');
    expect(sql).toContain('ON CONFLICT(date) DO UPDATE SET');
  });
});
