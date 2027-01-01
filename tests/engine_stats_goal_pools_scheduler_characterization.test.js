/**
 * tests/engine_stats_goal_pools_scheduler_characterization.test.js
 *
 * Stage 4e-2 characterization net for the stats, goal-record, pool and
 * scheduler helpers:
 *   displayStreak, recordActivity, getTodayCount, creditMasteryIfNew,
 *   getDailyGoalRecord, learnedPool, difficultPool, pickQuestionIndex,
 *   getVerbConjPool, selectConjSession, computeConjMasteredCount.
 *
 * Runs the real production functions through createEngineSandbox. The suite
 * passed on the unchanged index.html before Stage 4e-2 moved the logic into
 * src/engine/stats.js, goal.js, pools.js and scheduler.js.
 */
import { describe, it, expect, vi } from 'vitest';
import {
  createEngineSandbox,
  FIXED_NOW_ISO,
  FIXED_TODAY
} from './helpers/load-save-sandbox.js';

const DAILY_GOAL_KEY = 'deutsch_daily_goal_v1';
const UPDATED_AT_KEY = 'deutsch_daily_goal_updated_at_v1';
const STATS_KEY = 'german-arabic-stats-v1';

const STATS0 = {
  lastDate: null,
  current: 0,
  longest: 0,
  totalAnswered: 0,
  totalCorrect: 0,
  todayCount: 0
};

function withRng(values, fn) {
  let i = 0;
  const spy = vi.spyOn(Math, 'random').mockImplementation(() => {
    if (i >= values.length) throw new Error('unexpected extra RNG draw');
    return values[i++];
  });
  try {
    const result = fn();
    expect(i, 'exact RNG draw count').toBe(values.length);
    return result;
  } finally {
    spy.mockRestore();
  }
}

describe('stats characterization: displayStreak', () => {
  const cases = [
    { name: 'no lastDate -> 0', stats: { ...STATS0 }, expected: 0 },
    { name: 'empty lastDate -> 0', stats: { ...STATS0, lastDate: '', current: 4 }, expected: 0 },
    { name: 'same day -> current', stats: { ...STATS0, lastDate: FIXED_TODAY, current: 4 }, expected: 4 },
    { name: 'yesterday -> current', stats: { ...STATS0, lastDate: '2026-01-14', current: 4 }, expected: 4 },
    { name: 'two days ago -> 0 (stored current untouched)', stats: { ...STATS0, lastDate: '2026-01-13', current: 4 }, expected: 0 },
    { name: 'future date (negative diff) is <= 1 -> current', stats: { ...STATS0, lastDate: '2026-01-16', current: 4 }, expected: 4 },
    { name: 'current 0 -> 0', stats: { ...STATS0, lastDate: FIXED_TODAY, current: 0 }, expected: 0 },
    { name: 'malformed lastDate -> daysBetween NaN -> 0', stats: { ...STATS0, lastDate: 'not-a-date', current: 4 }, expected: 0 }
  ];

  for (const c of cases) {
    it(c.name, () => {
      const sb = createEngineSandbox({ stats: c.stats });
      expect(sb.displayStreak()).toBe(c.expected);
      expect(sb.getStats()).toEqual(c.stats);
      expect(sb.events).toEqual([]);
    });
  }

  it('detects a one-day diff across a year boundary', () => {
    const sb = createEngineSandbox({
      nowMs: Date.UTC(2026, 0, 1, 12, 0, 0),
      stats: { ...STATS0, lastDate: '2025-12-31', current: 6 }
    });
    expect(sb.displayStreak()).toBe(6);
    expect(sb.getTodayCount()).toBe(0);
  });

  it('returns 0 once two calendar days have passed across a month boundary', () => {
    const sb = createEngineSandbox({
      nowMs: Date.UTC(2026, 2, 1, 12, 0, 0),
      stats: { ...STATS0, lastDate: '2026-02-27', current: 6 }
    });
    expect(sb.displayStreak()).toBe(0);
  });
});

describe('stats characterization: getTodayCount', () => {
  it('returns 0 when stats are missing or lastDate is not today', () => {
    expect(createEngineSandbox({ stats: null }).getTodayCount()).toBe(0);
    expect(createEngineSandbox({ stats: { ...STATS0, lastDate: '2026-01-14', todayCount: 7 } }).getTodayCount()).toBe(0);
    expect(createEngineSandbox({ stats: { ...STATS0, lastDate: null, todayCount: 7 } }).getTodayCount()).toBe(0);
  });

  it('returns todayCount for today, defaulting falsy values to 0', () => {
    expect(createEngineSandbox({ stats: { ...STATS0, lastDate: FIXED_TODAY, todayCount: 5 } }).getTodayCount()).toBe(5);
    expect(createEngineSandbox({ stats: { ...STATS0, lastDate: FIXED_TODAY, todayCount: 0 } }).getTodayCount()).toBe(0);
    expect(createEngineSandbox({ stats: { ...STATS0, lastDate: FIXED_TODAY, todayCount: undefined } }).getTodayCount()).toBe(0);
    expect(createEngineSandbox({ stats: { ...STATS0, lastDate: FIXED_TODAY, todayCount: -3 } }).getTodayCount()).toBe(-3);
  });

  it('does not read or write storage', () => {
    const sb = createEngineSandbox({ stats: { ...STATS0, lastDate: FIXED_TODAY, todayCount: 2 } });
    expect(sb.getTodayCount()).toBe(2);
    expect(sb.events).toEqual([]);
  });
});

describe('stats characterization: recordActivity', () => {
  it('first ever activity: increments counters, starts streak 1, saves then notifies', () => {
    const sb = createEngineSandbox({ stats: { ...STATS0 } });
    expect(sb.recordActivity(true)).toBeUndefined();

    expect(sb.getStats()).toEqual({
      lastDate: FIXED_TODAY,
      current: 1,
      longest: 1,
      totalAnswered: 1,
      totalCorrect: 1,
      todayCount: 0
    });
    expect(sb.events).toEqual([
      { target: 'persist', op: 'requestPersistentStorageOnce' },
      { target: 'persist', op: 'requestPersistentStorageOnce' },
      { target: 'timer', op: 'clearTimeout', id: null },
      { target: 'timer', op: 'setTimeout', id: 1, delay: 250 },
      { target: 'syncManager', op: 'notifyChange' }
    ]);
  });

  it('first ever wrong answer: totalAnswered 1, totalCorrect 0, streak still starts at 1', () => {
    const sb = createEngineSandbox({ stats: { ...STATS0 } });
    sb.recordActivity(false);
    expect(sb.getStats()).toEqual({
      lastDate: FIXED_TODAY,
      current: 1,
      longest: 1,
      totalAnswered: 1,
      totalCorrect: 0,
      todayCount: 0
    });
  });

  it('same-day activity keeps streak and todayCount, reschedules the debounce timer', async () => {
    const start = {
      lastDate: FIXED_TODAY,
      current: 3,
      longest: 5,
      totalAnswered: 10,
      totalCorrect: 7,
      todayCount: 2
    };
    const sb = createEngineSandbox({ stats: start });
    sb.recordActivity(false);

    expect(sb.getStats()).toEqual({
      lastDate: FIXED_TODAY,
      current: 3,
      longest: 5,
      totalAnswered: 11,
      totalCorrect: 7,
      todayCount: 2
    });
    expect(sb.events).toEqual([
      { target: 'persist', op: 'requestPersistentStorageOnce' },
      { target: 'persist', op: 'requestPersistentStorageOnce' },
      { target: 'timer', op: 'clearTimeout', id: null },
      { target: 'timer', op: 'setTimeout', id: 1, delay: 250 },
      { target: 'syncManager', op: 'notifyChange' }
    ]);

    sb.recordActivity(true);
    expect(sb.getStats().todayCount).toBe(2);
    expect(sb.getStats().totalCorrect).toBe(8);
    expect(sb.events.slice(5)).toEqual([
      { target: 'persist', op: 'requestPersistentStorageOnce' },
      { target: 'persist', op: 'requestPersistentStorageOnce' },
      { target: 'timer', op: 'clearTimeout', id: 1 },
      { target: 'timer', op: 'setTimeout', id: 2, delay: 250 },
      { target: 'syncManager', op: 'notifyChange' }
    ]);

    await Promise.all(sb.advance(250));
    expect(sb.store.get(STATS_KEY)).toBe(JSON.stringify({
      lastDate: FIXED_TODAY,
      current: 3,
      longest: 5,
      totalAnswered: 12,
      totalCorrect: 8,
      todayCount: 2
    }));
  });

  it('yesterday activity extends the streak and resets todayCount', () => {
    const sb = createEngineSandbox({
      stats: { ...STATS0, lastDate: '2026-01-14', current: 3, longest: 3, todayCount: 7 }
    });
    sb.recordActivity(true);
    expect(sb.getStats()).toEqual({
      lastDate: FIXED_TODAY,
      current: 4,
      longest: 4,
      totalAnswered: 1,
      totalCorrect: 1,
      todayCount: 0
    });
  });

  it('gap of two or more days resets current to 1 while keeping longest', () => {
    const sb = createEngineSandbox({
      stats: { ...STATS0, lastDate: '2026-01-13', current: 5, longest: 8, todayCount: 9 }
    });
    sb.recordActivity(false);
    expect(sb.getStats()).toEqual({
      lastDate: FIXED_TODAY,
      current: 1,
      longest: 8,
      totalAnswered: 1,
      totalCorrect: 0,
      todayCount: 0
    });
  });

  it('future lastDate is not diff === 1 and resets the streak just like a gap', () => {
    const sb = createEngineSandbox({
      stats: { ...STATS0, lastDate: '2026-01-16', current: 5, longest: 5, todayCount: 4 }
    });
    sb.recordActivity(true);
    expect(sb.getStats().current).toBe(1);
    expect(sb.getStats().longest).toBe(5);
    expect(sb.getStats().todayCount).toBe(0);
  });

  it('handles missing numeric counters as zero', () => {
    const sb = createEngineSandbox({ stats: { lastDate: null } });
    sb.recordActivity(true);
    expect(sb.getStats().totalAnswered).toBe(1);
    expect(sb.getStats().totalCorrect).toBe(1);
    expect(sb.getStats().current).toBe(1);
    expect(sb.getStats().longest).toBe(1);
    expect(sb.getStats().todayCount).toBe(0);
  });
});

describe('stats characterization: creditMasteryIfNew', () => {
  const CATS = [
    {
      id: 'obst',
      hasArticles: true,
      words: [
        { id: 'obst.apfel', a: 'der', n: 'Apfel' },
        { id: 'obst.banane', a: 'die', n: 'Banane' }
      ]
    }
  ];

  function makeDoc(order) {
    const mk = (name) => {
      let value = '';
      return {
        get textContent() { return value; },
        set textContent(v) {
          value = String(v);
          if (order) order.push(name + ':' + value);
        }
      };
    };
    const goalEl = mk('goal');
    const streakEl = mk('streak');
    return {
      goalEl,
      streakEl,
      document: {
        querySelector(sel) {
          if (sel === '#headGoalBtn .goal-num') return goalEl;
          if (sel === '#headStreakBtn .streak-num') return streakEl;
          return null;
        }
      }
    };
  }

  it('credits a new mastery: increments todayCount, saves, notifies, then refreshes the header', () => {
    const order = [];
    const doc = makeDoc(order);
    let sb;
    const syncManager = {
      notifyChange() {
        order.push('notify');
        sb.record({ target: 'syncManager', op: 'notifyChange' });
      }
    };
    sb = createEngineSandbox({
      categories: CATS,
      progress: {},
      stats: { ...STATS0, lastDate: FIXED_TODAY, current: 2, longest: 2, todayCount: 0 },
      document: doc.document,
      syncManager
    });

    expect(sb.creditMasteryIfNew('obst', 'written', 0)).toBeUndefined();

    expect(sb.getStats().todayCount).toBe(1);
    expect(sb.events).toEqual([
      { target: 'persist', op: 'requestPersistentStorageOnce' },
      { target: 'timer', op: 'clearTimeout', id: null },
      { target: 'timer', op: 'setTimeout', id: 1, delay: 250 },
      { target: 'syncManager', op: 'notifyChange' },
      { target: 'appStorage', op: 'get', key: DAILY_GOAL_KEY }
    ]);
    expect(order).toEqual(['notify', 'goal:1/20', 'streak:2']);
  });

  it('does not credit when the word is already mastered in another mode', () => {
    const order = [];
    const doc = makeDoc(order);
    let sb;
    const syncManager = {
      notifyChange() { order.push('notify'); }
    };
    sb = createEngineSandbox({
      categories: CATS,
      progress: { obst: { written: { unlocked: 2, counts: { 'obst.apfel': 10 } } } },
      stats: { ...STATS0, lastDate: FIXED_TODAY, todayCount: 3 },
      document: doc.document,
      syncManager
    });

    expect(sb.creditMasteryIfNew('obst', 'mcq', 0)).toBeUndefined();
    expect(sb.getStats().todayCount).toBe(3);
    expect(sb.events).toEqual([]);
    expect(order).toEqual([]);
    expect(doc.goalEl.textContent).toBe('');
  });

  it('checks every other mode with its own threshold (article 8, conj 5)', () => {
    const cats = [
      {
        id: 'verben',
        hasArticles: false,
        words: [{ id: 'verben.gehen', n: 'gehen' }]
      }
    ];
    // article at 8 suppresses mcq even though mcq threshold is 10
    const articleMastered = createEngineSandbox({
      categories: [{ id: 'obst', hasArticles: true, words: [{ id: 'obst.apfel' }] }],
      progress: { obst: { article: { unlocked: 1, counts: { 'obst.apfel': 8 } } } },
      stats: { ...STATS0, lastDate: FIXED_TODAY }
    });
    articleMastered.creditMasteryIfNew('obst', 'mcq', 0);
    expect(articleMastered.getStats().todayCount).toBe(0);

    const articleBelow = createEngineSandbox({
      categories: [{ id: 'obst', hasArticles: true, words: [{ id: 'obst.apfel' }] }],
      progress: { obst: { article: { unlocked: 1, counts: { 'obst.apfel': 7 } } } },
      stats: { ...STATS0, lastDate: FIXED_TODAY }
    });
    articleBelow.creditMasteryIfNew('obst', 'mcq', 0);
    expect(articleBelow.getStats().todayCount).toBe(1);

    const conjMastered = createEngineSandbox({
      categories: cats,
      progress: { verben: { conj: { unlocked: 1, counts: { 'verben.gehen': 5 } } } },
      stats: { ...STATS0, lastDate: FIXED_TODAY }
    });
    conjMastered.creditMasteryIfNew('verben', 'mcq', 0);
    expect(conjMastered.getStats().todayCount).toBe(0);

    const conjBelow = createEngineSandbox({
      categories: cats,
      progress: { verben: { conj: { unlocked: 1, counts: { 'verben.gehen': 4 } } } },
      stats: { ...STATS0, lastDate: FIXED_TODAY }
    });
    conjBelow.creditMasteryIfNew('verben', 'mcq', 0);
    expect(conjBelow.getStats().todayCount).toBe(1);
  });

  it('does not check the same mode as the one being credited', () => {
    const sb = createEngineSandbox({
      categories: CATS,
      progress: { obst: { written: { unlocked: 2, counts: { 'obst.apfel': 10 } } } },
      stats: { ...STATS0, lastDate: FIXED_TODAY }
    });
    sb.creditMasteryIfNew('obst', 'written', 0);
    expect(sb.getStats().todayCount).toBe(1);
  });

  it('shifts a numeric fourth argument into th when th is undefined', () => {
    const sb = createEngineSandbox({
      categories: CATS,
      progress: { obst: { written: { unlocked: 2, counts: { 'obst.apfel': 10 } } } },
      stats: { ...STATS0, lastDate: FIXED_TODAY }
    });
    // wid = 10 must shift to th = 10, resolve wid from idx (obst.apfel), and be blocked
    sb.creditMasteryIfNew('obst', 'mcq', 0, 10);
    expect(sb.getStats().todayCount).toBe(0);
  });

  it('does not shift when th is provided, so a numeric wid is used verbatim', () => {
    const sb = createEngineSandbox({
      categories: CATS,
      progress: { obst: { written: { unlocked: 2, counts: { 'obst.apfel': 10 } } } },
      stats: { ...STATS0, lastDate: FIXED_TODAY }
    });
    // wid = 10 is kept as the wordId; no other-mode record for key "10", so it credits
    sb.creditMasteryIfNew('obst', 'mcq', 0, 10, 10);
    expect(sb.getStats().todayCount).toBe(1);
  });

  it('uses an explicit string wid instead of resolving idx', () => {
    const sb = createEngineSandbox({
      categories: CATS,
      progress: { obst: { article: { unlocked: 2, counts: { 'obst.banane': 8 } } } },
      stats: { ...STATS0, lastDate: FIXED_TODAY }
    });
    // idx 0 would resolve obst.apfel, but explicit wid points at mastered obst.banane
    sb.creditMasteryIfNew('obst', 'mcq', 0, 'obst.banane');
    expect(sb.getStats().todayCount).toBe(0);
  });

  it('no-ops when no wordId can be resolved', () => {
    const sb = createEngineSandbox({
      categories: CATS,
      progress: {},
      stats: { ...STATS0, lastDate: FIXED_TODAY }
    });
    sb.creditMasteryIfNew('obst', 'mcq', 99);
    sb.creditMasteryIfNew('missing', 'mcq', 0);
    expect(sb.getStats().todayCount).toBe(0);
    expect(sb.events).toEqual([]);
  });

  it('treats a falsy string wid as absent and resolves the word from idx', () => {
    const sb = createEngineSandbox({
      categories: CATS,
      progress: {},
      stats: { ...STATS0, lastDate: FIXED_TODAY }
    });
    sb.creditMasteryIfNew('obst', 'mcq', 0, '');
    expect(sb.getStats().todayCount).toBe(1);
  });

  it('credits when the category has no progress object yet', () => {
    const sb = createEngineSandbox({
      categories: CATS,
      progress: {},
      stats: { ...STATS0, lastDate: FIXED_TODAY }
    });
    sb.creditMasteryIfNew('obst', 'article', 1);
    expect(sb.getStats().todayCount).toBe(1);
  });
});

describe('goal characterization: getDailyGoalRecord', () => {
  it('reads goal then updatedAt and returns the two-field record with no writes', () => {
    const sb = createEngineSandbox({
      store: { [DAILY_GOAL_KEY]: '50', [UPDATED_AT_KEY]: '2026-01-10T08:00:00.000Z' }
    });
    expect(sb.getDailyGoalRecord()).toEqual({
      target: 50,
      updatedAt: '2026-01-10T08:00:00.000Z'
    });
    expect(sb.events).toEqual([
      { target: 'appStorage', op: 'get', key: DAILY_GOAL_KEY },
      { target: 'appStorage', op: 'get', key: UPDATED_AT_KEY }
    ]);
    expect(sb.writes()).toEqual([]);
  });

  it('defaults missing/invalid goal and missing timestamp independently', () => {
    expect(createEngineSandbox().getDailyGoalRecord()).toEqual({ target: 20, updatedAt: '' });
    expect(createEngineSandbox({ store: { [DAILY_GOAL_KEY]: '4' } }).getDailyGoalRecord())
      .toEqual({ target: 20, updatedAt: '' });
    expect(createEngineSandbox({ store: { [DAILY_GOAL_KEY]: '200', [UPDATED_AT_KEY]: '0' } }).getDailyGoalRecord())
      .toEqual({ target: 200, updatedAt: '0' });
  });

  it('returns defaults when the reads throw', () => {
    const sb = createEngineSandbox({
      store: { [DAILY_GOAL_KEY]: '50', [UPDATED_AT_KEY]: 'ts' },
      appStorageGetThrows: true
    });
    expect(sb.getDailyGoalRecord()).toEqual({ target: 20, updatedAt: '' });
    expect(sb.writes()).toEqual([]);
  });

  it('setDailyGoal updates engine.state.goal target and timestamp following the priority rules', () => {
    const custom = createEngineSandbox();
    custom.setDailyGoal(55, false, '2025-05-05T05:05:05.000Z');
    expect(custom.getGoalState()).toEqual({ target: 55, updatedAt: '2025-05-05T05:05:05.000Z' });

    const preserved = createEngineSandbox();
    preserved.setDailyGoal(60, true);
    expect(preserved.getGoalState()).toEqual({ target: 60, updatedAt: '' });

    const now = createEngineSandbox();
    now.setDailyGoal(70);
    expect(now.getGoalState()).toEqual({ target: 70, updatedAt: FIXED_NOW_ISO });

    const emptyCustom = createEngineSandbox();
    emptyCustom.setDailyGoal(80, true, '');
    expect(emptyCustom.getGoalState()).toEqual({ target: 80, updatedAt: '' });
  });
});

describe('pools characterization: learnedPool', () => {
  const CATS = [
    {
      id: 'obst',
      hasArticles: true,
      words: [
        { id: 'obst.a' },
        { id: 'obst.b' },
        { id: 'obst.c' },
        { id: 'obst.d' }
      ]
    },
    {
      id: 'zahlen',
      hasArticles: false,
      words: [
        { id: 'zahlen.eins' },
        { id: 'zahlen.zwei' }
      ]
    }
  ];
  const MASTERED = { box: 4, lastDate: '2026-01-01', nextDate: '9999-12-31' };

  it('returns exact shape and order across categories, words and source modes', () => {
    const sb = createEngineSandbox({
      categories: CATS,
      progress: {
        obst: {
          written: { unlocked: 4, counts: { 'obst.a': 1, 'obst.b': 2 } },
          mcq: { unlocked: 4, counts: { 'obst.a': 3, 'obst.b': 1, 'obst.d': 0 } },
          article: { unlocked: 4, counts: { 'obst.a': 1, 'obst.c': 0 } }
        },
        zahlen: {
          mcq: { unlocked: 2, counts: { 'zahlen.zwei': 1 } },
          article: { unlocked: 2, counts: { 'zahlen.eins': 5 } }
        }
      },
      srs: { 'obst.c': MASTERED }
    });

    expect(sb.learnedPool()).toEqual([
      { catId: 'obst', idx: 0, sources: ['mcq', 'written', 'article'] },
      { catId: 'obst', idx: 1, sources: ['mcq', 'written'] },
      { catId: 'zahlen', idx: 1, sources: ['mcq'] }
    ]);
    expect(sb.events).toEqual([]);
  });

  it('skips categories with no progress entry and tolerates missing counts maps', () => {
    const sb = createEngineSandbox({
      categories: CATS,
      progress: {
        obst: { mcq: {}, written: { unlocked: 2 }, article: { counts: null } },
        zahlen: { mcq: { counts: { 'zahlen.eins': 1 } } }
      }
    });
    expect(sb.learnedPool()).toEqual([
      { catId: 'zahlen', idx: 0, sources: ['mcq'] }
    ]);
  });

  it('skips words without an id even if counts has an empty key', () => {
    const cats = [
      { id: 'c', hasArticles: false, words: [{ n: 'no id' }, { id: 'c.ok' }] }
    ];
    const sb = createEngineSandbox({
      categories: cats,
      progress: { c: { mcq: { unlocked: 2, counts: { '': 5, 'c.ok': 1 } } } }
    });
    expect(sb.learnedPool()).toEqual([{ catId: 'c', idx: 1, sources: ['mcq'] }]);
  });

  it('uses article only for noun categories regardless of progress keys', () => {
    const sb = createEngineSandbox({
      categories: CATS,
      progress: {
        zahlen: { article: { unlocked: 2, counts: { 'zahlen.eins': 3 } } }
      }
    });
    expect(sb.learnedPool()).toEqual([]);
  });

  it('returns an empty pool with empty progress', () => {
    const sb = createEngineSandbox({ categories: CATS, progress: {} });
    expect(sb.learnedPool()).toEqual([]);
  });
});

describe('pools characterization: difficultPool', () => {
  const CATS = [
    {
      id: 'obst',
      hasArticles: true,
      words: [
        { id: 'obst.a' },
        { id: 'obst.b' },
        { id: 'obst.c' }
      ]
    },
    {
      id: 'zahlen',
      hasArticles: false,
      words: [
        { id: 'zahlen.eins' },
        { id: 'zahlen.zwei' }
      ]
    }
  ];
  const MASTERED = { box: 4, lastDate: '2026-01-01', nextDate: '9999-12-31' };

  it('returns exact shape, drops unknown ids, and sorts by count/th ascending stably', () => {
    const sb = createEngineSandbox({
      categories: CATS,
      progress: {
        obst: {
          mcq: {
            unlocked: 3,
            counts: {
              'obst.a': 4,
              'obst.gone': 1,
              'obst.b': 9,
              'obst.c': 0
            }
          }
        },
        zahlen: {
          mcq: {
            unlocked: 2,
            counts: { 'zahlen.zwei': 4, 'zahlen.eins': 9 }
          }
        }
      },
      srs: { 'obst.b': MASTERED }
    });

    expect(sb.difficultPool('mcq')).toEqual([
      { catId: 'obst', idx: 2, count: 0, th: 10 },
      { catId: 'obst', idx: 0, count: 4, th: 10 },
      { catId: 'zahlen', idx: 1, count: 4, th: 10 },
      { catId: 'zahlen', idx: 0, count: 9, th: 10 }
    ]);
    expect(sb.events).toEqual([]);
  });

  it('skips categories without hasArticles in article mode only', () => {
    const sb = createEngineSandbox({
      categories: CATS,
      progress: {
        obst: { article: { unlocked: 3, counts: { 'obst.a': 8, 'obst.b': 2 } } },
        zahlen: { article: { unlocked: 2, counts: { 'zahlen.eins': 1 } } }
      }
    });
    expect(sb.difficultPool('article')).toEqual([
      { catId: 'obst', idx: 1, count: 2, th: 8 }
    ]);
  });

  it('uses mode thresholds and tolerates missing mode/counts objects', () => {
    const sb = createEngineSandbox({
      categories: CATS,
      progress: {
        obst: {
          conj: { unlocked: 3, counts: { 'obst.a': 4, 'obst.b': 5 } },
          written: { unlocked: 3 },
          listen: { unlocked: 3, counts: null }
        }
      }
    });
    expect(sb.difficultPool('conj')).toEqual([
      { catId: 'obst', idx: 0, count: 4, th: 5 }
    ]);
    expect(sb.difficultPool('written')).toEqual([]);
    expect(sb.difficultPool('listen')).toEqual([]);
  });

  it('includes words knocked down to 0 and uses fallback threshold 8 for unknown modes', () => {
    const sb = createEngineSandbox({
      categories: CATS,
      progress: {
        obst: { weird: { unlocked: 3, counts: { 'obst.a': 0, 'obst.b': 7, 'obst.c': 8 } } }
      }
    });
    expect(sb.difficultPool('weird')).toEqual([
      { catId: 'obst', idx: 0, count: 0, th: 8 },
      { catId: 'obst', idx: 1, count: 7, th: 8 }
    ]);
  });

  it('returns empty with no progress', () => {
    const sb = createEngineSandbox({ categories: CATS, progress: {} });
    expect(sb.difficultPool('mcq')).toEqual([]);
  });
});

describe('scheduler characterization: getVerbConjPool', () => {
  const CATS = [
    {
      id: 'verben',
      hasArticles: false,
      words: [
        { id: 'verben.a' },
        { id: 'verben.b' },
        { id: 'verben.c' },
        { id: 'verben.d' },
        { id: 'verben.e' },
        { n: 'no id' }
      ]
    }
  ];

  it('returns indices unlocked in mcq/written/listen only, in word order', () => {
    const sb = createEngineSandbox({
      categories: CATS,
      progress: {
        verben: {
          article: { counts: { 'verben.a': 2 } },
          plural: { counts: { 'verben.a': 2 } },
          conj: { counts: { 'verben.a': 2 } },
          mcq: { counts: { 'verben.b': 0, 'verben.d': 1, '': 5 } },
          written: { counts: { 'verben.c': 1, 'verben.b': 3 } },
          listen: { counts: { 'verben.e': 1 } }
        }
      }
    });
    expect(sb.getVerbConjPool()).toEqual([1, 2, 3, 4]);
    expect(sb.events).toEqual([]);
  });

  it('returns empty when verben progress or category is missing or malformed', () => {
    expect(createEngineSandbox({ categories: CATS, progress: {} }).getVerbConjPool()).toEqual([]);
    expect(createEngineSandbox({ categories: CATS, progress: { verben: null } }).getVerbConjPool()).toEqual([]);
    expect(createEngineSandbox({ categories: [{ id: 'obst', words: [] }], progress: { verben: {} } }).getVerbConjPool()).toEqual([]);
    expect(createEngineSandbox({ categories: [{ id: 'verben', words: null }], progress: { verben: {} } }).getVerbConjPool()).toEqual([]);
  });

  it('ignores mode entries with missing counts maps', () => {
    const sb = createEngineSandbox({
      categories: CATS,
      progress: { verben: { mcq: {}, written: { counts: null }, listen: { counts: { 'verben.e': 1 } } } }
    });
    expect(sb.getVerbConjPool()).toEqual([4]);
  });
});

describe('scheduler characterization: selectConjSession', () => {
  it('returns empty for non-arrays or pools with fewer than 3 items without drawing rng or counting', () => {
    const fn = vi.fn(() => 0);
    const spy = vi.spyOn(Math, 'random');
    try {
      for (const bad of [null, undefined, 'abc', {}, [], [1], [1, 2]]) {
        expect(createEngineSandbox().selectConjSession(bad, fn, 10)).toEqual([]);
      }
      expect(fn).not.toHaveBeenCalled();
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it('sorts by count then rnd and slices maxCount', () => {
    const log = [];
    const counts = { 0: 5, 1: 2, 2: 2 };
    const sb = createEngineSandbox();
    const result = withRng([0.3, 0.8, 0.1], () => sb.selectConjSession(
      [0, 1, 2],
      (idx) => { log.push('count:' + idx); return counts[idx]; },
      10
    ));
    expect(result).toEqual([2, 1, 0]);
    expect(log).toEqual(['count:0', 'count:1', 'count:2']);
  });

  it('pins the exact per-item count-then-rnd interleaving order', () => {
    const log = [];
    const sb = createEngineSandbox();
    let rngIndex = 0;
    const randoms = [0.7, 0.1, 0.4];
    const spy = vi.spyOn(Math, 'random').mockImplementation(() => {
      log.push('rnd');
      return randoms[rngIndex++];
    });
    let result;
    try {
      result = sb.selectConjSession(
        [4, 5, 6],
        (idx) => { log.push('count:' + idx); return 0; },
        10
      );
      expect(rngIndex).toBe(3);
    } finally {
      spy.mockRestore();
    }
    expect(result).toEqual([5, 6, 4]);
    expect(log).toEqual([
      'count:4', 'rnd',
      'count:5', 'rnd',
      'count:6', 'rnd'
    ]);
  });

  it('maxCount limits only the result, never the rng draw count', () => {
    const sb = createEngineSandbox();
    const result = withRng([0.5, 0.4, 0.3, 0.2, 0.1], () => sb.selectConjSession(
      [10, 11, 12, 13, 14],
      () => 0,
      2
    ));
    expect(result).toEqual([14, 13]);

    const all = withRng([0.5, 0.4, 0.3, 0.2, 0.1], () => sb.selectConjSession(
      [10, 11, 12, 13, 14],
      () => 0,
      100
    ));
    expect(all).toEqual([14, 13, 12, 11, 10]);
  });

  it('defaults maxCount to 10 while drawing for every pool item', () => {
    const sb = createEngineSandbox();
    const pool = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    const values = pool.map((i) => i / 20);
    const result = withRng(values, () => sb.selectConjSession(pool, () => 0));
    expect(result).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it('uses getWordCount(verben, conj, idx) when getCountFn is omitted or not a function, seeding the mode on read', () => {
    const cats = [
      {
        id: 'verben',
        hasArticles: false,
        words: [{ id: 'verben.a' }, { id: 'verben.b' }, { id: 'verben.c' }]
      }
    ];
    for (const missingFn of [undefined, null, 42]) {
      const sb = createEngineSandbox({ categories: cats, progress: {} });
      const result = withRng([0.5, 0.1, 0.8], () => sb.selectConjSession([0, 1, 2], missingFn));
      expect(result).toEqual([1, 0, 2]);
      expect(sb.getProgress().verben.conj).toEqual({ unlocked: 3, counts: {}, coreAcked: false });
      expect(sb.events).toEqual([]);
    }
  });

  it('uses existing conj counts when the default getCountFn is selected', () => {
    const cats = [
      {
        id: 'verben',
        hasArticles: false,
        words: [{ id: 'verben.a' }, { id: 'verben.b' }, { id: 'verben.c' }]
      }
    ];
    const sb = createEngineSandbox({
      categories: cats,
      progress: {
        verben: {
          conj: { unlocked: 3, counts: { 'verben.a': 4, 'verben.b': 0, 'verben.c': 2 } }
        }
      }
    });
    const result = withRng([0.9, 0.9, 0.9], () => sb.selectConjSession([0, 1, 2]));
    expect(result).toEqual([1, 2, 0]);
  });
});

describe('scheduler characterization: computeConjMasteredCount', () => {
  const CATS = [
    {
      id: 'verben',
      hasArticles: false,
      words: [
        { id: 'verben.a' },
        { id: 'verben.b' },
        { id: 'verben.c' },
        { id: 'verben.d' }
      ]
    }
  ];

  it('counts words whose conj count is >= 5 (unknown fallback does not apply)', () => {
    const sb = createEngineSandbox({
      categories: CATS,
      progress: {
        verben: {
          conj: {
            unlocked: 4,
            counts: { 'verben.a': 4, 'verben.b': 5, 'verben.c': 10, 'verben.d': 6 }
          }
        }
      }
    });
    expect(sb.computeConjMasteredCount()).toBe(3);
    expect(sb.events).toEqual([]);
  });

  it('seeds progress.verben.conj through getWordCount on a fresh state without saving', () => {
    const sb = createEngineSandbox({ categories: CATS, progress: {} });
    expect(sb.computeConjMasteredCount()).toBe(0);
    expect(sb.getProgress().verben.conj).toEqual({ unlocked: 4, counts: {}, coreAcked: false });
    expect(sb.events).toEqual([]);
  });

  it('returns 0 when the verben category is missing or malformed', () => {
    expect(createEngineSandbox({ categories: [{ id: 'obst', words: [] }], progress: {} }).computeConjMasteredCount()).toBe(0);
    expect(createEngineSandbox({ categories: [{ id: 'verben', words: null }], progress: {} }).computeConjMasteredCount()).toBe(0);
  });
});

describe('scheduler characterization: pickQuestionIndex', () => {
  const CATS = [
    {
      id: 'obst',
      hasArticles: true,
      words: [
        { id: 'obst.a' },
        { id: 'obst.b' },
        { id: 'obst.c' },
        { id: 'obst.d' },
        { id: 'obst.e' }
      ]
    },
    { id: 'leer', hasArticles: false, words: [] }
  ];

  function makeSb(progress, categories = CATS) {
    return createEngineSandbox({ categories, progress });
  }

  it('returns null with zero rng draws when there are no active or mastered words', () => {
    const sb = makeSb({});
    const result = withRng([], () => sb.pickQuestionIndex('leer', 'mcq'));
    expect(result).toBeNull();
    expect(sb.getProgress().leer.mcq).toEqual({ unlocked: 0, counts: {}, coreAcked: false });
    expect(sb.events).toEqual([]);
  });

  it('20% roll branch: two draws (roll then index), filters lastIdx only when mastered pool > 1', () => {
    // index 0 mastered, index 1 active (3), index 2 mastered, index 3 active (3)
    const progress = {
      obst: { mcq: { unlocked: 4, counts: { 'obst.a': 10, 'obst.b': 3, 'obst.c': 10, 'obst.d': 3 } } }
    };
    const sb = makeSb(progress);
    const picked = withRng([0.1, 0.75], () => sb.pickQuestionIndex('obst', 'mcq', 0));
    expect(picked).toEqual({ idx: 2, review: true });

    const noLast = makeSb(progress);
    const picked2 = withRng([0.199, 0.4], () => noLast.pickQuestionIndex('obst', 'mcq'));
    // mastered [0,2]; floor(0.4*2)=0 -> idx 0
    expect(picked2).toEqual({ idx: 0, review: true });

    const singleMastered = makeSb({
      obst: { mcq: { unlocked: 2, counts: { 'obst.a': 10, 'obst.b': 3 } } }
    });
    const picked3 = withRng([0.0, 0.9], () => singleMastered.pickQuestionIndex('obst', 'mcq', 0));
    expect(picked3).toEqual({ idx: 0, review: true });
  });

  it('roll >= 0.2 falls through to active: 2 draws, boundary 0.2 is not review', () => {
    const progress = {
      obst: { mcq: { unlocked: 4, counts: { 'obst.a': 10, 'obst.b': 3, 'obst.c': 10, 'obst.d': 3 } } }
    };
    const sb = makeSb(progress);
    const picked = withRng([0.2, 0.2], () => sb.pickQuestionIndex('obst', 'mcq', 1));
    // active [1,3] filtered by lastIdx=1 -> [3]; floor(0.2*1)=0 -> idx 3
    expect(picked).toEqual({ idx: 3, review: false });

    const sb2 = makeSb(progress);
    const picked2 = withRng([0.8, 0.75], () => sb2.pickQuestionIndex('obst', 'mcq', null));
    // no filter: active [1,3]; floor(0.75*2)=1 -> idx 3
    expect(picked2).toEqual({ idx: 3, review: false });
  });

  it('active-only: one draw, and lastIdx is not filtered when active pool has length 1', () => {
    const sb = makeSb({
      obst: { mcq: { unlocked: 1, counts: { 'obst.a': 2 } } }
    });
    const picked = withRng([0.9], () => sb.pickQuestionIndex('obst', 'mcq', 0));
    expect(picked).toEqual({ idx: 0, review: false });
  });

  it('mastered-only (active empty after ensuring all words unlocked): one draw, review true, filters lastIdx when length > 1', () => {
    const cats = [
      {
        id: 'obst',
        hasArticles: true,
        words: [{ id: 'obst.a' }, { id: 'obst.b' }, { id: 'obst.c' }]
      }
    ];
    const sb = createEngineSandbox({
      categories: cats,
      progress: {
        obst: { mcq: { unlocked: 3, counts: { 'obst.a': 10, 'obst.b': 10, 'obst.c': 10 } } }
      }
    });
    const picked = withRng([0.4], () => sb.pickQuestionIndex('obst', 'mcq', 0));
    // mastered [0,1,2] filtered by lastIdx=0 -> [1,2]; floor(0.4*2)=0 -> idx 1
    expect(picked).toEqual({ idx: 1, review: true });

    const sb2 = createEngineSandbox({
      categories: cats,
      progress: {
        obst: { mcq: { unlocked: 3, counts: { 'obst.a': 10, 'obst.b': 10, 'obst.c': 10 } } }
      }
    });
    const picked2 = withRng([0.4], () => sb2.pickQuestionIndex('obst', 'mcq', 99));
    // lastIdx not in pool: filter leaves [0,1,2]; floor(0.4*3)=1 -> idx 1
    expect(picked2).toEqual({ idx: 1, review: true });
  });

  it('calls maybeUnlockMore first, unlocking another 5 words and picking among the new active set', () => {
    const cats = [
      {
        id: 'obst',
        hasArticles: true,
        words: Array.from({ length: 8 }, (_, i) => ({ id: 'obst.w' + i }))
      }
    ];
    const counts = {};
    for (let i = 0; i < 3; i++) counts['obst.w' + i] = 10;
    const sb = createEngineSandbox({
      categories: cats,
      progress: { obst: { mcq: { unlocked: 3, counts } } }
    });
    const picked = withRng([0.9, 0.5], () => sb.pickQuestionIndex('obst', 'mcq'));
    expect(sb.getProgress().obst.mcq.unlocked).toBe(8);
    // active [3,4,5,6,7]; floor(0.5*5)=2 -> idx 5
    expect(picked).toEqual({ idx: 5, review: false });
    expect(sb.events).toEqual([]);
  });

  it('does not persist or notify when picking', () => {
    const sb = makeSb({
      obst: { mcq: { unlocked: 4, counts: { 'obst.a': 3 } } }
    });
    withRng([0.9], () => sb.pickQuestionIndex('obst', 'mcq'));
    expect(sb.events).toEqual([]);
    expect(sb.writes()).toEqual([]);
  });
});
