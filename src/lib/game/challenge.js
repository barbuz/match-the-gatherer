/**
 * Challenge links: a concluded daily result encoded in the URL hash.
 *
 * The payload is self-contained and card-blind. It carries the outcome, the
 * guess-by-guess match levels and pool counts, and the indices of hints and
 * mistakes. It never carries a guessed card name, a hint clause, or the target
 * — on a win the last guess *is* the answer.
 *
 * Pure and DOM-free so the encoding, validation and comparison rules are
 * unit-testable.
 */
import { MAX_GUESSES } from './gameState.js';
import { analyzeGuesses } from './consistency.js';
import { scoreGuess } from './scoring.js';

export const CHALLENGE_VERSION = '1';
export const CHALLENGE_PATH = '/challenge';

const invalid = (reason) => ({ status: 'invalid', reason });

function isDayKey(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function splitList(raw) {
  if (raw == null) return null;
  return raw === '' ? [] : raw.split(',');
}

function parseIndices(raw, guesses, label) {
  const parts = splitList(raw);
  if (!parts) return null;
  const values = parts.map(Number);
  if (values.some((n) => !Number.isInteger(n) || n < 0 || n >= guesses)) return null;
  if (new Set(values).size !== values.length) return null;
  return values.sort((a, b) => a - b);
}

/**
 * Parse the challenge query string (`v=1&d=…`, without the leading `?`).
 *
 * Returns:
 * - `{ status: 'none' }` when the query has no challenge fields;
 * - `{ status: 'invalid', reason }` for a challenge-looking but broken link;
 * - `{ status: 'ok', challenge }` for a usable challenge.
 *
 * The parser is strict about the fields it reads, but unknown parameters are
 * ignored so a future payload can add data without breaking v1.
 */
export function parseChallenge(query) {
  const raw = String(query ?? '').replace(/^\?/, '');
  if (!raw) return { status: 'none' };
  const params = new URLSearchParams(raw);
  if (!params.has('v') && !params.has('d')) return { status: 'none' };

  if (params.get('v') !== CHALLENGE_VERSION) return invalid('unsupported challenge version');

  const day = params.get('d') ?? '';
  if (!isDayKey(day)) return invalid('invalid challenge date');

  const outcome = params.get('o');
  if (outcome !== 'w' && outcome !== 'l') return invalid('invalid outcome');

  const guesses = Number(params.get('g'));
  if (!Number.isInteger(guesses) || guesses < 1 || guesses > MAX_GUESSES) {
    return invalid('invalid guess count');
  }
  if (outcome === 'l' && guesses !== MAX_GUESSES) {
    return invalid('a loss must use every guess');
  }

  const levelParts = splitList(params.get('l'));
  if (!levelParts || levelParts.length !== guesses) return invalid('invalid levels');
  const levels = levelParts.map(Number);
  if (levels.some((n) => !Number.isInteger(n) || n < 1 || n > 6)) {
    return invalid('invalid levels');
  }
  if (outcome === 'w') {
    if (levels[guesses - 1] !== 6) return invalid('a win must end at level 6');
    if (levels.slice(0, -1).includes(6)) return invalid('a win cannot have an earlier level 6');
  } else if (levels.includes(6)) {
    return invalid('a loss cannot contain level 6');
  }

  const countParts = splitList(params.get('c'));
  if (!countParts || countParts.length !== guesses) return invalid('invalid counts');
  const counts = countParts.map((part) => (part === '-' ? null : Number(part)));
  if (counts.some((n) => n !== null && (!Number.isInteger(n) || n < 0))) {
    return invalid('invalid counts');
  }
  let previous = Infinity;
  for (const count of counts) {
    if (count == null) continue;
    if (count > previous) return invalid('counts must not increase');
    previous = count;
  }
  if (outcome === 'w' && counts[guesses - 1] !== 1) {
    return invalid('a win must end with one card left');
  }

  if (!params.has('hi') || !params.has('mi')) return invalid('missing hint or mistake indices');
  const hints = parseIndices(params.get('hi'), guesses, 'hints');
  if (!hints) return invalid('invalid hint indices');
  const mistakes = parseIndices(params.get('mi'), guesses, 'mistakes');
  if (!mistakes) return invalid('invalid mistake indices');

  return {
    status: 'ok',
    challenge: {
      day,
      outcome,
      guesses,
      levels,
      counts,
      hints,
      mistakes,
      bestLevel: Math.max(...levels),
    },
  };
}

/** Build the challenge payload from a concluded game. */
export function buildChallengeResult({
  dayKey,
  status,
  guesses = [],
  hintCounts = {},
  hintsUsed = [],
  targetCard = null,
  baseHints = [],
  revealCount = null,
  conflictsByGuess = null,
}) {
  if (status !== 'won' && status !== 'lost') return null;
  // Level 6 is reserved for the actual winning guess. `scoreGuess` also grants
  // it on a name match when oracle ids differ, which does not end the game;
  // clamping keeps every shared payload inside the parser's invariants.
  const levels = guesses.map((entry, index) => {
    const level = scoreGuess(entry.card, targetCard).level;
    return level === 6 && !(status === 'won' && index === guesses.length - 1) ? 5 : level;
  });
  const counts = guesses.map((_, index) => {
    if (status === 'won' && index === guesses.length - 1) return 1;
    if (status === 'lost' && index === guesses.length - 1 && revealCount != null) {
      return revealCount;
    }
    const count = hintCounts?.[index];
    return count == null ? null : count;
  });
  const hints = [...new Set(hintsUsed ?? [])].sort((a, b) => a - b);
  const conflicts = conflictsByGuess ?? analyzeGuesses(guesses, targetCard, baseHints);
  const mistakes = conflicts
    .map((conflict, index) => (conflict?.length ? index : null))
    .filter((index) => index != null);

  return {
    dayKey,
    outcome: status === 'won' ? 'w' : 'l',
    guesses: guesses.length,
    levels,
    counts,
    hints,
    mistakes,
    bestLevel: levels.length ? Math.max(...levels) : 0,
  };
}

function encodeList(values) {
  return values.map((value) => (value == null ? '-' : String(value))).join(',');
}

/** Query string for a challenge result, without the leading `?`. */
export function challengeQuery(result) {
  return [
    `v=${CHALLENGE_VERSION}`,
    `d=${result.dayKey}`,
    `o=${result.outcome}`,
    `g=${result.guesses}`,
    `l=${encodeList(result.levels)}`,
    `c=${encodeList(result.counts)}`,
    `hi=${result.hints.join(',')}`,
    `mi=${result.mistakes.join(',')}`,
  ].join('&');
}

/** Absolute challenge URL. `baseUrl` is the app URL before the hash. */
export function buildChallengeUrl(baseUrl, result) {
  const base = String(baseUrl ?? '').split('#')[0];
  return `${base}#${CHALLENGE_PATH}?${challengeQuery(result)}`;
}

/** The call to action shown under the date on a challenge share. */
export function challengeCta(result) {
  return result.outcome === 'w' ? 'Can you beat me?' : 'Can you do better?';
}

/** The invite sentence without the URL, usable as a share header. */
export function challengeInviteLine(result) {
  const hints = result.hints?.length ?? 0;
  const hintText = hints ? ` (${hints} ${hints === 1 ? 'hint' : 'hints'})` : '';
  const line =
    result.outcome === 'w'
      ? `I solved Match the Gatherer ${result.dayKey} in ${result.guesses} ${
          result.guesses === 1 ? 'guess' : 'guesses'
        }${hintText}`
      : `I ran out of guesses on Match the Gatherer ${result.dayKey}${hintText}`;
  return `${line}. ${challengeCta(result)}`;
}

/** Copy-pasteable invite for the challenge URL. */
export function challengeInvite(result, url) {
  return `${challengeInviteLine(result)} ${url}`;
}

/**
 * The challenger's marker on the count bar. It is pinned to the same displayed
 * guess index as the player's pointer; once the challenger has no later guesses
 * it stays at their final count as the benchmark. Before the player's first
 * guess it sits at the shared starting count, so both markers begin together.
 */
export function challengeGhost(challenge, index, initialCount = null) {
  if (!challenge) return null;
  if (index == null || index < 0) {
    if (initialCount == null || initialCount <= 0) return null;
    return { count: initialCount, index: -1, finished: false };
  }
  const ghostIndex = Math.min(index, challenge.guesses - 1);
  const count = challenge.counts?.[ghostIndex];
  if (count == null) return null;
  return {
    count,
    index: ghostIndex,
    finished: index >= challenge.guesses - 1,
  };
}

const AXIS_LABELS = {
  guesses: 'guesses',
  bestMatch: 'best match',
  hints: 'hints',
  mistakes: 'mistakes',
};

function listWords(words) {
  if (words.length <= 1) return words[0] ?? '';
  if (words.length === 2) return `${words[0]} and ${words[1]}`;
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

function compareLower(playerValue, challengerValue) {
  if (playerValue < challengerValue) return 'player';
  if (playerValue > challengerValue) return 'challenger';
  return 'tie';
}

function compareHigher(playerValue, challengerValue) {
  if (playerValue > challengerValue) return 'player';
  if (playerValue < challengerValue) return 'challenger';
  return 'tie';
}

function compareGuesses(challenger, player) {
  const challengerSolved = challenger.outcome === 'w';
  const playerSolved = player.outcome === 'w';
  if (playerSolved !== challengerSolved) return playerSolved ? 'player' : 'challenger';
  if (!playerSolved) return 'tie';
  return compareLower(player.guesses, challenger.guesses);
}

function axisWinners(axes, winner) {
  return Object.keys(axes)
    .filter((axis) => axes[axis] === winner)
    .map((axis) => AXIS_LABELS[axis]);
}

function comparisonReason(axes, winner) {
  const playerBetter = axisWinners(axes, 'player');
  const challengerBetter = axisWinners(axes, 'challenger');
  const equal = axisWinners(axes, 'tie');

  if (winner === 'tie') {
    return `You matched the challenger on ${listWords(
      Object.keys(axes).map((axis) => AXIS_LABELS[axis])
    )}.`;
  }
  if (winner === 'player') {
    return `You were better on ${listWords(playerBetter)}${
      equal.length ? `, and equal on ${listWords(equal)}` : ''
    }.`;
  }
  if (winner === 'challenger') {
    return `The challenger was better on ${listWords(challengerBetter)}${
      equal.length ? `, and equal on ${listWords(equal)}` : ''
    }.`;
  }
  return `You were better on ${listWords(playerBetter)}; the challenger was better on ${listWords(
    challengerBetter
  )}.${equal.length ? ` ${listWords(equal)} were equal.` : ''}`;
}

/**
 * Final head-to-head. A solve beats running out of guesses outright, no matter
 * how many hints or mistakes either side used. Otherwise guesses, hints and
 * mistakes are independent axes: a player wins only by being at least as good
 * on every axis and strictly better on one. When both ran out, the tied guesses
 * axis is broken by best match, which then becomes a fourth scored axis.
 * Counts are the race visual, not a tiebreaker.
 */
export function compareChallenge(challenger, player) {
  if (!challenger || !player) return null;
  const challengerSolved = challenger.outcome === 'w';
  const playerSolved = player.outcome === 'w';
  const oneSolved = challengerSolved !== playerSolved;
  const bothLost = !challengerSolved && !playerSolved;
  const axes = {
    guesses: compareGuesses(challenger, player),
    ...(bothLost
      ? { bestMatch: compareHigher(player.bestLevel ?? 0, challenger.bestLevel ?? 0) }
      : {}),
    hints: compareLower(player.hints.length, challenger.hints.length),
    mistakes: compareLower(player.mistakes.length, challenger.mistakes.length),
  };
  if (oneSolved) {
    const winner = playerSolved ? 'player' : 'challenger';
    const reason = playerSolved
      ? 'You solved it; the challenger ran out of guesses.'
      : 'The challenger solved it; you ran out of guesses.';
    return { winner, axes, reason, oneSolved };
  }
  const names = Object.keys(axes);
  const playerDominates =
    names.every((axis) => axes[axis] !== 'challenger') &&
    names.some((axis) => axes[axis] === 'player');
  const challengerDominates =
    names.every((axis) => axes[axis] !== 'player') &&
    names.some((axis) => axes[axis] === 'challenger');
  const winner = playerDominates
    ? 'player'
    : challengerDominates
      ? 'challenger'
      : names.every((axis) => axes[axis] === 'tie')
        ? 'tie'
        : 'mixed';
  return { winner, axes, reason: comparisonReason(axes, winner), oneSolved };
}
