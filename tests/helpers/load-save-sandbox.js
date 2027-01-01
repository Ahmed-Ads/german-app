// @ts-check
/**
 * Isolated sandbox for the Stage 4c-1 load/save/goal/reset characterization
 * tests. Every production function is loaded by name through app-source.js so
 * these tests keep working when the functions move to src/**.
 *
 * Storage fakes record every read/write in one ordered event log. window.storage
 * is the async bridge; appStorage is the synchronous port used by starred, SRS,
 * daily goal and reset.
 */
import { createRequire } from 'module';
import { loadBlock, loadFunction, loadFunctions } from './app-source.js';
import { engineRuntimeSource } from './engine-modules.js';

const require = createRequire(import.meta.url);
const keys = require('../../src/data/keys.js');

export const FIXED_UTC_MS = Date.UTC(2026, 0, 15, 10, 0, 0);
export const FIXED_TODAY = '2026-01-15';
export const FIXED_NOW_ISO = '2026-01-15T10:00:00.000Z';

export const FIXTURE_CATEGORIES = Object.freeze([
  Object.freeze({
    id: 'obst',
    hasArticles: true,
    words: Object.freeze([
      Object.freeze({ id: 'obst.apfel', a: 'der', n: 'Apfel' }),
      Object.freeze({ id: 'obst.banane', a: 'die', n: 'Banane' }),
      Object.freeze({ id: 'obst.kiwi', a: 'das', n: 'Kiwi' })
    ])
  }),
  Object.freeze({
    id: 'zahlen',
    hasArticles: false,
    words: Object.freeze([
      Object.freeze({ id: 'zahlen.eins', n: 'eins' }),
      Object.freeze({ id: 'zahlen.zwei', n: 'zwei' })
    ])
  })
]);

const DEFAULT_STATS = {
  lastDate: null,
  current: 0,
  longest: 0,
  totalAnswered: 0,
  totalCorrect: 0,
  todayCount: 0
};

function makeFixedDate(nowMs = FIXED_UTC_MS) {
  const RealDate = Date;
  class FixedDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(nowMs);
      else super(...args);
    }
    getFullYear() { return this.getUTCFullYear(); }
    getMonth() { return this.getUTCMonth(); }
    getDate() { return this.getUTCDate(); }
    getDay() { return this.getUTCDay(); }
    getHours() { return this.getUTCHours(); }
    getMinutes() { return this.getUTCMinutes(); }
    getSeconds() { return this.getUTCSeconds(); }
    getMilliseconds() { return this.getUTCMilliseconds(); }
    static now() { return nowMs; }
  }
  return FixedDate;
}

function fails(flag, ...args) {
  if (typeof flag === 'function') return !!flag(...args);
  return !!flag;
}

export function createEngineSandbox(options = {}) {
  const events = [];
  const store = new Map(Object.entries(options.store || {}));

  const appStorage = {
    get(key) {
      events.push({ target: 'appStorage', op: 'get', key });
      if (fails(options.appStorageGetThrows, key)) throw new Error('appStorage.get failed');
      return store.has(key) ? store.get(key) : null;
    },
    set(key, val) {
      const value = String(val);
      events.push({ target: 'appStorage', op: 'set', key, value });
      if (fails(options.appStorageSetThrows, key, value)) throw new Error('appStorage.set failed');
      store.set(key, value);
    },
    remove(key) {
      events.push({ target: 'appStorage', op: 'remove', key });
      if (fails(options.appStorageRemoveThrows, key)) throw new Error('appStorage.remove failed');
      store.delete(key);
    },
    clear() {
      events.push({ target: 'appStorage', op: 'clear' });
      store.clear();
    }
  };

  const windowStorage = {
    get(key, flag) {
      events.push({ target: 'window.storage', op: 'get', key, flag });
      if (typeof options.windowStorageGet === 'function') {
        return options.windowStorageGet({ key, flag, store, events });
      }
      if (fails(options.windowStorageGetThrows, key)) throw new Error('window.storage.get failed');
      if (fails(options.windowStorageGetRejects, key)) {
        return Promise.reject(new Error('window.storage.get rejected'));
      }
      return Promise.resolve(store.has(key) ? { value: store.get(key) } : null);
    },
    set(key, val, flag) {
      const value = String(val);
      events.push({ target: 'window.storage', op: 'set', key, value, flag });
      if (fails(options.windowStorageSetThrows, key, value)) throw new Error('window.storage.set failed');
      if (fails(options.windowStorageSetRejects, key, value)) {
        return Promise.reject(new Error('window.storage.set rejected'));
      }
      store.set(key, value);
      return Promise.resolve();
    }
  };

  const timers = new Map();
  let nextTimerId = 1;
  let now = 0;
  function fakeSetTimeout(fn, delay) {
    const id = nextTimerId++;
    events.push({ target: 'timer', op: 'setTimeout', id, delay });
    timers.set(id, { fn, due: now + (Number(delay) || 0) });
    return id;
  }
  function fakeClearTimeout(id) {
    events.push({ target: 'timer', op: 'clearTimeout', id: id === undefined ? null : id });
    if (id !== null && id !== undefined) timers.delete(id);
  }
  function advance(ms) {
    const target = now + ms;
    const results = [];
    while (true) {
      let chosen = null;
      for (const [id, timer] of timers) {
        if (timer.due <= target && (!chosen || timer.due < chosen.timer.due ||
            (timer.due === chosen.timer.due && id < chosen.id))) {
          chosen = { id, timer };
        }
      }
      if (!chosen) break;
      now = chosen.timer.due;
      timers.delete(chosen.id);
      results.push(chosen.timer.fn());
    }
    now = target;
    return results;
  }

  function persistSpy() {
    events.push({ target: 'persist', op: 'requestPersistentStorageOnce' });
  }
  function showToast(message) {
    events.push({ target: 'ui', op: 'showToast', message: String(message) });
  }
  function render() {
    events.push({ target: 'ui', op: 'render' });
  }

  const defaultSyncManager = {
    notifyChange() { events.push({ target: 'syncManager', op: 'notifyChange' }); }
  };
  const syncManager = options.syncManager !== undefined ? options.syncManager : defaultSyncManager;
  const voiceManager = options.voiceManager !== undefined
    ? options.voiceManager
    : { resetSavedVoice() { events.push({ target: 'voiceManager', op: 'resetSavedVoice' }); } };

  const windowObj = {
    storage: windowStorage,
    syncManager,
    voiceManager
  };
  windowObj.window = windowObj;

  const initialProgress = options.progress !== undefined ? options.progress : {};
  const initialStats = options.stats !== undefined ? options.stats : DEFAULT_STATS;
  const initialStarred = options.starred !== undefined ? options.starred : [];
  const initialSrs = options.srs !== undefined ? options.srs : {};
  const initialDailyGoal = options.dailyGoal !== undefined ? options.dailyGoal : 20;
  const initialProgressReady = options.progressReady === true;

  const code = [
    `const PROGRESS_KEY = 'german-arabic-progress-v1';`,
    `const STATS_KEY = 'german-arabic-stats-v1';`,
    `const STARRED_KEY = 'deutsch_starred_v1';`,
    `const SRS_KEY = 'deutsch_srs_v1';`,
    `const DAILY_GOAL_KEY = 'deutsch_daily_goal_v1';`,
    `const DAILY_GOAL_UPDATED_AT_KEY = 'deutsch_daily_goal_updated_at_v1';`,
    `const PROGRESS_MODES = ['mcq', 'written', 'article', 'plural', 'listen', 'conj'];`,
    `const THRESH = { mcq:10, written:10, article:8, plural:8, listen:8, conj:5 };`,
    `const UNLOCK_STEP = 5;`,
    loadBlock('const AR_COUNTED = {', '};'),
    loadBlock('const SRS_INTERVALS =', ';'),
    loadFunction('addDaysToStr'),
    loadFunction('isMasteredRecord'),
    loadFunction('resolveWordId'),
    `let progress = ${JSON.stringify(initialProgress)};`,
    `let progressReady = ${initialProgressReady ? 'true' : 'false'};`,
    `let saveTimer = null;`,
    `let stats = ${JSON.stringify(initialStats)};`,
    `let statsSaveTimer = null;`,
    `let starredSet = new Set(${JSON.stringify(initialStarred)});`,
    `let srsStore = ${JSON.stringify(initialSrs)};`,
    engineRuntimeSource({
      categories: 'CATEGORIES',
      modes: 'PROGRESS_MODES',
      today: 'todayStr()',
      adoptState: true,
      coreDeps: false,
      goal: `{ target: ${JSON.stringify(initialDailyGoal)}, updatedAt: '' }`
    }),
    `let exState = ${JSON.stringify(options.exState !== undefined ? options.exState : null)};`,
    `legacyEngine.subscribe(function(event){ if(event && event.type === 'goalProgress' && typeof refreshGoalDisplay === 'function') refreshGoalDisplay(); });`,
    loadFunctions([
      'todayStr',
      'arCount',
      'loadProgress',
      'loadStats',
      'saveStatsSoon',
      'saveProgressSoon',
      'loadStarred',
      'saveStarredSoon',
      'loadSrs',
      'saveSrsSoon',
      'getDailyGoalUpdatedAt',
      'setDailyGoalUpdatedAt',
      'getDailyGoal',
      'setDailyGoal',
      'resetAllProgress',
      'updateSrs',
      'setMastered',
      'restoreMastered',
      'isMastered',
      'masteredSrsEntries',
      'srsDuePool',
      'isStarred',
      'toggleStar',
      'starredPool',
      'threshFor',
      'coreCountFor',
      'ensureProgress',
      'getWordCount',
      'setWordCount',
      'reinforceWord',
      'reinforcePlural',
      'unlockedIndices',
      'activeIndices',
      'masteredUnlockedIndices',
      'maybeUnlockMore',
      'categoryProgressPct',
      'computeMasteredCount',
      'coreDone',
      'wordIsMastered',
      'computeArticleMastery',
      'daysBetween',
      'displayStreak',
      'recordActivity',
      'getTodayCount',
      'creditMasteryIfNew',
      'applyResult',
      'refreshGoalDisplay',
      'getDailyGoalRecord',
      'learnedPool',
      'difficultPool',
      'pickQuestionIndex',
      'getVerbConjPool',
      'selectConjSession',
      'computeConjMasteredCount'
    ]),
    `return {
      loadProgress, loadStats, loadStarred, loadSrs,
      saveProgressSoon, saveStatsSoon, saveStarredSoon, saveSrsSoon,
      getDailyGoal, getDailyGoalUpdatedAt, setDailyGoalUpdatedAt, setDailyGoal,
      resetAllProgress,
      updateSrs, setMastered, restoreMastered, isMastered, masteredSrsEntries, srsDuePool,
      isStarred, toggleStar, starredPool,
      threshFor, coreCountFor, ensureProgress, getWordCount, setWordCount,
      reinforceWord, reinforcePlural, unlockedIndices, activeIndices,
      masteredUnlockedIndices, maybeUnlockMore, categoryProgressPct,
      computeMasteredCount, coreDone, wordIsMastered, computeArticleMastery,
      displayStreak, recordActivity, getTodayCount, creditMasteryIfNew, applyResult, refreshGoalDisplay,
      getDailyGoalRecord, learnedPool, difficultPool, pickQuestionIndex,
      getVerbConjPool, selectConjSession, computeConjMasteredCount,
      getProgress: () => progress,
      setProgress: (v) => { progress = v; },
      getProgressReady: () => progressReady,
      getStats: () => stats,
      setStats: (v) => { stats = v; },
      getStarred: () => Array.from(starredSet),
      getStarredSet: () => starredSet,
      getSrs: () => srsStore,
      setSrs: (v) => { srsStore = v; },
      getExState: () => exState,
      setExState: (v) => { exState = v; },
      getEngine: () => legacyEngine,
      getDailyGoalState: () => legacyEngine.state.goal.target,
      getGoalState: () => legacyEngine.state.goal,
      getTimers: () => ({ progress: saveTimer, stats: statsSaveTimer })
    };`
  ].join('\n');

  const factory = new Function(
    'CATEGORIES',
    'appStorage',
    'window',
    'Date',
    'setTimeout',
    'clearTimeout',
    'requestPersistentStorageOnce',
    'showToast',
    'render',
    'document',
    'STORAGE_RESET_KEYS',
    code
  );
  const api = factory(
    options.categories || FIXTURE_CATEGORIES,
    appStorage,
    windowObj,
    makeFixedDate(options.nowMs),
    fakeSetTimeout,
    fakeClearTimeout,
    persistSpy,
    showToast,
    render,
    options.document,
    keys.STORAGE_RESET_KEYS
  );

  return {
    ...api,
    events,
    store,
    record(event) { events.push(event); },
    advance,
    pendingTimerIds() { return Array.from(timers.keys()); },
    writes() {
      return events.filter((event) =>
        (event.target === 'appStorage' || event.target === 'window.storage') &&
        (event.op === 'set' || event.op === 'remove' || event.op === 'clear')
      );
    }
  };
}
