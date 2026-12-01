import { describe, it, expect } from 'vitest';
import { articleFor, revealHints, revealParts, revealText } from '../src/lib/game/reveal.js';

describe('revealHints', () => {
  it('turns every type-line property into a positive `type` hint', () => {
    expect(revealHints({ property: 'subtype', value: 'Kithkin' })).toEqual([
      { kind: 'type', value: 'Kithkin', negated: false },
    ]);
    expect(revealHints({ property: 'type', value: 'Creature' })[0]).toMatchObject({ kind: 'type' });
    expect(revealHints({ property: 'supertype', value: 'Legendary' })[0]).toMatchObject({
      kind: 'type',
    });
  });

  it('maps expanded clue families to the same hint kinds the rows emit', () => {
    expect(revealHints({ property: 'keyword', value: 'Flying' })).toEqual([
      { kind: 'keyword', value: 'flying', negated: false },
    ]);
    expect(revealHints({ property: 'oracle', value: 'graveyard' })).toEqual([
      { kind: 'oracle', value: 'graveyard', negated: false, clue: true },
    ]);
    expect(revealHints({ property: 'manaSymbol', value: '{1}' })).toEqual([
      { kind: 'manaSymbol', value: '{1}', negated: false },
    ]);
    expect(revealHints({ property: 'manaValue', value: '4' })).toEqual([
      { kind: 'manaValue', value: '4', negated: false },
    ]);
    expect(revealHints({ property: 'rarity', value: 'Mythic' })).toEqual([
      { kind: 'rarity', value: 'mythic', negated: false },
    ]);
    expect(revealHints({ property: 'released', value: '2011' })).toEqual([
      { kind: 'released', value: '2011', negated: false },
    ]);
    expect(revealHints({ property: 'layout', value: 'Transform' })).toEqual([
      { kind: 'layout', value: 'transform', negated: false },
    ]);
    expect(revealHints({ property: 'set', value: 'ISD' })).toEqual([
      { kind: 'set', value: 'isd', negated: false },
    ]);
  });

  it('yields no hints when there is nothing to reveal', () => {
    expect(revealHints(null)).toEqual([]);
    expect(revealHints(undefined)).toEqual([]);
    expect(revealHints({ property: 'subtype', value: '' })).toEqual([]);
    expect(revealHints({ property: 'unknown', value: 'X' })).toEqual([]);
  });
});

describe('articleFor', () => {
  it('picks "an" before a written vowel', () => {
    // Every one of these is a real type-line token, and "an" is the common
    // case — ~24% of token occurrences need it.
    for (const w of ['Artifact', 'Instant', 'Enchantment', 'Elf', 'Elemental', 'Ogre', 'Imp', 'Aura']) {
      expect(articleFor(w), w).toBe('an');
    }
  });

  it('picks "a" before a consonant', () => {
    for (const w of ['Kithkin', 'Creature', 'Legendary', 'Goblin', 'Sorcery', 'Land']) {
      expect(articleFor(w), w).toBe('a');
    }
  });

  it('treats a "you-" u as a consonant sound and other u words as vowels', () => {
    // The split matters: these are all real tokens, and both spellings exist.
    expect(articleFor('Unicorn')).toBe('a');
    expect(articleFor('Universewalker')).toBe('a');
    expect(articleFor('Urza')).toBe('an');
    expect(articleFor("Urza's")).toBe('an');
    expect(articleFor('Ugin')).toBe('an');
    expect(articleFor('Utrom')).toBe('an');
  });

  it('gives "a" before h, since no token has a silent h', () => {
    for (const w of ['Human', 'Horror', 'Hero', 'Hydra', 'Halfling']) {
      expect(articleFor(w), w).toBe('a');
    }
  });

  it('is case-insensitive and tolerates blank input', () => {
    expect(articleFor('artifact')).toBe('an');
    expect(articleFor('  ELF ')).toBe('an');
    expect(articleFor('')).toBe('a');
    expect(articleFor(null)).toBe('a');
    expect(articleFor(undefined)).toBe('a');
  });
});

describe('revealText', () => {
  it('reads as a sentence with the right article', () => {
    expect(revealText({ property: 'subtype', value: 'Kithkin' })).toBe(
      'Today we are guessing a Kithkin',
    );
    expect(revealText({ property: 'supertype', value: 'Legendary' })).toBe(
      'Today we are guessing a Legendary',
    );
    expect(revealText({ property: 'type', value: 'Artifact' })).toBe(
      'Today we are guessing an Artifact',
    );
    expect(revealText({ property: 'subtype', value: 'Elf' })).toBe(
      'Today we are guessing an Elf',
    );
  });

  it('still reads as a sentence for a split multi-word subtype', () => {
    expect(revealText({ property: 'subtype', value: 'Time' })).toBe('Today we are guessing a Time');
  });

  it('is null without a value', () => {
    expect(revealText(null)).toBeNull();
    expect(revealText({ property: 'subtype', value: ' ' })).toBeNull();
  });
});

describe('revealParts', () => {
  it('splits the sentence so the word can be styled on its own', () => {
    expect(revealParts({ property: 'subtype', value: 'Kithkin' })).toEqual({
      lead: 'Today we are guessing',
      article: 'a',
      value: 'Kithkin',
      suffix: '',
    });
    expect(revealParts({ property: 'type', value: 'Artifact' })).toEqual({
      lead: 'Today we are guessing',
      article: 'an',
      value: 'Artifact',
      suffix: '',
    });
  });

  it('builds a sentence for each expanded clue family', () => {
    expect(revealText({ property: 'keyword', value: 'Flying' })).toBe(
      'Today we are guessing a card with Flying',
    );
    expect(revealText({ property: 'oracle', value: 'graveyard' })).toBe(
      'Today we are guessing a card whose text includes graveyard',
    );
    expect(revealText({ property: 'manaSymbol', value: '{1}' })).toBe(
      'Today we are guessing a card with {1} in its mana cost',
    );
    expect(revealText({ property: 'manaValue', value: '4' })).toBe(
      'Today we are guessing a card with mana value 4',
    );
    expect(revealText({ property: 'rarity', value: 'mythic' })).toBe(
      'Today we are guessing a card of rarity mythic',
    );
    expect(revealText({ property: 'released', value: '2011' })).toBe(
      'Today we are guessing a card from 2011',
    );
    expect(revealText({ property: 'layout', value: 'transform' })).toBe(
      'Today we are guessing a card with the transform layout',
    );
    expect(revealText({ property: 'set', value: 'isd' })).toBe(
      'Today we are guessing a card from the isd set',
    );
  });

  it('trims the value and is null without one', () => {
    expect(revealParts({ property: 'type', value: ' Instant ' })?.value).toBe('Instant');
    expect(revealParts(null)).toBeNull();
    expect(revealParts({ property: 'type', value: '   ' })).toBeNull();
    expect(revealParts({ property: 'unknown', value: 'X' })).toBeNull();
  });

  it('recomposes to exactly revealText', () => {
    for (const value of ['Kithkin', 'Artifact', 'Elf', 'Legendary', 'Time', 'Unicorn']) {
      const reveal = { property: 'type', value };
      const p = revealParts(reveal);
      expect(`${p.lead} ${p.article} ${p.value}${p.suffix}`).toBe(revealText(reveal));
    }
  });
});
