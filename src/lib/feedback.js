import { get } from 'svelte/store';
import { APP_VERSION } from './version.js';
import { utcDateKey } from './game/dailySeed.js';
import { MAX_GUESSES } from './game/gameState.js';
import { calculateStreak } from './game/streak.js';
import { currentGame } from './game/currentGame.js';
import { dataStatus } from './stores/backgroundFetch.js';
import { getCachedNames } from './storage/dataCache.js';
import { getStats } from './storage/statsStore.js';

/** Must match the `?app=` slug on the hub's feedback page. */
export const FEEDBACK_APP = 'match-the-gatherer';
export const FEEDBACK_URL = `https://barbuz.github.io/feedback/?app=${FEEDBACK_APP}`;

const ATTACHMENT_KEY = 'barbuz_feedback_attachment';

/**
 * The log a report carries. "Same card as yesterday" and "my streak reset" are
 * unanswerable from a sentence alone; the day, the target and the counts are
 * what makes them checkable. The page adds the browser and screen size, so
 * they are not repeated here.
 */
export function formatDiagnosticLog(snapshot) {
  const streak = snapshot.streak ?? { current: 0, best: 0, playedToday: false };

  return [
    'match the gatherer — diagnostic log',
    `Build: v${snapshot.version}`,
    `Day: ${snapshot.day} (UTC)`,
    `Target: ${snapshot.target ?? 'not loaded'}`,
    `Status: ${snapshot.status ?? 'not started'}`,
    `Guesses: ${snapshot.guesses} of ${snapshot.maxGuesses}`,
    `Hints used: ${snapshot.hints}`,
    `Streak: ${streak.current} (best ${streak.best}), played today: ${streak.playedToday ? 'yes' : 'no'}`,
    `Card list: ${snapshot.cachedNames == null ? 'not cached' : `${snapshot.cachedNames} names cached`}` +
      `${snapshot.fetchPhase ? `, ${snapshot.fetchPhase}` : ''}`,
    `Game loaded: ${snapshot.loaded ? 'yes' : 'no'}`,
    '',
  ].join('\n');
}

export async function diagnosticSnapshot() {
  const current = get(currentGame);
  const state = current ? get(current.game) : null;
  const day = current?.dayKey ?? utcDateKey();
  const stats = await getStats().catch(() => null);
  const cache = await getCachedNames().catch(() => null);

  return {
    version: APP_VERSION,
    day,
    target: state?.targetName ?? null,
    status: state?.status ?? null,
    guesses: state?.guesses?.length ?? 0,
    maxGuesses: MAX_GUESSES,
    hints: state?.hintsUsed?.length ?? 0,
    streak: calculateStreak(stats ?? {}, day),
    cachedNames: cache?.names?.length ?? null,
    fetchPhase: get(dataStatus)?.phase ?? null,
    loaded: Boolean(state?.loaded),
  };
}

/**
 * Leave the log where `/feedback/` will find it, then let the link go. Called
 * on the click, never on load: the page only reads a log somebody has just
 * asked it to carry, and drops it after one use. A failure here must not cost
 * the reader the report, so it is swallowed.
 */
export async function writeFeedbackAttachment() {
  let text;
  try {
    text = formatDiagnosticLog(await diagnosticSnapshot());
  } catch {
    return;
  }

  try {
    localStorage.setItem(
      ATTACHMENT_KEY,
      JSON.stringify({
        app: FEEDBACK_APP,
        at: Date.now(),
        version: APP_VERSION,
        label: 'diagnostic log',
        text,
      }),
    );
  } catch {
    // Storage blocked: the report goes without a log.
  }
}
