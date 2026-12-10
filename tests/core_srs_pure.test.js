// @ts-check
/**
 * tests/core_srs_pure.test.js
 * Direct unit tests for src/core/srs-pure.js (Stage 2, CommonJS tail).
 */
import { describe, it, expect, afterEach } from 'vitest';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { AR_COUNTED, arCount, SRS_INTERVALS, isMasteredRecord, shuffle } =
  require('../src/core/srs-pure.js');

describe('SRS constants and predicates', () => {
  it('keeps the five Leitner boxes', () => {
    expect(SRS_INTERVALS).toEqual([1, 3, 7, 14, 30]);
  });

  it('recognises only the mastered sentinel record', () => {
    expect(isMasteredRecord({ box: 4, nextDate: '9999-12-31' })).toBe(true);
    expect(isMasteredRecord({ box: 3, nextDate: '9999-12-31' })).toBe(false);
    expect(isMasteredRecord({ box: 4, nextDate: '2026-01-01' })).toBe(false);
    expect(isMasteredRecord({ nextDate: '9999-12-31' })).toBe(false);
    expect(isMasteredRecord(null)).toBe(false);
    expect(isMasteredRecord(undefined)).toBe(false);
    expect(isMasteredRecord('9999-12-31')).toBe(false);
  });
});

describe('arCount: Arabic counted-noun agreement', () => {
  it('keeps the singular for 0, 1 and 11+', () => {
    expect(arCount(0, 'word')).toBe('0 كلمة');
    expect(arCount(1, 'word')).toBe('1 كلمة');
    expect(arCount(11, 'word')).toBe('11 كلمة');
    expect(arCount(31, 'word')).toBe('31 كلمة');
    expect(arCount(200, 'word')).toBe('200 كلمة');
  });

  it('uses the plural for 3-10 and the dual for 2', () => {
    expect(arCount(3, 'word')).toBe('3 كلمات');
    expect(arCount(10, 'word')).toBe('10 كلمات');
    expect(arCount(2, 'word')).toBe('كلمتان');
    expect(arCount(2, 'word', { obl: true })).toBe('كلمتين');
  });

  it('spells out one inside sentences', () => {
    expect(arCount(1, 'word', { one: true })).toBe('كلمة واحدة');
    expect(arCount(1, 'answer', { one: true })).toBe('إجابة واحدة');
    expect(arCount(1, 'day', { one: true })).toBe('يوم واحد');
  });

  it('agrees a trailing adjective', () => {
    expect(arCount(7, 'word', { adj: 'جميلة' })).toBe('7 كلمات جميلة');
    expect(arCount(31, 'word', { adj: 'جميلة' })).toBe('31 كلمة جميلة');
    expect(arCount(2, 'word', { adj: 'جميلة' })).toBe('كلمتان جميلتان');
    expect(arCount(2, 'word', { obl: true, adj: 'جميلة' })).toBe('كلمتين جميلتين');
  });

  it('covers answers and days', () => {
    expect(arCount(5, 'answer')).toBe('5 إجابات');
    expect(arCount(2, 'answer', { obl: true })).toBe('إجابتين');
    expect(arCount(4, 'day')).toBe('4 أيام');
    expect(arCount(2, 'day')).toBe('يومان');
    expect(arCount(30, 'day')).toBe('30 يوم');
  });

  it('normalises negative, string, fractional and invalid numbers', () => {
    expect(arCount(-3, 'word')).toBe('3 كلمات');
    expect(arCount('7', 'word')).toBe('7 كلمات');
    expect(arCount(1.9, 'word')).toBe('1 كلمة');
    expect(arCount(NaN, 'word')).toBe('0 كلمة');
  });

  it('exposes the three noun tables', () => {
    expect(Object.keys(AR_COUNTED).sort()).toEqual(['answer', 'day', 'word']);
  });
});

describe('shuffle', () => {
  const originalRandom = Math.random;
  afterEach(() => {
    Math.random = originalRandom;
  });

  it('does not mutate the input array', () => {
    const input = [1, 2, 3, 4, 5];
    const copy = input.slice();
    shuffle(input);
    expect(input).toEqual(copy);
  });

  it('is a deterministic Fisher-Yates when Math.random is pinned', () => {
    Math.random = () => 0;
    expect(shuffle([1, 2, 3, 4])).toEqual([2, 3, 4, 1]);
  });

  it('always returns a permutation of the input', () => {
    for (let i = 0; i < 200; i++) {
      const input = Array.from({ length: 12 }, (_, k) => k);
      const out = shuffle(input);
      expect(out).toHaveLength(input.length);
      expect(out.slice().sort((a, b) => a - b)).toEqual(input);
    }
  });
});
