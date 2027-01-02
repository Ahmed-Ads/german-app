/**
 * tests/source_contract.test.js
 *
 * Executable guards for the "must never change" list in
 * audit/architecture/ARCHITECTURE_AUDIT.md section 7.2.
 *
 * These tests intentionally read the real repository files. They are not
 * layout tests for the future src/ split; they protect user data and runtime
 * contracts that a refactor must preserve byte-for-byte.
 */

import fs from 'fs';
import path from 'path';
import vm from 'vm';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';
import { describe, it, expect } from 'vitest';
import { getAppSourcePaths, loadBlock } from './helpers/app-source.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);

const EXPECTED_VOCAB_HASH = 'aaa98009565438932d7a6a86e6284fcf4d5c632de8f6f4f6bc54fcca2c42478a';

function readRepoFile(relPath) {
  const full = path.join(ROOT, relPath);
  if (!fs.existsSync(full)) {
    throw new Error(`Required contract file is missing: ${relPath} (${full})`);
  }
  return fs.readFileSync(full, 'utf8').replace(/\r\n/g, '\n');
}

function assertContains(haystack, needle, message) {
  expect(haystack.includes(needle), `${message}\nMissing: ${needle}`).toBe(true);
}

function assertMatches(text, pattern, message) {
  expect(pattern.test(text), `${message}\nPattern not found: ${pattern}`).toBe(true);
}

/** Python json.dumps(sort_keys=True, separators=(",", ":")) equivalent. */
function canonicalJson(value) {
  if (Array.isArray(value)) {
    return '[' + value.map(canonicalJson).join(',') + ']';
  }
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map((key) =>
      JSON.stringify(key) + ':' + canonicalJson(value[key])
    ).join(',') + '}';
  }
  return JSON.stringify(value);
}

function sha256(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

/** Evaluate data/categories.js in an isolated VM and normalise hasArticles. */
function loadCategories() {
  const file = path.join(ROOT, 'data', 'categories.js');
  if (!fs.existsSync(file)) throw new Error('Missing vocabulary source: data/categories.js');
  const source = fs.readFileSync(file, 'utf8') + '\n;globalThis.__CATEGORIES = CATEGORIES;';
  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: 'data/categories.js' });
  const categories = sandbox.__CATEGORIES;
  expect(Array.isArray(categories), 'data/categories.js did not evaluate to a CATEGORIES array').toBe(true);
  return categories.map((cat) => ({ ...cat, hasArticles: Boolean(cat.hasArticles) }));
}

describe('source contract: vocabulary is immutable', () => {
  it('canonical vocabulary SHA-256 matches the published baseline', () => {
    const categories = loadCategories();
    const hash = sha256(canonicalJson(categories));
    expect(hash, `Canonical vocabulary hash changed!\nExpected: ${EXPECTED_VOCAB_HASH}\nActual:   ${hash}`).toBe(EXPECTED_VOCAB_HASH);
  });

  it('vocabulary file still contains 40 categories and 1,601 words', () => {
    const categories = loadCategories();
    const wordCount = categories.reduce((sum, cat) => sum + (Array.isArray(cat.words) ? cat.words.length : 0), 0);
    expect(categories.length, `Category count changed (expected 40, got ${categories.length})`).toBe(40);
    expect(wordCount, `Word count changed (expected 1601, got ${wordCount})`).toBe(1601);
  });

  it('vocab_baseline.json agrees with data/categories.js', () => {
    const baselinePath = path.join(ROOT, 'vocab_baseline.json');
    expect(fs.existsSync(baselinePath), 'vocab_baseline.json is missing').toBe(true);
    const baseline = JSON.parse(fs.readFileSync(baselinePath, 'utf8'));
    const hash = sha256(canonicalJson(baseline));
    expect(hash, `vocab_baseline.json hash changed!\nExpected: ${EXPECTED_VOCAB_HASH}\nActual:   ${hash}`).toBe(EXPECTED_VOCAB_HASH);
  });
});

describe('source contract: localStorage key names', () => {
  const keys = require('../src/data/keys.js');

  it('STORAGE_KEYS keeps every existing key and value', () => {
    expect(keys.STORAGE_KEYS, 'STORAGE_KEYS changed!').toEqual({
      PROGRESS: 'german-arabic-progress-v1',
      STATS: 'german-arabic-stats-v1',
      STARRED: 'deutsch_starred_v1',
      SRS: 'deutsch_srs_v1',
      DAILY_GOAL: 'deutsch_daily_goal_v1',
      SCHEMA: 'deutsch_schema_version'
    });
  });

  it('every real key literal used by migrations is still registered', () => {
    for (const key of [
      'german-arabic-progress-v1',
      'german-arabic-stats-v1',
      'deutsch_starred_v1',
      'deutsch_srs_v1',
      'deutsch_daily_goal_v1',
      'deutsch_schema_version',
      'deutsch_daily_goal_updated_at_v1',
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
      'deutsch_sync_redirect_pending',
      '__test_storage__'
    ]) {
      expect(keys.STORAGE_KEY_BY_NAME[key], `Storage key ${key} disappeared from the registry`).toBeDefined();
      expect(keys.STORAGE_KEY_BY_NAME[key].name).toBe(key);
    }
  });
});

describe('source contract: cloud sync payload', () => {
  it('createCloudPayload keeps the exact 8-key shape and schemaVersion 1', () => {
    const SyncMergePolicy = require('../sync/merge_policy.js');
    const payload = SyncMergePolicy.createCloudPayload({}, []);
    expect(Object.keys(payload).sort(), 'Cloud payload top-level keys changed').toEqual([
      'dailyGoal', 'dataVersion', 'progress', 'schemaVersion', 'srs', 'starred', 'stats', 'updatedAt'
    ]);
    expect(payload.schemaVersion, 'Cloud payload schemaVersion must stay 1').toBe(1);
    expect(payload.updatedAt, 'Cloud payload updatedAt must be an ISO string').toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('mergeFullUserData also emits schemaVersion 1 with the same keys', () => {
    const SyncMergePolicy = require('../sync/merge_policy.js');
    const merged = SyncMergePolicy.mergeFullUserData({}, {}, []);
    expect(Object.keys(merged).sort(), 'Merged cloud payload top-level keys changed').toEqual([
      'dailyGoal', 'dataVersion', 'progress', 'schemaVersion', 'srs', 'starred', 'stats', 'updatedAt'
    ]);
    expect(merged.schemaVersion, 'Merged payload schemaVersion must stay 1').toBe(1);
  });

  it('validateCloudDocument rejects a future schemaVersion', () => {
    const SyncMergePolicy = require('../sync/merge_policy.js');
    const result = SyncMergePolicy.validateCloudDocument({ schemaVersion: 2 }, []);
    expect(result.valid, 'schemaVersion 2 must remain invalid until an explicit migration exists').toBe(false);
  });
});

describe('source contract: firestore.rules bounds', () => {
  const rules = () => readRepoFile('firestore.rules');

  it('owner placeholder fails closed and is retained in the repository', () => {
    const text = rules();
    assertContains(text, "request.auth.uid == 'ALLOWED_UID_PLACEHOLDER'",
      'The fail-closed owner placeholder disappeared; production access would become unauthenticated');
    assertContains(text, 'ALLOWED_UID_PLACEHOLDER',
      'ALLOWED_UID_PLACEHOLDER must stay in the committed rules file');
  });

  it('top-level document keys and schemaVersion are unchanged', () => {
    const text = rules();
    for (const key of ['schemaVersion', 'dataVersion', 'updatedAt', 'progress', 'stats', 'starred', 'srs', 'dailyGoal']) {
      assertContains(text, `'${key}'`, `Required cloud field ${key} is missing from firestore.rules`);
    }
    assertMatches(text, /schemaVersion\s*==\s*1/, 'firestore.rules must still require schemaVersion == 1');
  });

  it('structural bounds are unchanged', () => {
    const text = rules();
    const expectedBounds = [
      [/progress\.size\(\)\s*<=\s*100/, 'progress map bound (<= 100)'],
      [/stats\.size\(\)\s*<=\s*20/, 'stats map bound (<= 20)'],
      [/starred\.size\(\)\s*<=\s*5000/, 'starred list bound (<= 5000)'],
      [/srs\.size\(\)\s*<=\s*5000/, 'srs map bound (<= 5000)'],
      [/dailyGoal\.size\(\)\s*<=\s*2/, 'dailyGoal map bound (<= 2)'],
      [/dailyGoal\.target\s*>=\s*5/, 'dailyGoal minimum (5)'],
      [/dailyGoal\.target\s*<=\s*200/, 'dailyGoal maximum (200)'],
      [/updatedAt\.size\(\)\s*<=\s*40/, 'updatedAt length bound (<= 40)']
    ];
    for (const [pattern, label] of expectedBounds) {
      assertMatches(text, pattern, `Firestore bound removed or changed: ${label}`);
    }
  });
});

describe('source contract: Stage 4c engine state mirrors', () => {
  const html = () => readRepoFile('index.html');

  function mirrorBlock(text) {
    const start = text.indexOf('function mirrorGlobals(){');
    expect(start, 'mirrorGlobals() helper is missing from index.html').toBeGreaterThanOrEqual(0);
    const end = text.indexOf('\n}', start);
    expect(end, 'mirrorGlobals() helper is not closed').toBeGreaterThan(start);
    return { start, end: end + 2, block: text.slice(start, end + 2) };
  }

  it('mirrorGlobals assigns the four learning-state globals from engine.state', () => {
    const { block } = mirrorBlock(html());
    for (const [globalName, stateProp] of [
      ['progress', 'progress'],
      ['stats', 'stats'],
      ['starredSet', 'starred'],
      ['srsStore', 'srs']
    ]) {
      expect(block, `mirrorGlobals must mirror ${globalName} from engine.state.${stateProp}`)
        .toContain(`${globalName} = legacyEngine.state.${stateProp};`);
    }
  });

  it('no direct reassignment of progress/stats/starredSet/srsStore outside mirrorGlobals', () => {
    const text = html();
    const { start, end } = mirrorBlock(text);
    const outside = text.slice(0, start) + text.slice(end);
    const lines = outside.split('\n');
    const violations = [];
    const reassign = /(^|[^.\w$])(starredSet|srsStore|progress|stats)\s*=(?!=)/;
    const declaration = /^\s*(?:let|const|var)\s+(starredSet|srsStore|progress|stats)\s*=/;
    lines.forEach((line, i) => {
      if (line.trim().startsWith('//')) return;
      if (declaration.test(line)) return;
      if (reassign.test(line)) violations.push(`${i + 1}: ${line.trim()}`);
    });
    expect(violations, 'Direct state-global reassignment found outside mirrorGlobals()').toEqual([]);
  });

  it('every hydration, reset, backup import, legacy migration and sync apply replace calls mirrorGlobals', () => {
    const text = html();
    const required = [
      'legacyEngine.hydrateProgress(parsed);\n  mirrorGlobals();',
      'legacyEngine.hydrateStats(parsed);\n  mirrorGlobals();',
      'legacyEngine.hydrateStarred(parsed);\n  mirrorGlobals();',
      'legacyEngine.hydrateSrs(parsed);\n  mirrorGlobals();',
      'legacyEngine.commands.resetLearningState();\n  mirrorGlobals();',
      'legacyEngine.state.progress = cleanProg;\n    mirrorGlobals();',
      'legacyEngine.state.stats = cleanStats;\n    mirrorGlobals();',
      'legacyEngine.state.starred = new Set((data.starred || []).filter(item => allActiveWordIds.has(item)));\n    mirrorGlobals();',
      'legacyEngine.state.srs = cleanSrs;\n    mirrorGlobals();',
      'legacyEngine.state.starred = new Set(migrated.starred || []);\n        mirrorGlobals();',
      'Object.assign(progress, merged.progress);\n          mirrorGlobals();',
      'Object.assign(stats, merged.stats);\n          mirrorGlobals();',
      'Object.assign(srsStore, merged.srs);\n          mirrorGlobals();',
      'mirrorGlobals();\n\n  requestPersistentStorageOnce();'
    ];
    for (const snippet of required) {
      assertContains(text, snippet, 'State replacement must be followed by mirrorGlobals()');
    }
    assertMatches(text,
      /if\(merged\.starred\)\{[\s\S]*?mirrorGlobals\(\);\s*saveStarredSoon\(\);/,
      'Sync starred replacement must call mirrorGlobals() before saving');
  });

  it('setDailyGoal remains in index.html as a wrapper over the Stage 4e-2 engine command', () => {
    const text = html();
    assertContains(text, 'function setDailyGoal(g, preserveTimestamp = false, customTimestamp = null){',
      'setDailyGoal must stay in index.html');
    assertContains(text, 'const clamped = legacyEngine.commands.setDailyGoal(g, preserveTimestamp, customTimestamp);',
      'setDailyGoal must delegate to the engine command');
    const root = readRepoFile('src/engine/index.js');
    assertContains(root, 'goalUpdatedAt = new Date(nowMs()).toISOString();',
      'goal default timestamp must use the injected clock');
    assertContains(root, 'store.saveDailyGoal(clamped, goalUpdatedAt);',
      'goal write must go through the injected store');
  });
});

describe('source contract: Stage 4d SRS and starred engine commands', () => {
  const html = () => readRepoFile('index.html');
  const srsModule = () => readRepoFile('src/engine/srs.js');
  const starredModule = () => readRepoFile('src/engine/starred.js');
  const engineRoot = () => readRepoFile('src/engine/index.js');

  function fnBlock(text, name, nextName) {
    const start = text.indexOf(`function ${name}(`);
    expect(start, `${name} wrapper is missing`).toBeGreaterThanOrEqual(0);
    const endToken = nextName.startsWith('/*') ? nextName : `function ${nextName}(`;
    const end = text.indexOf(endToken, start + 1);
    expect(end, `${nextName} wrapper is missing`).toBeGreaterThan(start);
    return text.slice(start, end);
  }

  it('index.html loads the pure SRS/starred modules at v48 before the store and composition root', () => {
    const text = html();
    assertContains(text, '<script src="src/engine/srs.js?v=48"></script>', 'srs.js script tag missing');
    assertContains(text, '<script src="src/engine/starred.js?v=48"></script>', 'starred.js script tag missing');
    const srsTag = text.indexOf('src/engine/srs.js?v=48');
    const starredTag = text.indexOf('src/engine/starred.js?v=48');
    const storeTag = text.indexOf('src/data/engine-store.js?v=48');
    const rootTag = text.indexOf('src/engine/index.js?v=48');
    expect(srsTag).toBeLessThan(starredTag);
    expect(starredTag).toBeLessThan(storeTag);
    expect(storeTag).toBeLessThan(rootTag);
  });

  it('the nine legacy wrappers stay in index.html and delegate to legacyEngine commands/queries', () => {
    const text = html();
    const wrappers = [
      ['isStarred', 'toggleStar', 'return legacyEngine.queries.isStarred(catId, target);'],
      ['toggleStar', 'toggleStarFeedback', 'const active = legacyEngine.commands.toggleStar(catId, target);'],
      ['starredPool', '/* ---------- Leitner Spaced Repetition System (SRS) ---------- */', 'return legacyEngine.queries.starredPool();'],
      ['isMastered', 'masteredSrsEntries', 'return legacyEngine.queries.isMastered(wid);'],
      ['masteredSrsEntries', 'setMastered', 'return legacyEngine.queries.masteredSrsEntries();'],
      ['setMastered', 'restoreMastered', 'return legacyEngine.commands.setMastered(catId, idx);'],
      ['restoreMastered', 'updateSrs', 'legacyEngine.commands.restoreMastered(wid, prev, opts);'],
      ['updateSrs', 'srsDuePool', 'legacyEngine.commands.updateSrs(catId, target, ok, mode);'],
      ['srsDuePool', '/* ---------- Daily Goal ---------- */', 'return legacyEngine.queries.srsDuePool();']
    ];
    for (const [name, next, delegation] of wrappers) {
      const block = fnBlock(text, name, next);
      expect(block, `${name} must delegate to legacyEngine`).toContain(delegation);
      expect(block, `${name} wrapper must not save directly`).not.toMatch(/saveSrs|saveStarred|saveSrsSoon|saveStarredSoon|notifyChange/);
    }
  });

  it('toggleStar keeps save -> notify inside the command and shows the exact toast after it in the wrapper', () => {
    const text = html();
    const block = fnBlock(text, 'toggleStar', 'toggleStarFeedback');
    const commandIdx = block.indexOf('legacyEngine.commands.toggleStar(catId, target)');
    const addIdx = block.indexOf('showToast(');
    expect(commandIdx, 'toggleStar must call the engine command first').toBeGreaterThanOrEqual(0);
    expect(addIdx, 'toggleStar must still show a toast').toBeGreaterThan(commandIdx);
    assertContains(block, "showToast('تمت إضافة الكلمة إلى المفضلة ⭐');", "star-added toast changed");
    assertContains(block, "showToast('تمت إزالة الكلمة من المميزة ⭐');", "star-removed toast changed");
    const root = engineRoot();
    assertContains(root, 'if(store && typeof store.saveSrs === \'function\') store.saveSrs(state.srs);\n    if(store && typeof store.notifyChange === \'function\') store.notifyChange();',
      'SRS save must precede notifyChange');
    assertContains(root, 'if(store && typeof store.saveStarred === \'function\') store.saveStarred(state.starred);\n    if(store && typeof store.notifyChange === \'function\') store.notifyChange();',
      'starred save must precede notifyChange');
  });

  it('engine commands persist only when a mutation is actually performed', () => {
    const root = engineRoot();
    assertContains(root, 'const changed = srsUpdate(state, categories, nowToday(), catId, target, ok, mode);\n      if(changed) persistSrs();',
      'updateSrs must save/notify only when state changed');
    assertContains(root, 'if(!wid) return;\n      srsRestoreMastered(state, nowToday(), wid, prev, opts);\n      persistSrs();',
      'restoreMastered must no-op on falsy wid before saving');
    assertContains(root, 'const active = starredToggle(state, categories, catId, target);\n      persistStarred();\n      return active;',
      'toggleStar command must persist and return the toggled state');
  });

  it('the new pure modules never touch DOM, window, storage or Date', () => {
    for (const [label, text] of [['src/engine/srs.js', srsModule()], ['src/engine/starred.js', starredModule()]]) {
      for (const forbidden of ['window.', 'document.', 'localStorage', 'appStorage', 'new Date', 'Date.now', 'showToast(', 'render(']) {
        expect(text, `${label} must not reference ${forbidden}`).not.toContain(forbidden);
      }
    }
  });

  it('engine index exposes all nine command/query methods', () => {
    const root = engineRoot();
    for (const name of ['updateSrs', 'setMastered', 'restoreMastered', 'toggleStar']) {
      expect(root, `engine commands.${name} missing`).toContain(`${name}(`);
    }
    for (const name of ['isStarred', 'starredPool', 'isMastered', 'masteredSrsEntries', 'srsDuePool']) {
      expect(root, `engine queries.${name} missing`).toContain(`${name}(`);
    }
  });
});

describe('source contract: Stage 4e-1 progress and unlock engine modules', () => {
  const html = () => readRepoFile('index.html');
  const progressModule = () => readRepoFile('src/engine/progress.js');
  const unlocksModule = () => readRepoFile('src/engine/unlocks.js');
  const engineRoot = () => readRepoFile('src/engine/index.js');

  function fnBlock(text, name, nextName) {
    const start = text.indexOf(`function ${name}(`);
    expect(start, `${name} wrapper is missing`).toBeGreaterThanOrEqual(0);
    const endToken = nextName.startsWith('/*') ? nextName : `function ${nextName}(`;
    const end = text.indexOf(endToken, start + 1);
    expect(end, `${nextName} wrapper is missing`).toBeGreaterThan(start);
    return text.slice(start, end);
  }

  it('index.html loads progress.js then unlocks.js at v48 before the store and composition root', () => {
    const text = html();
    assertContains(text, '<script src="src/engine/progress.js?v=48"></script>', 'progress.js script tag missing');
    assertContains(text, '<script src="src/engine/unlocks.js?v=48"></script>', 'unlocks.js script tag missing');
    const starredTag = text.indexOf('src/engine/starred.js?v=48');
    const progressTag = text.indexOf('src/engine/progress.js?v=48');
    const unlocksTag = text.indexOf('src/engine/unlocks.js?v=48');
    const storeTag = text.indexOf('src/data/engine-store.js?v=48');
    const rootTag = text.indexOf('src/engine/index.js?v=48');
    expect(starredTag).toBeLessThan(progressTag);
    expect(progressTag).toBeLessThan(unlocksTag);
    expect(unlocksTag).toBeLessThan(storeTag);
    expect(storeTag).toBeLessThan(rootTag);
  });

  it('the fourteen legacy wrappers stay in index.html and delegate to legacyEngine', () => {
    const text = html();
    const wrappers = [
      ['computeMasteredCount', 'saveProgressSoon', 'return legacyEngine.queries.computeMasteredCount();'],
      ['ensureProgress', 'coreDone', 'return legacyEngine.commands.ensureProgress(catId, mode);'],
      ['coreDone', 'getWordCount', 'return legacyEngine.queries.coreDone(catId, mode);'],
      ['getWordCount', 'setWordCount', 'return legacyEngine.queries.getWordCount(catId, mode, target);'],
      ['setWordCount', 'resetAllProgress', 'legacyEngine.commands.setWordCount(catId, mode, target, val);'],
      ['reinforceWord', 'reinforcePlural', 'legacyEngine.commands.reinforceWord(catId, idx);'],
      ['reinforcePlural', 'learnedPool', 'legacyEngine.commands.reinforcePlural(catId, idx);'],
      ['unlockedIndices', 'activeIndices', 'return legacyEngine.queries.unlockedIndices(catId, mode);'],
      ['activeIndices', 'masteredUnlockedIndices', 'return legacyEngine.queries.activeIndices(catId, mode);'],
      ['masteredUnlockedIndices', 'maybeUnlockMore', 'return legacyEngine.queries.masteredUnlockedIndices(catId, mode);'],
      ['maybeUnlockMore', 'categoryProgressPct', 'legacyEngine.commands.maybeUnlockMore(catId, mode);'],
      ['categoryProgressPct', 'sentenceLine', 'return legacyEngine.queries.categoryProgressPct(catId, mode);'],
      ['wordIsMastered', 'computeArticleMastery', 'return legacyEngine.queries.wordIsMastered(cat, w);'],
      ['computeArticleMastery', 'voiceUiData', 'return legacyEngine.queries.computeArticleMastery();']
    ];
    for (const [name, next, delegation] of wrappers) {
      const block = fnBlock(text, name, next);
      expect(block, `${name} must delegate to legacyEngine`).toContain(delegation);
      expect(block, `${name} wrapper must not save or notify directly`).not.toMatch(/saveProgressSoon|saveProgress|notifyChange|localStorage/);
      expect(block, `${name} wrapper must not contain a second implementation`).not.toMatch(/PROGRESS_MODES|resolveWordId|threshFor|coreCountFor|UNLOCK_STEP|\.counts\[/);
    }
  });

  it('progress persistence saves before notifying for setWordCount and only saves for reinforce*', () => {
    const root = engineRoot();
    assertContains(root,
      "function persistProgress(){\n    if(store && typeof store.saveProgress === 'function') store.saveProgress(() => state.progress);\n    if(store && typeof store.notifyChange === 'function') store.notifyChange();\n  }",
      'progress save must precede notifyChange');
    assertContains(root,
      "function saveProgressOnly(){\n    if(store && typeof store.saveProgress === 'function') store.saveProgress(() => state.progress);\n  }",
      'reinforce save-only helper must not notify');
    assertContains(root,
      'if(!progressSetWordCount(state, categories, catId, mode, target, val)) return;\n      persistProgress();',
      'setWordCount must save/notify only when the write was applied');
    assertContains(root,
      'if(unlocksReinforceWord(state, categories, catId, idx)) saveProgressOnly();',
      'reinforceWord must save only for a real mutation');
    assertContains(root,
      'if(unlocksReinforcePlural(state, categories, catId, idx)) saveProgressOnly();',
      'reinforcePlural must save only for a real mutation');
  });

  it('the new pure modules never touch DOM, window, storage or Date', () => {
    for (const [label, text] of [['src/engine/progress.js', progressModule()], ['src/engine/unlocks.js', unlocksModule()]]) {
      for (const forbidden of ['window.', 'document.', 'localStorage', 'appStorage', 'new Date', 'Date.now', 'showToast(', 'render(']) {
        expect(text, `${label} must not reference ${forbidden}`).not.toContain(forbidden);
      }
    }
  });

  it('engine index exposes all fourteen progress/unlock command and query methods', () => {
    const root = engineRoot();
    for (const name of ['ensureProgress', 'setWordCount', 'reinforceWord', 'reinforcePlural', 'maybeUnlockMore']) {
      expect(root, `engine commands.${name} missing`).toContain(`${name}(`);
    }
    for (const name of ['getWordCount', 'computeMasteredCount', 'coreDone', 'unlockedIndices', 'activeIndices', 'masteredUnlockedIndices', 'categoryProgressPct', 'wordIsMastered', 'computeArticleMastery']) {
      expect(root, `engine queries.${name} missing`).toContain(`${name}(`);
    }
  });
});

describe('source contract: Stage 4e-2 stats, goal, pool and scheduler engine modules', () => {
  const html = () => readRepoFile('index.html');
  const statsModule = () => readRepoFile('src/engine/stats.js');
  const goalModule = () => readRepoFile('src/engine/goal.js');
  const poolsModule = () => readRepoFile('src/engine/pools.js');
  const schedulerModule = () => readRepoFile('src/engine/scheduler.js');
  const engineRoot = () => readRepoFile('src/engine/index.js');

  function fnBlock(text, name, nextName) {
    const start = text.indexOf(`function ${name}(`);
    expect(start, `${name} wrapper is missing`).toBeGreaterThanOrEqual(0);
    const endToken = nextName.startsWith('/') ? nextName : `function ${nextName}(`;
    const end = text.indexOf(endToken, start + 1);
    expect(end, `${nextName} wrapper is missing`).toBeGreaterThan(start);
    return text.slice(start, end);
  }

  it('index.html loads stats, goal, pools and scheduler at v48 in order before the store and composition root', () => {
    const text = html();
    const tags = ['stats', 'goal', 'pools', 'scheduler'];
    for (const name of tags) {
      assertContains(text, `<script src="src/engine/${name}.js?v=48"></script>`, `${name}.js script tag missing`);
    }
    const unlocksTag = text.indexOf('src/engine/unlocks.js?v=48');
    const storeTag = text.indexOf('src/data/engine-store.js?v=48');
    const rootTag = text.indexOf('src/engine/index.js?v=48');
    let previous = unlocksTag;
    for (const name of tags) {
      const tag = text.indexOf(`src/engine/${name}.js?v=48`);
      expect(tag, `${name}.js must come after unlocks.js`).toBeGreaterThan(previous);
      previous = tag;
    }
    expect(previous).toBeLessThan(storeTag);
    expect(storeTag).toBeLessThan(rootTag);
  });

  it('the twelve legacy wrappers stay in index.html and delegate to legacyEngine', () => {
    const text = html();
    const wrappers = [
      ['displayStreak', 'recordActivity', 'return legacyEngine.queries.displayStreak();'],
      ['recordActivity', 'refreshGoalDisplay', 'legacyEngine.commands.recordActivity(ok);'],
      ['getTodayCount', 'validateBackupData', 'return legacyEngine.queries.getTodayCount();'],
      ['creditMasteryIfNew', 'applyResult', 'legacyEngine.commands.creditMasteryIfNew(catId, mode, idx, wid, th);'],
      ['getDailyGoalRecord', 'getDailyGoal', 'return legacyEngine.queries.getDailyGoalRecord();'],
      ['setDailyGoal', 'getTodayCount', 'const clamped = legacyEngine.commands.setDailyGoal(g, preserveTimestamp, customTimestamp);'],
      ['learnedPool', 'difficultPool', 'return legacyEngine.queries.learnedPool();'],
      ['difficultPool', 'unlockedIndices', 'return legacyEngine.queries.difficultPool(mode);'],
      ['pickQuestionIndex', 'renderUmlautBar', 'return legacyEngine.queries.pickQuestionIndex(catId, mode, lastIdx);'],
      ['getVerbConjPool', 'selectConjSession', 'return legacyEngine.queries.getVerbConjPool();'],
      ['selectConjSession', 'newConjState', 'return legacyEngine.queries.selectConjSession(pool, getCountFn, maxCount);'],
      ['computeConjMasteredCount', 'newConjState', 'return legacyEngine.queries.computeConjMasteredCount();']
    ];
    for (const [name, next, delegation] of wrappers) {
      const block = fnBlock(text, name, next);
      expect(block, `${name} must delegate to legacyEngine`).toContain(delegation);
      expect(block, `${name} wrapper must not contain a second implementation`).not.toMatch(/PROGRESS_MODES|resolveWordIdIn|threshFor|daysBetween|CATEGORIES|Math\.random|appStorage/);
    }
  });

  it('recordActivity and creditMasteryIfNew keep their exact persistence and UI order', () => {
    const root = engineRoot();
    assertContains(root,
      "function persistStats(){\n    if(store && typeof store.saveStats === 'function') store.saveStats(() => state.stats);\n    if(store && typeof store.notifyChange === 'function') store.notifyChange();\n  }",
      'stats save must precede notifyChange');
    assertContains(root,
      'statsRecordActivity(state, ok, nowToday, requestPersistNow);\n      persistStats();',
      'recordActivity must pass the persist hook before saving stats');
    assertContains(root,
      "const credited = statsCreditMasteryIfNew(state, categories, catId, mode, idx, wid, th);\n      if(!credited) return false;\n      persistStats();\n      emit({ type: 'goalProgress', catId: catId, mode: mode, idx: idx });\n      return true;",
      'creditMasteryIfNew must save/notify, emit goalProgress, and return true only when credited');
    const wrapper = fnBlock(html(), 'creditMasteryIfNew', 'applyResult');
    expect(wrapper).toContain('legacyEngine.commands.creditMasteryIfNew(catId, mode, idx, wid, th);');
    expect(wrapper, 'the UI goal refresh must be subscribed to the engine goalProgress event, not called here')
      .not.toContain('refreshGoalDisplay');
    expect(wrapper, 'UI refresh must not run inside the pure engine command').not.toMatch(/saveStats|notifyChange/);
  });

  it('daily goal hydration and command use state/store/clock with no dead implicit global', () => {
    const text = html();
    assertContains(text, 'legacyEngine.hydrateGoal(legacyEngineStore.loadDailyGoal());',
      'init() must hydrate engine.state.goal from the store without extra writes');
    assertContains(text, 'legacyEngine.commands.setDailyGoal(g, preserveTimestamp, customTimestamp);',
      'setDailyGoal must delegate the write and timestamp to the engine command');
    const { block: mirror } = (() => {
      const start = text.indexOf('function mirrorGlobals(){');
      const end = text.indexOf('\n}', start);
      return { block: text.slice(start, end + 2) };
    })();
    expect(mirror, 'mirrorGlobals must not write the dead dailyGoal global').not.toContain('dailyGoal');
    expect(text, 'index.html must not assign the dead implicit dailyGoal global').not.toMatch(/(^|[^.\w$])dailyGoal\s*=/m);

    const root = engineRoot();
    assertContains(root,
      'setDailyGoal(g, preserveTimestamp = false, customTimestamp = null){',
      'engine commands.setDailyGoal missing');
    assertContains(root, 'const clamped = goalNormalizeDailyGoal(g);',
      'goal normalization must live in src/engine/goal.js');
    assertContains(root, 'goalUpdatedAt = new Date(nowMs()).toISOString();',
      'goal default timestamp must use the injected clock');
    assertContains(root, 'store.saveDailyGoal(clamped, goalUpdatedAt);',
      'goal write must go through the injected store');
    assertContains(readRepoFile('src/engine/state.js'), 'function hydrateGoal(parsed){',
      'hydrateGoal must live in src/engine/state.js');
    assertContains(readRepoFile('src/engine/state.js'), 'hydrateGoal,',
      'hydrateGoal must be exported by state.js');
    assertContains(root, 'hydrateGoal: hydrateGoalState,',
      'engine must expose hydrateGoal');
  });

  it('engine index exposes the 4e-2 commands and queries', () => {
    const root = engineRoot();
    for (const name of ['recordActivity', 'creditMasteryIfNew', 'setDailyGoal']) {
      expect(root, `engine commands.${name} missing`).toContain(`${name}(`);
    }
    for (const name of ['displayStreak', 'getTodayCount', 'getDailyGoalRecord', 'learnedPool', 'difficultPool', 'pickQuestionIndex', 'getVerbConjPool', 'selectConjSession', 'computeConjMasteredCount']) {
      expect(root, `engine queries.${name} missing`).toContain(`${name}(`);
    }
  });

  it('the new pure modules never touch DOM, window, storage, Date or Math.random', () => {
    for (const [label, text] of [
      ['src/engine/stats.js', statsModule()],
      ['src/engine/goal.js', goalModule()],
      ['src/engine/pools.js', poolsModule()],
      ['src/engine/scheduler.js', schedulerModule()]
    ]) {
      const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
      for (const forbidden of ['window.', 'document.', 'localStorage', 'appStorage', 'new Date', 'Date.now', 'Math.random', 'showToast(', 'render(']) {
        expect(code, `${label} must not reference ${forbidden}`).not.toContain(forbidden);
      }
    }
  });

  it('the pure modules own the extracted logic and the engine delegates to them', () => {
    assertContains(statsModule(), 'function statsDisplayStreak(state, today){', 'displayStreak logic missing from stats.js');
    assertContains(statsModule(), 'function statsRecordActivity(state, ok, todayFn, onAnswered){', 'recordActivity logic missing from stats.js');
    assertContains(statsModule(), 'function statsGetTodayCount(state, today){', 'getTodayCount logic missing from stats.js');
    assertContains(statsModule(), 'function statsCreditMasteryIfNew(state, categories, catId, mode, idx, wid, th){', 'creditMasteryIfNew logic missing from stats.js');
    assertContains(goalModule(), 'function goalNormalizeDailyGoal(g){', 'normalizeDailyGoal logic missing from goal.js');
    assertContains(goalModule(), 'function goalGetDailyGoalRecord(store){', 'getDailyGoalRecord logic missing from goal.js');
    assertContains(poolsModule(), 'function poolsLearnedPool(state, categories){', 'learnedPool logic missing from pools.js');
    assertContains(poolsModule(), 'function poolsDifficultPool(state, categories, mode){', 'difficultPool logic missing from pools.js');
    assertContains(schedulerModule(), 'function schedulerPickQuestionIndex(state, categories, catId, mode, lastIdx, rng){', 'pickQuestionIndex logic missing from scheduler.js');
    assertContains(schedulerModule(), 'function schedulerGetVerbConjPool(state, categories){', 'getVerbConjPool logic missing from scheduler.js');
    assertContains(schedulerModule(), 'function schedulerSelectConjSession(state, categories, pool, getCountFn, maxCount, rng){', 'selectConjSession logic missing from scheduler.js');
    assertContains(schedulerModule(), 'function schedulerComputeConjMasteredCount(state, categories){', 'computeConjMasteredCount logic missing from scheduler.js');
    const root = engineRoot();
    assertContains(root, 'return statsDisplayStreak(state, nowToday());', 'displayStreak query must delegate');
    assertContains(root, 'statsRecordActivity(state, ok, nowToday, requestPersistNow);', 'recordActivity command must delegate');
    assertContains(root, "const credited = statsCreditMasteryIfNew(state, categories, catId, mode, idx, wid, th);\n      if(!credited) return false;\n      persistStats();\n      emit({ type: 'goalProgress', catId: catId, mode: mode, idx: idx });\n      return true;", 'creditMasteryIfNew command must delegate');
    assertContains(root, 'const clamped = goalNormalizeDailyGoal(g);', 'setDailyGoal must use normalizeDailyGoal');
    assertContains(root, 'return goalGetDailyGoalRecord(store);', 'getDailyGoalRecord query must delegate');
    assertContains(root, 'return poolsLearnedPool(state, categories);', 'learnedPool query must delegate');
    assertContains(root, 'return poolsDifficultPool(state, categories, mode);', 'difficultPool query must delegate');
    assertContains(root, 'return schedulerPickQuestionIndex(state, categories, catId, mode, lastIdx, rng);', 'pickQuestionIndex query must delegate');
    assertContains(root, 'return schedulerGetVerbConjPool(state, categories);', 'getVerbConjPool query must delegate');
    assertContains(root, 'return schedulerSelectConjSession(state, categories, pool, getCountFn, maxCount, rng);', 'selectConjSession query must delegate');
    assertContains(root, 'return schedulerComputeConjMasteredCount(state, categories);', 'computeConjMasteredCount query must delegate');
    assertContains(root, "const rng = typeof opts.rng === 'function' ? opts.rng : function(){",
      'default rng must resolve Math.random at call time, not load time');
  });
});

describe('source contract: Stage 4f applyResult transaction, goal events and reset composition', () => {
  const html = () => readRepoFile('index.html');
  const transactionsModule = () => readRepoFile('src/engine/transactions.js');
  const engineRoot = () => readRepoFile('src/engine/index.js');

  function fnBlock(text, name, nextName) {
    const start = text.indexOf(`function ${name}(`);
    expect(start, `${name} wrapper is missing`).toBeGreaterThanOrEqual(0);
    const endToken = nextName.startsWith('/') ? nextName : `function ${nextName}(`;
    const end = text.indexOf(endToken, start + 1);
    expect(end, `${nextName} wrapper is missing`).toBeGreaterThan(start);
    return text.slice(start, end);
  }

  it('index.html loads transactions.js at v48 after scheduler and before the store and composition root', () => {
    const text = html();
    assertContains(text, '<script src="src/engine/transactions.js?v=48"></script>', 'transactions.js script tag missing');
    const schedulerTag = text.indexOf('src/engine/scheduler.js?v=48');
    const transactionsTag = text.indexOf('src/engine/transactions.js?v=48');
    const storeTag = text.indexOf('src/data/engine-store.js?v=48');
    const rootTag = text.indexOf('src/engine/index.js?v=48');
    expect(schedulerTag).toBeGreaterThanOrEqual(0);
    expect(transactionsTag).toBeGreaterThan(schedulerTag);
    expect(transactionsTag).toBeLessThan(storeTag);
    expect(storeTag).toBeLessThan(rootTag);
  });

  it('the applyResult and resetLearningState commands are exposed by the engine', () => {
    const root = engineRoot();
    assertContains(root,
      'applyResult(catId, mode, idx, ok, opts){\n      return transactionsApplyResult({ commands, queries, emit }, catId, mode, idx, ok, opts);\n    },',
      'engine applyResult command must delegate to transactions.js');
    assertContains(root,
      'resetLearningState(){\n      return reset();\n    },',
      'engine resetLearningState command must delegate to the reset implementation');
  });

  it('applyResult and creditMasteryIfNew wrappers stay one-liners and credit refresh comes from the event binding', () => {
    const text = html();
    const applyBlock = fnBlock(text, 'applyResult', '/* ======================= DESKTOP KEYBOARD SHORTCUTS');
    expect(applyBlock).toContain('legacyEngine.commands.applyResult(catId, mode, idx, ok, { session: exState });');
    expect(applyBlock, 'applyResult wrapper must not contain a second implementation')
      .not.toMatch(/PROGRESS_MODES|threshFor|getWordCount|setWordCount|creditMasteryIfNew|recordActivity|updateSrs|refreshGoalDisplay/);

    const creditBlock = fnBlock(text, 'creditMasteryIfNew', 'applyResult');
    expect(creditBlock).toContain('legacyEngine.commands.creditMasteryIfNew(catId, mode, idx, wid, th);');
    expect(creditBlock).not.toContain('refreshGoalDisplay');
    expect(creditBlock).not.toMatch(/saveStats|notifyChange|PROGRESS_MODES|threshFor/);
  });

  it('index.html subscribes once to goalProgress and keeps refreshGoalDisplay as the UI listener', () => {
    const text = html();
    const subscribeMarker = "legacyEngine.subscribe(function(event){\n  if(event && event.type === 'goalProgress') refreshGoalDisplay();\n});";
    assertContains(text, subscribeMarker, 'goalProgress subscription is missing from index.html');
    expect(text.split("event.type === 'goalProgress'").length - 1, 'goalProgress must be subscribed exactly once').toBe(1);
    assertContains(text, 'function refreshGoalDisplay(){', 'refreshGoalDisplay must stay in index.html');
  });

  it('resetAllProgress keeps cloud deletion first and local reset order engine -> mirror -> store -> voice', () => {
    const text = html();
    const start = text.indexOf('async function resetAllProgress(){');
    const end = text.indexOf('\n}', start);
    expect(start).toBeGreaterThanOrEqual(0);
    const block = text.slice(start, end + 2);
    const cloudIdx = block.indexOf('await sm.deleteCloudData({ silentToast: true });');
    const engineIdx = block.indexOf('legacyEngine.commands.resetLearningState();');
    const mirrorIdx = block.indexOf('mirrorGlobals();');
    const storeIdx = block.indexOf('legacyEngineStore.resetAll();');
    const voiceIdx = block.indexOf('window.voiceManager.resetSavedVoice()');
    const returnIdx = block.indexOf('return true;');
    expect(cloudIdx).toBeGreaterThanOrEqual(0);
    expect(engineIdx).toBeGreaterThan(cloudIdx);
    expect(mirrorIdx).toBeGreaterThan(engineIdx);
    expect(storeIdx).toBeGreaterThan(mirrorIdx);
    expect(voiceIdx).toBeGreaterThan(storeIdx);
    expect(returnIdx).toBeGreaterThan(voiceIdx);
    expect(block, 'cloud failure toast and early false return must remain').toContain('return false;');
  });

  it('transactions.js is pure and delegates every mutation/query to engine commands in legacy order', () => {
    const text = transactionsModule();
    const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    for (const forbidden of ['window.', 'document.', 'localStorage', 'appStorage', 'new Date', 'Date.now', 'Math.random', 'showToast(', 'render(']) {
      expect(code, `src/engine/transactions.js must not reference ${forbidden}`).not.toContain(forbidden);
    }
    assertContains(text, 'function transactionsApplyResult(engine, catId, mode, idx, ok, options){',
      'applyResult transaction must live in transactions.js');
    const updateIdx = text.indexOf('engine.commands.updateSrs(catId, idx, ok, mode);');
    const activityIdx = text.indexOf('engine.commands.recordActivity(ok);');
    const emitIdx = text.indexOf("engine.emit({ type: 'goalProgress'");
    const countIdx = text.indexOf('engine.queries.getWordCount(catId, mode, idx);');
    const setIdx = text.indexOf('engine.commands.setWordCount(catId, mode, idx, Math.min(th, cur + 1));');
    const creditIdx = text.indexOf('engine.commands.creditMasteryIfNew(catId, mode, idx, null, th);');
    expect(updateIdx).toBeGreaterThanOrEqual(0);
    expect(activityIdx).toBeGreaterThan(updateIdx);
    expect(emitIdx).toBeGreaterThan(activityIdx);
    expect(countIdx).toBeGreaterThan(emitIdx);
    expect(setIdx).toBeGreaterThan(countIdx);
    expect(creditIdx).toBeGreaterThan(setIdx);
    assertContains(text, 'if(cur < th && cur + 1 >= th){', 'mastery crossing condition changed');
    assertContains(text, 'engine.commands.setWordCount(catId, mode, idx, Math.max(0, th - 3));', 'mastery demotion floor changed');
    assertContains(text, 'engine.commands.setWordCount(catId, mode, idx, Math.max(0, cur - 1));', 'non-mastery demotion floor changed');
    assertContains(text, "throw new Error(`Unknown progress mode: ${mode}`);", 'invalid mode error changed');
  });
});

describe('source contract: Stage 4g-2 session engine module', () => {
  const html = () => readRepoFile('index.html');
  const sessionModule = () => readRepoFile('src/engine/session.js');
  const poolsModule = () => readRepoFile('src/engine/pools.js');

  function fnBlock(text, name, nextName) {
    const start = text.indexOf(`function ${name}(`);
    expect(start, `${name} wrapper is missing`).toBeGreaterThanOrEqual(0);
    const endToken = nextName.startsWith('/') ? nextName : `function ${nextName}(`;
    const end = text.indexOf(endToken, start + 1);
    expect(end, `${nextName} wrapper is missing`).toBeGreaterThan(start);
    return text.slice(start, end);
  }

  it('index.html loads session.js at v48 after transactions and before the store and composition root', () => {
    const text = html();
    assertContains(text, '<script src="src/engine/session.js?v=48"></script>', 'session.js script tag missing');
    const transactionsTag = text.indexOf('src/engine/transactions.js?v=48');
    const sessionTag = text.indexOf('src/engine/session.js?v=48');
    const storeTag = text.indexOf('src/data/engine-store.js?v=48');
    const rootTag = text.indexOf('src/engine/index.js?v=48');
    expect(transactionsTag).toBeGreaterThanOrEqual(0);
    expect(sessionTag).toBeGreaterThan(transactionsTag);
    expect(sessionTag).toBeLessThan(storeTag);
    expect(storeTag).toBeLessThan(rootTag);
  });

  it('session.js is pure: no DOM, window, storage, Date, Math.random or UI calls', () => {
    const text = sessionModule();
    const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    for (const forbidden of ['window.', 'document.', 'localStorage', 'appStorage', 'new Date', 'Date.now', 'Math.random', 'showToast(', 'render(']) {
      expect(code, `src/engine/session.js must not reference ${forbidden}`).not.toContain(forbidden);
    }
  });

  it('session.js owns queue builders, step reducers, flashcard transitions and SRS mode choice', () => {
    const text = sessionModule();
    for (const fn of [
      'sessionBuildQuizQueue', 'sessionBuildCatReviewQueue', 'sessionBuildGlobalReviewQueue',
      'sessionBuildDifficultReviewQueue', 'sessionBuildSrsReviewQueue', 'sessionBuildStarredReviewQueue',
      'sessionBuildFlashcardQueue', 'sessionReviewAnswerStep', 'sessionReviewSkipStep',
      'sessionReviewMasteredToggle', 'sessionReviewMasteredUndo', 'sessionFlashcardAnswer',
      'sessionSrsModeForItem', 'sessionReviewTotalQ'
    ]) {
      assertContains(text, `function ${fn}(`, `${fn} missing from session.js`);
    }
    for (const leaf of [
      'buildQuizQueue', 'buildCatReviewQueue', 'buildGlobalReviewQueue', 'buildDifficultReviewQueue',
      'buildSrsReviewQueue', 'buildStarredReviewQueue', 'buildFlashcardQueue', 'reviewAnswerStep',
      'reviewSkipStep', 'reviewMasteredToggle', 'reviewMasteredUndo', 'flashcardAnswer',
      'srsModeForItem', 'reviewTotalQ'
    ]) {
      assertContains(text, `${leaf}: session`, `module.exports must expose ${leaf}`);
    }
  });

  it('reviewTotalQ wrapper delegates to session.js and renderReview summary delegates to pools.js', () => {
    const text = html();
    const reviewTotalBlock = fnBlock(text, 'reviewTotalQ', 'reviewControlRowHtml');
    expect(reviewTotalBlock).toContain('return sessionReviewTotalQ(queue, CATEGORIES);');
    expect(reviewTotalBlock).not.toMatch(/reduce\(|hasArticles/);

    const pools = poolsModule();
    assertContains(pools, 'function poolsGetReviewSummary(state, categories, today){', 'getReviewSummary logic missing from pools.js');
    assertContains(pools, 'getReviewSummary: poolsGetReviewSummary', 'getReviewSummary must be exported by pools.js');

    const renderReviewStart = text.indexOf('function renderReview(){');
    expect(renderReviewStart).toBeGreaterThanOrEqual(0);
    const renderReviewEnd = text.indexOf('\n}', renderReviewStart);
    const renderReviewBlock = text.slice(renderReviewStart, renderReviewEnd + 2);
    expect(renderReviewBlock).toContain('poolsGetReviewSummary(legacyEngine.state, CATEGORIES, todayStr())');
    expect(renderReviewBlock).not.toContain('const poolCount = learnedPool().length;');
    expect(renderReviewBlock).not.toContain('Object.keys(srsStore');
  });
});

describe('source contract: Stage 4g-3 conjugation and single-word exercise moves', () => {
  const html = () => readRepoFile('index.html');
  const answerModule = () => readRepoFile('src/engine/answer.js');
  const sessionModule = () => readRepoFile('src/engine/session.js');

  function fnBlock(text, name, nextName) {
    const start = text.indexOf(`function ${name}(`);
    expect(start, `${name} wrapper is missing`).toBeGreaterThanOrEqual(0);
    const end = text.indexOf(`function ${nextName}(`, start + 1);
    expect(end, `${nextName} wrapper is missing`).toBeGreaterThan(start);
    return text.slice(start, end);
  }

  it('index.html loads answer.js and session.js at v48 and no ALL_PRONOUNS duplicate remains', () => {
    const text = html();
    assertContains(text, '<script src="src/engine/answer.js?v=48"></script>', 'answer.js script tag missing');
    assertContains(text, '<script src="src/engine/session.js?v=48"></script>', 'session.js script tag missing');
    expect(text).not.toContain('const ALL_PRONOUNS');
  });

  it('answer.js owns and exports answerCheckConjAnswer and checkConjAnswer injects content and Arabic hints', () => {
    const answer = answerModule();
    assertContains(answer, "const CONJ_ALL_PRONOUNS = new Set(['ich', 'du', 'er', 'sie', 'es', 'wir', 'ihr']);", 'CONJ_ALL_PRONOUNS missing from answer.js');
    assertContains(answer, 'function answerCheckConjAnswer(inputVal, wordId, stage, pronounIndex, ctx){', 'answerCheckConjAnswer logic missing from answer.js');
    assertContains(answer, 'window.answerCheckConjAnswer = answerCheckConjAnswer;', 'answer.js must expose answerCheckConjAnswer globally');
    assertContains(answer, 'module.exports = { verbSynonyms, evaluateWrittenAnswer, answerCheckConjAnswer };', 'answer.js must export answerCheckConjAnswer');
    const fnStart = answer.indexOf('function answerCheckConjAnswer(');
    const fnEnd = answer.indexOf('\nif(typeof window', fnStart);
    const checkerBlock = answer.slice(fnStart, fnEnd);
    expect(checkerBlock, 'answerCheckConjAnswer must not embed UI strings').not.toMatch(/[\u0600-\u06FF]/);

    const wrapper = fnBlock(html(), 'checkConjAnswer', 'getVerbConjPool');
    expect(wrapper).toContain('return answerCheckConjAnswer(inputVal, wordId, stage, pronounIndex, {');
    expect(wrapper).toContain("categories: typeof CATEGORIES !== 'undefined' ? CATEGORIES : null,");
    expect(wrapper).toContain("verbForms: (typeof VERB_FORMS !== 'undefined' && VERB_FORMS) ? VERB_FORMS : null,");
    expect(wrapper).toContain("synonyms: typeof verbSynonyms === 'function' ? verbSynonyms : null,");
    assertContains(wrapper, 'تنبيه: هذا فعل منفصل (trennbares Verb)، نسيت كتابة السابقة «${sep}» في بداية المصدر (${expected}).', 'start hint template missing from index.html');
    assertContains(wrapper, 'تنبيه: هذا فعل منفصل (trennbares Verb)، يجب كتابة السابقة «${sep}» في النهاية (مثال: ${example}).', 'end hint template missing from index.html');
    expect(wrapper, 'checkConjAnswer wrapper must not keep a second implementation')
      .not.toMatch(/normalizeDe\(|pretDuAlt|stage === 4|CONJ_ALL_PRONOUNS/);
  });

  it('answer.js logic stays free of DOM, window, storage, Date and randomness outside its export block', () => {
    const text = answerModule();
    const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    const exportIdx = code.indexOf("if(typeof window !== 'undefined'){");
    expect(exportIdx).toBeGreaterThan(0);
    const logic = code.slice(0, exportIdx);
    for (const forbidden of ['window.', 'document.', 'localStorage', 'appStorage', 'new Date', 'Date.now', 'Math.random', 'showToast(', 'render(']) {
      expect(logic, `src/engine/answer.js must not reference ${forbidden}`).not.toContain(forbidden);
    }
  });

  it('session.js owns the conjugation and single-word reducers and exports them', () => {
    const session = sessionModule();
    for (const fn of [
      'sessionNewConjState', 'sessionConjSubmit', 'sessionConjRecordRun', 'sessionConjAdvance',
      'sessionAnswerChoice', 'sessionAnswerWritten', 'sessionWrittenSkipPlan'
    ]) {
      assertContains(session, `function ${fn}(`, `${fn} missing from session.js`);
    }
    for (const leaf of [
      'newConjState: sessionNewConjState', 'conjSubmit: sessionConjSubmit',
      'conjRecordRun: sessionConjRecordRun', 'conjAdvance: sessionConjAdvance',
      'answerChoice: sessionAnswerChoice', 'answerWritten: sessionAnswerWritten',
      'writtenSkipPlan: sessionWrittenSkipPlan'
    ]) {
      assertContains(session, leaf, `module.exports must expose ${leaf}`);
    }
  });

  it('index.html wrappers and renderers delegate to session.js while keeping UI side effects', () => {
    const text = html();
    const newStateBlock = fnBlock(text, 'newConjState', 'renderConjExercise');
    expect(newStateBlock).toContain('return sessionNewConjState(sessionIndices, function(){ return Math.random(); });');
    expect(newStateBlock).not.toMatch(/presPronounIdx|stageResults|runRecorded/);

    const conjBlock = fnBlock(text, 'renderConjExercise', 'pluralReady');
    expect(conjBlock).toContain('const res = sessionConjSubmit(conjState, input.value, w.id, checkConjAnswer);');
    expect(conjBlock).toContain('const runPlan = sessionConjRecordRun(conjState, verbIdx);');
    expect(conjBlock).toContain("applyResult('verben', 'conj', runPlan.verbIdx, runPlan.allOk);");
    expect(conjBlock).toContain('speak(res.expected);');
    expect(conjBlock).toContain('if(!sessionConjAdvance(conjState, function(){ return Math.random(); })) return;');
    expect(conjBlock).toContain('renderConjExercise();');
    expect(conjBlock, 'conjugation scoring/advance logic must live in session.js')
      .not.toMatch(/conjState\.stageResults\.push|conjState\.currentStage\+\+|conjState\.presPronounIdx = Math\.floor|conjState\.missed\.push/);

    const questionBlock = fnBlock(text, 'renderQuestion', 'creditMasteryIfNew');
    expect(questionBlock.match(/sessionAnswerChoice\(exState, el\.dataset\.val, /g) || []).toHaveLength(4);
    expect(questionBlock).toContain('const answer = sessionAnswerWritten(exState, input.value, w, cat, evaluateWrittenAnswer);');
    expect(questionBlock).toContain('const skipPlan = sessionWrittenSkipPlan(exState, cat.id, mode, idx, threshFor, getWordCount);');
    expect(questionBlock).toContain('setWordCount(cat.id, mode, idx, th);');
    expect(questionBlock).toContain('showToastWithAction(');
    expect(questionBlock).toContain('sessionWrittenSkipUndoPlan(view, cat.id, mode, idx, exState)');
    expect(questionBlock, 'single-word answer guards must live in session.js')
      .not.toContain('exState.answered = true;');
  });
});

describe('source contract: service worker assets', () => {
  it('CACHE_NAME keeps its naming scheme and never goes below v37', () => {
    const sw = readRepoFile('sw.js');
    const match = sw.match(/const\s+CACHE_NAME\s*=\s*['"]([^'"]+)['"]/);
    expect(match, 'CACHE_NAME declaration is missing from sw.js').not.toBeNull();
    const parsed = /^deutsch-lernen-v(\d+)$/.exec(match[1]);
    expect(parsed, `CACHE_NAME must look like deutsch-lernen-v<number>, got ${match[1]}`).not.toBeNull();
    expect(Number(parsed[1]), 'CACHE_NAME went backwards; it may only be bumped upwards').toBeGreaterThanOrEqual(37);
  });

  it('critical precache list still starts with the seven original assets', () => {
    const sw = readRepoFile('sw.js');
    const match = sw.match(/const\s+CRITICAL_ASSETS\s*=\s*\[([\s\S]*?)\];/);
    expect(match, 'CRITICAL_ASSETS array is missing from sw.js').not.toBeNull();
    const assets = match[1].split(',').map((item) => item.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean);
    // New critical assets may be appended (for example future core modules), but
    // none of the original seven may be removed, renamed or reordered.
    expect(assets.slice(0, 7), 'CRITICAL_ASSETS lost or changed an original asset; offline install would break').toEqual([
      './',
      './manifest.json',
      './styles.css',
      './data/categories.js',
      './fonts/fonts.css',
      './fonts/plex-arabic-400.woff2',
      './fonts/plex-latin-400.woff2'
    ]);
  });
});
