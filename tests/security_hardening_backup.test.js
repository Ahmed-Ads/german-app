import { describe, it, expect } from 'vitest';
import vm from 'vm';
import fs from 'fs';
import path from 'path';
import { createHash } from 'crypto';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';
import { loadFunction, extractFunction } from './helpers/app-source.js';
import { engineRuntimeSource } from './helpers/engine-modules.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const nodeRequire = createRequire(import.meta.url);
const realMergePolicy = nodeRequire('../sync/merge_policy.js');

const ORACLE_PATH = path.join(ROOT, 'tests', 'fixtures', 'backup_import_oracle_v1.51.js');
const ORACLE = (() => {
  const text = fs.readFileSync(ORACLE_PATH, 'utf8');
  const marker = text.indexOf('*/\n');
  if (marker === -1) throw new Error('Backup oracle header terminator not found');
  const header = text.slice(0, marker + 3);
  const body = text.slice(marker + 3);
  const hashMatch = /Body SHA-256:\s*([0-9a-f]{64})/.exec(header);
  if (!hashMatch) throw new Error('Backup oracle header has no SHA-256');
  return { header, body, declaredSha256: hashMatch[1] };
})();

const CATEGORIES = [
  { id: 'obst', hasArticles: true, words: [
    { id: 'obst.apfel', n: 'Apfel', a: 'der' },
    { id: 'obst.banane', n: 'Banane', a: 'die' },
    { id: 'obst.kirsche', n: 'Kirsche', a: 'die' },
    { id: 'obst.orange', n: 'Orange', a: 'die' }
  ] },
  { id: 'tiere', hasArticles: true, words: [
    { id: 'tiere.hund', n: 'Hund', a: 'der' },
    { id: 'tiere.katze', n: 'Katze', a: 'die' }
  ] }
];
const PROGRESS_MODES = ['mcq', 'written', 'article', 'plural', 'listen', 'conj'];
const FIVE_MB = 5 * 1024 * 1024;

function makeValidate(validateCode) {
  const sandbox = {
    CATEGORIES,
    PROGRESS_MODES,
    SyncMergePolicy: { LEGACY_INDEX_IDS: {} },
    console
  };
  vm.createContext(sandbox);
  vm.runInContext(validateCode + '\n;this.__validate = validateBackupData;', sandbox);
  return (data, cats) => sandbox.__validate(data, cats || CATEGORIES);
}

function makeImportSandbox(opts) {
  const state = { alerts: [], toasts: [], dailyGoalCalls: [], stores: new Map() };
  const sandbox = {
    CATEGORIES,
    PROGRESS_MODES,
    SyncMergePolicy: opts.mergePolicy || {
      LEGACY_INDEX_IDS: {},
      migrateLegacyUserData: (data) => data
    },
    appStorage: {
      get: (k) => (state.stores.has(k) ? state.stores.get(k) : null),
      set: (k, v) => { state.stores.set(k, String(v)); return true; },
      remove: (k) => { state.stores.delete(k); }
    },
    STORAGE_KEYS: { PROGRESS: 'progress', STATS: 'stats', STARRED: 'starred', SRS: 'srs', DAILY_GOAL: 'dailyGoal' },
    LEGACY_PROGRESS_KEY: 'legacyProgress',
    LEGACY_STATS_KEY: 'legacyStats',
    DATA_FORMAT_KEY: 'dataFormat',
    DAILY_GOAL_KEY: 'dailyGoal',
    DAILY_GOAL_UPDATED_AT_KEY: 'dailyGoalUpdatedAt',
    progress: {},
    stats: {},
    starredSet: new Set(),
    srsStore: {},
    alert: (...a) => { state.alerts.push(a.map(String).join(' ')); },
    confirm: () => true,
    showToast: (...a) => { state.toasts.push(a.map(String).join(' ')); },
    exportBackup: () => {},
    render: () => {},
    saveStarredSoon: () => {},
    saveSrsSoon: () => {},
    setDailyGoal: (target, preserve, updatedAt) => {
      state.dailyGoalCalls.push({ target, preserve, updatedAt });
    },
    arCount: (n) => String(n),
    todayStr: () => '2026-01-15',
    state
  };
  vm.createContext(sandbox);
  vm.runInContext(engineRuntimeSource({ categories: 'CATEGORIES', modes: 'PROGRESS_MODES', today: "'2026-01-15'", adoptState: true }), sandbox);
  vm.runInContext(opts.validateCode + '\n' + opts.importCode, sandbox);
  return sandbox;
}

function resetImportSandbox(sb) {
  vm.runInContext('legacyEngine.reset(); mirrorGlobals();', sb);
  sb.progress = {};
  sb.stats = {};
  sb.starredSet = new Set();
  sb.srsStore = {};
  sb.state.alerts.length = 0;
  sb.state.toasts.length = 0;
  sb.state.dailyGoalCalls.length = 0;
  sb.state.stores.clear();
}

function runImport(sb, json) {
  sb.__json = json;
  vm.runInContext('importBackup(__json); delete __json;', sb);
}

function snapshot(sb) {
  return JSON.stringify({
    progress: sb.progress,
    stats: sb.stats,
    starred: Array.from(sb.starredSet),
    srs: sb.srsStore,
    dailyGoalCalls: sb.state.dailyGoalCalls
  });
}

function makeGenerator(exportCode) {
  const sandbox = {
    progress: {},
    stats: {},
    starredSet: new Set(),
    srsStore: {},
    __goal: 20,
    getDailyGoal: () => sandbox.__goal,
    todayStr: () => '2026-01-15',
    appStorage: { set: () => {}, get: () => null },
    BACKUP_DATE_KEY: 'backupDate',
    showToast: () => {},
    alert: () => {},
    document: {
      createElement: () => ({ href: '', download: '', click: () => {}, style: {} }),
      body: { appendChild: () => {}, removeChild: () => {} }
    },
    URL: { createObjectURL: () => 'blob:test', revokeObjectURL: () => {} },
    Blob: function Blob(parts) { this.parts = parts; }
  };
  vm.createContext(sandbox);
  vm.runInContext(exportCode + '\n;this.__export = exportBackup;', sandbox);
  return sandbox;
}

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
function pick(rng, arr) { return arr[Math.floor(rng() * arr.length)]; }
function pad2(n) { return String(n).padStart(2, '0'); }
function randomDate(rng) {
  if (rng() < 0.1) return null;
  const y = 2020 + Math.floor(rng() * 8);
  const m = 1 + Math.floor(rng() * 12);
  const d = 1 + Math.floor(rng() * 28);
  return `${y}-${pad2(m)}-${pad2(d)}`;
}
function randomBackupState(rng) {
  const progress = {};
  for (const cat of CATEGORIES) {
    if (rng() < 0.7) {
      const catProg = {};
      if (rng() < 0.3) catProg.coreAcked = true;
      for (const mode of PROGRESS_MODES) {
        if (rng() < 0.55) {
          const counts = {};
          for (const w of cat.words) if (rng() < 0.5) counts[w.id] = Math.floor(rng() * 11);
          catProg[mode] = {
            unlocked: Math.floor(rng() * (cat.words.length + 1)),
            counts,
            coreAcked: rng() < 0.5
          };
        }
      }
      progress[cat.id] = catProg;
    }
  }
  const totalAnswered = Math.floor(rng() * 5000);
  const stats = {
    lastDate: randomDate(rng),
    current: Math.floor(rng() * 365),
    longest: Math.floor(rng() * 365),
    totalAnswered,
    totalCorrect: Math.floor(rng() * (totalAnswered + 1)),
    todayCount: Math.floor(rng() * 200)
  };
  const starred = [];
  for (const cat of CATEGORIES) for (const w of cat.words) if (rng() < 0.25) starred.push(w.id);
  const srs = {};
  for (const cat of CATEGORIES) for (const w of cat.words) {
    if (rng() < 0.3) {
      const box = Math.floor(rng() * 5);
      const lastDate = randomDate(rng) || '2026-01-15';
      const mastered = box === 4 && rng() < 0.4;
      srs[w.id] = {
        box,
        lastDate,
        nextDate: mastered ? '9999-12-31' : (randomDate(rng) || '2026-01-15')
      };
    }
  }
  return { progress, stats, starred, srs, goal: 5 + Math.floor(rng() * 196) };
}

function buildBigCategory(count) {
  const words = [];
  for (let i = 0; i < count; i++) words.push({ id: `big.w${i}`, n: `W${i}`, a: 'der' });
  return [{ id: 'big', hasArticles: true, words }];
}

describe('v1.51 backup-import oracle fixture', () => {
  it('is verbatim, hash-locked, and independent of git at test time', () => {
    const actual = createHash('sha256').update(ORACLE.body, 'utf8').digest('hex');
    expect(actual).toBe(ORACLE.declaredSha256);
    expect(ORACLE.header).toContain('Source tag: v1.51-stage3-storage-port');
    expect(ORACLE.header).toMatch(/Source commit:\s*[0-9a-f]{40}/);
    expect(ORACLE.body.length).toBeGreaterThan(10000);
    expect(ORACLE.body).toMatch(/function validateBackupData\s*\(/);
    expect(ORACLE.body).toMatch(/function importBackup\s*\(/);
    expect(ORACLE.body).not.toMatch(/execFileSync|child_process/);
  });
});

describe('M-3: backup import hardening', () => {
  const validateCode = loadFunction('validateBackupData');
  const importCode = loadFunction('importBackup');
  const validate = makeValidate(validateCode);

  describe('file size gate before reading', () => {
    function makeTriggerSandbox() {
      const sb = { alerts: [], readCalls: 0, clicked: false, imported: false };
      sb.alert = (m) => { sb.alerts.push(String(m)); };
      sb.importBackup = () => { sb.imported = true; };
      sb.FileReader = function FileReader() {
        this.readAsText = () => { sb.readCalls++; };
      };
      let input = null;
      sb.document = {
        createElement: () => {
          input = { type: '', accept: '', onchange: null, click: () => { sb.clicked = true; } };
          return input;
        }
      };
      vm.createContext(sb);
      vm.runInContext(loadFunction('triggerImportBackup') + '\n;this.__trigger = triggerImportBackup;', sb);
      return { sb, input: () => input };
    }

    it('rejects a selected file larger than 5 MB before reading it', () => {
      const { sb, input } = makeTriggerSandbox();
      sb.__trigger();
      expect(sb.clicked).toBe(true);
      input().files = [{ name: 'huge.json', size: FIVE_MB + 1 }];
      input().onchange({ target: { files: input().files } });
      expect(sb.readCalls).toBe(0);
      expect(sb.imported).toBe(false);
      expect(sb.alerts).toHaveLength(1);
      expect(sb.alerts[0]).not.toBe('');
    });

    it('still reads a file at exactly 5 MB', () => {
      const { sb, input } = makeTriggerSandbox();
      sb.__trigger();
      input().files = [{ name: 'edge.json', size: FIVE_MB }];
      input().onchange({ target: { files: input().files } });
      expect(sb.readCalls).toBe(1);
    });
  });

  it('keeps the friendly malformed-JSON failure and imports nothing', () => {
    const sb = makeImportSandbox({ validateCode, importCode });
    expect(() => runImport(sb, '{not json')).not.toThrow();
    expect(sb.state.alerts).toHaveLength(1);
    expect(sb.progress).toEqual({});
    expect(sb.stats).toEqual({});
    expect(sb.srsStore).toEqual({});
  });

  it('drops unknown stats keys instead of storing them', () => {
    const sb = makeImportSandbox({ validateCode, importCode });
    runImport(sb, JSON.stringify({
      progress: {},
      stats: {
        lastDate: '2026-01-10',
        current: 2,
        longest: 3,
        totalAnswered: 10,
        totalCorrect: 9,
        todayCount: 1,
        evil: '<img src=x onerror=alert(1)>'
      },
      starred: [],
      srs: {},
      dailyGoal: 20
    }));
    expect(sb.state.alerts).toEqual([]);
    expect(sb.stats).toEqual({
      lastDate: '2026-01-10',
      current: 2,
      longest: 3,
      totalAnswered: 10,
      totalCorrect: 9,
      todayCount: 1
    });
  });

  it('drops unknown SRS record keys instead of storing them', () => {
    const sb = makeImportSandbox({ validateCode, importCode });
    runImport(sb, JSON.stringify({
      progress: {},
      stats: {},
      starred: [],
      srs: {
        'obst.apfel': {
          box: 2,
          lastDate: '2026-01-01',
          nextDate: '2026-01-02',
          evil: '<img src=x onerror=alert(1)>'
        }
      },
      dailyGoal: 20
    }));
    expect(sb.state.alerts).toEqual([]);
    expect(sb.srsStore['obst.apfel']).toEqual({
      box: 2,
      lastDate: '2026-01-01',
      nextDate: '2026-01-02'
    });
  });

  it('drops a dailyGoal.updatedAt longer than 40 characters without rejecting the file', () => {
    const sb = makeImportSandbox({ validateCode, importCode });
    runImport(sb, JSON.stringify({
      progress: {},
      stats: {},
      starred: [],
      srs: {},
      dailyGoal: { target: 30, updatedAt: 'x'.repeat(41), junk: '<img src=x onerror=alert(1)>' }
    }));
    expect(sb.state.alerts).toEqual([]);
    expect(sb.state.dailyGoalCalls).toEqual([{ target: 30, preserve: true, updatedAt: '' }]);
  });

  it('preserves a 40-character dailyGoal.updatedAt unchanged', () => {
    const sb = makeImportSandbox({ validateCode, importCode });
    const ts = '2026-01-10T10:00:00.000Z'.padEnd(40, 'Z');
    runImport(sb, JSON.stringify({
      progress: {},
      stats: {},
      starred: [],
      srs: {},
      dailyGoal: { target: 40, updatedAt: ts }
    }));
    expect(sb.state.dailyGoalCalls).toEqual([{ target: 40, preserve: true, updatedAt: ts }]);
  });

  it('shows a different success toast only when something was dropped', () => {
    const cleanSb = makeImportSandbox({ validateCode, importCode });
    runImport(cleanSb, JSON.stringify({
      progress: {},
      stats: { current: 1, longest: 1, totalAnswered: 1, totalCorrect: 1, todayCount: 1, lastDate: '2026-01-10' },
      starred: [], srs: {}, dailyGoal: 20
    }));
    const dirtySb = makeImportSandbox({ validateCode, importCode });
    runImport(dirtySb, JSON.stringify({
      progress: {},
      stats: { current: 1, longest: 1, totalAnswered: 1, totalCorrect: 1, todayCount: 1, lastDate: '2026-01-10', evil: 1 },
      starred: [], srs: {}, dailyGoal: 20
    }));
    expect(cleanSb.state.toasts).toHaveLength(1);
    expect(dirtySb.state.toasts).toHaveLength(1);
    expect(dirtySb.state.toasts[0]).not.toBe(cleanSb.state.toasts[0]);
    expect(dirtySb.state.toasts[0].startsWith(cleanSb.state.toasts[0])).toBe(true);
  });

  it('rejects more than 5,000 SRS records', () => {
    const bigCats = buildBigCategory(5001);
    const srs = {};
    for (let i = 0; i < 5001; i++) {
      srs[`big.w${i}`] = { box: 1, lastDate: '2026-01-01', nextDate: '2026-01-02' };
    }
    const res = validate({ srs }, bigCats);
    expect(res.valid).toBe(false);
  });

  it('rejects more than 5,000 starred ids', () => {
    const bigCats = buildBigCategory(5001);
    const starred = [];
    for (let i = 0; i < 5001; i++) starred.push(`big.w${i}`);
    const res = validate({ starred }, bigCats);
    expect(res.valid).toBe(false);
  });

  it('rejects malformed stats.lastDate and SRS dates', () => {
    expect(validate({ stats: { lastDate: '01/02/2026' } }).valid).toBe(false);
    expect(validate({ stats: { lastDate: '2026-13-40' } }).valid).toBe(false);
    expect(validate({ srs: { 'obst.apfel': { box: 1, lastDate: 'yesterday', nextDate: '2026-01-02' } } }).valid).toBe(false);
    expect(validate({ srs: { 'obst.apfel': { box: 1, lastDate: '2026-01-01', nextDate: '9999-12-31' } } }).valid).toBe(true);
  });

  it('clamps counter values to sane maxima on import', () => {
    const sb = makeImportSandbox({ validateCode, importCode });
    runImport(sb, JSON.stringify({
      progress: {},
      stats: {
        lastDate: '2026-01-10',
        current: 999999999999,
        longest: 999999999999,
        totalAnswered: 999999999999,
        totalCorrect: 999999999999,
        todayCount: 999999999999
      },
      starred: [], srs: {}, dailyGoal: 20
    }));
    expect(sb.state.alerts).toEqual([]);
    for (const key of ['current', 'longest', 'totalAnswered', 'totalCorrect', 'todayCount']) {
      expect(Number.isInteger(sb.stats[key])).toBe(true);
      expect(sb.stats[key]).toBeGreaterThanOrEqual(0);
      expect(sb.stats[key]).toBeLessThanOrEqual(1000000000);
    }
  });

  it('rejects nested prototype-pollution keys in stats, srs, progress and dailyGoal', () => {
    const protoStats = JSON.parse('{"stats":{"lastDate":null,"__proto__":{"polluted":true}}}');
    const protoSrs = JSON.parse('{"srs":{"obst.apfel":{"box":1,"__proto__":{"polluted":true}}}}');
    const protoProgress = JSON.parse('{"progress":{"obst":{"mcq":{"counts":{"__proto__":{"polluted":true}}}}}}');
    const protoGoal = JSON.parse('{"dailyGoal":{"target":20,"__proto__":{"polluted":true}}}');
    expect(validate(protoStats).valid).toBe(false);
    expect(validate(protoSrs).valid).toBe(false);
    expect(validate(protoProgress).valid).toBe(false);
    expect(validate(protoGoal).valid).toBe(false);
    expect({}.polluted).toBeUndefined();
  });

  it('stores no hostile strings anywhere after import', () => {
    const sb = makeImportSandbox({ validateCode, importCode });
    const hostile = '<img src=x onerror=alert(1)>';
    runImport(sb, JSON.stringify({
      progress: { obst: { mcq: { unlocked: 1, counts: { 'obst.apfel': 1 }, coreAcked: true } } },
      stats: { current: 1, longest: 1, totalAnswered: 1, totalCorrect: 1, todayCount: 1, evil: hostile },
      starred: ['obst.apfel'],
      srs: { 'obst.apfel': { box: 1, lastDate: '2026-01-01', nextDate: '2026-01-02', evil: hostile } },
      dailyGoal: { target: 20, updatedAt: hostile.repeat(3), evil: hostile }
    }));
    const stored = JSON.stringify({
      progress: sb.progress,
      stats: sb.stats,
      starred: Array.from(sb.starredSet),
      srs: sb.srsStore,
      dailyGoalCalls: sb.state.dailyGoalCalls
    });
    expect(stored).not.toContain('<img');
    expect(stored).not.toContain('onerror');
  });

  it('imports 1,000 exportBackup()-generated legitimate backups exactly like v1.51', () => {
    const oldSb = makeImportSandbox({
      validateCode: extractFunction(ORACLE.body, 'validateBackupData'),
      importCode: extractFunction(ORACLE.body, 'importBackup')
    });
    const newSb = makeImportSandbox({ validateCode, importCode });
    const gen = makeGenerator(loadFunction('exportBackup'));
    const rng = makeRng(0x5eed1234);
    let differences = 0;
    let firstDiff = null;
    for (let i = 0; i < 1000; i++) {
      const st = randomBackupState(rng);
      gen.progress = st.progress;
      gen.stats = st.stats;
      gen.starredSet = new Set(st.starred);
      gen.srsStore = st.srs;
      gen.__goal = st.goal;
      const json = gen.__export(true);
      resetImportSandbox(oldSb);
      resetImportSandbox(newSb);
      runImport(oldSb, json);
      runImport(newSb, json);
      const a = snapshot(oldSb);
      const b = snapshot(newSb);
      if (a !== b) {
        differences++;
        if (!firstDiff) firstDiff = { i, json, a, b };
      }
    }
    if (differences) console.log('first differential:', JSON.stringify(firstDiff, null, 2));
    expect(differences).toBe(0);
  }, 120000);

  it('imports 200 legacy-shaped numeric-index backups exactly like v1.51', () => {
    const oldSb = makeImportSandbox({
      validateCode: extractFunction(ORACLE.body, 'validateBackupData'),
      importCode: extractFunction(ORACLE.body, 'importBackup')
    });
    const newSb = makeImportSandbox({ validateCode, importCode });
    const rng = makeRng(0x1e9ac7);
    let differences = 0;
    for (let i = 0; i < 200; i++) {
      const progress = {};
      if (rng() < 0.8) {
        progress.obst = {
          mcq: {
            unlocked: Math.floor(rng() * 5),
            counts: { '0': Math.floor(rng() * 11), '1': Math.floor(rng() * 11) }
          }
        };
      }
      const totalAnswered = Math.floor(rng() * 1000);
      const backup = {
        version: 2,
        dataFormat: 1,
        exportDate: '2025-06-01T00:00:00.000Z',
        progress,
        stats: {
          lastDate: rng() < 0.5 ? null : '2025-05-30',
          current: Math.floor(rng() * 50),
          longest: Math.floor(rng() * 50),
          totalAnswered,
          totalCorrect: Math.floor(rng() * (totalAnswered + 1)),
          todayCount: Math.floor(rng() * 20)
        },
        starred: rng() < 0.5 ? [] : ['obst_0'],
        srs: rng() < 0.5 ? {} : { 'obst_0': { box: Math.floor(rng() * 5), lastDate: '2025-05-30', nextDate: '2025-06-10' } },
        dailyGoal: 5 + Math.floor(rng() * 196)
      };
      const json = JSON.stringify(backup);
      resetImportSandbox(oldSb);
      resetImportSandbox(newSb);
      runImport(oldSb, json);
      runImport(newSb, json);
      if (snapshot(oldSb) !== snapshot(newSb)) differences++;
    }
    expect(differences).toBe(0);
  }, 60000);

  it('imports 300 legacy numeric-index backups through the real migration exactly like v1.51', () => {
    const oldSb = makeImportSandbox({
      validateCode: extractFunction(ORACLE.body, 'validateBackupData'),
      importCode: extractFunction(ORACLE.body, 'importBackup'),
      mergePolicy: realMergePolicy
    });
    const newSb = makeImportSandbox({ validateCode, importCode, mergePolicy: realMergePolicy });
    const rng = makeRng(0x1e9ac7);
    let differences = 0;
    let firstDiff = null;
    for (let i = 0; i < 300; i++) {
      const progress = {};
      for (const cat of CATEGORIES) {
        if (rng() < 0.75) {
          const catProg = {};
          if (rng() < 0.3) catProg.coreAcked = rng() < 0.5;
          for (const mode of PROGRESS_MODES) {
            if (rng() < 0.5) {
              const counts = {};
              cat.words.forEach((w, idx) => {
                if (rng() < 0.5) counts[String(idx)] = Math.floor(rng() * 11);
              });
              catProg[mode] = {
                unlocked: Math.floor(rng() * (cat.words.length + 1)),
                counts
              };
              if (rng() < 0.5) catProg[mode].coreAcked = rng() < 0.5;
            }
          }
          progress[cat.id] = catProg;
        }
      }
      const totalAnswered = Math.floor(rng() * 2000);
      const stats = rng() < 0.15 ? {} : {
        lastDate: rng() < 0.2 ? null : '2025-05-30',
        current: Math.floor(rng() * 120),
        longest: Math.floor(rng() * 120),
        totalAnswered,
        totalCorrect: Math.floor(rng() * (totalAnswered + 1)),
        todayCount: Math.floor(rng() * 30)
      };
      const starred = [];
      for (const cat of CATEGORIES) {
        cat.words.forEach((w, idx) => {
          if (rng() < 0.2) starred.push(`${cat.id}_${idx}`);
        });
      }
      const srs = {};
      for (const cat of CATEGORIES) {
        cat.words.forEach((w, idx) => {
          if (rng() < 0.25) {
            const box = Math.floor(rng() * 5);
            srs[`${cat.id}_${idx}`] = {
              box,
              lastDate: '2025-05-30',
              nextDate: box === 4 && rng() < 0.4 ? '9999-12-31' : '2025-06-10'
            };
          }
        });
      }
      const backup = {
        version: 2,
        exportDate: '2025-06-01T00:00:00.000Z',
        progress,
        stats,
        starred,
        srs,
        dailyGoal: 5 + Math.floor(rng() * 196)
      };
      const json = JSON.stringify(backup);
      resetImportSandbox(oldSb);
      resetImportSandbox(newSb);
      runImport(oldSb, json);
      runImport(newSb, json);
      const a = snapshot(oldSb);
      const b = snapshot(newSb);
      if (a !== b) {
        differences++;
        if (!firstDiff) firstDiff = { i, json, a, b };
      }
    }
    if (differences) console.log('first legacy differential:', JSON.stringify(firstDiff, null, 2));
    expect(differences).toBe(0);
  }, 120000);
});
