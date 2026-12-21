import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import {
  buildChallengeResult,
  buildChallengeUrl,
  challengeCta,
  challengeGhost,
  challengeInvite,
  challengeInviteLine,
  challengeQuery,
  compareChallenge,
  parseChallenge,
} from '../src/lib/game/challenge.js';

const DAY = '2026-12-18';

const winResult = {
  dayKey: DAY,
  outcome: 'w',
  guesses: 3,
  levels: [2, 3, 6],
  counts: [100, 20, 1],
  hints: [0],
  mistakes: [1],
  bestLevel: 6,
};

const lossResult = {
  dayKey: DAY,
  outcome: 'l',
  guesses: 6,
  levels: [1, 2, 3, 4, 5, 5],
  counts: [100, 80, 60, 40, 20, 10],
  hints: [],
  mistakes: [2, 5],
  bestLevel: 5,
};

const query = (result) => challengeQuery(result);
const legacyQuery = (result) =>
  [
    'v=1',
    `d=${result.dayKey}`,
    `o=${result.outcome}`,
    `g=${result.guesses}`,
    `l=${result.levels.map((value) => (value == null ? '-' : value)).join(',')}`,
    `c=${result.counts.map((value) => (value == null ? '-' : value)).join(',')}`,
    `hi=${result.hints.join(',')}`,
    `mi=${result.mistakes.join(',')}`,
  ].join('&');
const removeParam = (raw, key) =>
  raw
    .split('&')
    .filter((part) => !part.startsWith(`${key}=`))
    .join('&');
const setParam = (raw, key, value) =>
  raw
    .split('&')
    .map((part) => (part.startsWith(`${key}=`) ? `${key}=${value}` : part))
    .join('&');

describe('parseChallenge', () => {
  it('returns none for an empty or unrelated query', () => {
    expect(parseChallenge('')).toEqual({ status: 'none' });
    expect(parseChallenge('foo=bar&x=1')).toEqual({ status: 'none' });
  });

  it('round-trips a win', () => {
    const { dayKey, ...expected } = winResult;
    const parsed = parseChallenge(query(winResult));
    expect(parsed.status).toBe('ok');
    expect(parsed.challenge).toMatchObject({ day: dayKey, ...expected });
  });

  it('round-trips a loss', () => {
    const { dayKey, ...expected } = lossResult;
    const parsed = parseChallenge(query(lossResult));
    expect(parsed.status).toBe('ok');
    expect(parsed.challenge).toMatchObject({ day: dayKey, ...expected });
  });

  it('accepts empty hint and mistake lists', () => {
    const parsed = parseChallenge(
      query({ ...winResult, hints: [], mistakes: [] })
    );
    expect(parsed.status).toBe('ok');
    expect(parsed.challenge.hints).toEqual([]);
    expect(parsed.challenge.mistakes).toEqual([]);
  });

  it('round-trips unknown counts in a packed link', () => {
    const parsed = parseChallenge(query({ ...winResult, counts: [100, null, 1] }));
    expect(parsed.status).toBe('ok');
    expect(parsed.challenge.counts).toEqual([100, null, 1]);
  });

  it('round-trips counts that need the full width', () => {
    const counts = [65534, 65533, 65532, 65531, 65530, 65529];
    const parsed = parseChallenge(query({ ...lossResult, counts }));
    expect(parsed.status).toBe('ok');
    expect(parsed.challenge.counts).toEqual(counts);
  });

  it('uses an opaque token instead of readable fields', () => {
    const raw = query(winResult);
    expect(raw).toMatch(/^c=[A-Za-z0-9_-]+$/);
    expect(raw).not.toContain('&');
    expect(raw).not.toContain('2026-12-18');
    expect(raw).not.toContain('________');
  });

  it('uses per-count varints when the first count is much larger', () => {
    const highThenLow = {
      ...lossResult,
      counts: [35000, 100, 50, 20, 10, 1],
    };
    const allHigh = {
      ...lossResult,
      counts: [35000, 34000, 33000, 32000, 31000, 30000],
    };
    expect(query(highThenLow).length).toBeLessThan(query(allHigh).length);
    expect(parseChallenge(query(highThenLow)).challenge.counts).toEqual(highThenLow.counts);
  });

  it('round-trips hints and mistakes on a short game', () => {
    const shortGame = {
      ...winResult,
      guesses: 2,
      levels: [4, 6],
      counts: [500, 1],
      hints: [0],
      mistakes: [1],
    };
    const parsed = parseChallenge(query(shortGame));
    expect(parsed.status).toBe('ok');
    expect(parsed.challenge.hints).toEqual([0]);
    expect(parsed.challenge.mistakes).toEqual([1]);
  });

  it('makes early wins shorter than full-length games', () => {
    const earlyWin = {
      ...winResult,
      guesses: 1,
      levels: [6],
      counts: [1],
      hints: [],
      mistakes: [],
    };
    expect(query(earlyWin).length).toBeLessThan(query(winResult).length);
    expect(query(winResult).length).toBeLessThan(query(lossResult).length);
  });

  it('rejects a token with a bad checksum', () => {
    const raw = query(winResult);
    const token = raw.slice(2);
    const tampered = `${token.slice(0, 5)}${token[5] === 'A' ? 'B' : 'A'}${token.slice(6)}`;
    expect(parseChallenge(`c=${tampered}`).status).toBe('invalid');
  });

  it('rejects a truncated token', () => {
    expect(parseChallenge(query(winResult).slice(0, -1)).status).toBe('invalid');
  });

  it('still accepts legacy readable links', () => {
    const parsed = parseChallenge(legacyQuery(winResult));
    expect(parsed.status).toBe('ok');
    expect(parsed.challenge).toMatchObject({
      day: winResult.dayKey,
      outcome: winResult.outcome,
      guesses: winResult.guesses,
      levels: winResult.levels,
      counts: winResult.counts,
      hints: winResult.hints,
      mistakes: winResult.mistakes,
    });
  });

  it('rejects an unsupported version', () => {
    expect(parseChallenge(setParam(legacyQuery(winResult), 'v', '2')).status).toBe('invalid');
  });

  it('rejects an impossible date', () => {
    expect(parseChallenge(setParam(legacyQuery(winResult), 'd', '2026-02-30')).status).toBe('invalid');
  });

  it('rejects a bad outcome', () => {
    expect(parseChallenge(setParam(legacyQuery(winResult), 'o', 'x')).status).toBe('invalid');
  });

  it('rejects a guess count outside the budget', () => {
    expect(parseChallenge(setParam(legacyQuery(winResult), 'g', '0')).status).toBe('invalid');
    expect(parseChallenge(setParam(legacyQuery(winResult), 'g', '7')).status).toBe('invalid');
  });

  it('rejects a loss that did not use every guess', () => {
    const shortLoss = {
      ...lossResult,
      guesses: 5,
      levels: [1, 2, 3, 4, 5],
      counts: [9, 8, 7, 6, 5],
      hints: [],
      mistakes: [],
    };
    expect(parseChallenge(query(shortLoss)).status).toBe('invalid');
  });

  it('rejects a levels array with the wrong length', () => {
    expect(parseChallenge(setParam(legacyQuery(winResult), 'l', '2,3')).status).toBe('invalid');
  });

  it('rejects an out-of-range level', () => {
    expect(parseChallenge(setParam(legacyQuery(winResult), 'l', '0,3,6')).status).toBe('invalid');
    expect(parseChallenge(setParam(legacyQuery(winResult), 'l', '2,3,7')).status).toBe('invalid');
  });

  it('requires a win to end at level 6', () => {
    expect(parseChallenge(setParam(legacyQuery(winResult), 'l', '2,3,5')).status).toBe('invalid');
    expect(parseChallenge(setParam(legacyQuery(winResult), 'l', '6,3,6')).status).toBe('invalid');
  });

  it('rejects level 6 on a loss', () => {
    expect(parseChallenge(setParam(legacyQuery(lossResult), 'l', '1,2,3,4,5,6')).status).toBe('invalid');
  });

  it('rejects a counts array with the wrong length or bad value', () => {
    expect(parseChallenge(setParam(legacyQuery(winResult), 'c', '100,20')).status).toBe('invalid');
    expect(parseChallenge(setParam(legacyQuery(winResult), 'c', '100,20,-2')).status).toBe('invalid');
  });

  it('rejects counts that increase', () => {
    expect(parseChallenge(setParam(legacyQuery(winResult), 'c', '100,200,1')).status).toBe('invalid');
  });

  it('requires a win to end with one card left', () => {
    expect(parseChallenge(setParam(legacyQuery(winResult), 'c', '100,20,2')).status).toBe('invalid');
  });

  it('allows unknown counts as dashes', () => {
    const parsed = parseChallenge(setParam(legacyQuery(winResult), 'c', '100,-,1'));
    expect(parsed.status).toBe('ok');
    expect(parsed.challenge.counts).toEqual([100, null, 1]);
  });

  it('requires the hint and mistake keys', () => {
    expect(parseChallenge(removeParam(legacyQuery(winResult), 'hi')).status).toBe('invalid');
    expect(parseChallenge(removeParam(legacyQuery(winResult), 'mi')).status).toBe('invalid');
  });

  it('rejects out-of-range or duplicate indices', () => {
    expect(parseChallenge(setParam(legacyQuery(winResult), 'hi', '3')).status).toBe('invalid');
    expect(parseChallenge(setParam(legacyQuery(winResult), 'mi', '1,1')).status).toBe('invalid');
  });
});

describe('challengeGhost', () => {
  const challenge = parseChallenge(query(winResult)).challenge;

  it('starts at the shared initial count before the first guess', () => {
    expect(challengeGhost(challenge, -1)).toBeNull();
    expect(challengeGhost(challenge, -1, 84)).toEqual({
      count: 84,
      index: -1,
      finished: false,
    });
    expect(challengeGhost(challenge, -1, 0)).toBeNull();
  });

  it('returns null when the matching count is unresolved', () => {
    expect(challengeGhost({ ...challenge, counts: [100, null, 1] }, 1)).toBeNull();
  });

  it('uses the same index as the player and freezes at the final count', () => {
    expect(challengeGhost(challenge, 0)).toMatchObject({ count: 100, index: 0, finished: false });
    expect(challengeGhost(challenge, 2)).toMatchObject({ count: 1, index: 2, finished: true });
    expect(challengeGhost(challenge, 4)).toMatchObject({ count: 1, index: 2, finished: true });
  });
});

describe('compareChallenge', () => {
  const challenger = { ...winResult };
  const fewerGuesses = {
    ...winResult,
    guesses: 2,
    levels: [2, 6],
    counts: [9, 1],
  };

  it('treats guesses, hints and mistakes as independent axes', () => {
    const mixed = compareChallenge(challenger, {
      ...fewerGuesses,
      mistakes: [0, 1],
    });
    expect(mixed.winner).toBe('mixed');
    expect(mixed.axes).toEqual({ guesses: 'player', hints: 'tie', mistakes: 'challenger' });
    expect(mixed.reason).toContain('You were better on guesses');
    expect(mixed.reason).toContain('the challenger was better on mistakes');
    expect(mixed.reason).not.toContain('You beat');
  });

  it('does not let a lower guess count outweigh more mistakes', () => {
    expect(
      compareChallenge(challenger, { ...fewerGuesses, mistakes: [0, 1] }).winner
    ).toBe('mixed');
  });

  it('does not let fewer hints outweigh more mistakes', () => {
    expect(
      compareChallenge(challenger, { ...winResult, hints: [], mistakes: [0, 1] }).winner
    ).toBe('mixed');
  });

  it('declares a win only when one side is at least as good on every axis', () => {
    const player = compareChallenge(challenger, fewerGuesses);
    expect(player.winner).toBe('player');
    expect(player.axes).toEqual({ guesses: 'player', hints: 'tie', mistakes: 'tie' });

    const challengerWins = compareChallenge(fewerGuesses, challenger);
    expect(challengerWins.winner).toBe('challenger');
    expect(challengerWins.axes).toEqual({
      guesses: 'challenger',
      hints: 'tie',
      mistakes: 'tie',
    });
  });

  it('scores hints and mistakes on their own axes', () => {
    expect(compareChallenge(challenger, { ...winResult, hints: [] }).winner).toBe('player');
    expect(compareChallenge(challenger, { ...winResult, mistakes: [] }).winner).toBe('player');
    expect(compareChallenge({ ...winResult, hints: [] }, challenger).winner).toBe('challenger');
    expect(compareChallenge({ ...winResult, mistakes: [] }, challenger).winner).toBe('challenger');
  });

  it('counts a solve as the better guesses axis', () => {
    const lossWithSameAux = { ...lossResult, hints: [0], mistakes: [1] };
    const result = compareChallenge(challenger, lossWithSameAux);
    expect(result.winner).toBe('challenger');
    expect(result.axes).toEqual({ guesses: 'challenger', hints: 'tie', mistakes: 'tie' });

    const reverse = compareChallenge(lossWithSameAux, challenger);
    expect(reverse.winner).toBe('player');
    expect(reverse.axes).toEqual({ guesses: 'player', hints: 'tie', mistakes: 'tie' });
  });

  it('awards a solve over a loss regardless of hints or mistakes', () => {
    const split = compareChallenge(challenger, lossResult);
    expect(split.winner).toBe('challenger');
    expect(split.oneSolved).toBe(true);
    expect(split.axes).toEqual({ guesses: 'challenger', hints: 'player', mistakes: 'challenger' });
    expect(split.reason).toContain('challenger solved it');
    expect(split.reason).toContain('ran out of guesses');

    const reverse = compareChallenge(lossResult, challenger);
    expect(reverse.winner).toBe('player');
    expect(reverse.reason).toContain('You solved it');

    const solverWithMoreHintsAndMistakes = {
      ...challenger,
      hints: [0, 1, 2],
      mistakes: [0, 1, 2],
    };
    expect(compareChallenge(solverWithMoreHintsAndMistakes, lossResult).winner).toBe(
      'challenger'
    );
  });

  it('uses best match as the tiebreaker when both ran out', () => {
    const better = compareChallenge(
      { ...lossResult, bestLevel: 4 },
      { ...lossResult, bestLevel: 5 }
    );
    expect(better.winner).toBe('player');
    expect(better.axes).toEqual({
      guesses: 'tie',
      bestMatch: 'player',
      hints: 'tie',
      mistakes: 'tie',
    });
    expect(better.reason).toContain('best match');
  });

  it('does not score best match when either player solved', () => {
    expect(compareChallenge(challenger, lossResult).axes).not.toHaveProperty('bestMatch');
    expect(
      compareChallenge(challenger, { ...challenger, bestLevel: 1 }).axes
    ).not.toHaveProperty('bestMatch');
  });

  it('keeps best match independent of hints and mistakes', () => {
    const mixed = compareChallenge(
      { ...lossResult, bestLevel: 4, mistakes: [0] },
      { ...lossResult, bestLevel: 5, mistakes: [0, 1] }
    );
    expect(mixed.winner).toBe('mixed');
    expect(mixed.axes).toEqual({
      guesses: 'tie',
      bestMatch: 'player',
      hints: 'tie',
      mistakes: 'challenger',
    });
  });

  it('reports an identical result as a tie', () => {
    expect(compareChallenge(winResult, winResult).winner).toBe('tie');
    expect(compareChallenge(lossResult, lossResult).winner).toBe('tie');
  });
});

describe('buildChallengeResult', () => {
  const target = {
    name: 'Grizzly Bears',
    oracle_id: 'bear',
    type_line: 'Creature — Bear',
    colors: ['G'],
    cmc: 2,
  };

  it('builds a win with one card left and the answer at level 6', () => {
    const result = buildChallengeResult({
      dayKey: DAY,
      status: 'won',
      guesses: [{ card: target }],
      hintCounts: { 0: 12 },
      hintsUsed: [0],
      targetCard: target,
      conflictsByGuess: [[]],
    });
    expect(result.outcome).toBe('w');
    expect(result.levels).toEqual([6]);
    expect(result.counts).toEqual([1]);
    expect(result.hints).toEqual([0]);
    expect(result.mistakes).toEqual([]);
    expect(result.bestLevel).toBe(6);
  });

  it('builds a loss with the final reveal count and mistake indices', () => {
    const guesses = Array.from({ length: 6 }, (_, i) => ({
      card: { name: `Card ${i}`, oracle_id: `o${i}`, type_line: 'Instant' },
    }));
    const conflicts = [[], [], [{ row: 'type' }], [], [], []];
    const result = buildChallengeResult({
      dayKey: DAY,
      status: 'lost',
      guesses,
      hintCounts: { 0: 100, 1: 50, 2: 20, 3: 10, 4: 5, 5: 2 },
      hintsUsed: [1, 4],
      targetCard: target,
      revealCount: 3,
      conflictsByGuess: conflicts,
    });
    expect(result.outcome).toBe('l');
    expect(result.guesses).toBe(6);
    expect(result.counts).toEqual([100, 50, 20, 10, 5, 3]);
    expect(result.hints).toEqual([1, 4]);
    expect(result.mistakes).toEqual([2]);
    expect(result.levels).toHaveLength(6);
    expect(result.bestLevel).toBeGreaterThanOrEqual(1);
  });

  it('reserves level 6 for the winning guess', () => {
    // Same name but a different oracle id scores 6 without ending the game.
    const near = { ...target, oracle_id: 'bear-2' };
    const guesses = Array.from({ length: 6 }, (_, i) => ({
      card: i === 0 ? near : { name: `Card ${i}`, oracle_id: `o${i}`, type_line: 'Instant' },
    }));
    const result = buildChallengeResult({
      dayKey: DAY,
      status: 'lost',
      guesses,
      hintCounts: { 0: 100, 1: 50, 2: 20, 3: 10, 4: 5, 5: 2 },
      targetCard: target,
      revealCount: 1,
      conflictsByGuess: [[], [], [], [], [], []],
    });
    expect(result.levels[0]).toBe(5);
    expect(result.levels).not.toContain(6);
  });

  it('returns null for an unfinished game', () => {
    expect(
      buildChallengeResult({ dayKey: DAY, status: 'playing', guesses: [], targetCard: target })
    ).toBeNull();
  });
});

describe('share helpers', () => {
  it('builds a CTA, an invite line and appends the URL', () => {
    expect(challengeCta(winResult)).toBe('Can you beat me?');
    expect(challengeCta(lossResult)).toBe('Can you do better?');

    const line = challengeInviteLine(winResult);
    expect(line).toContain('Can you beat me?');
    expect(line).not.toContain('https://');
    expect(challengeInvite(winResult, 'https://example.test/#/challenge?x')).toBe(
      `${line} https://example.test/#/challenge?x`
    );
    expect(challengeInviteLine(lossResult)).toContain('Can you do better?');
  });

  it('keeps the app path in the challenge URL', () => {
    expect(buildChallengeUrl('https://example.test/repo/', winResult)).toMatch(
      /^https:\/\/example\.test\/repo\/#\/challenge\?c=/
    );
    expect(buildChallengeUrl('https://example.test/repo/index.html', winResult)).toMatch(
      /^https:\/\/example\.test\/repo\/index\.html#\/challenge\?c=/
    );
  });
});

describe('challenge invalid copy', () => {
  it('calls a bad challenge link malformed, not incomplete', () => {
    const board = readFileSync(
      new URL('../src/lib/components/GameBoard.svelte', import.meta.url),
      'utf8'
    );
    expect(board).toContain('looks malformed');
    expect(board).not.toContain('looks incomplete');
  });
});

describe('ChallengeResult markup', () => {
  it('scores best match only when both players ran out of guesses', () => {
    const component = readFileSync(
      new URL('../src/lib/components/ChallengeResult.svelte', import.meta.url),
      'utf8'
    );
    expect(component).toContain(
      "$: bothLost = challenge?.outcome === 'l' && player?.outcome === 'l';"
    );
    expect(component).toContain('{#if bothLost}');
    expect(component).toContain('<td>Best match</td>');
    expect(component).toContain("axes.bestMatch === 'player'");
    expect(component).toContain("axes.bestMatch === 'challenger'");
    expect(component).not.toContain('edge--none');
    expect(component).toContain('comparison?.oneSolved');
    expect(component).toContain('A solve beats running out of guesses');
  });
});
