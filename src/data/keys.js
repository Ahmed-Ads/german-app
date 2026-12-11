/*!
 * src/data/keys.js - the single, frozen registry of every storage key
 * the Kanz PWA reads or writes (Stage 3).
 *
 * Classic script: top-level declarations are globals for the inline app script.
 * Key NAMES and stored VALUE FORMATS must never change: existing learner data
 * is read byte-for-byte with these keys.
 *
 * owner: 'app'   - read/written by the app only (all through appStorage)
 *        'sync'  - sync state keys read/written raw inside sync/*.js
 *        'probe' - storage availability probe, removed immediately
 * cloudSynced: the value is part of the cloud document payload.
 * removedOnReset: resetAllProgress() removes this key.
 * dead: declared for the schema only, never read or written.
 * legacyMirror: retained copy of an old app key, written next to the new key.
 * alsoWrittenBySync: app-owned key that sync apply still writes raw (sync/* is
 *   intentionally untouched in Stage 3; routing it through the port is a
 *   later-stage task).
 */

const STORAGE_KEY_REGISTRY = Object.freeze([
  Object.freeze({
    name: 'german-arabic-progress-v1',
    constant: 'PROGRESS',
    format: 'JSON object: catId -> { mode -> { unlocked:int, counts:{ wordId:int }, coreAcked?:bool } }',
    owner: 'app',
    cloudSynced: true,
    removedOnReset: true,
    dead: false,
    legacyMirror: false
  }),
  Object.freeze({
    name: 'german-arabic-stats-v1',
    constant: 'STATS',
    format: 'JSON object: { lastDate:string|null, current:int, longest:int, totalAnswered:int, totalCorrect:int, todayCount:int }',
    owner: 'app',
    cloudSynced: true,
    removedOnReset: true,
    dead: false,
    legacyMirror: false
  }),
  Object.freeze({
    name: 'deutsch_starred_v1',
    constant: 'STARRED',
    format: 'JSON array of stable word IDs (legacy cat_index values are accepted on load)',
    owner: 'app',
    cloudSynced: true,
    removedOnReset: true,
    dead: false,
    legacyMirror: false
  }),
  Object.freeze({
    name: 'deutsch_srs_v1',
    constant: 'SRS',
    format: "JSON object: wordId -> { box:0..4, lastDate:'YYYY-MM-DD', nextDate:'YYYY-MM-DD' } ('9999-12-31' = mastered)",
    owner: 'app',
    cloudSynced: true,
    removedOnReset: true,
    dead: false,
    legacyMirror: false
  }),
  Object.freeze({
    name: 'deutsch_daily_goal_v1',
    constant: 'DAILY_GOAL',
    format: 'String integer 5..200 (default 20); also written raw by sync apply (to be routed in a later stage)',
    owner: 'app',
    cloudSynced: true,
    removedOnReset: true,
    dead: false,
    legacyMirror: false,
    alsoWrittenBySync: true
  }),
  Object.freeze({
    name: 'deutsch_daily_goal_updated_at_v1',
    constant: 'DAILY_GOAL_UPDATED_AT',
    format: 'ISO timestamp string (used for merge tie-break); also written raw by sync apply (to be routed in a later stage)',
    owner: 'app',
    cloudSynced: true,
    removedOnReset: true,
    dead: false,
    legacyMirror: false,
    alsoWrittenBySync: true
  }),
  Object.freeze({
    name: 'deutsch_schema_version',
    constant: 'SCHEMA',
    format: 'Declared but never read or written; the implicit version is backup version:2 + dataFormat:2 + cloud schemaVersion:1',
    owner: 'app',
    cloudSynced: false,
    removedOnReset: false,
    dead: true,
    legacyMirror: false
  }),
  Object.freeze({
    name: 'deutsch_last_backup_v1',
    constant: 'BACKUP_DATE',
    format: 'ISO date string of the last manual export; invalid dates are treated as never',
    owner: 'app',
    cloudSynced: false,
    removedOnReset: false,
    dead: false,
    legacyMirror: false
  }),
  Object.freeze({
    name: 'deutsch_backup_reminder_dismissed_v1',
    constant: 'BACKUP_REMINDER_DISMISSED',
    format: 'Epoch milliseconds string; a 7-day dismissal window',
    owner: 'app',
    cloudSynced: false,
    removedOnReset: false,
    dead: false,
    legacyMirror: false
  }),
  Object.freeze({
    name: 'kanz_ui_onboarded',
    constant: 'UI_ONBOARDED',
    format: "'1' flag; truthy only",
    owner: 'app',
    cloudSynced: false,
    removedOnReset: false,
    dead: false,
    legacyMirror: false
  }),
  Object.freeze({
    name: 'kanz_ui_save_prompt',
    constant: 'UI_SAVE_PROMPT',
    format: "'1' flag; truthy only",
    owner: 'app',
    cloudSynced: false,
    removedOnReset: false,
    dead: false,
    legacyMirror: false
  }),
  Object.freeze({
    name: 'deutsch_voice_v1',
    constant: 'VOICE',
    format: 'Voice name string; device-specific, cleared on reset and never exported',
    owner: 'app',
    cloudSynced: false,
    removedOnReset: true,
    dead: false,
    legacyMirror: false
  }),
  Object.freeze({
    name: 'deutsch_no_male_warned_v1',
    constant: 'NO_MALE_WARNED',
    format: "'1' flag; one-shot warning",
    owner: 'app',
    cloudSynced: false,
    removedOnReset: true,
    dead: false,
    legacyMirror: false
  }),
  Object.freeze({
    name: 'deutsch_offline_voice_warned_v1',
    constant: 'OFFLINE_VOICE_WARNED',
    format: "'1' flag; one-shot warning",
    owner: 'app',
    cloudSynced: false,
    removedOnReset: true,
    dead: false,
    legacyMirror: false
  }),
  Object.freeze({
    name: 'deutsch_data_format_v1',
    constant: 'DATA_FORMAT',
    format: "'2' migration marker",
    owner: 'app',
    cloudSynced: false,
    removedOnReset: true,
    dead: false,
    legacyMirror: false
  }),
  Object.freeze({
    name: 'deutsch_lern_v1',
    constant: 'LEGACY_PROGRESS',
    format: 'JSON progress object (legacy mirror of german-arabic-progress-v1)',
    owner: 'app',
    cloudSynced: false,
    removedOnReset: true,
    dead: false,
    legacyMirror: true
  }),
  Object.freeze({
    name: 'deutsch_stats_v1',
    constant: 'LEGACY_STATS',
    format: 'JSON stats object (legacy mirror of german-arabic-stats-v1)',
    owner: 'app',
    cloudSynced: false,
    removedOnReset: true,
    dead: false,
    legacyMirror: true
  }),
  Object.freeze({
    name: 'deutsch_sync_enabled',
    constant: 'SYNC_ENABLED',
    format: "'1' auth persistence hint",
    owner: 'sync',
    cloudSynced: false,
    removedOnReset: false,
    dead: false,
    legacyMirror: false
  }),
  Object.freeze({
    name: 'deutsch_sync_first_merge_done_v1',
    constant: 'SYNC_FIRST_MERGE_DONE',
    format: 'Firebase UID string; one UID only',
    owner: 'sync',
    cloudSynced: false,
    removedOnReset: false,
    dead: false,
    legacyMirror: false
  }),
  Object.freeze({
    name: 'deutsch_sync_dirty_v1',
    constant: 'SYNC_DIRTY',
    format: "'1' flag; cleared after a successful flush",
    owner: 'sync',
    cloudSynced: false,
    removedOnReset: true,
    dead: false,
    legacyMirror: false
  }),
  Object.freeze({
    name: 'deutsch_sync_redirect_pending',
    constant: 'SYNC_REDIRECT_PENDING',
    format: "'1' redirect auth flow marker",
    owner: 'sync',
    cloudSynced: false,
    removedOnReset: false,
    dead: false,
    legacyMirror: false
  }),
  Object.freeze({
    name: '__test_storage__',
    constant: 'TEST_PROBE',
    format: "'1' probe value, removed immediately after the availability check",
    owner: 'probe',
    cloudSynced: false,
    removedOnReset: false,
    dead: false,
    legacyMirror: false
  })
]);

const STORAGE_KEY_BY_NAME = Object.freeze(
  STORAGE_KEY_REGISTRY.reduce(function (acc, entry) {
    acc[entry.name] = entry;
    return acc;
  }, {})
);

/* Existing constants keep their exact names and values. */
const STORAGE_KEYS = Object.freeze({
  PROGRESS: STORAGE_KEY_BY_NAME['german-arabic-progress-v1'].name,
  STATS: STORAGE_KEY_BY_NAME['german-arabic-stats-v1'].name,
  STARRED: STORAGE_KEY_BY_NAME['deutsch_starred_v1'].name,
  SRS: STORAGE_KEY_BY_NAME['deutsch_srs_v1'].name,
  DAILY_GOAL: STORAGE_KEY_BY_NAME['deutsch_daily_goal_v1'].name,
  SCHEMA: STORAGE_KEY_BY_NAME['deutsch_schema_version'].name
});

const PROGRESS_KEY = STORAGE_KEYS.PROGRESS;
const STATS_KEY = STORAGE_KEYS.STATS;
const STARRED_KEY = STORAGE_KEYS.STARRED;
const SRS_KEY = STORAGE_KEYS.SRS;
const DAILY_GOAL_KEY = STORAGE_KEYS.DAILY_GOAL;
const DAILY_GOAL_UPDATED_AT_KEY = STORAGE_KEY_BY_NAME['deutsch_daily_goal_updated_at_v1'].name;
const SCHEMA_KEY = STORAGE_KEYS.SCHEMA;
const BACKUP_DATE_KEY = STORAGE_KEY_BY_NAME['deutsch_last_backup_v1'].name;
const BACKUP_REMINDER_DISMISSED_KEY = STORAGE_KEY_BY_NAME['deutsch_backup_reminder_dismissed_v1'].name;
const UI_ONBOARDED_KEY = STORAGE_KEY_BY_NAME['kanz_ui_onboarded'].name;
const UI_SAVE_PROMPT_KEY = STORAGE_KEY_BY_NAME['kanz_ui_save_prompt'].name;
const VOICE_KEY = STORAGE_KEY_BY_NAME['deutsch_voice_v1'].name;
const NO_MALE_WARNED_KEY = STORAGE_KEY_BY_NAME['deutsch_no_male_warned_v1'].name;
const OFFLINE_VOICE_WARNED_KEY = STORAGE_KEY_BY_NAME['deutsch_offline_voice_warned_v1'].name;
const DATA_FORMAT_KEY = STORAGE_KEY_BY_NAME['deutsch_data_format_v1'].name;
const LEGACY_PROGRESS_KEY = STORAGE_KEY_BY_NAME['deutsch_lern_v1'].name;
const LEGACY_STATS_KEY = STORAGE_KEY_BY_NAME['deutsch_stats_v1'].name;
const SYNC_ENABLED_KEY = STORAGE_KEY_BY_NAME['deutsch_sync_enabled'].name;
const SYNC_FIRST_MERGE_DONE_KEY = STORAGE_KEY_BY_NAME['deutsch_sync_first_merge_done_v1'].name;
const SYNC_DIRTY_KEY = STORAGE_KEY_BY_NAME['deutsch_sync_dirty_v1'].name;
const SYNC_REDIRECT_PENDING_KEY = STORAGE_KEY_BY_NAME['deutsch_sync_redirect_pending'].name;
const TEST_PROBE_KEY = STORAGE_KEY_BY_NAME['__test_storage__'].name;

/* Reset list is derived only from the registry, never hand-written. */
const STORAGE_RESET_KEYS = Object.freeze(
  STORAGE_KEY_REGISTRY.filter(function (entry) { return entry.removedOnReset; })
    .map(function (entry) { return entry.name; })
);

function __buildKeyExports() {
  return {
    STORAGE_KEY_REGISTRY,
    STORAGE_KEY_BY_NAME,
    STORAGE_KEYS,
    STORAGE_RESET_KEYS,
    PROGRESS_KEY,
    STATS_KEY,
    STARRED_KEY,
    SRS_KEY,
    DAILY_GOAL_KEY,
    DAILY_GOAL_UPDATED_AT_KEY,
    SCHEMA_KEY,
    BACKUP_DATE_KEY,
    BACKUP_REMINDER_DISMISSED_KEY,
    UI_ONBOARDED_KEY,
    UI_SAVE_PROMPT_KEY,
    VOICE_KEY,
    NO_MALE_WARNED_KEY,
    OFFLINE_VOICE_WARNED_KEY,
    DATA_FORMAT_KEY,
    LEGACY_PROGRESS_KEY,
    LEGACY_STATS_KEY,
    SYNC_ENABLED_KEY,
    SYNC_FIRST_MERGE_DONE_KEY,
    SYNC_DIRTY_KEY,
    SYNC_REDIRECT_PENDING_KEY,
    TEST_PROBE_KEY
  };
}

if (typeof module !== 'undefined' && module.exports) {
  const __keyExports = __buildKeyExports();
  module.exports = __keyExports;
  /* Mirror the classic-script globals so Node tests that require this file and
     then require storage-port.js see the same free variables as the browser. */
  if (typeof globalThis !== 'undefined') {
    for (const __name of Object.keys(__keyExports)) globalThis[__name] = __keyExports[__name];
  }
}

if (typeof window !== 'undefined') {
  window.STORAGE_KEY_REGISTRY = STORAGE_KEY_REGISTRY;
  window.STORAGE_KEY_BY_NAME = STORAGE_KEY_BY_NAME;
  window.STORAGE_KEYS = STORAGE_KEYS;
  window.STORAGE_RESET_KEYS = STORAGE_RESET_KEYS;
}
