import { writable } from 'svelte/store';
import { dbGet, dbSet } from '../storage/db.js';
import { mergeHintIndices, readHintMirror, writeHintMirror } from '../storage/hintMirror.js';
import { recordDailyResult } from '../storage/statsStore.js';
import { reportDailyResult, fetchDailyStats } from '../api/statsApi.js';
import { freshestStats } from './worldStats.js';
import { countMistakes } from './consistency.js';

/** Guesses per game. Six matches Wordle's rhythm; a bigger board got tedious. */
export const MAX_GUESSES = 6;

/**
 * Game-state store: guesses, remaining attempts, win/loss (spec §2, §10).
 * Games are persisted per UTC day so a mid-game tab close resumes exactly
 * where the player left off (§8).
 */
export function createGame({ dayKey, targetName, targetCard, baseHints = [] }) {
  const storageKey = `mtg:game:${dayKey}`;
  const initial = {
    targetName,
    guesses: [],
    hintsUsed: [],
    // Per-guess Scryfall match counts (index → number), filled in
    // asynchronously as each guess is made; a missing slot renders as "???".
    hintCounts: {},
    status: 'playing',
    loaded: false,
    communityStats: null,
  };
  const { subscribe, set, update } = writable(initial);

  async function persist(state) {
    await dbSet(storageKey, {
      targetName: state.targetName,
      guesses: state.guesses,
      hintsUsed: state.hintsUsed,
      hintCounts: state.hintCounts,
      status: state.status,
      // Kept so a reload of a concluded game doesn't re-POST: the day's
      // aggregates are already here (backend spec §1.1 targets 2 requests/day).
      communityStats: state.communityStats,
    });
  }

  return {
    subscribe,

    /** Load any persisted in-progress game. Resolves once loading finished. */
    async load() {
      const saved = await dbGet(storageKey);
      const matches = saved && saved.targetName === targetName && Array.isArray(saved.guesses);
      // The mirror is the only trace of a hint whose IDB write raced a
      // navigation (see storage/hintMirror.js). It is day-scoped, so it only
      // applies to the game it belongs to: a saved game for another target
      // means this day's record was replaced, and its indices would point at
      // rows that no longer exist.
      const mirrored = !saved || matches ? readHintMirror(dayKey) : [];
      if (matches) {
        set({
          targetName,
          guesses: saved.guesses,
          hintsUsed: mergeHintIndices(saved.hintsUsed, mirrored),
          hintCounts: saved.hintCounts ?? {},
          status: saved.status ?? 'playing',
          loaded: true,
          communityStats: saved.communityStats ?? null,
        });
      } else {
        // A hint pressed before the first guess can be the only write that
        // landed, so it still applies to a fresh game.
        update((s) => ({ ...s, loaded: true, hintsUsed: mergeHintIndices(s.hintsUsed, mirrored) }));
      }
    },

    /**
     * Add a guess. `entry` is { card, results } where results comes from
     * compareCards(). A daily result is recorded to stats exactly once the
     * game concludes.
     */
    async addGuess(entry) {
      let concluded = null;
      update((s) => {
        if (s.status !== 'playing') return s;
        if (s.guesses.some((g) => g.card.name === entry.card.name)) return s;
        const guesses = [...s.guesses, entry];
        const won = entry.card.oracle_id && entry.card.oracle_id === targetCard?.oracle_id;
        const status = won ? 'won' : guesses.length >= MAX_GUESSES ? 'lost' : 'playing';
        const next = { ...s, guesses, status };
        if (status !== 'playing') {
          concluded = {
            dayKey: dayKey,
            won: status === 'won',
            guesses: guesses.length,
            hintsUsed: s.hintsUsed?.length ?? 0,
            mistakes: countMistakes(guesses, targetCard, baseHints),
          };
        }
        persist(next);
        return next;
      });
      if (concluded) {
        await recordDailyResult(concluded.dayKey, concluded.won);
        const communityStats = await reportDailyResult({
          date: concluded.dayKey,
          outcome: concluded.won ? 'won' : 'lost',
          guesses: concluded.guesses,
          hintsUsed: concluded.hintsUsed,
          mistakes: concluded.mistakes,
        });
        update((s) => {
          if (s.status === 'playing' || !communityStats) return s;
          const next = { ...s, communityStats };
          persist(next);
          return next;
        });
      }
    },

    /**
     * Record the Scryfall match count for the guess at `index`. Called after
     * an async count resolves; a missing slot stays absent and renders "???".
     * The game may already be over by the time the count lands, so this is
     * allowed to update a concluded game too.
     */
    setHintCount(index, count) {
      if (index < 0) return;
      update((s) => {
        if (s.guesses[index] == null) return s;
        if (s.hintCounts?.[index] === count) return s;
        const next = { ...s, hintCounts: { ...s.hintCounts, [index]: count } };
        persist(next);
        return next;
      });
    },

    /**
     * Bring a concluded game's community aggregates up to date on load.
     *
     * A concluded game restored from storage whose aggregates never arrived
     * (the sink was down, or the tab closed before the response) is re-POSTed:
     * the report is idempotent server-side — a `(date, deviceId)` pair counts
     * once (§4.1) — so this only fills the gap. When the aggregates are already
     * stored, a reload must not spend another counted `POST`; it refreshes them
     * with the read-only `GET /api/stats/<date>` (backend spec §4.4), whose
     * 60-second shared cache keeps reloads off D1.
     */
    async reportIfConcluded() {
      let concluded = null;
      let refresh = false;
      update((s) => {
        if (s.status === 'playing') return s;
        refresh = !!s.communityStats;
        concluded = {
          dayKey: dayKey,
          won: s.status === 'won',
          guesses: s.guesses.length,
          hintsUsed: s.hintsUsed?.length ?? 0,
          mistakes: countMistakes(s.guesses, targetCard, baseHints),
        };
        return s;
      });
      if (!concluded) return;
      const communityStats = refresh
        ? await fetchDailyStats(concluded.dayKey)
        : await reportDailyResult({
            date: concluded.dayKey,
            outcome: concluded.won ? 'won' : 'lost',
            guesses: concluded.guesses,
            hintsUsed: concluded.hintsUsed,
            mistakes: concluded.mistakes,
          });
      if (!communityStats) return;
      update((s) => {
        if (s.status === 'playing') return s;
        const next = { ...s, communityStats: freshestStats(s.communityStats, communityStats) };
        persist(next);
        return next;
      });
    },

    /** Record that a hint was used before the next guess (persisted for reloads).
     *  The index is the guess about to be played, not the last one played, so a
     *  hint taken before the first guess is attributed to guess 0 rather than
     *  dropped. The share summary draws the marker on that row, which always
     *  exists because a hint cannot be taken after the final guess (the game
     *  has concluded, so the status guard above returns early).
     *
     *  The marker is mirrored synchronously before the async game persist:
     *  opening the hint can navigate this page away, and a write that loses
     *  that race leaves no trace (see `storage/hintMirror.js`). */
    markHintUsed() {
      update((s) => {
        if (s.status !== 'playing') return s;
        const guessIndex = s.guesses.length;
        if (s.hintsUsed.includes(guessIndex)) return s;
        const next = { ...s, hintsUsed: [...s.hintsUsed, guessIndex] };
        writeHintMirror(dayKey, next.hintsUsed);
        persist(next);
        return next;
      });
    },
  };
}
