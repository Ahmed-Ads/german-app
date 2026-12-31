// @ts-check
/**
 * tests/engine_state.test.js
 * Direct unit tests for src/engine/state.js (Stage 4c).
 * Pure state factory, hydration/sanitising and reset with injected
 * categories/config/today (no host globals, no storage, no Date).
 */
import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const {
  createInitialState,
  hydrateProgress,
  hydrateStats,
  hydrateStarred,
  hydrateSrs,
  resetState
} = require('../src/engine/state.js');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const CATEGORIES = [
  { id: 'obst', words: [{ id: 'obst.apfel' }, { id: 'obst.banane' }] },
  { id: 'zahlen', words: [{ id: 'zahlen.eins' }] }
];
const CONFIG = { progressModes: ['mcq', 'written'] };

describe('createInitialState', () => {
  it('returns the exact default state shape and fresh objects each call', () => {
    const a = createInitialState();
    const b = createInitialState();
    expect(a).toEqual({
      progress: {},
      stats: { lastDate: null, current: 0, longest: 0, totalAnswered: 0, totalCorrect: 0, todayCount: 0 },
      starred: new Set(),
      srs: {},
      goal: { target: 20, updatedAt: '' }
    });
    expect(a.progress).not.toBe(b.progress);
    expect(a.stats).not.toBe(b.stats);
    expect(a.starred).not.toBe(b.starred);
    expect(a.srs).not.toBe(b.srs);
    expect(a.goal).not.toBe(b.goal);
  });
});

describe('hydrateProgress(parsed, categories, config)', () => {
  it('maps non-object payloads to an empty object', () => {
    for (const bad of [null, undefined, [], 'x', 4, true]) {
      expect(hydrateProgress(bad, CATEGORIES, CONFIG)).toEqual({});
    }
  });

  it('keeps only known categories, configured modes/coreAcked, and clamps unlocked', () => {
    const parsed = {
      obst: {
        mcq: { unlocked: 99, counts: { 'obst.apfel': 3, '0': 2, retired: 5, 'obst.banane': -1, 'obst.apfel2': 1 } },
        written: { unlocked: -2, counts: [] },
        listen: { unlocked: 1, counts: { 'obst.apfel': 9 } },
        coreAcked: true
      },
      unknown: { mcq: { unlocked: 1, counts: {} } },
      zahlen: 'not-an-object'
    };
    expect(hydrateProgress(parsed, CATEGORIES, CONFIG)).toEqual({
      obst: {
        mcq: { unlocked: 2, counts: { 'obst.apfel': 3, '0': 2 } },
        written: { unlocked: 0, counts: {} },
        coreAcked: true
      }
    });
  });

  it('uses injected config.progressModes rather than any free global', () => {
    const parsed = { obst: { listen: { unlocked: 1, counts: {} }, mcq: { unlocked: 1, counts: {} } } };
    const out = hydrateProgress(parsed, CATEGORIES, { progressModes: ['listen'] });
    expect(Object.keys(out.obst)).toEqual(['listen']);
  });

  it('copies mode-level coreAcked only when present and keeps category coreAcked raw', () => {
    const out = hydrateProgress({
      obst: {
        mcq: { unlocked: 1, counts: {}, coreAcked: false },
        written: { unlocked: 1, counts: {} },
        coreAcked: { raw: true }
      }
    }, CATEGORIES, CONFIG);
    expect(out.obst.mcq.coreAcked).toBe(false);
    expect('coreAcked' in out.obst.written).toBe(false);
    expect(out.obst.coreAcked).toEqual({ raw: true });
  });

  it('is pure in a VM without PROGRESS_MODES or host globals', () => {
    const source = fs.readFileSync(path.join(ROOT, 'src', 'engine', 'state.js'), 'utf8') +
      '\n;globalThis.__out = hydrateProgress({ obst: { mcq: { unlocked: 1, counts: {} } } }, globalThis.__cats, { progressModes: ["mcq"] });';
    const sandbox = { __cats: CATEGORIES };
    vm.createContext(sandbox);
    vm.runInContext(source, sandbox);
    expect(sandbox.__out).toEqual({ obst: { mcq: { unlocked: 1, counts: {} } } });
  });
});

describe('hydrateStats(parsed)', () => {
  it('defaults invalid payloads and fields, clamps totalCorrect to totalAnswered', () => {
    const defaults = { lastDate: null, current: 0, longest: 0, totalAnswered: 0, totalCorrect: 0, todayCount: 0 };
    expect(hydrateStats(null)).toEqual(defaults);
    expect(hydrateStats([])).toEqual(defaults);
    expect(hydrateStats({
      lastDate: '',
      current: -1,
      longest: 2.5,
      totalAnswered: 3,
      totalCorrect: 9,
      todayCount: 4,
      extra: 'dropped'
    })).toEqual({ lastDate: '', current: 0, longest: 0, totalAnswered: 3, totalCorrect: 3, todayCount: 4 });
  });

  it('returns a fresh object and preserves valid non-negative integers', () => {
    const parsed = { lastDate: '2026-12-01', current: 2, longest: 4, totalAnswered: 10, totalCorrect: 8, todayCount: 3 };
    const out = hydrateStats(parsed);
    expect(out).toEqual(parsed);
    expect(out).not.toBe(parsed);
  });
});

describe('hydrateStarred(parsed, categories)', () => {
  it('keeps active dotted ids and migrates legacy cat_idx ids in first-seen order', () => {
    const out = hydrateStarred([
      'obst.banane', 'obst_0', 'obst.apfel', 'obst.apfel', 'zahlen_0',
      'unknown_0', 'obst_9', 'obst_x', 7, null, 'retired.word'
    ], CATEGORIES);
    expect(Array.from(out)).toEqual(['obst.banane', 'obst.apfel', 'zahlen.eins']);
  });

  it('returns an empty Set for non-array payloads', () => {
    expect(Array.from(hydrateStarred(null, CATEGORIES))).toEqual([]);
    expect(Array.from(hydrateStarred({}, CATEGORIES))).toEqual([]);
  });
});

describe('hydrateSrs(parsed, categories, today)', () => {
  it('normalises records, defaults dates to injected today, and drops invalid entries', () => {
    const out = hydrateSrs({
      'obst.apfel': { box: 4, lastDate: '2026-01-01', nextDate: '9999-12-31', extra: 1 },
      obst_1: { box: 9 },
      'zahlen.eins': { box: 2.5, lastDate: 4, nextDate: '' },
      'obst_9': { box: 1 },
      'retired.word': { box: 1 },
      'obst.banane': 'not-an-object'
    }, CATEGORIES, '2026-12-31');
    expect(out).toEqual({
      'obst.apfel': { box: 4, lastDate: '2026-01-01', nextDate: '9999-12-31' },
      'obst.banane': { box: 0, lastDate: '2026-12-31', nextDate: '2026-12-31' },
      'zahlen.eins': { box: 0, lastDate: '2026-12-31', nextDate: '' }
    });
  });

  it('returns an empty object for non-object payloads', () => {
    for (const bad of [null, undefined, [], 'x', 1]) {
      expect(hydrateSrs(bad, CATEGORIES, '2026-12-31')).toEqual({});
    }
  });
});

describe('resetState(state)', () => {
  it('replaces every sub-object while preserving the state reference', () => {
    const state = createInitialState();
    state.progress.obst = { mcq: { unlocked: 1, counts: {} } };
    state.stats.totalAnswered = 5;
    state.starred.add('obst.apfel');
    state.srs['obst.apfel'] = { box: 1, lastDate: 'a', nextDate: 'b' };
    state.goal = { target: 50, updatedAt: '2026-01-01T00:00:00.000Z' };
    const oldProgress = state.progress;
    const returned = resetState(state);
    expect(returned).toBe(state);
    expect(state).toEqual(createInitialState());
    expect(state.progress).not.toBe(oldProgress);
  });
});
