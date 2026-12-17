import { describe, expect, it } from 'vitest';
import { formatDiagnosticLog } from '../src/lib/feedback.js';

const snapshot = {
  version: '1.2.3',
  day: '2026-12-17',
  target: 'Sol Ring',
  status: 'playing',
  guesses: 3,
  maxGuesses: 6,
  hints: 2,
  streak: { current: 4, best: 7, playedToday: false },
  cachedNames: 31200,
  fetchPhase: 'ready',
  loaded: true,
};

describe('formatDiagnosticLog', () => {
  it('names the build and the day', () => {
    const log = formatDiagnosticLog(snapshot);
    expect(log).toContain('v1.2.3');
    expect(log).toContain('Day: 2026-12-17 (UTC)');
  });

  it('carries the day puzzle and the counts that explain a report', () => {
    const log = formatDiagnosticLog(snapshot);
    expect(log).toContain('Target: Sol Ring');
    expect(log).toContain('Guesses: 3 of 6');
    expect(log).toContain('Hints used: 2');
    expect(log).toContain('Streak: 4 (best 7), played today: no');
  });

  it('says so before the board has set up', () => {
    const log = formatDiagnosticLog({
      ...snapshot,
      target: null,
      status: null,
      guesses: 0,
      hints: 0,
      streak: undefined,
      cachedNames: null,
      fetchPhase: null,
      loaded: false,
    });
    expect(log).toContain('Target: not loaded');
    expect(log).toContain('Status: not started');
    expect(log).toContain('Streak: 0 (best 0)');
    expect(log).toContain('Card list: not cached');
  });
});
