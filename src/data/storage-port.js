/*!
 * src/data/storage-port.js - the one storage path for the app (Stage 3).
 *
 * Classic script: top-level declarations are globals for the inline app script.
 * Public API kept identical to the old bootstrap:
 *   appStorage.get(key)  -> string | null
 *   appStorage.set(key, value) -> void   (value coerced with String())
 *   appStorage.remove(key) -> void
 *   appStorage.clear() -> void
 *   appStorage.isFallback -> boolean
 *   window.storage.get(key)  -> Promise<{ value } | null>
 *   window.storage.set(key, value) -> Promise<void>
 *   requestPersistentStorageOnce(), getLastBackupDate(), shouldShowBackupReminder()
 *
 * Unified failure semantics: ANY throwing read/write/remove falls back to the
 * in-memory map for every key. Once in fallback mode the port still READS
 * THROUGH to the backend for keys that were not written/removed while in
 * fallback, so previously persisted data (onboarding flag, goal, starred, SRS)
 * stays visible after a single failed write. Keys removed/cleared in fallback
 * are tombstoned and stay hidden. A port created without a backend (storage
 * blocked from the start) is pure memory, exactly as before.
 *
 * UI side effects (toast + persistent-storage request) are installed by the
 * inline script through appStorage.setHooks({ onFallback, onPersistRequest }).
 *
 * The backend global may appear below ONLY in getStorageBackend() (probe/selection).
 */

let isStorageFallback = false;
const memoryStore = new Map();

/* Node/CommonJS: load the key registry so the same free variables used by the
   browser classic scripts exist here too. In the browser this block is skipped
   and keys.js has already provided the globals. */
if (typeof module !== 'undefined' && module.exports && typeof require === 'function') {
  require('./keys.js');
}

/* --- Persistent Storage & Backup Reminder State --- */
let isStoragePersisted = false;
let storagePersistAttempted = false;

/* Hooks installed by the inline app script; null until then. */
let appStorageHooks = { onFallback: null, onPersistRequest: null };

function requestPersistentStorageOnce() {
  if (storagePersistAttempted) return;
  const hasProgress = (typeof stats !== 'undefined' && stats && stats.totalAnswered > 0) ||
                      (typeof progress !== 'undefined' && progress && Object.keys(progress).length > 0);
  if (!hasProgress) return;
  storagePersistAttempted = true;

  if (typeof appStorageHooks !== 'undefined' && appStorageHooks &&
      typeof appStorageHooks.onPersistRequest === 'function') {
    try { appStorageHooks.onPersistRequest(); } catch (_) {}
    return;
  }

  try {
    if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.persist === 'function') {
      navigator.storage.persist().then(granted => {
        isStoragePersisted = !!granted;
      }).catch(() => {});
    }
  } catch (_) {}
}

function getLastBackupDate() {
  try {
    if (typeof appStorage !== 'undefined' && appStorage) {
      return appStorage.get(BACKUP_DATE_KEY);
    }
  } catch (_) {}
  return null;
}

function shouldShowBackupReminder() {
  if (typeof stats === 'undefined' || !stats || !stats.totalAnswered || stats.totalAnswered <= 0) {
    return false;
  }
  let dismissedAt = 0;
  try {
    if (typeof appStorage !== 'undefined' && appStorage) {
      const d = appStorage.get(BACKUP_REMINDER_DISMISSED_KEY);
      if (d) dismissedAt = parseInt(d, 10) || 0;
    }
  } catch (_) {}

  const now = Date.now();
  if (dismissedAt && (now - dismissedAt) < 7 * 24 * 60 * 60 * 1000) {
    return false;
  }

  const lastBackupStr = getLastBackupDate();
  if (!lastBackupStr) {
    return true; // Never exported
  }

  const lastBackupTime = new Date(lastBackupStr).getTime();
  if (isNaN(lastBackupTime)) {
    return true;
  }

  const fourteenDaysMs = 14 * 24 * 60 * 60 * 1000;
  return (now - lastBackupTime) > fourteenDaysMs;
}

function getStorageBackend() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(TEST_PROBE_KEY, '1');
      window.localStorage.removeItem(TEST_PROBE_KEY);
      return window.localStorage;
    }
  } catch (e) {
    isStorageFallback = true;
  }
  return null;
}

/**
 * Build an independent port. The browser singleton below uses the real
 * real backend; Node contract tests pass a fake backend.
 */
function createStoragePort(options) {
  const opts = options || {};
  const portBackend = opts.backend || null;
  const memory = opts.memoryStore || new Map();
  const hooks = opts.hooks || { onFallback: null, onPersistRequest: null };
  let fallback = (opts.isFallback !== undefined) ? !!opts.isFallback : !portBackend;

  /* Keys explicitly removed while the backend is unavailable. They must not
     resurface from a still-readable backend (e.g. a blocked removeItem). */
  const tombstones = new Set();
  /* Set by clear() in fallback: the backend is no longer trusted for reads. */
  let clearedAll = false;

  function notifyFallback() {
    try {
      if (hooks && typeof hooks.onFallback === 'function') hooks.onFallback();
    } catch (_) {}
  }

  function fallbackGet(key) {
    if (clearedAll) return memory.has(key) ? memory.get(key) : null;
    if (tombstones.has(key)) return null;
    if (memory.has(key)) return memory.get(key);
    if (!portBackend) return null;
    try {
      return portBackend.getItem(key);
    } catch (e) {
      return null;
    }
  }

  return {
    get isFallback() { return fallback; },
    set isFallback(value) { fallback = !!value; },
    get(key) {
      if (fallback) return fallbackGet(key);
      try {
        return portBackend.getItem(key);
      } catch (e) {
        fallback = true;
        return memory.has(key) ? memory.get(key) : null;
      }
    },
    set(key, val) {
      const s = String(val);
      if (fallback) {
        memory.set(key, s);
        tombstones.delete(key);
        return;
      }
      try {
        portBackend.setItem(key, s);
      } catch (e) {
        fallback = true;
        memory.set(key, s);
        tombstones.delete(key);
        notifyFallback();
      }
    },
    remove(key) {
      if (fallback) {
        memory.delete(key);
        tombstones.add(key);
        if (portBackend) {
          try { portBackend.removeItem(key); } catch (_) {}
        }
        return;
      }
      try {
        portBackend.removeItem(key);
      } catch (e) {
        fallback = true;
        memory.delete(key);
        tombstones.add(key);
      }
    },
    clear() {
      memory.clear();
      tombstones.clear();
      if (fallback) {
        clearedAll = true;
        if (portBackend) {
          try { portBackend.clear(); } catch (_) {}
        }
        return;
      }
      try {
        portBackend.clear();
      } catch (e) {
        fallback = true;
        clearedAll = true;
      }
    },
    setHooks(next) {
      const h = next || {};
      hooks.onFallback = (typeof h.onFallback === 'function') ? h.onFallback : null;
      hooks.onPersistRequest = (typeof h.onPersistRequest === 'function') ? h.onPersistRequest : null;
    }
  };
}

const backend = getStorageBackend();

const appStorage = createStoragePort({
  backend: backend,
  memoryStore: memoryStore,
  hooks: appStorageHooks
});

/* Same warning timing as before: if the initial probe failed, warn once after
   DOMContentLoaded + 1500 ms. Write-time quota failures warn immediately via
   the onFallback hook inside set(). */
if (typeof window !== 'undefined' && appStorage.isFallback) {
  try {
    window.addEventListener('DOMContentLoaded', function () {
      setTimeout(function () {
        if (appStorageHooks && typeof appStorageHooks.onFallback === 'function') {
          appStorageHooks.onFallback();
        }
      }, 1500);
    });
  } catch (_) {}
}

/* Automatic legacy migration (unchanged key names, unchanged values). */
if (typeof STORAGE_KEYS !== 'undefined' &&
    typeof LEGACY_PROGRESS_KEY !== 'undefined' &&
    typeof LEGACY_STATS_KEY !== 'undefined') {
  try {
    if (!appStorage.get(STORAGE_KEYS.PROGRESS) && appStorage.get(LEGACY_PROGRESS_KEY)) {
      appStorage.set(STORAGE_KEYS.PROGRESS, appStorage.get(LEGACY_PROGRESS_KEY));
    }
    if (!appStorage.get(STORAGE_KEYS.STATS) && appStorage.get(LEGACY_STATS_KEY)) {
      appStorage.set(STORAGE_KEYS.STATS, appStorage.get(LEGACY_STATS_KEY));
    }
  } catch (e) {}
}

if (typeof window !== 'undefined') {
  window.requestPersistentStorageOnce = requestPersistentStorageOnce;
  window.getLastBackupDate = getLastBackupDate;
  window.shouldShowBackupReminder = shouldShowBackupReminder;
  window.appStorage = appStorage;

  /* Bridge for window.storage (unchanged async signature). */
  window.storage = {
    get: async (key) => {
      const v = appStorage.get(key);
      return v !== null ? { value: v } : null;
    },
    set: async (key, val) => {
      appStorage.set(key, val);
    }
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    appStorage,
    memoryStore,
    createStoragePort,
    getStorageBackend,
    requestPersistentStorageOnce,
    getLastBackupDate,
    shouldShowBackupReminder
  };
}
