// @ts-check
/**
 * tests/storage_upgrade.test.js
 *
 * Mandatory Stage 3 upgrade test: seed a realistic v1.50 profile with all 21
 * real localStorage keys, run the new loaders + save path, and prove that
 * nothing is lost, renamed or reformatted.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const keys = require('../src/data/keys.js');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const htmlContent = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');

const RICH_PROGRESS = {
  obst: {
    mcq: { unlocked: 31, counts: { 'obst.apfel': 8, 'obst.banane': 2, 'obst.orange': 0 }, coreAcked: true },
    written: { unlocked: 31, counts: { 'obst.apfel': 3, 'obst.banane': 1 }, coreAcked: true },
    article: { unlocked: 31, counts: { 'obst.apfel': 6 }, coreAcked: true },
    plural: { unlocked: 31, counts: { 'obst.apfel': 2 }, coreAcked: true },
    listen: { unlocked: 31, counts: { 'obst.apfel': 4 }, coreAcked: true }
  },
  tiere: {
    mcq: { unlocked: 50, counts: { 'tiere.hund': 6, 'tiere.katze': 2 }, coreAcked: true },
    written: { unlocked: 50, counts: { 'tiere.hund': 2 }, coreAcked: true }
  }
};
const RICH_STATS = { lastDate: '2026-01-14', current: 4, longest: 9, totalAnswered: 40, totalCorrect: 32, todayCount: 3 };
const RICH_SRS = {
  'obst.apfel': { box: 2, lastDate: '2026-01-10', nextDate: '2026-01-13' },
  'obst.banane': { box: 1, lastDate: '2026-01-10', nextDate: '2026-01-11' },
  'tiere.hund': { box: 4, lastDate: '2026-01-10', nextDate: '9999-12-31' }
};

function seedProfile() {
  return {
    'german-arabic-progress-v1': JSON.stringify(RICH_PROGRESS),
    'german-arabic-stats-v1': JSON.stringify(RICH_STATS),
    'deutsch_starred_v1': JSON.stringify(['obst.apfel', 'obst.banane', 'tiere.hund']),
    'deutsch_srs_v1': JSON.stringify(RICH_SRS),
    'deutsch_daily_goal_v1': '20',
    'deutsch_daily_goal_updated_at_v1': '2026-01-10T08:00:00.000Z',
    'deutsch_schema_version': '2',
    'deutsch_last_backup_v1': '2026-01-05T09:00:00.000Z',
    'deutsch_backup_reminder_dismissed_v1': String(Date.UTC(2026, 0, 1, 12, 0, 0)),
    'kanz_ui_onboarded': '1',
    'kanz_ui_save_prompt': '1',
    'deutsch_voice_v1': 'Microsoft Stefan - German (Germany)',
    'deutsch_no_male_warned_v1': '1',
    'deutsch_offline_voice_warned_v1': '1',
    'deutsch_data_format_v1': '2',
    'deutsch_lern_v1': JSON.stringify(RICH_PROGRESS),
    'deutsch_stats_v1': JSON.stringify(RICH_STATS),
    'deutsch_sync_enabled': '1',
    'deutsch_sync_first_merge_done_v1': 'uid-test-1',
    'deutsch_sync_dirty_v1': '1',
    'deutsch_sync_redirect_pending': '1'
  };
}

function createUpgradeContext(seed) {
  const scripts = [...htmlContent.matchAll(/<script(?![^>]*src=)(?:[^>]*)>([\s\S]*?)<\/script>/gi)];
  if (scripts.length < 2) throw new Error('Could not find main script in index.html');
  const categoriesSource = fs.readFileSync(path.join(rootDir, 'data', 'categories.js'), 'utf8');
  const coreSource = ['dates.js', 'text.js', 'srs-pure.js']
    .map((file) => fs.readFileSync(path.join(rootDir, 'src', 'core', file), 'utf8'))
    .join('\n');
  const dataSource = ['keys.js', 'storage-port.js', 'engine-store.js']
    .map((file) => fs.readFileSync(path.join(rootDir, 'src', 'data', file), 'utf8'))
    .join('\n');
  // Stage 4b: leaf engine modules now live in src/engine (classic scripts loaded before the app script).
  const engineSource = ['config.js', 'ids.js', 'answer.js', 'state.js', 'srs.js', 'starred.js', 'progress.js', 'unlocks.js', 'stats.js', 'goal.js', 'pools.js', 'scheduler.js', 'transactions.js', 'session.js', 'index.js']
    .map((file) => fs.readFileSync(path.join(rootDir, 'src', 'engine', file), 'utf8'))
    .join('\n');
  const mainScript = (categoriesSource + '\n' + coreSource + '\n' + dataSource + '\n' + engineSource + '\n' + scripts[1][1])
    .replace(/\ninit\(\);/g, '\n// init();');

  const store = new Map(Object.entries(seed));
  const timers = [];
  const sandbox = {
    console,
    Math,
    String,
    Number,
    Boolean,
    Array,
    Object,
    Set,
    Map,
    RegExp,
    JSON,
    Date,
    setTimeout: (fn) => { timers.push(fn); return timers.length; },
    clearTimeout: (id) => { if (id) timers[id - 1] = null; },
    setInterval: () => {},
    clearInterval: () => {},
    document: {
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: () => {},
      createElement: () => ({
        style: {},
        setAttribute: () => {},
        appendChild: () => {},
        addEventListener: () => {},
        click: () => {},
        remove: () => {},
        classList: { add: () => {}, remove: () => {}, contains: () => false }
      }),
      body: { appendChild: () => {}, removeChild: () => {} }
    },
    window: {
      addEventListener: () => {},
      removeEventListener: () => {},
      location: { href: 'http://localhost/', search: '', pathname: '/', hash: '' },
      localStorage: {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k)
      },
      confirm: () => true,
      alert: () => {}
    },
    navigator: {
      language: 'de',
      languages: ['de', 'ar'],
      serviceWorker: { addEventListener: () => {} }
    },
    Blob: class { constructor(parts) { this.parts = parts; } },
    URL: { createObjectURL: () => 'blob:mock', revokeObjectURL: () => {} },
    alert: () => {},
    confirm: () => true
  };
  sandbox.window.window = sandbox.window;
  sandbox.window.document = sandbox.document;

  vm.createContext(sandbox);
  vm.runInContext(mainScript, sandbox);

  async function flushTimers() {
    for (const fn of timers.splice(0)) if (fn) await fn();
  }

  return { sandbox, store, flushTimers };
}

async function loadAll(sandbox) {
  await vm.runInContext('loadProgress()', sandbox);
  await vm.runInContext('loadStats()', sandbox);
  vm.runInContext('loadStarred()', sandbox);
  vm.runInContext('loadSrs()', sandbox);
}

function readState(sandbox, expr) {
  return JSON.parse(vm.runInContext('JSON.stringify(' + expr + ')', sandbox));
}

describe('Stage 3 upgrade with a full v1.50 profile (21 keys)', () => {
  it('seeds exactly the 21 real keys (probe excluded)', () => {
    const seed = seedProfile();
    expect(Object.keys(seed)).toHaveLength(21);
    const registered = keys.STORAGE_KEY_REGISTRY.filter((e) => e.owner !== 'probe').map((e) => e.name);
    expect(Object.keys(seed).sort()).toEqual(registered.sort());
  });

  it('loads every value unchanged and saves without losing or renaming keys', async () => {
    const seed = seedProfile();
    const { sandbox, store, flushTimers } = createUpgradeContext(seed);
    const beforeKeys = [...store.keys()].sort();

    await loadAll(sandbox);

    // Loaders alone must not rewrite anything.
    for (const key of beforeKeys) expect(store.get(key), key).toBe(seed[key]);

    expect(readState(sandbox, 'progress')).toEqual(RICH_PROGRESS);
    expect(readState(sandbox, 'stats')).toEqual(RICH_STATS);
    expect(readState(sandbox, 'Array.from(starredSet)')).toEqual(['obst.apfel', 'obst.banane', 'tiere.hund']);
    expect(readState(sandbox, 'srsStore')).toEqual(RICH_SRS);
    expect(readState(sandbox, 'getDailyGoal()')).toBe(20);

    // Review + save path.
    vm.runInContext('saveStarredSoon(); saveSrsSoon(); saveProgressSoon(); saveStatsSoon(); setDailyGoal(35);', sandbox);
    await flushTimers();

    const afterKeys = [...store.keys()].sort();
    expect(afterKeys).toEqual(beforeKeys);

    expect(JSON.parse(store.get('german-arabic-progress-v1'))).toEqual(RICH_PROGRESS);
    expect(JSON.parse(store.get('german-arabic-stats-v1'))).toEqual(RICH_STATS);
    expect(JSON.parse(store.get('deutsch_starred_v1'))).toEqual(['obst.apfel', 'obst.banane', 'tiere.hund']);
    expect(JSON.parse(store.get('deutsch_srs_v1'))).toEqual(RICH_SRS);
    expect(store.get('deutsch_daily_goal_v1')).toBe('35');
    expect(store.get('deutsch_daily_goal_updated_at_v1')).not.toBe(seed['deutsch_daily_goal_updated_at_v1']);

    // Untouched keys stay byte-identical, including the dead schema key.
    for (const key of [
      'deutsch_schema_version',
      'deutsch_last_backup_v1',
      'deutsch_backup_reminder_dismissed_v1',
      'kanz_ui_onboarded',
      'kanz_ui_save_prompt',
      'deutsch_voice_v1',
      'deutsch_no_male_warned_v1',
      'deutsch_offline_voice_warned_v1',
      'deutsch_data_format_v1',
      'deutsch_lern_v1',
      'deutsch_stats_v1',
      'deutsch_sync_enabled',
      'deutsch_sync_first_merge_done_v1',
      'deutsch_sync_dirty_v1',
      'deutsch_sync_redirect_pending'
    ]) {
      expect(store.get(key), key).toBe(seed[key]);
    }
  });

  it('imports a v2 backup and rewrites both legacy mirrors exactly as before', async () => {
    const seed = seedProfile();
    const { sandbox, store, flushTimers } = createUpgradeContext(seed);
    await loadAll(sandbox);

    const backup = {
      version: 2,
      dataFormat: 2,
      exportDate: '2026-01-12T10:00:00.000Z',
      progress: {
        obst: { mcq: { unlocked: 31, counts: { 'obst.apfel': 10, 'obst.kirsche': 2 } } }
      },
      stats: { lastDate: '2026-01-12', current: 5, longest: 9, totalAnswered: 41, totalCorrect: 33, todayCount: 1 },
      starred: ['obst.kirsche'],
      srs: { 'obst.kirsche': { box: 3, lastDate: '2026-01-12', nextDate: '2026-01-19' } },
      dailyGoal: 45
    };

    // importBackup ends with a full render(); the sandbox has no DOM.
    vm.runInContext('render = function(){}; showToast = function(){};', sandbox);
    vm.runInContext('importBackup(' + JSON.stringify(JSON.stringify(backup)) + ')', sandbox);
    await flushTimers();

    const prog = JSON.parse(store.get('german-arabic-progress-v1'));
    const stats = JSON.parse(store.get('german-arabic-stats-v1'));
    expect(prog.obst.mcq.counts['obst.apfel']).toBe(10);
    expect(stats.totalAnswered).toBe(41);

    // Legacy mirrors get the same cleaned JSON, exactly as the old code did.
    expect(store.get('deutsch_lern_v1')).toBe(store.get('german-arabic-progress-v1'));
    expect(store.get('deutsch_stats_v1')).toBe(store.get('german-arabic-stats-v1'));
    expect(store.get('deutsch_data_format_v1')).toBe('2');
    expect(JSON.parse(store.get('deutsch_starred_v1'))).toEqual(['obst.kirsche']);
    expect(store.get('deutsch_daily_goal_v1')).toBe('45');
    expect(store.get('deutsch_schema_version')).toBe('2');
  });
});
