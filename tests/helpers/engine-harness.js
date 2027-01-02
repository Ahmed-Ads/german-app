/**
 * tests/helpers/engine-harness.js
 *
 * Characterization harness for the CURRENT learning engine in index.html.
 *
 * It loads the REAL production function sources through tests/helpers/app-source.js
 * (loadFunctions, which reads index.html today) into an isolated vm context and
 * injects deterministic fakes:
 *   - appStorage / window.storage backed by an in-memory Map (same string values
 *     as the real storage port, no browser needed),
 *   - a fixed UTC clock pinned to the absolute instant 2026-01-15T10:00:00.000Z
 *     (the instant the original fixture was generated with), advanced by D|n
 *     operations; the sandbox Date is timezone-independent (its local getters,
 *     setters and timezone-less string parsing behave as UTC), so the trace is
 *     identical on every host timezone,
 *   - a seeded Math.random (mulberry32),
 *   - the REAL data/categories.js, src/core/dates.js, src/core/srs-pure.js,
 *     src/core/text.js, src/data/keys.js and src/engine/*.js,
 *   - no-op UI hooks (showToast, render, refreshGoalDisplay, speak) and a
 *     synchronous fake timer queue for the 250 ms debounced saves.
 *
 * Because the engine lives in index.html globals, the harness keeps the real
 * globals (progress, stats, starredSet, srsStore, exState) in the vm sandbox
 * exactly as the app does; it does not re-implement any engine logic.
 *
 * Used by tools/gen_engine_traces.js and tests/engine_characterization.test.js.
 */

import fs from 'fs';
import path from 'path';
import vm from 'vm';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { loadFunctions, getAppSourcePaths } from './app-source.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..', '..');
const INDEX_PATH = path.join(ROOT, 'index.html');
const DATA_PATH = path.join(ROOT, 'data', 'categories.js');

/* Absolute UTC instant, deliberately NOT built from a local Date constructor:
   `new Date(2026, 0, 15, 12, 0, 0)` resolves against the host timezone and made
   the fixture generation host-dependent. 10:00Z is the instant the v1 fixture
   was generated with (it was local noon on the generating host); pinning it
   keeps the golden hashes valid while making every replay host-independent. */
export const DEFAULT_NOW_MS = Date.UTC(2026, 0, 15, 10, 0, 0);
export const HASH_CHARS = 16;
/* Value hashes in the per-step storage log are 12 hex chars (48 bits), enough to
   make accidental collisions negligible while keeping the expanded fixture
   compact enough for the 2 MB cap. */
export const VALUE_HASH_CHARS = 12;
/* Pool/queue checkpoints are taken at the middle step and the last step of each session. */

/* Stage 4b-2 effect-log encodings. These are deliberately compact strings so
   the fixture records every step without becoming unreadable or oversized;
   decodeNotifyLog/decodeStorageLog/decodeSeedLog turn them into objects. */
export const SYNC_HOOK_TOKENS = Object.freeze({ notifyChange: 'n' });
export const STORAGE_EVENT_CODES = Object.freeze({
  A: Object.freeze({ target: 'appStorage', op: 'set' }),
  R: Object.freeze({ target: 'appStorage', op: 'remove' }),
  C: Object.freeze({ target: 'appStorage', op: 'clear' }),
  W: Object.freeze({ target: 'window.storage', op: 'set' }),
  L: Object.freeze({ target: 'localStorage', op: 'setItem' }),
  D: Object.freeze({ target: 'localStorage', op: 'removeItem' }),
  X: Object.freeze({ target: 'localStorage', op: 'clear' })
});
export const STORAGE_KEY_TOKENS = Object.freeze({
  'german-arabic-progress-v1': 'p',
  'german-arabic-stats-v1': 's',
  'deutsch_starred_v1': 't',
  'deutsch_srs_v1': 'r',
  'deutsch_daily_goal_v1': 'g',
  'deutsch_daily_goal_updated_at_v1': 'u',
  'deutsch_schema_version': 'h',
  'deutsch_last_backup_v1': 'b',
  'deutsch_backup_reminder_dismissed_v1': 'k',
  'kanz_ui_onboarded': 'o',
  'kanz_ui_save_prompt': 'v',
  'deutsch_voice_v1': 'c',
  'deutsch_no_male_warned_v1': 'm',
  'deutsch_offline_voice_warned_v1': 'w',
  'deutsch_data_format_v1': 'd',
  'deutsch_lern_v1': 'l',
  'deutsch_stats_v1': 'q',
  'deutsch_sync_enabled': 'e',
  'deutsch_sync_first_merge_done_v1': 'f',
  'deutsch_sync_dirty_v1': 'y',
  'deutsch_sync_redirect_pending': 'j',
  '__test_storage__': 'z'
});
export const SEED_MODE_TOKENS = Object.freeze({
  mcq: 'm', written: 'w', article: 'a', plural: 'p', listen: 'l', conj: 'c'
});
const NOTIFY_TOKEN_TO_HOOK = Object.fromEntries(Object.entries(SYNC_HOOK_TOKENS).map(([hook, token]) => [token, hook]));
const STORAGE_KEY_BY_TOKEN = Object.fromEntries(Object.entries(STORAGE_KEY_TOKENS).map(([key, token]) => [token, key]));
const SEED_MODE_BY_TOKEN = Object.fromEntries(Object.entries(SEED_MODE_TOKENS).map(([mode, token]) => [token, mode]));
const STORAGE_VALUE_HASH_RE = new RegExp('^[0-9a-f]{' + VALUE_HASH_CHARS + '}$');

export const ENGINE_FUNCTIONS = [
  'coreCountFor',
  'loadProgress', 'loadStats', 'saveStatsSoon', 'displayStreak', 'recordActivity',
  'computeMasteredCount', 'saveProgressSoon', 'ensureProgress', 'threshFor', 'coreDone',
  'resolveWordId', 'getWordCount', 'setWordCount', 'reinforceWord', 'reinforcePlural',
  'learnedPool', 'difficultPool', 'unlockedIndices', 'activeIndices',
  'masteredUnlockedIndices', 'maybeUnlockMore', 'categoryProgressPct',
  'verbSynonyms', 'evaluateWrittenAnswer',
  'loadStarred', 'saveStarredSoon', 'isStarred', 'toggleStar', 'starredPool',
  'loadSrs', 'saveSrsSoon', 'isMastered', 'masteredSrsEntries', 'setMastered',
  'restoreMastered', 'updateSrs', 'srsDuePool',
  'getDailyGoalUpdatedAt', 'setDailyGoalUpdatedAt', 'getDailyGoalRecord',
  'getDailyGoal', 'setDailyGoal', 'getTodayCount',
  'creditMasteryIfNew', 'applyResult', 'pickQuestionIndex',
  'reviewTotalQ', 'getVerbConjPool', 'selectConjSession', 'newConjState',
  'computeConjMasteredCount', 'wordIsMastered', 'computeArticleMastery',
  'mirrorGlobals'
];

const readUtf8 = (file) => fs.readFileSync(file, 'utf8');

let cachedFunctionSource = null;
function productionFunctionsSource() {
  if (cachedFunctionSource === null) {
    cachedFunctionSource = loadFunctions(ENGINE_FUNCTIONS);
  }
  return cachedFunctionSource;
}

/* Reusable compiled scripts and immutable data make 2,000+ fresh sandboxes
   affordable. A vm.Script can be run in any number of contexts. */
const scriptCache = new Map();
function compiledScript(key, text, filename) {
  let script = scriptCache.get(key);
  if (!script) {
    script = new vm.Script(text, { filename });
    scriptCache.set(key, script);
  }
  return script;
}

let cachedCategories = null;
let cachedOrderedCategories = null;
let cachedCategoryCount = 0;

function sharedCategories() {
  if (cachedCategories === null) {
    const probe = {};
    const ctx = vm.createContext(probe);
    vm.runInContext(readUtf8(DATA_PATH) + '\n;globalThis.CATEGORIES = CATEGORIES;', ctx, { filename: 'data/categories.js' });
    cachedCategories = probe.CATEGORIES;
    cachedOrderedCategories = vm.runInContext(
      'CATEGORIES.slice().sort(function(a,b){ return (a.order||999) - (b.order||999); })',
      ctx,
      { filename: 'data/categories-order.js' }
    );
    cachedCategoryCount = cachedCategories.length;
  }
  return { categories: cachedCategories, ordered: cachedOrderedCategories, count: cachedCategoryCount };
}

function engineModulePaths() {
  const engineDir = path.join(ROOT, 'src', 'engine');
  const files = getAppSourcePaths().files.filter((file) => path.dirname(file) === engineDir && file.endsWith('.js'));
  // Execute in browser script order: config, ids, answer, then any future modules.
  const preferred = ['config.js', 'ids.js', 'answer.js', 'state.js', 'srs.js', 'starred.js', 'progress.js', 'unlocks.js', 'stats.js', 'goal.js', 'pools.js', 'scheduler.js', 'transactions.js', 'session.js', 'index.js'];
  return files.slice().sort((a, b) => {
    const ai = preferred.indexOf(path.basename(a));
    const bi = preferred.indexOf(path.basename(b));
    return (ai === -1 ? preferred.length : ai) - (bi === -1 ? preferred.length : bi) || a.localeCompare(b);
  });
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function reloadSeed(seed, reloadCount) {
  return (seed + Math.imul(0x9e3779b9, reloadCount)) >>> 0;
}

/** Deterministic JSON: sorted object keys, arrays in order. */
export function stableStringify(value) {
  if (Array.isArray(value)) {
    return '[' + value.map(stableStringify).join(',') + ']';
  }
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map((k) =>
      JSON.stringify(k) + ':' + stableStringify(value[k])
    ).join(',') + '}';
  }
  if (value === undefined) return 'null';
  return JSON.stringify(value);
}

export function shortHash(value) {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex').slice(0, HASH_CHARS);
}

export function emptyStepEffects() {
  return { notify: [], storage: [], seeds: [] };
}

export function hashStoredValue(value) {
  return crypto.createHash('sha256').update(String(value), 'utf8').digest('hex').slice(0, VALUE_HASH_CHARS);
}

function storageKeyToken(key) {
  const name = String(key);
  const alias = STORAGE_KEY_TOKENS[name];
  return alias !== undefined ? alias : '?' + encodeURIComponent(name) + ':';
}

export function encodeStorageEvent(code, key, value) {
  const meta = STORAGE_EVENT_CODES[code];
  if (!meta) throw new Error('engine-harness: unknown storage event code ' + code);
  if (meta.op === 'clear') return code;
  let token = code + storageKeyToken(key);
  if (meta.op === 'set' || meta.op === 'setItem') token += hashStoredValue(value);
  return token;
}

export function encodeNotifyEvents(hooks) {
  return hooks.map((hook) => {
    const token = SYNC_HOOK_TOKENS[hook];
    if (!token) throw new Error('engine-harness: unknown sync hook ' + hook);
    return token;
  }).join('');
}

export function encodeSeedEvent(catId, mode, categoryIndexById) {
  const idx = categoryIndexById.get(catId);
  const modeToken = SEED_MODE_TOKENS[mode];
  if (idx !== undefined && modeToken) return idx.toString(36) + modeToken;
  return '?' + encodeURIComponent(String(catId)) + ':' + (modeToken || encodeURIComponent(String(mode)));
}

export function decodeNotifyLog(log) {
  const order = [];
  const counts = {};
  for (const token of String(log || '')) {
    const hook = NOTIFY_TOKEN_TO_HOOK[token];
    if (!hook) throw new Error('engine-harness: bad notify token ' + JSON.stringify(token));
    order.push(hook);
    counts[hook] = (counts[hook] || 0) + 1;
  }
  return { order, counts };
}

export function decodeStorageLog(log) {
  if (!log) return [];
  return String(log).split(',').map((token) => {
    const code = token[0];
    const meta = STORAGE_EVENT_CODES[code];
    if (!meta) throw new Error('engine-harness: bad storage event ' + JSON.stringify(token));
    if (meta.op === 'clear') {
      if (token.length !== 1) throw new Error('engine-harness: bad clear event ' + JSON.stringify(token));
      return { code, target: meta.target, op: meta.op };
    }
    let rest = token.slice(1);
    let key;
    if (rest[0] === '?') {
      const end = rest.indexOf(':');
      if (end === -1) throw new Error('engine-harness: bad unknown-key event ' + JSON.stringify(token));
      key = decodeURIComponent(rest.slice(1, end));
      rest = rest.slice(end + 1);
    } else {
      key = STORAGE_KEY_BY_TOKEN[rest[0]];
      if (key === undefined) throw new Error('engine-harness: bad key token in ' + JSON.stringify(token));
      rest = rest.slice(1);
    }
    if (meta.op === 'set' || meta.op === 'setItem') {
      if (!STORAGE_VALUE_HASH_RE.test(rest)) throw new Error('engine-harness: bad value hash in ' + JSON.stringify(token));
      return { code, target: meta.target, op: meta.op, key, valueHash: rest };
    }
    if (rest !== '') throw new Error('engine-harness: trailing data in remove event ' + JSON.stringify(token));
    return { code, target: meta.target, op: meta.op, key };
  });
}

export function decodeSeedLog(log, categoryOrder) {
  if (!log) return [];
  return String(log).split(',').map((token) => {
    if (token[0] === '?') {
      const end = token.indexOf(':');
      if (end === -1) throw new Error('engine-harness: bad seed event ' + JSON.stringify(token));
      const catId = decodeURIComponent(token.slice(1, end));
      const modeToken = token.slice(end + 1);
      const mode = SEED_MODE_BY_TOKEN[modeToken];
      if (!mode) throw new Error('engine-harness: bad seed mode in ' + JSON.stringify(token));
      return { catId, mode };
    }
    const mode = SEED_MODE_BY_TOKEN[token[token.length - 1]];
    const idxToken = token.slice(0, -1);
    if (!mode || !/^[0-9a-z]+$/.test(idxToken)) throw new Error('engine-harness: bad seed event ' + JSON.stringify(token));
    const idx = parseInt(idxToken, 36);
    if (!Array.isArray(categoryOrder) || idx >= categoryOrder.length) {
      throw new Error('engine-harness: seed category index out of range in ' + JSON.stringify(token));
    }
    return { catId: categoryOrder[idx], mode };
  });
}

export function createEnv(options = {}) {
  const backend = options.backend || new Map();
  const seed = options.seed === undefined ? 1 : (options.seed >>> 0);
  const nowMs = options.nowMs === undefined ? DEFAULT_NOW_MS : options.nowMs;
  const mutation = options.mutation || null;
  let activeEffects = options.effects || emptyStepEffects();

  const recordStorage = (code, key, val) => {
    activeEffects.storage.push(encodeStorageEvent(code, key, val));
  };

  const sandbox = {};
  const appStorage = {
    get isFallback() { return false; },
    get(key) { return backend.has(key) ? backend.get(key) : null; },
    set(key, val) { const s = String(val); recordStorage('A', key, s); backend.set(String(key), s); },
    remove(key) { recordStorage('R', key); backend.delete(String(key)); },
    clear() { recordStorage('C'); backend.clear(); },
    setHooks() {}
  };

  const listeners = {};
  void listeners;
  sandbox.appStorage = appStorage;
  sandbox.window = sandbox;
  sandbox.__clock = { now: nowMs };
  sandbox.__rng = mulberry32(seed);
  sandbox.progress = {};
  sandbox.progressReady = false;
  sandbox.saveTimer = null;
  sandbox.statsSaveTimer = null;
  sandbox.stats = { lastDate: null, current: 0, longest: 0, totalAnswered: 0, totalCorrect: 0, todayCount: 0 };
  sandbox.srsStore = {};
  sandbox.starredSet = new Set();
  sandbox.exState = null;
  sandbox.dailyGoal = 20;
  sandbox.requestPersistentStorageOnce = () => {};
  sandbox.showToast = () => {};
  sandbox.showToastWithAction = () => {};
  sandbox.render = () => {};
  sandbox.refreshGoalDisplay = () => {};
  sandbox.speak = () => {};
  sandbox.storage = {
    get: async (key) => {
      const v = backend.get(key);
      return v === undefined ? null : { value: v };
    },
    set: async (key, val) => { recordStorage('W', key, val); backend.set(String(key), String(val)); }
  };
  sandbox.localStorage = {
    getItem(key) { const k = String(key); return backend.has(k) ? backend.get(k) : null; },
    setItem(key, val) { recordStorage('L', key, val); backend.set(String(key), String(val)); },
    removeItem(key) { recordStorage('D', key); backend.delete(String(key)); },
    clear() { recordStorage('X'); backend.clear(); }
  };
  sandbox.syncManager = {};
  for (const hook of Object.keys(SYNC_HOOK_TOKENS)) {
    sandbox.syncManager[hook] = function () { activeEffects.notify.push(hook); };
  }

  const timerQueue = new Map();
  let timerSeq = 0;
  sandbox.setTimeout = (fn, ms) => {
    const id = ++timerSeq;
    timerQueue.set(id, { fn, ms });
    return id;
  };
  sandbox.clearTimeout = (id) => { timerQueue.delete(id); };
  sandbox.setInterval = sandbox.setTimeout;

  const ctx = vm.createContext(sandbox);
  sandbox.window = sandbox;

  const run = (code, filename) => vm.runInContext(code, ctx, { filename });
  const mutationKey = mutation ? JSON.stringify(mutation) : 'none';
  const runCached = (key, text, filename) => compiledScript(key + '|' + mutationKey, text, filename).runInContext(ctx);

  // 1. Categories (real data, parsed once and shared read-only).
  const shared = sharedCategories();
  sandbox.CATEGORIES = shared.categories;
  sandbox.ORDERED_CATEGORIES = shared.ordered;
  const categoryIndexById = new Map(shared.categories.map((c, i) => [c.id, i]));

  // 2. Key registry (real src/data/keys.js).
  const keysText = readUtf8(path.join(ROOT, 'src', 'data', 'keys.js'));
  runCached('src/data/keys.js', keysText, 'src/data/keys.js');

  // 3. Core pure modules (real src/core/*.js). Optional throw-away mutation
  //    of the SRS interval table for the characterization self-test.
  const coreFiles = ['dates.js', 'srs-pure.js', 'text.js'];
  for (const file of coreFiles) {
    let text = readUtf8(path.join(ROOT, 'src', 'core', file));
    if (mutation && mutation.srsIntervals && file === 'srs-pure.js') {
      const before = text;
      text = text.replace(/const SRS_INTERVALS = \[[^\]]*\];/, 'const SRS_INTERVALS = [' + mutation.srsIntervals.join(', ') + '];');
      if (text === before) throw new Error('mutation: SRS_INTERVALS not found in srs-pure.js');
    }
    runCached('core:' + file, text, 'src/core/' + file);
  }

  // 4. Engine leaf modules (real src/engine/*.js): constants and pure helpers.
  //    The optional unlockStep mutation rewrites the throw-away config copy
  //    before execution so the const binding itself changes.
  const engineFiles = engineModulePaths();
  if (engineFiles.length === 0) {
    throw new Error('engine-harness: could not locate src/engine/*.js modules');
  }
  for (const file of engineFiles) {
    let text = readUtf8(file);
    const base = path.basename(file);
    if (mutation && mutation.unlockStep !== undefined && base === 'config.js') {
      const before = text;
      text = text.replace(/const UNLOCK_STEP = \d+;/, 'const UNLOCK_STEP = ' + Number(mutation.unlockStep) + ';');
      if (text === before) throw new Error('mutation: UNLOCK_STEP not found in src/engine/config.js');
    }
    if (mutation && Array.isArray(mutation.enginePatches)) {
      for (const patch of mutation.enginePatches) {
        if (text.includes(patch.from)) text = text.replace(patch.from, patch.to);
      }
    }
    const rel = 'src/engine/' + base;
    runCached('engine-module:' + rel, text, rel);
  }

  // 4b. Store adapter module (real src/data/engine-store.js).
  const storeText = readUtf8(path.join(ROOT, 'src', 'data', 'engine-store.js'));
  runCached('data:engine-store.js', storeText, 'src/data/engine-store.js');

  // 5. Deterministic clock and RNG inside the context.
  runCached('engine:fakes', `(function(){
    const RealDate = Date;
    const HAS_ZONE = /(?:[zZ]|[+-]\\d{2}:?\\d{2})$/;
    function parseUtc(value){
      // A timezone-less ISO string must not be parsed against the host zone.
      if (typeof value === 'string' && !HAS_ZONE.test(value)) {
        return RealDate.parse(value + 'Z');
      }
      return RealDate.parse(value);
    }
    function argsToMs(args){
      if (args.length === 0) return __clock.now;
      if (args.length === 1) {
        const v = args[0];
        if (typeof v === 'string') return parseUtc(v);
        if (v instanceof RealDate) return v.getTime();
        return new RealDate(v).getTime();
      }
      return RealDate.UTC(
        args[0], args[1] === undefined ? 0 : args[1], args[2] === undefined ? 1 : args[2],
        args[3] === undefined ? 0 : args[3], args[4] === undefined ? 0 : args[4],
        args[5] === undefined ? 0 : args[5], args[6] === undefined ? 0 : args[6]
      );
    }
    class FakeDate extends RealDate {
      constructor(...args){ super(argsToMs(args)); }
      static now(){ return __clock.now; }
      static parse(value){ return parseUtc(value); }
      getFullYear(){ return this.getUTCFullYear(); }
      getMonth(){ return this.getUTCMonth(); }
      getDate(){ return this.getUTCDate(); }
      getDay(){ return this.getUTCDay(); }
      getHours(){ return this.getUTCHours(); }
      getMinutes(){ return this.getUTCMinutes(); }
      getSeconds(){ return this.getUTCSeconds(); }
      getMilliseconds(){ return this.getUTCMilliseconds(); }
      getTimezoneOffset(){ return 0; }
      setFullYear(...a){ return this.setUTCFullYear(...a); }
      setMonth(...a){ return this.setUTCMonth(...a); }
      setDate(...a){ return this.setUTCDate(...a); }
      setHours(...a){ return this.setUTCHours(...a); }
      setMinutes(...a){ return this.setUTCMinutes(...a); }
      setSeconds(...a){ return this.setUTCSeconds(...a); }
      setMilliseconds(...a){ return this.setUTCMilliseconds(...a); }
      toString(){ return this.toISOString(); }
      toDateString(){ return this.toISOString().slice(0, 10); }
      toTimeString(){ return this.toISOString().slice(11); }
      toLocaleString(...a){ return this.toISOString(); }
      toLocaleDateString(...a){ return this.toISOString().slice(0, 10); }
      toLocaleTimeString(...a){ return this.toISOString().slice(11); }
    }
    globalThis.Date = FakeDate;
    Math.random = __rng;
  })();`, 'engine:fakes');

  // 6. Current production functions.
  let fnSource = productionFunctionsSource();
  if (mutation && Array.isArray(mutation.fnPatches)) {
    for (const patch of mutation.fnPatches) {
      if (!fnSource.includes(patch.from)) {
        throw new Error('mutation: patch source not found: ' + patch.from);
      }
      fnSource = fnSource.replace(patch.from, patch.to);
    }
  }
  runCached('engine:functions', fnSource, 'extracted:engine-functions');

  // 6a. Instantiate the legacy store + engine skeleton and mirror the globals.
  runCached('engine:setup', `(function(){
    globalThis.legacyEngineStore = createLegacyEngineStore();
    globalThis.legacyEngine = createEngine({
      store: legacyEngineStore,
      categories: CATEGORIES,
      clock: { nowMs: function(){ return Date.now(); }, today: function(){ return todayStr(); } },
      config: { progressModes: PROGRESS_MODES }
    });
    mirrorGlobals();
  })();`, 'engine:setup');

  // 6b. Test-side spy for ensureProgress's read-with-write side effect: record
  //     each newly seeded progress[catId][mode] entry in call order.
  const originalEnsureProgress = sandbox.progressEnsure;
  if (typeof originalEnsureProgress !== 'function') {
    throw new Error('engine-harness: missing production progressEnsure');
  }
  sandbox.progressEnsure = function (state, categories, catId, mode) {
    const before = !!(state && state.progress && state.progress[catId] && state.progress[catId][mode]);
    const result = originalEnsureProgress.apply(this, arguments);
    const after = !!(state && state.progress && state.progress[catId] && state.progress[catId][mode]);
    if (!before && after) activeEffects.seeds.push(encodeSeedEvent(catId, mode, categoryIndexById));
    return result;
  };

  const keys = run('({ PROGRESS_KEY, STATS_KEY, STARRED_KEY, SRS_KEY, DAILY_GOAL_KEY, DAILY_GOAL_UPDATED_AT_KEY })', 'engine:keys');
  const modes = run('PROGRESS_MODES.slice()', 'engine:modes');

  const env = {
    sandbox,
    ctx,
    backend,
    keys,
    modes,
    categories: sandbox.CATEGORIES,
    seed,
    mutation,
    call(name, ...args) {
      const fn = sandbox[name];
      if (typeof fn !== 'function') throw new Error('engine-harness: missing production function ' + name);
      return fn.apply(sandbox, args);
    },
    run,
    random() {
      return run('Math.random()', 'engine:random');
    },
    nowMs() { return sandbox.__clock.now; },
    setEffects(next) {
      activeEffects = next || emptyStepEffects();
    },
    getEffects() { return activeEffects; },
    advanceDays(n) {
      sandbox.__clock.now += n * 86400000;
    },
    async flushTimers() {
      while (timerQueue.size > 0) {
        const ids = Array.from(timerQueue.keys()).sort((a, b) => a - b);
        const id = ids[0];
        const t = timerQueue.get(id);
        timerQueue.delete(id);
        await t.fn();
      }
    }
  };
  return env;
}

function canonicalProgress(prog) {
  const out = {};
  for (const catId of Object.keys(prog || {}).sort()) {
    const src = prog[catId];
    if (!src || typeof src !== 'object') { out[catId] = src; continue; }
    const outCat = {};
    for (const key of Object.keys(src).sort()) {
      const mv = src[key];
      if (key === 'coreAcked' || !mv || typeof mv !== 'object') { outCat[key] = mv; continue; }
      const o = { unlocked: mv.unlocked, counts: {} };
      if (mv.coreAcked !== undefined) o.coreAcked = mv.coreAcked;
      const counts = mv.counts || {};
      for (const wid of Object.keys(counts).sort()) o.counts[wid] = counts[wid];
      outCat[key] = o;
    }
    out[catId] = outCat;
  }
  return out;
}

function parseOrNull(raw) {
  if (raw === null || raw === undefined) return null;
  try { return JSON.parse(raw); } catch (e) { return { __invalid: String(raw) }; }
}

/** Full engine state snapshot: progress, stats, starred, srs, goal counters, exState, persisted copies. */
export function stateSnapshot(env) {
  const s = env.sandbox;
  const st = s.stats || {};
  const rawSrs = s.srsStore || {};
  const srs = {};
  for (const wid of Object.keys(rawSrs).sort()) {
    const r = rawSrs[wid];
    srs[wid] = { box: r.box, lastDate: r.lastDate, nextDate: r.nextDate };
  }
  const goal = {
    target: env.call('getDailyGoal'),
    updatedAt: env.call('getDailyGoalUpdatedAt'),
    todayCount: env.call('getTodayCount'),
    streak: env.call('displayStreak'),
    storedGoal: env.backend.has(env.keys.DAILY_GOAL_KEY) ? env.backend.get(env.keys.DAILY_GOAL_KEY) : null,
    storedUpdatedAt: env.backend.has(env.keys.DAILY_GOAL_UPDATED_AT_KEY) ? env.backend.get(env.keys.DAILY_GOAL_UPDATED_AT_KEY) : null
  };
  const ex = s.exState ? { kind: s.exState.kind || null, lastOk: s.exState.lastOk === undefined ? null : !!s.exState.lastOk } : null;
  return {
    progress: canonicalProgress(s.progress),
    stats: {
      lastDate: st.lastDate === undefined ? null : st.lastDate,
      current: st.current || 0,
      longest: st.longest || 0,
      totalAnswered: st.totalAnswered || 0,
      totalCorrect: st.totalCorrect || 0,
      todayCount: st.todayCount || 0
    },
    starred: Array.from(s.starredSet || []).map(String).sort(),
    srs,
    goal,
    ex,
    stored: {
      progress: parseOrNull(env.backend.has(env.keys.PROGRESS_KEY) ? env.backend.get(env.keys.PROGRESS_KEY) : null),
      stats: parseOrNull(env.backend.has(env.keys.STATS_KEY) ? env.backend.get(env.keys.STATS_KEY) : null),
      starred: parseOrNull(env.backend.has(env.keys.STARRED_KEY) ? env.backend.get(env.keys.STARRED_KEY) : null),
      srs: parseOrNull(env.backend.has(env.keys.SRS_KEY) ? env.backend.get(env.keys.SRS_KEY) : null)
    }
  };
}

export function hashState(env) {
  return shortHash(stableStringify(stateSnapshot(env)));
}

/**
 * Field-level diff between two decoded state snapshots. Returns leaf paths whose
 * values differ, in stable order. Used by the failure diagnostics and the
 * generator's --explain mode; hashes alone cannot be inverted.
 */
export function diffStateObjects(a, b, prefix = '') {
  const out = [];
  if (a === b) return out;
  const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);
  const ta = typeOf(a);
  const tb = typeOf(b);
  if (ta !== tb || (ta !== 'object' && ta !== 'array')) {
    out.push({ path: prefix || '(root)', a, b });
    return out;
  }
  const keys = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
  for (const key of Array.from(keys).sort()) {
    out.push(...diffStateObjects(a ? a[key] : undefined, b ? b[key] : undefined, prefix ? prefix + '.' + key : key));
  }
  return out;
}

/** Outputs of the read-only pool / builder functions at a checkpoint. */
export function poolSnapshot(env) {
  const compact = (items, map) => items.map(map);
  const pools = {
    learned: env.call('learnedPool'),
    difficult: {},
    starred: compact(env.call('starredPool'), (x) => [x.catId, x.idx]),
    srsDue: compact(env.call('srsDuePool'), (x) => [x.catId, x.idx, x.box]),
    masteredCount: env.call('computeMasteredCount'),
    conjPool: env.call('getVerbConjPool'),
    perCat: {}
  };
  for (const mode of env.modes) {
    pools.difficult[mode] = env.call('difficultPool', mode);
  }
  const catIds = Object.keys(env.sandbox.progress || {}).sort().slice(0, 2);
  for (const catId of catIds) {
    const entry = {};
    const catProg = env.sandbox.progress[catId] || {};
    for (const mode of env.modes) {
      if (!catProg[mode]) continue;
      entry[mode] = {
        unlocked: env.call('unlockedIndices', catId, mode),
        active: env.call('activeIndices', catId, mode),
        mastered: env.call('masteredUnlockedIndices', catId, mode),
        pct: env.call('categoryProgressPct', catId, mode),
        coreDone: env.call('coreDone', catId, mode)
      };
    }
    pools.perCat[catId] = entry;
  }
  return pools;
}

export function hashPools(env) {
  return shortHash(stableStringify(poolSnapshot(env)));
}

export function isCheckpoint(index, totalSteps) {
  return index === Math.floor(totalSteps / 2) || index === totalSteps - 1;
}

function fallbackIndex(env, catId, mode) {
  const cat = env.categories.find((c) => c.id === catId);
  if (!cat) return 0;
  if (mode === 'plural') {
    const i = cat.words.findIndex((w) => w && w.pl);
    return i >= 0 ? i : 0;
  }
  return 0;
}

export function applyOp(env, op, sessionState) {
  const parts = String(op).split('|');
  const tag = parts[0];
  sessionState.lastPick = sessionState.lastPick || new Map();
  sessionState.mastered = sessionState.mastered || new Map();

  if (tag === 'A') {
    const mode = parts[1];
    const catId = parts[2];
    const okFlag = Number(parts[3]);
    const cat = env.categories.find((c) => c.id === catId);
    if (!cat) throw new Error('applyOp: unknown category ' + catId);
    const key = catId + '|' + mode;
    const lastIdx = sessionState.lastPick.has(key) ? sessionState.lastPick.get(key) : null;
    const pick = env.call('pickQuestionIndex', catId, mode, lastIdx);
    const idx = pick ? pick.idx : fallbackIndex(env, catId, mode);
    sessionState.lastPick.set(key, idx);
    const w = cat.words[idx];
    if (mode === 'written') {
      let input;
      if (okFlag === 1) input = (cat.hasArticles && w.a) ? (w.a + ' ' + w.n) : w.n;
      else if (okFlag === 2) input = w.n;
      else input = 'zzz falsch';
      const ev = env.call('evaluateWrittenAnswer', input, w, cat);
      env.call('applyResult', catId, mode, idx, !!ev.ok);
    } else {
      env.call('applyResult', catId, mode, idx, okFlag === 1);
    }
    return;
  }
  if (tag === 'Q') {
    const mode = parts[1];
    const catId = parts[2];
    const idx = Number(parts[3]);
    const okFlag = Number(parts[4]);
    const cat = env.categories.find((c) => c.id === catId);
    if (!cat) throw new Error('applyOp: unknown category ' + catId);
    const w = cat.words[idx];
    if (!w) throw new Error('applyOp: bad word index in ' + op);
    if (mode === 'written') {
      let input;
      if (okFlag === 1) input = (cat.hasArticles && w.a) ? (w.a + ' ' + w.n) : w.n;
      else if (okFlag === 2) input = w.n;
      else input = 'zzz falsch';
      const ev = env.call('evaluateWrittenAnswer', input, w, cat);
      env.call('applyResult', catId, mode, idx, !!ev.ok);
    } else {
      env.call('applyResult', catId, mode, idx, okFlag === 1);
    }
    sessionState.lastPick.set(catId + '|' + mode, idx);
    return;
  }
  if (tag === 'F') {
    const catId = parts[1];
    const idx = Number(parts[2]);
    const ok = Number(parts[3]) === 1;
    env.call('recordActivity', ok);
    env.call('updateSrs', catId, idx, ok, 'flashcard');
    return;
  }
  if (tag === 'V') {
    const okFlag = Number(parts[1]);
    const due = env.call('srsDuePool');
    if (!due.length) return;
    const item = due[Math.floor(env.random() * due.length)];
    const mode = item.box >= 2 ? 'written' : 'mcq';
    env.call('applyResult', item.catId, mode, item.idx, okFlag === 1);
    return;
  }
  if (tag === 'K') {
    const mode = parts[1];
    const catId = parts[2];
    const idx = Number(parts[3]);
    const undo = Number(parts[4]) === 1;
    const th = env.call('threshFor', mode);
    const prev = env.call('getWordCount', catId, mode, idx);
    env.call('setWordCount', catId, mode, idx, th);
    env.call('maybeUnlockMore', catId, mode);
    if (undo) env.call('setWordCount', catId, mode, idx, prev);
    return;
  }
  if (tag === 'W') {
    const mode = parts[1];
    const catId = parts[2];
    const idx = Number(parts[3]);
    const val = Number(parts[4]);
    const unlock = Number(parts[5]) === 1;
    env.call('setWordCount', catId, mode, idx, val);
    if (unlock) env.call('maybeUnlockMore', catId, mode);
    return;
  }
  if (tag === 'C') {
    const mode = parts[1];
    const catId = parts[2];
    env.call('ensureProgress', catId, mode).coreAcked = true;
    env.call('saveProgressSoon');
    return;
  }
  if (tag === 'R') {
    const kind = parts[1];
    const catId = parts[2];
    const idx = Number(parts[3]);
    if (kind === 'w') env.call('reinforceWord', catId, idx);
    else env.call('reinforcePlural', catId, idx);
    return;
  }
  if (tag === 'S') {
    const catId = parts[1];
    const idx = Number(parts[2]);
    env.call('toggleStar', catId, idx);
    return;
  }
  if (tag === 'U') {
    const catId = parts[1];
    const idx = Number(parts[2]);
    const slot = Number(parts[3]);
    const prev = env.call('setMastered', catId, idx);
    const wid = env.call('resolveWordId', catId, idx);
    const prevCopy = prev && typeof prev === 'object'
      ? { box: prev.box, lastDate: prev.lastDate, nextDate: prev.nextDate }
      : null;
    sessionState.mastered.set(slot, { wid, prev: prevCopy });
    return;
  }
  if (tag === 'r') {
    const slot = Number(parts[1]);
    const kind = parts[2];
    const rec = sessionState.mastered.get(slot);
    if (!rec || !rec.wid) return;
    if (kind === '0') env.call('restoreMastered', rec.wid, rec.prev);
    else if (kind === '1') env.call('restoreMastered', rec.wid, null, { fromList: true });
    else env.call('restoreMastered', rec.wid, null);
    return;
  }
  if (tag === 'D') {
    env.advanceDays(Number(parts[1]));
    return;
  }
  if (tag === 'G') {
    const goal = Number(parts[1]);
    const mode = Number(parts[2]);
    if (mode === 0) env.call('setDailyGoal', goal);
    else if (mode === 1) env.call('setDailyGoal', goal, true);
    else env.call('setDailyGoal', goal, false, '2026-01-01T00:00:00.000Z');
    return;
  }
  if (tag === 'E') {
    env.sandbox.exState = parts[1] === 'n' ? null : { kind: parts[1] };
    return;
  }
  throw new Error('applyOp: unknown op ' + op);
}

/**
 * Replay one session operation list in a fresh sandbox. L|reload operations
 * create a brand new sandbox over the same in-memory storage backend and load
 * progress/stats/starred/srs through the production loaders.
 */
export async function replaySession({ seed, ops, mutation = null, startNowMs = DEFAULT_NOW_MS, captureStates = false }) {
  const backend = new Map();
  let env = createEnv({ backend, seed, nowMs: startNowMs, mutation });
  const sessionState = { lastPick: new Map(), mastered: new Map() };
  const stateHashes = [];
  const notify = [];
  const storage = [];
  const seeds = [];
  const states = captureStates ? [] : null;
  const poolHashes = {};
  let reloadCount = 0;

  for (let i = 0; i < ops.length; i++) {
    const op = ops[i];
    const effects = emptyStepEffects();
    env.setEffects(effects);
    if (op === 'L') {
      await env.flushTimers();
      reloadCount++;
      env = createEnv({ backend, seed: reloadSeed(seed, reloadCount), nowMs: env.nowMs(), mutation, effects });
      await env.call('loadProgress');
      await env.call('loadStats');
      await env.call('loadStarred');
      await env.call('loadSrs');
    } else {
      applyOp(env, op, sessionState);
      await env.flushTimers();
    }
    if (isCheckpoint(i, ops.length)) poolHashes[i] = hashPools(env);
    stateHashes.push(hashState(env));
    notify.push(encodeNotifyEvents(effects.notify));
    storage.push(effects.storage.join(','));
    seeds.push(effects.seeds.join(','));
    if (captureStates) states.push(stateSnapshot(env));
  }
  return { stateHashes, poolHashes, states, notify, storage, seeds };
}
