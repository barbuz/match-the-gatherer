import { describe, it, expect, afterEach } from 'vitest';
import {
  SHARE_MODE_KEY,
  normalizeShareMode,
  readShareMode,
  writeShareMode,
} from '../src/lib/storage/sharePreference.js';

function stubStorage(store = {}) {
  global.localStorage = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => {
      store[k] = String(v);
    },
  };
  return store;
}

afterEach(() => {
  delete global.localStorage;
});

describe('normalizeShareMode', () => {
  it('accepts the three link modes', () => {
    expect(normalizeShareMode('none')).toBe('none');
    expect(normalizeShareMode('normal')).toBe('normal');
    expect(normalizeShareMode('challenge')).toBe('challenge');
  });

  it('falls back for missing or unknown values', () => {
    expect(normalizeShareMode(undefined)).toBe('normal');
    expect(normalizeShareMode('bogus')).toBe('normal');
    expect(normalizeShareMode('bogus', 'challenge')).toBe('challenge');
  });
});

describe('share mode preference', () => {
  it('defaults to the supplied mode when nothing is stored', () => {
    stubStorage();
    expect(readShareMode()).toBe('normal');
    expect(readShareMode('challenge')).toBe('challenge');
  });

  it('reads back the stored choice', () => {
    stubStorage({ [SHARE_MODE_KEY]: 'none' });
    expect(readShareMode()).toBe('none');
  });

  it('normalizes an invalid stored value to the fallback', () => {
    stubStorage({ [SHARE_MODE_KEY]: 'bogus' });
    expect(readShareMode('challenge')).toBe('challenge');
  });

  it('persists a normalized choice', () => {
    const store = stubStorage();
    writeShareMode('challenge');
    expect(store[SHARE_MODE_KEY]).toBe('challenge');
    writeShareMode('bogus');
    expect(store[SHARE_MODE_KEY]).toBe('normal');
  });

  it('swallows unavailable storage', () => {
    expect(readShareMode('challenge')).toBe('challenge');
    expect(() => writeShareMode('none')).not.toThrow();

    global.localStorage = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
    };
    expect(readShareMode('challenge')).toBe('challenge');
    expect(() => writeShareMode('none')).not.toThrow();
  });
});
