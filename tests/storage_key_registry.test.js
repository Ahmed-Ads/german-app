// @ts-check
/**
 * tests/storage_key_registry.test.js
 *
 * Stage 3: the frozen registry is the single source of truth for every
 * localStorage key. This snapshot pins names, value formats, owners and
 * lifecycle flags so a rename, a format change or a new ad-hoc key fails here.
 */
import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const keys = require('../src/data/keys.js');

const EXPECTED = [
  {
    name: 'german-arabic-progress-v1',
    constant: 'PROGRESS',
    format: 'JSON object: catId -> { mode -> { unlocked:int, counts:{ wordId:int }, coreAcked?:bool } }',
    owner: 'app', cloudSynced: true, removedOnReset: true, dead: false, legacyMirror: false
  },
  {
    name: 'german-arabic-stats-v1',
    constant: 'STATS',
    format: 'JSON object: { lastDate:string|null, current:int, longest:int, totalAnswered:int, totalCorrect:int, todayCount:int }',
    owner: 'app', cloudSynced: true, removedOnReset: true, dead: false, legacyMirror: false
  },
  {
    name: 'deutsch_starred_v1',
    constant: 'STARRED',
    format: 'JSON array of stable word IDs (legacy cat_index values are accepted on load)',
    owner: 'app', cloudSynced: true, removedOnReset: true, dead: false, legacyMirror: false
  },
  {
    name: 'deutsch_srs_v1',
    constant: 'SRS',
    format: "JSON object: wordId -> { box:0..4, lastDate:'YYYY-MM-DD', nextDate:'YYYY-MM-DD' } ('9999-12-31' = mastered)",
    owner: 'app', cloudSynced: true, removedOnReset: true, dead: false, legacyMirror: false
  },
  {
    name: 'deutsch_daily_goal_v1',
    constant: 'DAILY_GOAL',
    format: 'String integer 5..200 (default 20); also written raw by sync apply (to be routed in a later stage)',
    owner: 'app', cloudSynced: true, removedOnReset: true, dead: false, legacyMirror: false,
    alsoWrittenBySync: true
  },
  {
    name: 'deutsch_daily_goal_updated_at_v1',
    constant: 'DAILY_GOAL_UPDATED_AT',
    format: 'ISO timestamp string (used for merge tie-break); also written raw by sync apply (to be routed in a later stage)',
    owner: 'app', cloudSynced: true, removedOnReset: true, dead: false, legacyMirror: false,
    alsoWrittenBySync: true
  },
  {
    name: 'deutsch_schema_version',
    constant: 'SCHEMA',
    format: 'Declared but never read or written; the implicit version is backup version:2 + dataFormat:2 + cloud schemaVersion:1',
    owner: 'app', cloudSynced: false, removedOnReset: false, dead: true, legacyMirror: false
  },
  {
    name: 'deutsch_last_backup_v1',
    constant: 'BACKUP_DATE',
    format: 'ISO date string of the last manual export; invalid dates are treated as never',
    owner: 'app', cloudSynced: false, removedOnReset: false, dead: false, legacyMirror: false
  },
  {
    name: 'deutsch_backup_reminder_dismissed_v1',
    constant: 'BACKUP_REMINDER_DISMISSED',
    format: 'Epoch milliseconds string; a 7-day dismissal window',
    owner: 'app', cloudSynced: false, removedOnReset: false, dead: false, legacyMirror: false
  },
  {
    name: 'kanz_ui_onboarded',
    constant: 'UI_ONBOARDED',
    format: "'1' flag; truthy only",
    owner: 'app', cloudSynced: false, removedOnReset: false, dead: false, legacyMirror: false
  },
  {
    name: 'kanz_ui_save_prompt',
    constant: 'UI_SAVE_PROMPT',
    format: "'1' flag; truthy only",
    owner: 'app', cloudSynced: false, removedOnReset: false, dead: false, legacyMirror: false
  },
  {
    name: 'deutsch_voice_v1',
    constant: 'VOICE',
    format: 'Voice name string; device-specific, cleared on reset and never exported',
    owner: 'app', cloudSynced: false, removedOnReset: true, dead: false, legacyMirror: false
  },
  {
    name: 'deutsch_no_male_warned_v1',
    constant: 'NO_MALE_WARNED',
    format: "'1' flag; one-shot warning",
    owner: 'app', cloudSynced: false, removedOnReset: true, dead: false, legacyMirror: false
  },
  {
    name: 'deutsch_offline_voice_warned_v1',
    constant: 'OFFLINE_VOICE_WARNED',
    format: "'1' flag; one-shot warning",
    owner: 'app', cloudSynced: false, removedOnReset: true, dead: false, legacyMirror: false
  },
  {
    name: 'deutsch_data_format_v1',
    constant: 'DATA_FORMAT',
    format: "'2' migration marker",
    owner: 'app', cloudSynced: false, removedOnReset: true, dead: false, legacyMirror: false
  },
  {
    name: 'deutsch_lern_v1',
    constant: 'LEGACY_PROGRESS',
    format: 'JSON progress object (legacy mirror of german-arabic-progress-v1)',
    owner: 'app', cloudSynced: false, removedOnReset: true, dead: false, legacyMirror: true
  },
  {
    name: 'deutsch_stats_v1',
    constant: 'LEGACY_STATS',
    format: 'JSON stats object (legacy mirror of german-arabic-stats-v1)',
    owner: 'app', cloudSynced: false, removedOnReset: true, dead: false, legacyMirror: true
  },
  {
    name: 'deutsch_sync_enabled',
    constant: 'SYNC_ENABLED',
    format: "'1' auth persistence hint",
    owner: 'sync', cloudSynced: false, removedOnReset: false, dead: false, legacyMirror: false
  },
  {
    name: 'deutsch_sync_first_merge_done_v1',
    constant: 'SYNC_FIRST_MERGE_DONE',
    format: 'Firebase UID string; one UID only',
    owner: 'sync', cloudSynced: false, removedOnReset: false, dead: false, legacyMirror: false
  },
  {
    name: 'deutsch_sync_dirty_v1',
    constant: 'SYNC_DIRTY',
    format: "'1' flag; cleared after a successful flush",
    owner: 'sync', cloudSynced: false, removedOnReset: true, dead: false, legacyMirror: false
  },
  {
    name: 'deutsch_sync_redirect_pending',
    constant: 'SYNC_REDIRECT_PENDING',
    format: "'1' redirect auth flow marker",
    owner: 'sync', cloudSynced: false, removedOnReset: false, dead: false, legacyMirror: false
  },
  {
    name: '__test_storage__',
    constant: 'TEST_PROBE',
    format: "'1' probe value, removed immediately after the availability check",
    owner: 'probe', cloudSynced: false, removedOnReset: false, dead: false, legacyMirror: false
  }
];

const RESET = [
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

describe('Stage 3 storage key registry', () => {
  it('contains exactly the 22 audited entries in order', () => {
    expect(keys.STORAGE_KEY_REGISTRY.map((e) => e.name)).toEqual(EXPECTED.map((e) => e.name));
  });

  it('pins every entry field byte-for-byte', () => {
    expect(keys.STORAGE_KEY_REGISTRY).toEqual(EXPECTED);
  });

  it('is deeply frozen', () => {
    expect(Object.isFrozen(keys.STORAGE_KEY_REGISTRY)).toBe(true);
    expect(Object.isFrozen(keys.STORAGE_KEY_BY_NAME)).toBe(true);
    expect(Object.isFrozen(keys.STORAGE_KEYS)).toBe(true);
    expect(Object.isFrozen(keys.STORAGE_RESET_KEYS)).toBe(true);
    for (const entry of keys.STORAGE_KEY_REGISTRY) expect(Object.isFrozen(entry)).toBe(true);
  });

  it('has no duplicate names or constants', () => {
    const names = keys.STORAGE_KEY_REGISTRY.map((e) => e.name);
    const constants = keys.STORAGE_KEY_REGISTRY.map((e) => e.constant);
    expect(new Set(names).size).toBe(names.length);
    expect(new Set(constants).size).toBe(constants.length);
  });

  it('keeps the six public STORAGE_KEYS names', () => {
    expect(keys.STORAGE_KEYS).toEqual({
      PROGRESS: 'german-arabic-progress-v1',
      STATS: 'german-arabic-stats-v1',
      STARRED: 'deutsch_starred_v1',
      SRS: 'deutsch_srs_v1',
      DAILY_GOAL: 'deutsch_daily_goal_v1',
      SCHEMA: 'deutsch_schema_version'
    });
  });

  it('exposes named constants for every former raw literal', () => {
    expect(keys.DAILY_GOAL_UPDATED_AT_KEY).toBe('deutsch_daily_goal_updated_at_v1');
    expect(keys.BACKUP_DATE_KEY).toBe('deutsch_last_backup_v1');
    expect(keys.BACKUP_REMINDER_DISMISSED_KEY).toBe('deutsch_backup_reminder_dismissed_v1');
    expect(keys.UI_ONBOARDED_KEY).toBe('kanz_ui_onboarded');
    expect(keys.UI_SAVE_PROMPT_KEY).toBe('kanz_ui_save_prompt');
    expect(keys.VOICE_KEY).toBe('deutsch_voice_v1');
    expect(keys.NO_MALE_WARNED_KEY).toBe('deutsch_no_male_warned_v1');
    expect(keys.OFFLINE_VOICE_WARNED_KEY).toBe('deutsch_offline_voice_warned_v1');
    expect(keys.DATA_FORMAT_KEY).toBe('deutsch_data_format_v1');
    expect(keys.LEGACY_PROGRESS_KEY).toBe('deutsch_lern_v1');
    expect(keys.LEGACY_STATS_KEY).toBe('deutsch_stats_v1');
    expect(keys.SYNC_ENABLED_KEY).toBe('deutsch_sync_enabled');
    expect(keys.SYNC_FIRST_MERGE_DONE_KEY).toBe('deutsch_sync_first_merge_done_v1');
    expect(keys.SYNC_DIRTY_KEY).toBe('deutsch_sync_dirty_v1');
    expect(keys.SYNC_REDIRECT_PENDING_KEY).toBe('deutsch_sync_redirect_pending');
    expect(keys.TEST_PROBE_KEY).toBe('__test_storage__');
  });

  it('derives the reset list from removedOnReset only', () => {
    expect(keys.STORAGE_RESET_KEYS).toEqual(RESET);
    expect(keys.STORAGE_RESET_KEYS.length).toBe(13);
    for (const name of keys.STORAGE_RESET_KEYS) {
      expect(keys.STORAGE_KEY_BY_NAME[name].removedOnReset).toBe(true);
    }
    expect(keys.STORAGE_RESET_KEYS).not.toContain('deutsch_schema_version');
  });

  it('keeps deutsch_schema_version declared but dead', () => {
    const schema = keys.STORAGE_KEY_BY_NAME['deutsch_schema_version'];
    expect(schema.dead).toBe(true);
    expect(schema.removedOnReset).toBe(false);
    expect(schema.cloudSynced).toBe(false);
  });

  it('marks the two app-owned keys that sync apply still writes raw', () => {
    const flagged = keys.STORAGE_KEY_REGISTRY.filter((e) => e.alsoWrittenBySync).map((e) => e.name);
    expect(flagged).toEqual(['deutsch_daily_goal_v1', 'deutsch_daily_goal_updated_at_v1']);
    for (const name of flagged) {
      expect(keys.STORAGE_KEY_BY_NAME[name].owner).toBe('app');
      expect(keys.STORAGE_KEY_BY_NAME[name].format).toContain('sync apply');
    }
    for (const entry of keys.STORAGE_KEY_REGISTRY) {
      if (entry.owner === 'sync') expect(entry.alsoWrittenBySync).not.toBe(true);
    }
  });

  it('keeps both legacy mirrors registered and reset-removed', () => {
    expect(keys.STORAGE_KEY_BY_NAME['deutsch_lern_v1'].legacyMirror).toBe(true);
    expect(keys.STORAGE_KEY_BY_NAME['deutsch_stats_v1'].legacyMirror).toBe(true);
    expect(keys.STORAGE_KEY_BY_NAME['deutsch_lern_v1'].removedOnReset).toBe(true);
    expect(keys.STORAGE_KEY_BY_NAME['deutsch_stats_v1'].removedOnReset).toBe(true);
  });
});
