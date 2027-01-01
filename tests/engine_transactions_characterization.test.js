// @ts-check
/**
 * Step-1 characterization tests for Stage 4f (applyResult transaction and
 * resetAllProgress ordering). These tests are written against the UNCHANGED
 * implementation first and must stay green after the pure refactor.
 */
import { describe, it, expect } from 'vitest';
import {
  createEngineSandbox,
  FIXED_TODAY
} from './helpers/load-save-sandbox.js';

const PROGRESS_KEY = 'german-arabic-progress-v1';
const STATS_KEY = 'german-arabic-stats-v1';
const SRS_KEY = 'deutsch_srs_v1';
const DAILY_GOAL_KEY = 'deutsch_daily_goal_v1';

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

const STATS_TODAY = {
  lastDate: FIXED_TODAY,
  current: 2,
  longest: 2,
  totalAnswered: 5,
  totalCorrect: 5,
  todayCount: 0
};

function makeDoc(getSb) {
  const mk = (name) => {
    let value = '';
    return {
      get textContent() { return value; },
      set textContent(v) {
        value = String(v);
        const sb = getSb();
        if (sb) sb.record({ target: 'ui', op: 'setText', name, value });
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
        const sb = getSb();
        if (sel === '#headGoalBtn .goal-num') {
          if (sb) sb.record({ target: 'ui', op: 'query', sel: 'goal' });
          return goalEl;
        }
        if (sel === '#headStreakBtn .streak-num') {
          if (sb) sb.record({ target: 'ui', op: 'query', sel: 'streak' });
          return streakEl;
        }
        return null;
      }
    }
  };
}

function compact(events) {
  return events.map((e) => {
    if (e.target === 'appStorage') {
      return `${e.op} ${e.key}${e.op === 'set' ? ' ' + e.value : ''}`;
    }
    if (e.target === 'timer') {
      return `${e.op} ${e.id} ${e.delay === undefined ? '' : e.delay}`;
    }
    if (e.target === 'persist') return 'persist';
    if (e.target === 'syncManager') return 'notify';
    if (e.target === 'ui') {
      return `ui ${e.op} ${e.name || e.sel || ''}${e.value !== undefined ? ' ' + e.value : ''}`;
    }
    return `${e.target} ${e.op}`;
  });
}

function makeApplySandbox(options = {}) {
  let sb;
  const env = makeDoc(() => sb);
  sb = createEngineSandbox({
    stats: { ...STATS_TODAY, ...(options.stats || {}) },
    progress: options.progress || {},
    srs: options.srs || {},
    dailyGoal: options.dailyGoal !== undefined ? options.dailyGoal : 20,
    document: env.document
  });
  return { sb, env };
}

describe('characterization: applyResult invalid mode and session lastOk', () => {
  it('invalid mode throws the exact error before any state, event or lastOk effect', () => {
    const { sb } = makeApplySandbox({
      progress: { obst: { written: { unlocked: 2, counts: { 'obst.apfel': 4 } } } }
    });
    sb.setExState({ kind: 'globalStep', lastOk: 'old' });

    expect(() => sb.applyResult('obst', 'bogus', 0, true))
      .toThrow(new Error('Unknown progress mode: bogus'));

    expect(sb.events).toEqual([]);
    expect(sb.getProgress()).toEqual({
      obst: { written: { unlocked: 2, counts: { 'obst.apfel': 4 } } }
    });
    expect(sb.getStats()).toEqual(STATS_TODAY);
    expect(sb.getSrs()).toEqual({});
    expect(sb.getExState()).toEqual({ kind: 'globalStep', lastOk: 'old' });
  });

  it('writes lastOk only for globalStep, diffStep, srsStep and starStep', () => {
    const allowed = ['globalStep', 'diffStep', 'srsStep', 'starStep'];
    for (const kind of allowed) {
      for (const ok of [true, false]) {
        const { sb } = makeApplySandbox();
        sb.setExState({ kind, lastOk: undefined });
        sb.applyResult('obst', 'mcq', 0, ok);
        expect(sb.getExState().lastOk, `${kind} ok=${ok}`).toBe(ok);
      }
    }

    for (const kind of ['category', 'review', 'srs', 'flashcard', 'mastered', undefined]) {
      const { sb } = makeApplySandbox();
      sb.setExState({ kind, lastOk: 'untouched' });
      sb.applyResult('obst', 'mcq', 0, false);
      expect(sb.getExState().lastOk, `kind=${String(kind)}`).toBe('untouched');
    }

    const { sb } = makeApplySandbox();
    sb.setExState(null);
    expect(() => sb.applyResult('obst', 'mcq', 0, true)).not.toThrow();
    expect(sb.getExState()).toBeNull();
  });
});

describe('characterization: applyResult effect order, saves and notifications', () => {
  it('threshold crossing: SRS save/notify -> activity save/notify -> refresh -> progress save/notify -> mastery save/notify -> refresh', () => {
    const { sb, env } = makeApplySandbox({
      progress: { obst: { written: { unlocked: 2, counts: { 'obst.apfel': 9 } } } }
    });

    sb.applyResult('obst', 'written', 0, true);

    expect(sb.getWordCount('obst', 'written', 0)).toBe(10);
    expect(sb.getStats().todayCount).toBe(1);
    expect(sb.getStats().totalAnswered).toBe(6);
    expect(sb.getStats().totalCorrect).toBe(6);
    expect(env.goalEl.textContent).toBe('1/20');
    expect(compact(sb.events)).toEqual([
      'set deutsch_srs_v1 {"obst.apfel":{"box":1,"lastDate":"2026-01-15","nextDate":"2026-01-18"}}',
      'notify',
      'persist',
      'persist',
      'clearTimeout null ',
      'setTimeout 1 250',
      'notify',
      'ui query goal',
      'get deutsch_daily_goal_v1',
      'ui setText goal 0/20',
      'ui query streak',
      'ui setText streak 2',
      'persist',
      'clearTimeout null ',
      'setTimeout 2 250',
      'notify',
      'persist',
      'clearTimeout 1 ',
      'setTimeout 3 250',
      'notify',
      'ui query goal',
      'get deutsch_daily_goal_v1',
      'ui setText goal 1/20',
      'ui query streak',
      'ui setText streak 2'
    ]);
    expect(sb.events.filter((e) => e.target === 'syncManager' && e.op === 'notifyChange')).toHaveLength(4);
    expect(sb.events.filter((e) => e.target === 'timer' && e.op === 'setTimeout')).toHaveLength(3);
    expect(sb.writes()).toEqual([
      {
        target: 'appStorage',
        op: 'set',
        key: SRS_KEY,
        value: '{"obst.apfel":{"box":1,"lastDate":"2026-01-15","nextDate":"2026-01-18"}}'
      }
    ]);
  });

  it('correct answer below threshold still saves progress and refreshes once, without mastery save', () => {
    const { sb, env } = makeApplySandbox({
      progress: { obst: { written: { unlocked: 2, counts: { 'obst.apfel': 5 } } } }
    });

    sb.applyResult('obst', 'written', 0, true);

    expect(sb.getWordCount('obst', 'written', 0)).toBe(6);
    expect(sb.getStats().todayCount).toBe(0);
    expect(env.goalEl.textContent).toBe('0/20');
    expect(compact(sb.events)).toEqual([
      'set deutsch_srs_v1 {"obst.apfel":{"box":1,"lastDate":"2026-01-15","nextDate":"2026-01-18"}}',
      'notify',
      'persist',
      'persist',
      'clearTimeout null ',
      'setTimeout 1 250',
      'notify',
      'ui query goal',
      'get deutsch_daily_goal_v1',
      'ui setText goal 0/20',
      'ui query streak',
      'ui setText streak 2',
      'persist',
      'clearTimeout null ',
      'setTimeout 2 250',
      'notify'
    ]);
    expect(sb.events.filter((e) => e.target === 'syncManager' && e.op === 'notifyChange')).toHaveLength(3);
    expect(sb.events.filter((e) => e.target === 'ui' && e.op === 'query' && e.sel === 'goal')).toHaveLength(1);
  });

  it('correct answer at/above threshold never credits again, while count is capped at th', () => {
    for (const [start, expected] of [[9, 10], [10, 10], [11, 10]]) {
      const { sb } = makeApplySandbox({
        progress: { obst: { written: { unlocked: 2, counts: { 'obst.apfel': start } } } },
        stats: { todayCount: 4 }
      });
      sb.applyResult('obst', 'written', 0, true);
      expect(sb.getWordCount('obst', 'written', 0)).toBe(expected);
      expect(sb.getStats().todayCount).toBe(start === 9 ? 5 : 4);
      expect(sb.events.filter((e) => e.target === 'syncManager' && e.op === 'notifyChange').length)
        .toBe(start === 9 ? 4 : 3);
      expect(sb.events.filter((e) => e.target === 'timer' && e.op === 'setTimeout').length)
        .toBe(start === 9 ? 3 : 2);
    }
  });

  it('wrong answer on a mastered word demotes to max(0, th-3) and does not credit or refresh twice', () => {
    const { sb, env } = makeApplySandbox({
      progress: { obst: { written: { unlocked: 2, counts: { 'obst.apfel': 10 } } } },
      stats: { todayCount: 1 }
    });

    sb.applyResult('obst', 'written', 0, false);

    expect(sb.getWordCount('obst', 'written', 0)).toBe(7);
    expect(sb.getStats().todayCount).toBe(1);
    expect(sb.getStats().totalAnswered).toBe(6);
    expect(sb.getStats().totalCorrect).toBe(5);
    expect(env.goalEl.textContent).toBe('1/20');
    expect(compact(sb.events)).toEqual([
      'set deutsch_srs_v1 {"obst.apfel":{"box":0,"lastDate":"2026-01-15","nextDate":"2026-01-16"}}',
      'notify',
      'persist',
      'persist',
      'clearTimeout null ',
      'setTimeout 1 250',
      'notify',
      'ui query goal',
      'get deutsch_daily_goal_v1',
      'ui setText goal 1/20',
      'ui query streak',
      'ui setText streak 2',
      'persist',
      'clearTimeout null ',
      'setTimeout 2 250',
      'notify'
    ]);
    expect(sb.events.filter((e) => e.target === 'syncManager' && e.op === 'notifyChange')).toHaveLength(3);
  });

  it('wrong answer demotion floors at zero for both mastered and low counts', () => {
    for (const [start, expected] of [[10, 7], [12, 7], [3, 2], [1, 0], [0, 0]]) {
      const { sb } = makeApplySandbox({
        progress: { obst: { written: { unlocked: 2, counts: { 'obst.apfel': start } } } }
      });
      sb.applyResult('obst', 'written', 0, false);
      expect(sb.getWordCount('obst', 'written', 0), `start=${start}`).toBe(expected);
      expect(sb.getStats().todayCount).toBe(0);
    }
  });

  it('other-mode mastery guard suppresses mastery save/notify and second refresh', () => {
    const { sb } = makeApplySandbox({
      progress: {
        obst: {
          written: { unlocked: 2, counts: { 'obst.apfel': 10 } },
          mcq: { unlocked: 2, counts: { 'obst.apfel': 9 } }
        }
      },
      stats: { todayCount: 3 }
    });

    sb.applyResult('obst', 'mcq', 0, true);

    expect(sb.getWordCount('obst', 'mcq', 0)).toBe(10);
    expect(sb.getStats().todayCount).toBe(3);
    expect(sb.events.filter((e) => e.target === 'syncManager' && e.op === 'notifyChange')).toHaveLength(3);
    expect(sb.events.filter((e) => e.target === 'timer' && e.op === 'setTimeout')).toHaveLength(2);
    expect(sb.events.filter((e) => e.target === 'ui' && e.op === 'query' && e.sel === 'goal')).toHaveLength(1);
    expect(sb.events.some((e) => e.target === 'timer' && e.op === 'clearTimeout' && e.id === 1)).toBe(false);
  });

  it('SRS early return (mastered record on ok) skips the SRS write and notify', () => {
    const { sb } = makeApplySandbox({
      progress: { obst: { written: { unlocked: 2, counts: { 'obst.apfel': 4 } } } },
      srs: { 'obst.apfel': { box: 4, lastDate: '2026-01-15', nextDate: '9999-12-31' } }
    });

    sb.applyResult('obst', 'written', 0, true);

    expect(sb.getWordCount('obst', 'written', 0)).toBe(5);
    expect(compact(sb.events)).toEqual([
      'persist',
      'persist',
      'clearTimeout null ',
      'setTimeout 1 250',
      'notify',
      'ui query goal',
      'get deutsch_daily_goal_v1',
      'ui setText goal 0/20',
      'ui query streak',
      'ui setText streak 2',
      'persist',
      'clearTimeout null ',
      'setTimeout 2 250',
      'notify'
    ]);
    expect(sb.writes()).toEqual([]);
    expect(sb.events.filter((e) => e.target === 'syncManager' && e.op === 'notifyChange')).toHaveLength(2);
  });

  it('SRS early return (recognition mode already in box 1) skips the SRS write and notify', () => {
    const { sb } = makeApplySandbox({
      progress: { obst: { mcq: { unlocked: 2, counts: { 'obst.apfel': 2 } } } },
      srs: { 'obst.apfel': { box: 1, lastDate: '2026-01-14', nextDate: '2026-01-17' } }
    });

    sb.applyResult('obst', 'mcq', 0, true);

    expect(sb.getWordCount('obst', 'mcq', 0)).toBe(3);
    expect(sb.writes()).toEqual([]);
    expect(sb.events.filter((e) => e.target === 'syncManager' && e.op === 'notifyChange')).toHaveLength(2);
  });
});

describe('characterization: throwing goal refresh listener/UI at both refresh points', () => {
  function makeThrowDoc(getSb, throwOnGoalQuery) {
    let goalQueries = 0;
    const mk = (name) => {
      let value = '';
      return {
        get textContent() { return value; },
        set textContent(v) {
          value = String(v);
          const sb = getSb();
          if (sb) sb.record({ target: 'ui', op: 'setText', name, value });
        }
      };
    };
    const goalEl = mk('goal');
    const streakEl = mk('streak');
    return {
      goalQueries() { return goalQueries; },
      document: {
        querySelector(sel) {
          const sb = getSb();
          if (sel === '#headGoalBtn .goal-num') {
            if (sb) sb.record({ target: 'ui', op: 'query', sel: 'goal' });
            goalQueries++;
            if (goalQueries === throwOnGoalQuery) throw new Error('refresh failed');
            return goalEl;
          }
          if (sel === '#headStreakBtn .streak-num') {
            if (sb) sb.record({ target: 'ui', op: 'query', sel: 'streak' });
            return streakEl;
          }
          return null;
        }
      }
    };
  }

  it('throwing at the activity refresh aborts before getWordCount/setWordCount/mastery', () => {
    let sb;
    const env = makeThrowDoc(() => sb, 1);
    sb = createEngineSandbox({
      stats: STATS_TODAY,
      progress: { obst: { written: { unlocked: 2, counts: { 'obst.apfel': 9 } } } },
      dailyGoal: 20,
      document: env.document
    });

    expect(() => sb.applyResult('obst', 'written', 0, true)).toThrow('refresh failed');

    expect(sb.getProgress()).toEqual({
      obst: { written: { unlocked: 2, counts: { 'obst.apfel': 9 } } }
    });
    expect(sb.getStats()).toEqual({
      ...STATS_TODAY,
      totalAnswered: 6,
      totalCorrect: 6
    });
    expect(sb.getWordCount('obst', 'written', 0)).toBe(9);
    expect(sb.events.filter((e) => e.target === 'syncManager' && e.op === 'notifyChange')).toHaveLength(2);
    expect(sb.events.filter((e) => e.target === 'timer' && e.op === 'setTimeout')).toHaveLength(1);
    expect(compact(sb.events)).toEqual([
      'set deutsch_srs_v1 {"obst.apfel":{"box":1,"lastDate":"2026-01-15","nextDate":"2026-01-18"}}',
      'notify',
      'persist',
      'persist',
      'clearTimeout null ',
      'setTimeout 1 250',
      'notify',
      'ui query goal'
    ]);
  });

  it('throwing at the mastery refresh happens after the credit save/notify', () => {
    let sb;
    const env = makeThrowDoc(() => sb, 2);
    sb = createEngineSandbox({
      stats: STATS_TODAY,
      progress: { obst: { written: { unlocked: 2, counts: { 'obst.apfel': 9 } } } },
      dailyGoal: 20,
      document: env.document
    });

    expect(() => sb.applyResult('obst', 'written', 0, true)).toThrow('refresh failed');

    expect(sb.getWordCount('obst', 'written', 0)).toBe(10);
    expect(sb.getStats().todayCount).toBe(1);
    expect(env.goalQueries()).toBe(2);
    expect(sb.events.filter((e) => e.target === 'syncManager' && e.op === 'notifyChange')).toHaveLength(4);
    expect(sb.events.filter((e) => e.target === 'timer' && e.op === 'setTimeout')).toHaveLength(3);
    expect(compact(sb.events)).toEqual([
      'set deutsch_srs_v1 {"obst.apfel":{"box":1,"lastDate":"2026-01-15","nextDate":"2026-01-18"}}',
      'notify',
      'persist',
      'persist',
      'clearTimeout null ',
      'setTimeout 1 250',
      'notify',
      'ui query goal',
      'get deutsch_daily_goal_v1',
      'ui setText goal 0/20',
      'ui query streak',
      'ui setText streak 2',
      'persist',
      'clearTimeout null ',
      'setTimeout 2 250',
      'notify',
      'persist',
      'clearTimeout 1 ',
      'setTimeout 3 250',
      'notify',
      'ui query goal'
    ]);
  });

  it('direct creditMasteryIfNew wrapper refreshes only when credited and discards the boolean', () => {
    let sb;
    const env = makeThrowDoc(() => sb, 99);
    sb = createEngineSandbox({
      stats: { ...STATS_TODAY, todayCount: 0 },
      progress: {
        obst: {
          written: { unlocked: 2, counts: {} },
          mcq: { unlocked: 2, counts: { 'obst.apfel': 10 } }
        }
      },
      dailyGoal: 20,
      document: env.document
    });

    // Guarded: obstacle word is already mastered in mcq, so written is not credited.
    expect(sb.creditMasteryIfNew('obst', 'written', 0, null, 10)).toBeUndefined();
    expect(sb.getStats().todayCount).toBe(0);
    expect(env.goalQueries()).toBe(0);
    expect(sb.events.filter((e) => e.target === 'syncManager' && e.op === 'notifyChange')).toHaveLength(0);

    // Remove the other-mode mastery and credit written through the wrapper.
    sb.getProgress().obst.mcq.counts['obst.apfel'] = 0;
    expect(sb.creditMasteryIfNew('obst', 'written', 0, null, 10)).toBeUndefined();
    expect(sb.getStats().todayCount).toBe(1);
    expect(env.goalQueries()).toBe(1);
    expect(sb.events.filter((e) => e.target === 'syncManager' && e.op === 'notifyChange')).toHaveLength(1);
  });
});

describe('characterization: goalProgress engine events', () => {
  it('emits goalProgress after activity and again only for a credited mastery crossing', () => {
    const { sb } = makeApplySandbox({
      progress: { obst: { written: { unlocked: 2, counts: { 'obst.apfel': 9 } } } }
    });
    const seen = [];
    sb.getEngine().subscribe((event) => seen.push(event));

    sb.applyResult('obst', 'written', 0, true);

    expect(seen).toEqual([
      { type: 'goalProgress', catId: 'obst', mode: 'written', idx: 0, ok: true },
      { type: 'goalProgress', catId: 'obst', mode: 'written', idx: 0 }
    ]);
  });

  it('emits one goalProgress event for non-crossing correct, wrong, and guarded mastery results', () => {
    const nonCross = makeApplySandbox({
      progress: { obst: { written: { unlocked: 2, counts: { 'obst.apfel': 4 } } } }
    });
    const nonCrossSeen = [];
    nonCross.sb.getEngine().subscribe((event) => nonCrossSeen.push(event));
    nonCross.sb.applyResult('obst', 'written', 0, true);
    expect(nonCrossSeen).toEqual([
      { type: 'goalProgress', catId: 'obst', mode: 'written', idx: 0, ok: true }
    ]);

    const wrong = makeApplySandbox({
      progress: { obst: { written: { unlocked: 2, counts: { 'obst.apfel': 10 } } } }
    });
    const wrongSeen = [];
    wrong.sb.getEngine().subscribe((event) => wrongSeen.push(event));
    wrong.sb.applyResult('obst', 'written', 0, false);
    expect(wrongSeen).toEqual([
      { type: 'goalProgress', catId: 'obst', mode: 'written', idx: 0, ok: false }
    ]);

    const guarded = makeApplySandbox({
      progress: {
        obst: {
          written: { unlocked: 2, counts: { 'obst.apfel': 10 } },
          mcq: { unlocked: 2, counts: { 'obst.apfel': 9 } }
        }
      }
    });
    const guardedSeen = [];
    guarded.sb.getEngine().subscribe((event) => guardedSeen.push(event));
    guarded.sb.applyResult('obst', 'mcq', 0, true);
    expect(guardedSeen).toEqual([
      { type: 'goalProgress', catId: 'obst', mode: 'mcq', idx: 0, ok: true }
    ]);
  });

  it('direct creditMasteryIfNew emits goalProgress only when credited', () => {
    const { sb } = makeApplySandbox({
      stats: { ...STATS_TODAY, todayCount: 0 },
      progress: {
        obst: {
          written: { unlocked: 2, counts: {} },
          mcq: { unlocked: 2, counts: { 'obst.apfel': 10 } }
        }
      }
    });
    const seen = [];
    sb.getEngine().subscribe((event) => seen.push(event));

    expect(sb.getEngine().commands.creditMasteryIfNew('obst', 'written', 0, null, 10)).toBe(false);
    expect(seen).toEqual([]);

    sb.getProgress().obst.mcq.counts['obst.apfel'] = 0;
    expect(sb.getEngine().commands.creditMasteryIfNew('obst', 'written', 0, null, 10)).toBe(true);
    expect(seen).toEqual([
      { type: 'goalProgress', catId: 'obst', mode: 'written', idx: 0 }
    ]);
  });
});

describe('characterization: resetAllProgress failures mid-way', () => {
  const resetState = {
    progress: { obst: { mcq: { unlocked: 1, counts: { 'obst.apfel': 1 } } } },
    stats: STATS_TODAY,
    starred: ['obst.apfel'],
    srs: { 'obst.apfel': { box: 2, lastDate: '2026-01-10', nextDate: '2026-01-13' } },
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

  it('throwing on a mid-list key rejects after memory reset, leaves earlier keys removed and later keys untouched', async () => {
    const failingKey = 'deutsch_srs_v1';
    const seed = seedAllKeys();
    const sb = createEngineSandbox({
      ...resetState,
      store: seed,
      appStorageRemoveThrows: (key) => key === failingKey
    });

    await expect(sb.resetAllProgress()).rejects.toThrow('appStorage.remove failed');

    expect(sb.getProgress()).toEqual({});
    expect(sb.getStats()).toEqual({
      lastDate: null,
      current: 0,
      longest: 0,
      totalAnswered: 0,
      totalCorrect: 0,
      todayCount: 0
    });
    expect(sb.getStarred()).toEqual([]);
    expect(sb.getSrs()).toEqual({});
    expect(sb.getDailyGoalState()).toBe(20);

    const failIdx = RESET_KEYS.indexOf(failingKey);
    const expectedAttempts = RESET_KEYS.slice(0, failIdx + 1).map((key) => ({
      target: 'appStorage',
      op: 'remove',
      key
    }));
    expect(sb.events).toEqual(expectedAttempts);
    expect(sb.writes()).toEqual(expectedAttempts);
    const remaining = new Map(Object.entries(seed).filter(([key]) => !RESET_KEYS.slice(0, failIdx).includes(key)));
    expect(Array.from(sb.store.entries())).toEqual(Array.from(remaining.entries()));
  });
});
