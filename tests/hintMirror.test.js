import { describe, it, expect, afterEach } from 'vitest';
import {
  mergeHintIndices,
  readHintMirror,
  writeHintMirror,
} from '../src/lib/storage/hintMirror.js';

const DAY = '2026-12-17';
const KEY = 'mtg:hints:v1';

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

describe('mergeHintIndices', () => {
  it('unions, dedupes and sorts the indices', () => {
    expect(mergeHintIndices([2, 0], [0, 1])).toEqual([0, 1, 2]);
  });

  it('drops anything that is not a non-negative integer', () => {
    expect(mergeHintIndices([1, -1, 1.5, '2', null, undefined], 'nope')).toEqual([1]);
  });

  it('treats missing sources as empty', () => {
    expect(mergeHintIndices(undefined, null)).toEqual([]);
  });
});

describe('hint mirror', () => {
  it('reads back the markers written for the same day', () => {
    stubStorage();
    writeHintMirror(DAY, [1]);
    expect(readHintMirror(DAY)).toEqual([1]);
  });

  it('keeps the whole set, deduped', () => {
    stubStorage();
    writeHintMirror(DAY, [0, 2, 2]);
    expect(readHintMirror(DAY)).toEqual([0, 2]);
  });

  it('ignores a slot that belongs to another day', () => {
    stubStorage({ [KEY]: JSON.stringify({ day: '2026-12-16', indices: [0] }) });
    expect(readHintMirror(DAY)).toEqual([]);
  });

  it('treats malformed storage as missing', () => {
    stubStorage({ [KEY]: '{not json' });
    expect(readHintMirror(DAY)).toEqual([]);
  });

  it('treats a slot without a day or indices as missing', () => {
    stubStorage({ [KEY]: JSON.stringify({ indices: [0] }) });
    expect(readHintMirror(DAY)).toEqual([]);
    stubStorage({ [KEY]: JSON.stringify({ day: DAY }) });
    expect(readHintMirror(DAY)).toEqual([]);
  });

  it('swallows an unavailable localStorage', () => {
    expect(() => writeHintMirror(DAY, [0])).not.toThrow();
    expect(readHintMirror(DAY)).toEqual([]);

    global.localStorage = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
    };
    expect(() => writeHintMirror(DAY, [0])).not.toThrow();
    expect(readHintMirror(DAY)).toEqual([]);
  });
});
