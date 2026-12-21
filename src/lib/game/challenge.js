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

export const CHALLENGE_VERSION = '3';
export const CHALLENGE_PATH = '/challenge';

const LEGACY_CHALLENGE_VERSION = '1';
const PACKED_VERSION = Number(CHALLENGE_VERSION);
const COUNT_WIDTH_BITS = 4;
const COUNT_MODE_FIXED = 0;
const COUNT_MODE_VARINT = 1;
const COUNT_MAX = (1 << 16) - 2;
const DAY_MS = 86400000;
const DAY_EPOCH = Date.UTC(2020, 0, 1);
const BASE64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

const invalid = (reason) => ({ status: 'invalid', reason });

function isDayKey(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function dayIndex(day) {
  if (!isDayKey(day)) return null;
  const index = Math.round((Date.parse(`${day}T00:00:00Z`) - DAY_EPOCH) / DAY_MS);
  return index >= 0 && index <= 0xffff ? index : null;
}

function dayFromIndex(index) {
  const date = new Date(DAY_EPOCH + index * DAY_MS);
  return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
}

function countWidth(max) {
  let width = 1;
  while ((1 << width) - 1 <= max) width++;
  return width;
}

function checksum(bytes) {
  let hash = 0x811c9dc5;
  for (const byte of bytes) {
    hash ^= byte;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash & 0xffff;
}

class BitWriter {
  constructor() {
    this.bytes = [];
    this.current = 0;
    this.used = 0;
  }

  write(value, width) {
    for (let i = width - 1; i >= 0; i--) {
      this.current = (this.current << 1) | ((value >> i) & 1);
      this.used++;
      if (this.used === 8) {
        this.bytes.push(this.current);
        this.current = 0;
        this.used = 0;
      }
    }
  }

  finish() {
    if (this.used) this.bytes.push(this.current << (8 - this.used));
    return this.bytes;
  }
}

class BitReader {
  constructor(bytes) {
    this.bytes = bytes;
    this.offset = 0;
  }

  read(width) {
    let value = 0;
    for (let i = 0; i < width; i++) {
      const byte = this.bytes[this.offset >> 3];
      if (byte == null) throw new Error('truncated challenge payload');
      value = (value << 1) | ((byte >> (7 - (this.offset & 7))) & 1);
      this.offset++;
    }
    return value;
  }

  get remaining() {
    return this.bytes.length * 8 - this.offset;
  }
}

function varintBytes(value) {
  let length = 1;
  while (value >= 0x80) {
    value = Math.floor(value / 0x80);
    length++;
  }
  return length;
}

function writeVarint(writer, value) {
  do {
    let byte = value % 0x80;
    value = Math.floor(value / 0x80);
    if (value) byte |= 0x80;
    writer.write(byte, 8);
  } while (value);
}

function readVarint(reader) {
  let value = 0;
  let shift = 0;
  for (let length = 1; ; length++) {
    const byte = reader.read(8);
    if (length > 3 || (length > 1 && byte === 0)) {
      throw new Error('invalid count varint');
    }
    value += (byte & 0x7f) * 2 ** shift;
    if (!(byte & 0x80)) return value;
    shift += 7;
  }
}

function bytesToBase64Url(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = bytes[i + 1];
    const b2 = bytes[i + 2];
    out += BASE64URL[b0 >> 2];
    out += BASE64URL[((b0 & 3) << 4) | ((b1 ?? 0) >> 4)];
    if (b1 != null) out += BASE64URL[((b1 & 15) << 2) | ((b2 ?? 0) >> 6)];
    if (b2 != null) out += BASE64URL[b2 & 63];
  }
  return out;
}

function base64UrlToBytes(text) {
  if (!/^[A-Za-z0-9_-]+$/.test(text) || text.length % 4 === 1) return null;
  const bytes = [];
  let acc = 0;
  let bits = 0;
  for (const char of text) {
    const value = BASE64URL.indexOf(char);
    if (value < 0) return null;
    acc = (acc << 6) | value;
    bits += 6;
    while (bits >= 8) {
      bits -= 8;
      bytes.push((acc >> bits) & 0xff);
      acc &= (1 << bits) - 1;
    }
  }
  return bits === 0 || acc === 0 ? bytes : null;
}

function encodePacked(result) {
  const day = dayIndex(result.dayKey);
  if (day == null) throw new Error('invalid challenge date');
  if (result.outcome !== 'w' && result.outcome !== 'l') {
    throw new Error('invalid challenge outcome');
  }
  if (!Number.isInteger(result.guesses) || result.guesses < 1 || result.guesses > MAX_GUESSES) {
    throw new Error('invalid guess count');
  }
  const levels = (result.levels ?? []).slice(0, result.guesses);
  const counts = (result.counts ?? []).slice(0, result.guesses);
  const hints = new Set(result.hints ?? []);
  const mistakes = new Set(result.mistakes ?? []);
  if (levels.some((level) => !Number.isInteger(level) || level < 1 || level > 6)) {
    throw new Error('invalid match level');
  }
  let maxCount = 0;
  for (const count of counts) {
    if (count == null) continue;
    if (!Number.isInteger(count) || count < 0 || count > COUNT_MAX) {
      throw new Error('invalid card count');
    }
    maxCount = Math.max(maxCount, count);
  }
  const width = countWidth(maxCount);
  const fixedBits = COUNT_WIDTH_BITS + width * counts.length;
  const varintBits = counts.reduce(
    (bits, count) => bits + 8 * varintBytes(count == null ? 0 : count + 1),
    0
  );
  const countMode = varintBits < fixedBits ? COUNT_MODE_VARINT : COUNT_MODE_FIXED;
  const writer = new BitWriter();
  writer.write(PACKED_VERSION, 8);
  writer.write(day, 16);
  writer.write(result.outcome === 'w' ? 1 : 0, 1);
  writer.write(result.guesses, 3);
  for (const level of levels) writer.write(level, 3);
  writer.write(countMode, 1);
  if (countMode === COUNT_MODE_FIXED) {
    const nullCount = (1 << width) - 1;
    writer.write(width - 1, COUNT_WIDTH_BITS);
    for (const count of counts) writer.write(count == null ? nullCount : count, width);
  } else {
    for (const count of counts) writeVarint(writer, count == null ? 0 : count + 1);
  }
  for (const index of [...hints, ...mistakes]) {
    if (!Number.isInteger(index) || index < 0 || index >= result.guesses) {
      throw new Error('invalid hint or mistake index');
    }
  }
  let hintMask = 0;
  let mistakeMask = 0;
  for (let i = 0; i < result.guesses; i++) {
    if (hints.has(i)) hintMask |= 1 << i;
    if (mistakes.has(i)) mistakeMask |= 1 << i;
  }
  writer.write(hintMask, result.guesses);
  writer.write(mistakeMask, result.guesses);
  const body = writer.finish();
  const sum = checksum(body);
  return Uint8Array.from([...body, (sum >> 8) & 0xff, sum & 0xff]);
}

function decodePacked(token) {
  const bytes = base64UrlToBytes(token);
  if (!bytes || bytes.length < 7 || bytes.length > 22) {
    return invalid('invalid challenge payload');
  }
  const body = bytes.slice(0, -2);
  const expected = (bytes[bytes.length - 2] << 8) | bytes[bytes.length - 1];
  if (expected !== checksum(body)) return invalid('challenge checksum mismatch');
  try {
    const reader = new BitReader(body);
    if (reader.read(8) !== PACKED_VERSION) return invalid('unsupported challenge version');
    const day = dayFromIndex(reader.read(16));
    if (!day) return invalid('invalid challenge date');
    const outcome = reader.read(1) ? 'w' : 'l';
    const guesses = reader.read(3);
    if (guesses < 1 || guesses > MAX_GUESSES) return invalid('invalid guess count');
    if (outcome === 'l' && guesses !== MAX_GUESSES) {
      return invalid('a loss must use every guess');
    }
    const levels = Array.from({ length: guesses }, () => reader.read(3));
    if (levels.some((n) => n < 1 || n > 6)) return invalid('invalid levels');
    const countMode = reader.read(1);
    let counts;
    if (countMode === COUNT_MODE_FIXED) {
      const width = reader.read(COUNT_WIDTH_BITS) + 1;
      if (width < 1 || width > 16) return invalid('invalid challenge payload');
      const nullCount = (1 << width) - 1;
      counts = Array.from({ length: guesses }, () => {
        const count = reader.read(width);
        return count === nullCount ? null : count;
      });
    } else if (countMode === COUNT_MODE_VARINT) {
      counts = Array.from({ length: guesses }, () => {
        const raw = readVarint(reader);
        if (raw === 0) return null;
        const count = raw - 1;
        if (count > COUNT_MAX) throw new Error('invalid card count');
        return count;
      });
    } else {
      return invalid('invalid challenge payload');
    }
    const hintMask = reader.read(guesses);
    const mistakeMask = reader.read(guesses);
    const padding = reader.remaining;
    if (padding >= 8 || (padding > 0 && reader.read(padding) !== 0)) {
      return invalid('invalid challenge payload');
    }
    if (outcome === 'w') {
      if (levels[guesses - 1] !== 6) return invalid('a win must end at level 6');
      if (levels.slice(0, -1).includes(6)) return invalid('a win cannot have an earlier level 6');
    } else if (levels.includes(6)) {
      return invalid('a loss cannot contain level 6');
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
    const hints = [];
    const mistakes = [];
    for (let i = 0; i < guesses; i++) {
      if (hintMask & (1 << i)) hints.push(i);
      if (mistakeMask & (1 << i)) mistakes.push(i);
    }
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
  } catch {
    return invalid('invalid challenge payload');
  }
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
 * The parser is strict about the fields it reads. New links use a packed,
 * checksummed `?c=` token; the older readable `?v=1&d=…` format is still
 * accepted so previously shared links keep working.
 */
export function parseChallenge(query) {
  const raw = String(query ?? '').replace(/^\?/, '');
  if (!raw) return { status: 'none' };
  const params = new URLSearchParams(raw);
  if (params.has('c') && !params.has('v')) return decodePacked(params.get('c'));
  if (!params.has('v') && !params.has('d')) return { status: 'none' };
  if (params.get('v') !== LEGACY_CHALLENGE_VERSION) {
    return invalid('unsupported challenge version');
  }
  return parseLegacyChallenge(params);
}

function parseLegacyChallenge(params) {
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

/** Opaque, checksummed query string for a challenge result, without `?`. */
export function challengeQuery(result) {
  return `c=${bytesToBase64Url(encodePacked(result))}`;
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
