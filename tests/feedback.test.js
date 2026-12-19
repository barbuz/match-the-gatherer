import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  ATTACHMENT_KEY,
  FEEDBACK_NOTE_URL,
  FEEDBACK_URL,
  attachReport,
  buildFeedbackAttachment,
  buildGameReport,
} from '../src/lib/feedback.js';

const game = {
  dayKey: '2026-12-17',
  phase: 'ready',
  error: '',
  submitError: '',
  dataPhase: 'ready',
  status: 'playing',
  maxGuesses: 6,
  hintsUsed: 2,
  guesses: ['Grizzly Bears', 'Bear Cub'],
  targetName: null,
  apiBase: 'https://match-the-gatherer.barbuz.workers.dev',
};

describe('buildGameReport', () => {
  it('names the day, the phase and the backend', () => {
    const text = buildGameReport(game);
    expect(text).toContain('Day: 2026-12-17 (UTC)');
    expect(text).toContain('Phase: ready · card data: ready');
    expect(text).toContain('Backend: https://match-the-gatherer.barbuz.workers.dev');
  });

  it('counts the guesses and hints', () => {
    expect(buildGameReport(game)).toContain('Status: playing · 2 of 6 guesses used · 2 hints');
    expect(buildGameReport({ ...game, guesses: [], hintsUsed: 0 })).toContain(
      'Status: playing · 0 of 6 guesses used · 0 hints',
    );
  });

  it('keeps the target out while the game is running, and names it once it ends', () => {
    expect(buildGameReport(game)).toContain('Target: hidden while the game is running');
    expect(buildGameReport({ ...game, status: 'won', targetName: 'Grizzly Bears' })).toContain(
      'Target: Grizzly Bears',
    );
  });

  it('lists the guesses in the order they were made', () => {
    expect(buildGameReport(game)).toContain('Guesses: Grizzly Bears, Bear Cub');
    expect(buildGameReport({ ...game, guesses: [] })).toContain('Guesses: none');
  });

  it('reports a load failure and a failed guess lookup', () => {
    const text = buildGameReport({
      ...game,
      phase: 'error',
      error: 'Failed to fetch',
      submitError: 'Lookup failed: 503',
    });
    expect(text).toContain('Phase: error · card data: ready');
    expect(text).toContain('Error: Failed to fetch');
    expect(text).toContain('Submit error: Lookup failed: 503');
  });

  it('still says something useful before the board has published anything', () => {
    const text = buildGameReport(null);
    expect(text).toContain('match the gatherer — game state');
    expect(text).toContain('Day: — (UTC)');
    expect(text).toContain('Target: hidden while the game is running');
  });
});

describe('buildFeedbackAttachment', () => {
  it('carries the slug the page matches on, the label and the version', () => {
    const attachment = buildFeedbackAttachment(game, 1_700_000_000_000);
    expect(attachment.app).toBe('match-the-gatherer');
    expect(attachment.label).toBe('game state');
    expect(attachment.at).toBe(1_700_000_000_000);
    expect(attachment.version).toMatch(/^v\d+\.\d+\.\d+$/);
    expect(FEEDBACK_URL).toBe('https://barbuz.github.io/feedback/?app=match-the-gatherer');
  });

  it('asks for a note in the info overlay, and a report in the footer', () => {
    expect(FEEDBACK_NOTE_URL).toBe(
      'https://barbuz.github.io/feedback/?app=match-the-gatherer&kind=note'
    );
  });
});

describe('attachReport', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('leaves the attachment under the shared key', () => {
    const store = new Map();
    vi.stubGlobal('localStorage', { setItem: (key, value) => store.set(key, value) });

    attachReport(game);

    const written = JSON.parse(store.get(ATTACHMENT_KEY));
    expect(written.app).toBe('match-the-gatherer');
    expect(written.text).toContain('Guesses: Grizzly Bears, Bear Cub');
  });

  it('survives storage that refuses the write', () => {
    vi.stubGlobal('localStorage', {
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    });

    expect(() => attachReport(game)).not.toThrow();
  });
});
