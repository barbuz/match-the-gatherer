/**
 * The handoff to the hub's feedback page, and the game state that goes with it.
 *
 * The page can see the browser and the screen; it cannot see which day's puzzle
 * was running, which guesses were made, or what the board was doing when it
 * misbehaved. The board publishes that into `feedbackSnapshot` as it changes,
 * and the footer's link writes it out on the click — never on load, so the
 * feedback page never becomes a silent collector.
 *
 * The target is left out while the game is still running. A report is a report,
 * not a peek at the answer, and the page shows the text before it is sent.
 */
import { writable } from 'svelte/store';
import { APP_VERSION } from './version.js';

export const FEEDBACK_APP = 'match-the-gatherer';
export const FEEDBACK_URL = `https://barbuz.github.io/feedback/?app=${FEEDBACK_APP}`;

/** The same page asking for something rather than reporting a fault: no log. */
export const FEEDBACK_NOTE_URL = `${FEEDBACK_URL}&kind=note`;
export const ATTACHMENT_KEY = 'barbuz_feedback_attachment';

/** What the board publishes: null until it has something worth reporting. */
export const feedbackSnapshot = writable(null);

const say = (value) => (value === null || value === undefined || value === '' ? '—' : String(value));

/** One line per thing a bug report would otherwise have to guess at. */
export function buildGameReport(snapshot) {
  const s = snapshot ?? {};
  const lines = [
    'match the gatherer — game state',
    `Version: ${APP_VERSION}`,
    `Day: ${say(s.dayKey)} (UTC)`,
    `Phase: ${say(s.phase)} · card data: ${say(s.dataPhase)}`,
    `Status: ${say(s.status)} · ${s.guesses?.length ?? 0} of ${s.maxGuesses ?? 6} guesses used · ${s.hintsUsed ?? 0} hints`,
  ];
  if (s.error) lines.push(`Error: ${s.error}`);
  if (s.submitError) lines.push(`Submit error: ${s.submitError}`);
  // A finished game names its target; a running one must not.
  lines.push(`Target: ${s.targetName ? s.targetName : 'hidden while the game is running'}`);
  lines.push(`Guesses: ${s.guesses?.length ? s.guesses.join(', ') : 'none'}`);
  lines.push(`Backend: ${say(s.apiBase)}`);
  return lines.join('\n');
}

export function buildFeedbackAttachment(snapshot, at = Date.now()) {
  return {
    app: FEEDBACK_APP,
    at,
    version: `v${APP_VERSION}`,
    label: 'game state',
    text: buildGameReport(snapshot),
  };
}

/**
 * Write the attachment for the page to pick up. Storage that refuses the write
 * costs the report its details and nothing else, so the link still goes where
 * it was going.
 */
export function attachReport(snapshot, at = Date.now()) {
  try {
    localStorage.setItem(ATTACHMENT_KEY, JSON.stringify(buildFeedbackAttachment(snapshot, at)));
  } catch {
    /* private mode or a full quota: the report travels without the details */
  }
}
