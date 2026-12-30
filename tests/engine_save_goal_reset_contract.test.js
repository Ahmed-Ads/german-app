// @ts-check
/**
 * Stage 4c-1 characterization tests for the current save/debounce,
 * daily-goal persistence and resetAllProgress storage behaviour.
 */
import { describe, it, expect } from 'vitest';
import {
  createEngineSandbox,
  FIXED_NOW_ISO
} from './helpers/load-save-sandbox.js';

const PROGRESS_KEY = 'german-arabic-progress-v1';
const STATS_KEY = 'german-arabic-stats-v1';
const STARRED_KEY = 'deutsch_starred_v1';
const SRS_KEY = 'deutsch_srs_v1';
const DAILY_GOAL_KEY = 'deutsch_daily_goal_v1';
const UPDATED_AT_KEY = 'deutsch_daily_goal_updated_at_v1';

const RESET_KEYS = [
  'german-arabic-progress-v1',
  'german-arabic-stats-v1',
  'deutsch_starred_v1',
  'deutsch_srs_v1',
  'deutsch_daily_goal_v1',
  'deutsch_daily_goal_updated_at_v1',
  'deutsch_voice_v1',
  'deutsch_no_male_warned_v1',
  'deutsch_offline_voice_warned_v1',
  'deutsch_data_format_v1',
  'deutsch_lern_v1',
  'deutsch_stats_v1',
  'deutsch_sync_dirty_v1'
];

const EMPTY_STATS = {
  lastDate: null,
  current: 0,
  longest: 0,
  totalAnswered: 0,
  totalCorrect: 0,
  todayCount: 0
};

const TOAST_5 = '\u062a\u0645 \u062a\u0639\u064a\u064a\u0646 \u0627\u0644\u0647\u062f\u0641 \u0627\u0644\u064a\u0648\u0645\u064a \u0625\u0644\u0649 5 \u0643\u0644\u0645\u0627\u062a \u{1f3af}';
const TOAST_20 = '\u062a\u0645 \u062a\u0639\u064a\u064a\u0646 \u0627\u0644\u0647\u062f\u0641 \u0627\u0644\u064a\u0648\u0645\u064a \u0625\u0644\u0649 20 \u0643\u0644\u0645\u0629 \u{1f3af}';
const TOAST_49 = '\u062a\u0645 \u062a\u0639\u064a\u064a\u0646 \u0627\u0644\u0647\u062f\u0641 \u0627\u0644\u064a\u0648\u0645\u064a \u0625\u0644\u0649 49 \u0643\u0644\u0645\u0629 \u{1f3af}';
const TOAST_50 = '\u062a\u0645 \u062a\u0639\u064a\u064a\u0646 \u0627\u0644\u0647\u062f\u0641 \u0627\u0644\u064a\u0648\u0645\u064a \u0625\u0644\u0649 50 \u0643\u0644\u0645\u0629 \u{1f3af}';
const TOAST_200 = '\u062a\u0645 \u062a\u0639\u064a\u064a\u0646 \u0627\u0644\u0647\u062f\u0641 \u0627\u0644\u064a\u0648\u0645\u064a \u0625\u0644\u0649 200 \u0643\u0644\u0645\u0629 \u{1f3af}';

const progressInitial = {
  obst: { mcq: { unlocked: 1, counts: { 'obst.apfel': 1 } } }
};
const statsInitial = {
  lastDate: '2026-01-01',
  current: 1,
  longest: 2,
  totalAnswered: 3,
  totalCorrect: 2,
  todayCount: 1
};

describe('saveProgressSoon / saveStatsSoon debounce', () => {
  it('saveProgressSoon debounces 250 ms, reschedules, and writes the latest state when the timer fires', async () => {
    const sb = createEngineSandbox({ progress: progressInitial });

    sb.saveProgressSoon();

    expect(sb.writes()).toEqual([]);
    expect(sb.events).toEqual([
      { target: 'persist', op: 'requestPersistentStorageOnce' },
      { target: 'timer', op: 'clearTimeout', id: null },
      { target: 'timer', op: 'setTimeout', id: 1, delay: 250 }
    ]);

    sb.setProgress({
      obst: { mcq: { unlocked: 2, counts: { 'obst.apfel': 9 } } }
    });
    sb.saveProgressSoon();

    expect(sb.writes()).toEqual([]);
    expect(sb.events).toEqual([
      { target: 'persist', op: 'requestPersistentStorageOnce' },
      { target: 'timer', op: 'clearTimeout', id: null },
      { target: 'timer', op: 'setTimeout', id: 1, delay: 250 },
      { target: 'persist', op: 'requestPersistentStorageOnce' },
      { target: 'timer', op: 'clearTimeout', id: 1 },
      { target: 'timer', op: 'setTimeout', id: 2, delay: 250 }
    ]);

    await Promise.all(sb.advance(249));
    expect(sb.pendingTimerIds()).toEqual([2]);
    expect(sb.writes()).toEqual([]);

    await Promise.all(sb.advance(1));

    expect(sb.pendingTimerIds()).toEqual([]);
    expect(sb.writes()).toEqual([
      {
        target: 'window.storage',
        op: 'set',
        key: PROGRESS_KEY,
        value: '{"obst":{"mcq":{"unlocked":2,"counts":{"obst.apfel":9}}}}',
        flag: false
      }
    ]);
    expect(sb.store.get(PROGRESS_KEY)).toBe(
      '{"obst":{"mcq":{"unlocked":2,"counts":{"obst.apfel":9}}}}'
    );
  });

  it('saveStatsSoon debounces 250 ms, reschedules, and writes the latest state when the timer fires', async () => {
    const sb = createEngineSandbox({ stats: statsInitial });

    sb.saveStatsSoon();

    expect(sb.writes()).toEqual([]);
    expect(sb.events).toEqual([
      { target: 'persist', op: 'requestPersistentStorageOnce' },
      { target: 'timer', op: 'clearTimeout', id: null },
      { target: 'timer', op: 'setTimeout', id: 1, delay: 250 }
    ]);

    sb.setStats({
      lastDate: '2026-02-03',
      current: 5,
      longest: 9,
      totalAnswered: 40,
      totalCorrect: 32,
      todayCount: 7
    });
    sb.saveStatsSoon();

    expect(sb.writes()).toEqual([]);
    expect(sb.events).toEqual([
      { target: 'persist', op: 'requestPersistentStorageOnce' },
      { target: 'timer', op: 'clearTimeout', id: null },
      { target: 'timer', op: 'setTimeout', id: 1, delay: 250 },
      { target: 'persist', op: 'requestPersistentStorageOnce' },
      { target: 'timer', op: 'clearTimeout', id: 1 },
      { target: 'timer', op: 'setTimeout', id: 2, delay: 250 }
    ]);

    await Promise.all(sb.advance(249));
    expect(sb.pendingTimerIds()).toEqual([2]);
    expect(sb.writes()).toEqual([]);

    await Promise.all(sb.advance(1));

    expect(sb.pendingTimerIds()).toEqual([]);
    expect(sb.writes()).toEqual([
      {
        target: 'window.storage',
        op: 'set',
        key: STATS_KEY,
        value: '{"lastDate":"2026-02-03","current":5,"longest":9,"totalAnswered":40,"totalCorrect":32,"todayCount":7}',
        flag: false
      }
    ]);
    expect(sb.store.get(STATS_KEY)).toBe(
      '{"lastDate":"2026-02-03","current":5,"longest":9,"totalAnswered":40,"totalCorrect":32,"todayCount":7}'
    );
  });

  it('saveStarredSoon/saveSrsSoon write synchronously and immediately, before the delayed progress/stats timers', async () => {
    const sb = createEngineSandbox({
      progress: progressInitial,
      stats: statsInitial,
      starred: ['obst.apfel', 'zahlen.zwei'],
      srs: { 'obst.apfel': { box: 2, lastDate: '2026-01-10', nextDate: '2026-01-13' } }
    });

    sb.saveProgressSoon();
    sb.saveStarredSoon();
    sb.saveSrsSoon();
    sb.saveStatsSoon();

    expect(sb.events).toEqual([
      { target: 'persist', op: 'requestPersistentStorageOnce' },
      { target: 'timer', op: 'clearTimeout', id: null },
      { target: 'timer', op: 'setTimeout', id: 1, delay: 250 },
      {
        target: 'appStorage',
        op: 'set',
        key: STARRED_KEY,
        value: '["obst.apfel","zahlen.zwei"]'
      },
      {
        target: 'appStorage',
        op: 'set',
        key: SRS_KEY,
        value: '{"obst.apfel":{"box":2,"lastDate":"2026-01-10","nextDate":"2026-01-13"}}'
      },
      { target: 'persist', op: 'requestPersistentStorageOnce' },
      { target: 'timer', op: 'clearTimeout', id: null },
      { target: 'timer', op: 'setTimeout', id: 2, delay: 250 }
    ]);
    expect(sb.writes()).toEqual([
      {
        target: 'appStorage',
        op: 'set',
        key: STARRED_KEY,
        value: '["obst.apfel","zahlen.zwei"]'
      },
      {
        target: 'appStorage',
        op: 'set',
        key: SRS_KEY,
        value: '{"obst.apfel":{"box":2,"lastDate":"2026-01-10","nextDate":"2026-01-13"}}'
      }
    ]);

    await Promise.all(sb.advance(250));

    expect(sb.writes()).toEqual([
      {
        target: 'appStorage',
        op: 'set',
        key: STARRED_KEY,
        value: '["obst.apfel","zahlen.zwei"]'
      },
      {
        target: 'appStorage',
        op: 'set',
        key: SRS_KEY,
        value: '{"obst.apfel":{"box":2,"lastDate":"2026-01-10","nextDate":"2026-01-13"}}'
      },
      {
        target: 'window.storage',
        op: 'set',
        key: PROGRESS_KEY,
        value: '{"obst":{"mcq":{"unlocked":1,"counts":{"obst.apfel":1}}}}',
        flag: false
      },
      {
        target: 'window.storage',
        op: 'set',
        key: STATS_KEY,
        value: '{"lastDate":"2026-01-01","current":1,"longest":2,"totalAnswered":3,"totalCorrect":2,"todayCount":1}',
        flag: false
      }
    ]);
    expect(sb.store.get(STARRED_KEY)).toBe('["obst.apfel","zahlen.zwei"]');
    expect(sb.store.get(SRS_KEY)).toBe(
      '{"obst.apfel":{"box":2,"lastDate":"2026-01-10","nextDate":"2026-01-13"}}'
    );
    expect(sb.store.get(PROGRESS_KEY)).toBe(
      '{"obst":{"mcq":{"unlocked":1,"counts":{"obst.apfel":1}}}}'
    );
    expect(sb.store.get(STATS_KEY)).toBe(
      '{"lastDate":"2026-01-01","current":1,"longest":2,"totalAnswered":3,"totalCorrect":2,"todayCount":1}'
    );
  });

  it('saveProgressSoon swallows a rejected window.storage.set from the timer callback', async () => {
    const sb = createEngineSandbox({
      progress: progressInitial,
      windowStorageSetRejects: true
    });

    sb.saveProgressSoon();
    const timerResults = sb.advance(250);
    await expect(Promise.all(timerResults)).resolves.toEqual([undefined]);

    expect(sb.writes()).toEqual([
      {
        target: 'window.storage',
        op: 'set',
        key: PROGRESS_KEY,
        value: '{"obst":{"mcq":{"unlocked":1,"counts":{"obst.apfel":1}}}}',
        flag: false
      }
    ]);
    expect(sb.store.has(PROGRESS_KEY)).toBe(false);
  });

  it('saveStatsSoon swallows a synchronous throwing window.storage.set from the timer callback', async () => {
    const sb = createEngineSandbox({
      stats: statsInitial,
      windowStorageSetThrows: true
    });

    sb.saveStatsSoon();
    const timerResults = sb.advance(250);
    await expect(Promise.all(timerResults)).resolves.toEqual([undefined]);

    expect(sb.writes()).toEqual([
      {
        target: 'window.storage',
        op: 'set',
        key: STATS_KEY,
        value: '{"lastDate":"2026-01-01","current":1,"longest":2,"totalAnswered":3,"totalCorrect":2,"todayCount":1}',
        flag: false
      }
    ]);
    expect(sb.store.has(STATS_KEY)).toBe(false);
  });

  it('saveStarredSoon and saveSrsSoon swallow a throwing appStorage.set and leave memory unchanged', () => {
    const sb = createEngineSandbox({
      starred: ['obst.apfel'],
      srs: { 'obst.apfel': { box: 2, lastDate: 'a', nextDate: 'b' } },
      appStorageSetThrows: true
    });

    expect(() => sb.saveStarredSoon()).not.toThrow();
    expect(() => sb.saveSrsSoon()).not.toThrow();

    expect(sb.events).toEqual([
      {
        target: 'appStorage',
        op: 'set',
        key: STARRED_KEY,
        value: '["obst.apfel"]'
      },
      {
        target: 'appStorage',
        op: 'set',
        key: SRS_KEY,
        value: '{"obst.apfel":{"box":2,"lastDate":"a","nextDate":"b"}}'
      }
    ]);
    expect(sb.getStarred()).toEqual(['obst.apfel']);
    expect(sb.getSrs()).toEqual({
      'obst.apfel': { box: 2, lastDate: 'a', nextDate: 'b' }
    });
    expect(sb.store.size).toBe(0);
  });
});

describe('daily goal reads and timestamp helpers', () => {
  const goalCases = [
    { name: 'missing key -> default 20', raw: undefined, expected: 20 },
    { name: 'empty string -> default 20', raw: '', expected: 20 },
    { name: '5 -> 5', raw: '5', expected: 5 },
    { name: '20 -> 20', raw: '20', expected: 20 },
    { name: '200 -> 200', raw: '200', expected: 200 },
    { name: '4 -> default 20', raw: '4', expected: 20 },
    { name: '201 -> default 20', raw: '201', expected: 20 },
    { name: '0 -> default 20', raw: '0', expected: 20 },
    { name: '-5 -> default 20', raw: '-5', expected: 20 },
    { name: 'abc -> default 20', raw: 'abc', expected: 20 },
    { name: '5.9 -> parseInt gives 5', raw: '5.9', expected: 5 },
    { name: '20abc -> parseInt gives 20', raw: '20abc', expected: 20 },
    { name: 'padded 30 -> parseInt gives 30', raw: ' 30 ', expected: 30 },
    { name: '1e2 -> parseInt gives 1, then default 20', raw: '1e2', expected: 20 },
    { name: 'throwing read -> default 20', raw: '50', options: { appStorageGetThrows: true }, expected: 20 }
  ];

  for (const c of goalCases) {
    it(`getDailyGoal: ${c.name}`, () => {
      const store = c.raw === undefined ? {} : { [DAILY_GOAL_KEY]: c.raw };
      const sb = createEngineSandbox({ ...(c.options || {}), store });

      expect(sb.getDailyGoal()).toBe(c.expected);
      expect(sb.writes()).toEqual([]);
    });
  }

  const updatedAtCases = [
    { name: 'missing key -> empty string', raw: undefined, expected: '' },
    { name: 'stored timestamp is returned verbatim', raw: '2026-01-10T08:00:00.000Z', expected: '2026-01-10T08:00:00.000Z' },
    { name: 'empty string stays empty', raw: '', expected: '' },
    { name: 'string zero is truthy and returned', raw: '0', expected: '0' },
    { name: 'throwing read -> empty string', raw: '2026-01-10T08:00:00.000Z', options: { appStorageGetThrows: true }, expected: '' }
  ];

  for (const c of updatedAtCases) {
    it(`getDailyGoalUpdatedAt: ${c.name}`, () => {
      const store = c.raw === undefined ? {} : { [UPDATED_AT_KEY]: c.raw };
      const sb = createEngineSandbox({ ...(c.options || {}), store });

      expect(sb.getDailyGoalUpdatedAt()).toBe(c.expected);
      expect(sb.writes()).toEqual([]);
    });
  }

  const setUpdatedAtCases = [
    { name: 'non-empty timestamp is written verbatim', arg: '2025-05-05T05:05:05.000Z', expected: '2025-05-05T05:05:05.000Z' },
    { name: 'empty string is written as empty string', arg: '', expected: '' },
    { name: 'null is written as empty string', arg: null, expected: '' },
    { name: 'undefined is written as empty string', arg: undefined, expected: '' },
    { name: 'numeric zero is falsy and written as empty string', arg: 0, expected: '' }
  ];

  for (const c of setUpdatedAtCases) {
    it(`setDailyGoalUpdatedAt: ${c.name}`, () => {
      const sb = createEngineSandbox();

      sb.setDailyGoalUpdatedAt(c.arg);

      expect(sb.events).toEqual([
        { target: 'appStorage', op: 'set', key: UPDATED_AT_KEY, value: c.expected }
      ]);
      expect(sb.writes()).toEqual([
        { target: 'appStorage', op: 'set', key: UPDATED_AT_KEY, value: c.expected }
      ]);
      expect(sb.store.get(UPDATED_AT_KEY)).toBe(c.expected);
    });
  }

  it('setDailyGoalUpdatedAt swallows a throwing appStorage.set', () => {
    const sb = createEngineSandbox({ appStorageSetThrows: true });

    expect(() => sb.setDailyGoalUpdatedAt('2025-05-05T05:05:05.000Z')).not.toThrow();

    expect(sb.events).toEqual([
      {
        target: 'appStorage',
        op: 'set',
        key: UPDATED_AT_KEY,
        value: '2025-05-05T05:05:05.000Z'
      }
    ]);
    expect(sb.store.has(UPDATED_AT_KEY)).toBe(false);
  });
});

describe('setDailyGoal persistence, bounds and timestamp priority', () => {
  const timestampCases = [
    {
      name: 'default call writes goal then current ISO timestamp, then notifies/toasts/renders',
      args: [20],
      expectedWrites: [
        { target: 'appStorage', op: 'set', key: DAILY_GOAL_KEY, value: '20' },
        { target: 'appStorage', op: 'set', key: UPDATED_AT_KEY, value: FIXED_NOW_ISO }
      ],
      expectedTimestamp: FIXED_NOW_ISO
    },
    {
      name: 'preserveTimestamp=true writes only the goal',
      args: [20, true],
      expectedWrites: [
        { target: 'appStorage', op: 'set', key: DAILY_GOAL_KEY, value: '20' }
      ],
      expectedTimestamp: undefined
    },
    {
      name: 'custom timestamp wins when preserveTimestamp=false',
      args: [20, false, '2025-05-05T05:05:05.000Z'],
      expectedWrites: [
        { target: 'appStorage', op: 'set', key: DAILY_GOAL_KEY, value: '20' },
        { target: 'appStorage', op: 'set', key: UPDATED_AT_KEY, value: '2025-05-05T05:05:05.000Z' }
      ],
      expectedTimestamp: '2025-05-05T05:05:05.000Z'
    },
    {
      name: 'custom timestamp wins even when preserveTimestamp=true',
      args: [20, true, '2025-05-05T05:05:05.000Z'],
      expectedWrites: [
        { target: 'appStorage', op: 'set', key: DAILY_GOAL_KEY, value: '20' },
        { target: 'appStorage', op: 'set', key: UPDATED_AT_KEY, value: '2025-05-05T05:05:05.000Z' }
      ],
      expectedTimestamp: '2025-05-05T05:05:05.000Z'
    },
    {
      name: 'empty-string custom timestamp is still custom and overwrites with empty string',
      args: [20, false, ''],
      expectedWrites: [
        { target: 'appStorage', op: 'set', key: DAILY_GOAL_KEY, value: '20' },
        { target: 'appStorage', op: 'set', key: UPDATED_AT_KEY, value: '' }
      ],
      expectedTimestamp: ''
    },
    {
      name: 'empty-string custom timestamp wins over preserveTimestamp=true',
      args: [20, true, ''],
      expectedWrites: [
        { target: 'appStorage', op: 'set', key: DAILY_GOAL_KEY, value: '20' },
        { target: 'appStorage', op: 'set', key: UPDATED_AT_KEY, value: '' }
      ],
      expectedTimestamp: ''
    },
    {
      name: 'preserveTimestamp=true with explicit null custom timestamp writes only the goal',
      args: [20, true, null],
      expectedWrites: [
        { target: 'appStorage', op: 'set', key: DAILY_GOAL_KEY, value: '20' }
      ],
      expectedTimestamp: undefined
    },
    {
      name: 'preserveTimestamp=false with explicit null custom timestamp uses current ISO time',
      args: [20, false, null],
      expectedWrites: [
        { target: 'appStorage', op: 'set', key: DAILY_GOAL_KEY, value: '20' },
        { target: 'appStorage', op: 'set', key: UPDATED_AT_KEY, value: FIXED_NOW_ISO }
      ],
      expectedTimestamp: FIXED_NOW_ISO
    },
    {
      name: 'explicit undefined custom timestamp behaves like omitted default null',
      args: [20, false, undefined],
      expectedWrites: [
        { target: 'appStorage', op: 'set', key: DAILY_GOAL_KEY, value: '20' },
        { target: 'appStorage', op: 'set', key: UPDATED_AT_KEY, value: FIXED_NOW_ISO }
      ],
      expectedTimestamp: FIXED_NOW_ISO
    }
  ];

  for (const c of timestampCases) {
    it(c.name, () => {
      const sb = createEngineSandbox();

      sb.setDailyGoal(...c.args);

      expect(sb.writes()).toEqual(c.expectedWrites);
      expect(sb.events).toEqual([
        ...c.expectedWrites,
        { target: 'syncManager', op: 'notifyChange' },
        { target: 'ui', op: 'showToast', message: TOAST_20 },
        { target: 'ui', op: 'render' }
      ]);
      expect(sb.store.get(DAILY_GOAL_KEY)).toBe('20');
      expect(sb.getDailyGoal()).toBe(20);
      if (c.expectedTimestamp === undefined) {
        expect(sb.store.has(UPDATED_AT_KEY)).toBe(false);
      } else {
        expect(sb.store.get(UPDATED_AT_KEY)).toBe(c.expectedTimestamp);
      }
    });
  }

  const boundsCases = [
    { g: 1, expected: 5, toast: TOAST_5 },
    { g: 5, expected: 5, toast: TOAST_5 },
    { g: 2, expected: 5, toast: TOAST_5 },
    { g: 4.4, expected: 5, toast: TOAST_5 },
    { g: 4.5, expected: 5, toast: TOAST_5 },
    { g: -10, expected: 5, toast: TOAST_5 },
    { g: true, expected: 5, toast: TOAST_5 },
    { g: 0, expected: 20, toast: TOAST_20 },
    { g: '', expected: 20, toast: TOAST_20 },
    { g: 'abc', expected: 20, toast: TOAST_20 },
    { g: null, expected: 20, toast: TOAST_20 },
    { g: undefined, expected: 20, toast: TOAST_20 },
    { g: Number.NaN, expected: 20, toast: TOAST_20 },
    { g: '50', expected: 50, toast: TOAST_50 },
    { g: 49.4, expected: 49, toast: TOAST_49 },
    { g: 49.5, expected: 50, toast: TOAST_50 },
    { g: 200, expected: 200, toast: TOAST_200 },
    { g: 201, expected: 200, toast: TOAST_200 },
    { g: Infinity, expected: 200, toast: TOAST_200 }
  ];

  for (const c of boundsCases) {
    it(`setDailyGoal clamps ${String(c.g)} to ${c.expected}`, () => {
      const sb = createEngineSandbox();

      sb.setDailyGoal(c.g, true);

      expect(sb.writes()).toEqual([
        {
          target: 'appStorage',
          op: 'set',
          key: DAILY_GOAL_KEY,
          value: String(c.expected)
        }
      ]);
      expect(sb.events).toEqual([
        {
          target: 'appStorage',
          op: 'set',
          key: DAILY_GOAL_KEY,
          value: String(c.expected)
        },
        { target: 'syncManager', op: 'notifyChange' },
        { target: 'ui', op: 'showToast', message: c.toast },
        { target: 'ui', op: 'render' }
      ]);
      expect(sb.store.get(DAILY_GOAL_KEY)).toBe(String(c.expected));
      expect(sb.getDailyGoal()).toBe(c.expected);
    });
  }

  it('a throwing goal write aborts the rest of setDailyGoal silently', () => {
    const sb = createEngineSandbox({
      appStorageSetThrows: (key) => key === DAILY_GOAL_KEY
    });

    expect(() => sb.setDailyGoal(50, true)).not.toThrow();

    expect(sb.events).toEqual([
      { target: 'appStorage', op: 'set', key: DAILY_GOAL_KEY, value: '50' }
    ]);
    expect(sb.writes()).toEqual([
      { target: 'appStorage', op: 'set', key: DAILY_GOAL_KEY, value: '50' }
    ]);
    expect(sb.store.size).toBe(0);
  });

  it('a throwing timestamp write is swallowed while goal write, notify, toast and render still happen', () => {
    const sb = createEngineSandbox({
      appStorageSetThrows: (key) => key === UPDATED_AT_KEY
    });

    expect(() => sb.setDailyGoal(50, false, '2025-05-05T05:05:05.000Z')).not.toThrow();

    expect(sb.events).toEqual([
      { target: 'appStorage', op: 'set', key: DAILY_GOAL_KEY, value: '50' },
      {
        target: 'appStorage',
        op: 'set',
        key: UPDATED_AT_KEY,
        value: '2025-05-05T05:05:05.000Z'
      },
      { target: 'syncManager', op: 'notifyChange' },
      { target: 'ui', op: 'showToast', message: TOAST_50 },
      { target: 'ui', op: 'render' }
    ]);
    expect(sb.store.get(DAILY_GOAL_KEY)).toBe('50');
    expect(sb.store.has(UPDATED_AT_KEY)).toBe(false);
    expect(sb.getDailyGoal()).toBe(50);
  });
});

describe('resetAllProgress storage reset', () => {
  const resetState = {
    progress: progressInitial,
    stats: statsInitial,
    starred: ['obst.apfel'],
    srs: { 'obst.apfel': { box: 2, lastDate: 'a', nextDate: 'b' } },
    dailyGoal: 50
  };

  function seedAllKeys() {
    const seed = {
      deutsch_schema_version: '2',
      kanz_ui_onboarded: '1'
    };
    for (const key of RESET_KEYS) seed[key] = `value:${key}`;
    return seed;
  }

  it('removes the exact 13 reset keys in order after clearing memory, then resets the saved voice', async () => {
    const sb = createEngineSandbox({ ...resetState, store: seedAllKeys() });

    await expect(sb.resetAllProgress()).resolves.toBe(true);

    expect(sb.getProgress()).toEqual({});
    expect(sb.getStats()).toEqual(EMPTY_STATS);
    expect(sb.getStarredSet()).toBeInstanceOf(Set);
    expect(sb.getStarred()).toEqual([]);
    expect(sb.getSrs()).toEqual({});
    expect(sb.getDailyGoalState()).toBe(20);

    const expectedRemovals = RESET_KEYS.map((key) => ({
      target: 'appStorage',
      op: 'remove',
      key
    }));
    expect(sb.writes()).toEqual(expectedRemovals);
    expect(sb.events).toEqual([
      ...expectedRemovals,
      { target: 'voiceManager', op: 'resetSavedVoice' }
    ]);
    expect(Array.from(sb.store.entries())).toEqual([
      ['deutsch_schema_version', '2'],
      ['kanz_ui_onboarded', '1']
    ]);
  });

  it('deletes cloud data first when sync is configured, then performs the same ordered local reset', async () => {
    let sb;
    const syncManager = {
      isConfigured: true,
      user: { uid: 'u1' },
      getStatus() { return { isConfigured: true, user: { uid: 'u1' } }; },
      async deleteCloudData(opts) {
        sb.record({ target: 'syncManager', op: 'deleteCloudData', opts });
      },
      notifyChange() {
        sb.record({ target: 'syncManager', op: 'notifyChange' });
      }
    };
    sb = createEngineSandbox({ ...resetState, store: seedAllKeys(), syncManager });

    await expect(sb.resetAllProgress()).resolves.toBe(true);

    const expectedRemovals = RESET_KEYS.map((key) => ({
      target: 'appStorage',
      op: 'remove',
      key
    }));
    expect(sb.events).toEqual([
      { target: 'syncManager', op: 'deleteCloudData', opts: { silentToast: true } },
      ...expectedRemovals,
      { target: 'voiceManager', op: 'resetSavedVoice' }
    ]);
    expect(sb.getProgress()).toEqual({});
    expect(sb.getStats()).toEqual(EMPTY_STATS);
    expect(sb.getStarred()).toEqual([]);
    expect(sb.getSrs()).toEqual({});
    expect(sb.getDailyGoalState()).toBe(20);
    expect(Array.from(sb.store.entries())).toEqual([
      ['deutsch_schema_version', '2'],
      ['kanz_ui_onboarded', '1']
    ]);
  });

  it('does not reset anything locally when cloud deletion fails', async () => {
    const syncManager = {
      isConfigured: true,
      user: { uid: 'u1' },
      getStatus() { return { isConfigured: true, user: { uid: 'u1' } }; },
      async deleteCloudData() { throw new Error('boom'); },
      notifyChange() {}
    };
    const seed = seedAllKeys();
    const sb = createEngineSandbox({ ...resetState, store: seed, syncManager });

    await expect(sb.resetAllProgress()).resolves.toBe(false);

    expect(sb.events).toEqual([
      {
        target: 'ui',
        op: 'showToast',
        message: '\u0641\u0634\u0644 \u062d\u0630\u0641 \u0627\u0644\u0628\u064a\u0627\u0646\u0627\u062a \u0645\u0646 \u0627\u0644\u0633\u062d\u0627\u0628\u0629: boom.\n\u0644\u0645 \u064a\u062a\u0645 \u062a\u0635\u0641\u064a\u0631 \u0628\u064a\u0627\u0646\u0627\u062a\u0643 \u0627\u0644\u0645\u062d\u0644\u064a\u0629 \u0644\u0636\u0645\u0627\u0646 \u0639\u062f\u0645 \u0641\u0642\u062f\u0627\u0646\u0647\u0627.'
      }
    ]);
    expect(sb.writes()).toEqual([]);
    expect(sb.getProgress()).toEqual(progressInitial);
    expect(sb.getStats()).toEqual(statsInitial);
    expect(sb.getStarred()).toEqual(['obst.apfel']);
    expect(sb.getSrs()).toEqual({
      'obst.apfel': { box: 2, lastDate: 'a', nextDate: 'b' }
    });
    expect(sb.getDailyGoalState()).toBe(50);
    expect(Array.from(sb.store.entries())).toEqual(Object.entries(seed));
  });

  it('a throwing appStorage.remove rejects after memory reset on the first key and skips the rest', async () => {
    const seed = seedAllKeys();
    const sb = createEngineSandbox({
      ...resetState,
      store: seed,
      appStorageRemoveThrows: true
    });

    await expect(sb.resetAllProgress()).rejects.toThrow('appStorage.remove failed');

    expect(sb.getProgress()).toEqual({});
    expect(sb.getStats()).toEqual(EMPTY_STATS);
    expect(sb.getStarred()).toEqual([]);
    expect(sb.getSrs()).toEqual({});
    expect(sb.getDailyGoalState()).toBe(20);
    expect(sb.events).toEqual([
      { target: 'appStorage', op: 'remove', key: 'german-arabic-progress-v1' }
    ]);
    expect(sb.writes()).toEqual([
      { target: 'appStorage', op: 'remove', key: 'german-arabic-progress-v1' }
    ]);
    expect(Array.from(sb.store.entries())).toEqual(Object.entries(seed));
  });
});
