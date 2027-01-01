/**
 * tests/home_onboarding.test.js
 *
 * Phase B3 unit guards. These run the REAL functions extracted from index.html:
 *  - greeting boundaries (device local hour)
 *  - deterministic word of the day
 *  - treasure gems (0, 99, 100, 214, 500, 1601)
 *  - existing-user detection / save-prompt eligibility
 *  - data safety: the synced payload top-level keys are unchanged and none of
 *    the new UI-only localStorage keys leak into sync.
 */

import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';
import { loadFunctions } from './helpers/app-source.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
const require = createRequire(import.meta.url);
const SyncMergePolicy = require('../sync/merge_policy.js');

const names = [
  'greetingForHour',
  'wordOfDayIndex',
  'gemInfo',
  'hasMeaningfulProgress',
  'hasExistingUserData',
  'savePromptEligible'
];
const source = loadFunctions(names);
const api = new Function(`${source}\nreturn { ${names.join(', ')} };`)();

describe('Phase B3 greeting (time of day)', () => {
  const cases = [
    [0, 'ليلة سعيدة'], [4, 'ليلة سعيدة'],
    [5, 'صباح الخير'], [11, 'صباح الخير'],
    [12, 'طاب يومك'], [16, 'طاب يومك'],
    [17, 'مساء الخير'], [21, 'مساء الخير'],
    [22, 'ليلة سعيدة'], [23, 'ليلة سعيدة']
  ];
  for (const [hour, expected] of cases) {
    it(`${String(hour).padStart(2, '0')}:00 -> ${expected}`, () => {
      expect(api.greetingForHour(hour)).toBe(expected);
    });
  }
  it('wraps out-of-range hours', () => {
    expect(api.greetingForHour(29)).toBe(api.greetingForHour(5));
    expect(api.greetingForHour(-1)).toBe(api.greetingForHour(23));
  });
});

describe('Phase B3 word of the day', () => {
  it('is deterministic for the same date and stays in range', () => {
    for (const date of ['2026-12-01', '2026-12-02', '2026-01-01', '2027-06-15']) {
      const a = api.wordOfDayIndex(date, 1601);
      const b = api.wordOfDayIndex(date, 1601);
      expect(a).toBe(b);
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThan(1601);
    }
  });

  it('spreads across the vocabulary (30 days -> at least 15 distinct words)', () => {
    const seen = new Set();
    for (let d = 1; d <= 30; d++) {
      const date = `2026-12-${String(d).padStart(2, '0')}`;
      seen.add(api.wordOfDayIndex(date, 1601));
    }
    expect(seen.size).toBeGreaterThanOrEqual(15);
  });

  it('handles a zero-size vocabulary', () => {
    expect(api.wordOfDayIndex('2026-12-01', 0)).toBe(0);
  });
});

describe('Phase B3 treasure gems', () => {
  it('0 mastered -> 0 gems, 100 remaining, 0% into the gem', () => {
    expect(api.gemInfo(0)).toEqual({ earned: 0, total: 5, remaining: 100, pct: 0, complete: false });
  });
  it('99 mastered -> next gem is 1 word away and the bar is 99%', () => {
    expect(api.gemInfo(99)).toEqual({ earned: 0, total: 5, remaining: 1, pct: 99, complete: false });
  });
  it('100 mastered -> 1 gem, next one is 100 words away', () => {
    expect(api.gemInfo(100)).toEqual({ earned: 1, total: 5, remaining: 100, pct: 0, complete: false });
  });
  it('214 mastered -> 2 gems, 86 remaining, 14% into the third gem', () => {
    expect(api.gemInfo(214)).toEqual({ earned: 2, total: 5, remaining: 86, pct: 14, complete: false });
  });
  it('500 mastered -> all five gems earned', () => {
    expect(api.gemInfo(500)).toEqual({ earned: 5, total: 5, remaining: 0, pct: 100, complete: true });
  });
  it('1601 mastered -> all gems earned', () => {
    const g = api.gemInfo(1601);
    expect(g.earned).toBe(5);
    expect(g.complete).toBe(true);
  });
  it('never goes negative', () => {
    expect(api.gemInfo(-40).earned).toBe(0);
    expect(api.gemInfo(-40).remaining).toBe(100);
  });
});

describe('Phase B3 existing-user detection', () => {
  it('fresh install is NOT an existing user', () => {
    expect(api.hasExistingUserData({})).toBe(false);
    expect(api.hasExistingUserData({ onboarded:false, hasAnswered:false, hasProgress:false, hasStarred:false, hasSrs:false, hasGoal:false })).toBe(false);
  });
  it('any existing app data means already onboarded', () => {
    expect(api.hasExistingUserData({ onboarded:true })).toBe(true);
    expect(api.hasExistingUserData({ hasAnswered:true })).toBe(true);
    expect(api.hasExistingUserData({ hasProgress:true })).toBe(true);
    expect(api.hasExistingUserData({ hasStarred:true })).toBe(true);
    expect(api.hasExistingUserData({ hasSrs:true })).toBe(true);
    expect(api.hasExistingUserData({ hasGoal:true })).toBe(true);
  });
  it('ignores empty progress shells', () => {
    expect(api.hasMeaningfulProgress({})).toBe(false);
    expect(api.hasMeaningfulProgress(null)).toBe(false);
    expect(api.hasMeaningfulProgress({ obst:{ mcq:{ unlocked:0, counts:{} } } })).toBe(false);
    expect(api.hasMeaningfulProgress({ obst:{ mcq:{ unlocked:1, counts:{} } } })).toBe(true);
    expect(api.hasMeaningfulProgress({ obst:{ mcq:{ unlocked:0, counts:{ 'obst.apfel':2 } } } })).toBe(true);
  });
});

describe('Phase B3 save-progress prompt eligibility', () => {
  const base = { dismissed:false, onboarded:true, answered:true, configured:true, signedIn:false };
  it('shows once for onboarded, answered, configured, signed-out users', () => {
    expect(api.savePromptEligible(base)).toBe(true);
  });
  it('never after dismissal', () => {
    expect(api.savePromptEligible({ ...base, dismissed:true })).toBe(false);
  });
  it('never before the user completed the start flow', () => {
    expect(api.savePromptEligible({ ...base, onboarded:false })).toBe(false);
  });
  it('never before the first answer', () => {
    expect(api.savePromptEligible({ ...base, answered:false })).toBe(false);
  });
  it('never when sync is unconfigured or the user is signed in', () => {
    expect(api.savePromptEligible({ ...base, configured:false })).toBe(false);
    expect(api.savePromptEligible({ ...base, signedIn:true })).toBe(false);
  });
});

describe('Phase B3 data safety (sync payload + storage keys unchanged)', () => {
  const sampleLocal = {
    progress: { obst: { mcq: { unlocked: 2, counts: { 'obst.apfel': 3 } } } },
    stats: { lastDate: '2026-12-01', current: 2, longest: 4, totalAnswered: 10, totalCorrect: 8, todayCount: 3 },
    starred: ['obst.apfel'],
    srs: { 'obst.apfel': { box: 1, nextDate: '2026-12-02' } },
    dailyGoal: { target: 20, updatedAt: '2026-12-01T08:00:00.000Z' }
  };

  it('cloud payload top-level keys are unchanged', () => {
    const payload = SyncMergePolicy.createCloudPayload(sampleLocal);
    expect(Object.keys(payload).sort()).toEqual([
      'dailyGoal', 'dataVersion', 'progress', 'schemaVersion', 'srs', 'starred', 'stats', 'updatedAt'
    ]);
  });

  it('the new UI-only keys never appear in the cloud payload', () => {
    const payload = SyncMergePolicy.createCloudPayload(sampleLocal);
    const json = JSON.stringify(payload);
    expect(json.includes('kanz_ui_')).toBe(false);
  });

  it('sync sources never mention the new UI-only keys', () => {
    const dir = path.join(rootDir, 'sync');
    const text = fs.readdirSync(dir)
      .filter(f => f.endsWith('.js'))
      .map(f => fs.readFileSync(path.join(dir, f), 'utf8'))
      .join('\n');
    expect(text.includes('kanz_ui_')).toBe(false);
  });

  it('STORAGE_KEYS still contains exactly the six existing keys', () => {
    // Stage 3: the registry lives in src/data/keys.js.
    const keysSource = fs.readFileSync(path.join(rootDir, 'src', 'data', 'keys.js'), 'utf8');
    const block = keysSource.match(/const STORAGE_KEYS = Object\.freeze\(\{[\s\S]*?\}\);/);
    expect(block).not.toBeNull();
    const keys = [...block[0].matchAll(/\['([^']+)'\]\.name/g)].map(m => m[1]).sort();
    expect(keys).toEqual([
      'deutsch_daily_goal_v1', 'deutsch_schema_version',
      'deutsch_srs_v1', 'deutsch_starred_v1',
      'german-arabic-progress-v1', 'german-arabic-stats-v1'
    ]);
    expect(block[0].includes('kanz_ui_')).toBe(false);
  });

  it('the onboarding goal writes the existing daily-goal key and format through the engine store', () => {
    const engineStore = fs.readFileSync(path.join(rootDir, 'src', 'data', 'engine-store.js'), 'utf8');
    const engineRoot = fs.readFileSync(path.join(rootDir, 'src', 'engine', 'index.js'), 'utf8');
    expect(html.includes('legacyEngine.commands.setDailyGoal(g, preserveTimestamp, customTimestamp)')).toBe(true);
    expect(engineRoot.includes('store.saveDailyGoal(clamped, goalUpdatedAt)')).toBe(true);
    expect(engineStore.includes('s.set(DAILY_GOAL_KEY, String(target))')).toBe(true);
    expect(engineStore.includes('getAppStorage().get(DAILY_GOAL_KEY)')).toBe(true);
  });
});
