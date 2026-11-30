import { describe, it, expect } from 'vitest';
import { utcDateKey } from '../src/lib/game/dailySeed.js';

describe('utcDateKey', () => {
  it('uses UTC date only, ignoring local time zones', () => {
    // 2026-08-26T23:30:00-02:00 is 2026-08-27T01:30:00Z
    expect(utcDateKey(new Date('2026-08-26T23:30:00-02:00'))).toBe('2026-08-27');
    expect(utcDateKey(new Date('2026-08-26T12:00:00Z'))).toBe('2026-08-26');
  });

  it('formats as YYYY-MM-DD', () => {
    expect(utcDateKey(new Date('2026-01-05T00:00:00Z'))).toBe('2026-01-05');
  });
});
