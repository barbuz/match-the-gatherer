import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { dbGet, dbSet } from '../src/lib/storage/db.js';
import { createGame, MAX_GUESSES } from '../src/lib/game/gameState.js';
import { reportDailyResult, fetchDailyStats } from '../src/lib/api/statsApi.js';

vi.mock('../src/lib/storage/db.js', () => ({
  dbGet: vi.fn(),
  dbSet: vi.fn(),
}));

vi.mock('../src/lib/api/statsApi.js', () => ({
  reportDailyResult: vi.fn(),
  fetchDailyStats: vi.fn(),
}));

const TARGET = { name: 'Grizzly Bears', oracle_id: 'abc' };
const DAY = '2026-09-03';
const GUESS = { card: { name: 'Elvish Mystic' }, results: [] };

function dailyGame(targetName = TARGET.name, options = {}) {
  return createGame({ dayKey: DAY, targetName, targetCard: TARGET, ...options });
}

describe('createGame.load', () => {
  beforeEach(() => {
    dbGet.mockReset();
    dbSet.mockReset();
  });

  it('starts fresh when no persisted game exists', async () => {
    const g = dailyGame();
    let s;
    g.subscribe((v) => (s = v));
    await g.load();
    expect(s.loaded).toBe(true);
    expect(s.guesses).toEqual([]);
  });


  it('restores hintsUsed from a persisted daily game', async () => {
    dbGet.mockResolvedValue({
      targetName: TARGET.name,
      guesses: [GUESS],
      hintsUsed: [0],
      status: 'won',
    });
    const g = dailyGame();
    let s;
    g.subscribe((v) => (s = v));
    await g.load();
    expect(s.guesses).toEqual([GUESS]);
    expect(s.hintsUsed).toEqual([0]);
    expect(s.status).toBe('won');
  });


  it('defaults hintsUsed to [] for legacy saved games without the field', async () => {
    dbGet.mockResolvedValue({
      targetName: TARGET.name,
      guesses: [GUESS],
      status: 'playing',
    });
    const g = dailyGame();
    let s;
    g.subscribe((v) => (s = v));
    await g.load();
    expect(s.hintsUsed).toEqual([]);
  });
});

describe('createGame.addGuess/markHintUsed', () => {
  beforeEach(() => {
    dbGet.mockReset();
    dbSet.mockReset();
  });


  it('persists hintsUsed alongside guesses', async () => {
    const g = dailyGame();
    await g.addGuess(GUESS);
    expect(dbSet).toHaveBeenLastCalledWith(
      `mtg:game:${DAY}`,
      expect.objectContaining({ guesses: [GUESS], hintsUsed: [], status: 'playing' }),
    );
    g.markHintUsed();
    // One guess played, so the hint belongs to the next guess (index 1).
    expect(dbSet).toHaveBeenLastCalledWith(
      `mtg:game:${DAY}`,
      expect.objectContaining({ guesses: [GUESS], hintsUsed: [1], status: 'playing' }),
    );
  });


  it('attributes a hint taken before the first guess to guess 0', async () => {
    const g = dailyGame();
    g.markHintUsed();
    expect(dbSet).toHaveBeenLastCalledWith(
      `mtg:game:${DAY}`,
      expect.objectContaining({ guesses: [], hintsUsed: [0], status: 'playing' }),
    );
  });


  it('marks the upcoming guess index and dedupes repeated presses', async () => {
    const g = dailyGame();
    await g.addGuess(GUESS);
    g.markHintUsed();
    g.markHintUsed();
    let s;
    g.subscribe((v) => (s = v));
    expect(s.hintsUsed).toEqual([1]);
  });


  it('ignores hint presses once the game has concluded', async () => {
    dbGet.mockResolvedValue({
      targetName: TARGET.name,
      guesses: [GUESS],
      hintsUsed: [0],
      status: 'won',
    });
    const g = dailyGame();
    await g.load();
    dbSet.mockClear();
    g.markHintUsed();
    expect(dbSet).not.toHaveBeenCalled();
  });
});

describe('createGame.setHintCount', () => {
  beforeEach(() => {
    dbGet.mockReset();
    dbSet.mockReset();
  });

  it('stores a per-guess count and persists it', async () => {
    const g = dailyGame();
    await g.addGuess(GUESS);
    g.setHintCount(0, 1226);
    let s;
    g.subscribe((v) => (s = v));
    expect(s.hintCounts).toEqual({ 0: 1226 });
    expect(dbSet).toHaveBeenLastCalledWith(
      `mtg:game:${DAY}`,
      expect.objectContaining({ hintCounts: { 0: 1226 } }),
    );
  });

  it('records a real count of 0 (not treated as unresolved)', async () => {
    const g = dailyGame();
    await g.addGuess(GUESS);
    g.setHintCount(0, 0);
    let s;
    g.subscribe((v) => (s = v));
    expect(s.hintCounts).toEqual({ 0: 0 });
  });

  it('ignores an index with no guess', async () => {
    const g = dailyGame();
    await g.addGuess(GUESS);
    dbSet.mockClear();
    g.setHintCount(3, 5);
    expect(dbSet).not.toHaveBeenCalled();
  });

  it('can fill in a count after the game concluded', async () => {
    dbGet.mockResolvedValue({
      targetName: TARGET.name,
      guesses: [GUESS],
      status: 'won',
    });
    const g = dailyGame();
    await g.load();
    g.setHintCount(0, 42);
    let s;
    g.subscribe((v) => (s = v));
    expect(s.hintCounts).toEqual({ 0: 42 });
  });

  it('restores persisted counts on load', async () => {
    dbGet.mockResolvedValue({
      targetName: TARGET.name,
      guesses: [GUESS],
      hintCounts: { 0: 7 },
      status: 'won',
    });
    const g = dailyGame();
    let s;
    g.subscribe((v) => (s = v));
    await g.load();
    expect(s.hintCounts).toEqual({ 0: 7 });
  });

  it('defaults hintCounts to {} for legacy saved games without the field', async () => {
    dbGet.mockResolvedValue({
      targetName: TARGET.name,
      guesses: [GUESS],
      status: 'playing',
    });
    const g = dailyGame();
    let s;
    g.subscribe((v) => (s = v));
    await g.load();
    expect(s.hintCounts).toEqual({});
  });
});

describe('createGame — daily result reporting', () => {
  beforeEach(() => {
    dbGet.mockReset();
    dbSet.mockReset();
    reportDailyResult.mockReset();
    fetchDailyStats.mockReset();
  });

  it('reports a win once, with the guess and hint counts', async () => {
    reportDailyResult.mockResolvedValue({ date: DAY, won: 1, byGuesses: {} });
    const g = dailyGame();
    await g.addGuess(GUESS);
    g.markHintUsed();
    await g.addGuess({ card: { name: TARGET.name, oracle_id: TARGET.oracle_id }, results: [] });

    expect(reportDailyResult).toHaveBeenCalledTimes(1);
    expect(reportDailyResult).toHaveBeenCalledWith({
      date: DAY,
      outcome: 'won',
      guesses: 2,
      hintsUsed: 1,
      mistakes: 0,
    });
    let s;
    g.subscribe((v) => (s = v));
    expect(s.communityStats).toEqual({ date: DAY, won: 1, byGuesses: {} });
  });

  it('reports the daily clue as a mistake on the first guess', async () => {
    reportDailyResult.mockResolvedValue({ date: DAY, won: 1 });
    const g = dailyGame(TARGET.name, {
      baseHints: [{ kind: 'type', value: 'Creature' }],
    });
    await g.addGuess({
      card: { name: 'Lightning Bolt', oracle_id: 'bolt', type_line: 'Instant' },
      results: [],
    });
    await g.addGuess({ card: { name: TARGET.name, oracle_id: TARGET.oracle_id }, results: [] });

    expect(reportDailyResult).toHaveBeenCalledWith(
      expect.objectContaining({ outcome: 'won', guesses: 2, mistakes: 1 }),
    );
  });

  it('reports a loss only after the last allowed guess', async () => {
    reportDailyResult.mockResolvedValue({ date: DAY, won: 0 });
    const g = dailyGame();
    for (let i = 0; i < MAX_GUESSES; i++) {
      await g.addGuess({ card: { name: `Card ${i}`, oracle_id: `o${i}` }, results: [] });
      // Still playing (and so unreported) until the limit is reached.
      expect(reportDailyResult).toHaveBeenCalledTimes(i + 1 === MAX_GUESSES ? 1 : 0);
    }
    expect(reportDailyResult).toHaveBeenCalledWith(
      expect.objectContaining({ outcome: 'lost', guesses: MAX_GUESSES }),
    );
  });

  it('reports a restored concluded game, but not a restored in-progress one', async () => {
    reportDailyResult.mockResolvedValue({ date: DAY, won: 1 });

    dbGet.mockResolvedValue({
      targetName: TARGET.name,
      guesses: [GUESS],
      hintsUsed: [],
      status: 'won',
    });
    const concluded = dailyGame();
    await concluded.load();
    await concluded.reportIfConcluded();
    expect(reportDailyResult).toHaveBeenCalledWith(
      expect.objectContaining({ date: DAY, outcome: 'won', guesses: 1 }),
    );

    reportDailyResult.mockClear();
    dbGet.mockResolvedValue({
      targetName: TARGET.name,
      guesses: [GUESS],
      hintsUsed: [],
      status: 'playing',
    });
    const inProgress = dailyGame();
    await inProgress.load();
    await inProgress.reportIfConcluded();
    expect(reportDailyResult).not.toHaveBeenCalled();
  });

  it('does not re-POST a concluded game whose aggregates are already stored, refreshing via GET instead', async () => {
    // Spec §1.1 budgets 2 requests/player/day, so a reload of a finished day
    // must not spend another counted POST — it reads the aggregates back from
    // the shared-cached read route (backend spec §4.4) to show fresh numbers.
    const stored = { date: DAY, won: 1, byGuesses: {} };
    const fresh = { date: DAY, won: 5, byGuesses: { '3': { plain: 2, hint: 0 } } };
    dbGet.mockResolvedValue({
      targetName: TARGET.name,
      guesses: [GUESS],
      hintsUsed: [],
      status: 'won',
      communityStats: stored,
    });
    fetchDailyStats.mockResolvedValue(fresh);

    const g = dailyGame();
    await g.load();
    await g.reportIfConcluded();

    expect(reportDailyResult).not.toHaveBeenCalled();
    expect(fetchDailyStats).toHaveBeenCalledWith(DAY);
    let s;
    g.subscribe((v) => (s = v));
    expect(s.communityStats).toEqual(fresh);
  });

  it('keeps the stored aggregates when the refresh read fails', async () => {
    const stored = { date: DAY, won: 1, byGuesses: {} };
    dbGet.mockResolvedValue({
      targetName: TARGET.name,
      guesses: [GUESS],
      hintsUsed: [],
      status: 'won',
      communityStats: stored,
    });
    fetchDailyStats.mockResolvedValue(null);

    const g = dailyGame();
    await g.load();
    await g.reportIfConcluded();

    let s;
    g.subscribe((v) => (s = v));
    expect(s.communityStats).toEqual(stored);
  });

  it('persists the returned aggregates so a later reload skips the sink', async () => {
    reportDailyResult.mockResolvedValue({ date: DAY, won: 1 });
    const g = dailyGame();
    await g.addGuess({ card: { name: TARGET.name, oracle_id: TARGET.oracle_id }, results: [] });

    const lastWrite = dbSet.mock.calls.at(-1)[1];
    expect(lastWrite.communityStats).toEqual({ date: DAY, won: 1 });
  });
});

describe('createGame hint mirror (survives a page teardown)', () => {
  const MIRROR_KEY = 'mtg:hints:v1';
  let store;

  beforeEach(() => {
    dbGet.mockReset();
    dbSet.mockReset();
    store = {};
    global.localStorage = {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => {
        store[k] = String(v);
      },
    };
  });

  afterEach(() => {
    delete global.localStorage;
  });

  it('writes the marker synchronously, even while the IDB write is stuck', () => {
    dbSet.mockReturnValue(new Promise(() => {}));
    const g = dailyGame();
    g.markHintUsed();
    expect(JSON.parse(store[MIRROR_KEY])).toEqual({ day: DAY, indices: [0] });
  });

  it('restores a hint whose IDB write never landed', async () => {
    dbGet.mockResolvedValue({
      targetName: TARGET.name,
      guesses: [GUESS],
      hintsUsed: [],
      status: 'playing',
    });
    store[MIRROR_KEY] = JSON.stringify({ day: DAY, indices: [1] });

    const g = dailyGame();
    let s;
    g.subscribe((v) => (s = v));
    await g.load();
    expect(s.hintsUsed).toEqual([1]);
  });

  it('restores a hint pressed before the first guess when nothing was saved', async () => {
    dbGet.mockResolvedValue(null);
    store[MIRROR_KEY] = JSON.stringify({ day: DAY, indices: [0] });

    const g = dailyGame();
    let s;
    g.subscribe((v) => (s = v));
    await g.load();
    expect(s.loaded).toBe(true);
    expect(s.hintsUsed).toEqual([0]);
  });

  it('unions the mirror with the saved markers without duplicating', async () => {
    dbGet.mockResolvedValue({
      targetName: TARGET.name,
      guesses: [GUESS],
      hintsUsed: [0],
      status: 'playing',
    });
    store[MIRROR_KEY] = JSON.stringify({ day: DAY, indices: [0, 1] });

    const g = dailyGame();
    let s;
    g.subscribe((v) => (s = v));
    await g.load();
    expect(s.hintsUsed).toEqual([0, 1]);
  });

  it('ignores a mirror from another day', async () => {
    dbGet.mockResolvedValue({
      targetName: TARGET.name,
      guesses: [GUESS],
      hintsUsed: [],
      status: 'playing',
    });
    store[MIRROR_KEY] = JSON.stringify({ day: '2026-12-16', indices: [1] });

    const g = dailyGame();
    let s;
    g.subscribe((v) => (s = v));
    await g.load();
    expect(s.hintsUsed).toEqual([]);
  });

  it('ignores the mirror when the saved game belongs to another target', async () => {
    dbGet.mockResolvedValue({
      targetName: 'Some Other Card',
      guesses: [GUESS],
      hintsUsed: [],
      status: 'playing',
    });
    store[MIRROR_KEY] = JSON.stringify({ day: DAY, indices: [1] });

    const g = dailyGame();
    let s;
    g.subscribe((v) => (s = v));
    await g.load();
    expect(s.hintsUsed).toEqual([]);
  });
});

describe('GameBoard hint press wiring', () => {
  it('records the hint before the page can navigate to Scryfall', () => {
    const board = readFileSync(
      new URL('../src/lib/components/GameBoard.svelte', import.meta.url),
      'utf8',
    );
    const handler = board.slice(board.indexOf('function onHintPress'));
    const body = handler.slice(0, handler.indexOf('}'));
    expect(body).toContain('markHintUsed');
    expect(body.indexOf('markHintUsed')).toBeLessThan(body.indexOf('window.open'));
  });

  it('records nothing when there is no search to open', () => {
    const board = readFileSync(
      new URL('../src/lib/components/GameBoard.svelte', import.meta.url),
      'utf8',
    );
    const handler = board.slice(board.indexOf('function onHintPress'));
    const body = handler.slice(0, handler.indexOf('}'));
    // A press that opens nothing must not count as a hint used.
    expect(body).toMatch(/if \(!url\) return;/);
    expect(body.indexOf('if (!url) return;')).toBeLessThan(body.indexOf('markHintUsed'));
  });
});
