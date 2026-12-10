// @ts-check
/**
 * tests/core_dates.test.js
 * Direct unit tests for src/core/dates.js (Stage 2, CommonJS tail).
 */
import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { todayStr, addDaysToStr, daysBetween } = require('../src/core/dates.js');

describe('todayStr', () => {
  it('returns the local calendar date as YYYY-MM-DD', () => {
    const now = new Date();
    const expected =
      now.getFullYear() + '-' +
      String(now.getMonth() + 1).padStart(2, '0') + '-' +
      String(now.getDate()).padStart(2, '0');
    expect(todayStr()).toBe(expected);
    expect(todayStr()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('addDaysToStr', () => {
  const cases = [
    ['2026-01-01', 0, '2026-01-01'],
    ['2026-01-01', 1, '2026-01-02'],
    ['2026-12-31', 1, '2027-01-01'],
    ['2026-12-31', -1, '2026-12-30'],
    ['2026-02-28', 1, '2026-03-01'],
    ['2024-02-28', 1, '2024-02-29'],
    ['2024-02-29', 1, '2024-03-01'],
    ['2026-03-28', 1, '2026-03-29'], // spring DST transition
    ['2026-10-24', 1, '2026-10-25'], // autumn DST transition
    ['2026-01-01', 365, '2027-01-01'],
    ['2026-01-01', -365, '2025-01-01']
  ];
  for (const [start, days, expected] of cases) {
    it(start + ' + ' + days + ' day(s) = ' + expected, () => {
      expect(addDaysToStr(start, days)).toBe(expected);
    });
  }

  it('round-trips through daysBetween for 1,000 consecutive offsets', () => {
    for (let i = -500; i <= 500; i++) {
      expect(daysBetween('2026-01-15', addDaysToStr('2026-01-15', i))).toBe(i);
    }
  });
});

describe('daysBetween', () => {
  const cases = [
    ['2026-05-10', '2026-05-10', 0],
    ['2026-03-28', '2026-03-29', 1],
    ['2026-10-24', '2026-10-25', 1],
    ['2026-02-28', '2026-03-01', 1],
    ['2026-12-31', '2027-01-01', 1],
    ['2024-02-28', '2024-03-01', 2],
    ['2026-01-01', '2026-01-31', 30],
    ['2025-01-01', '2026-01-01', 365],
    ['2026-01-02', '2026-01-01', -1]
  ];
  for (const [from, to, expected] of cases) {
    it(from + ' -> ' + to + ' = ' + expected, () => {
      expect(daysBetween(from, to)).toBe(expected);
    });
  }

  it('treats a missing date as 0 (legacy behaviour)', () => {
    expect(daysBetween(null, '2026-01-01')).toBe(0);
    expect(daysBetween('2026-01-01', undefined)).toBe(0);
    expect(daysBetween('', '')).toBe(0);
  });
});
