// @ts-check
/**
 * tests/storage_port_differential.test.js
 *
 * Stage 3 storage-port proof.
 *
 * 1. HEALTHY MODE: 800 generated sequences (well over 1,000 operations) with no
 *    failure injection must match the v1.50 bootstrap exactly (0 mismatches).
 * 2. DEGRADED MODE: 1,200 generated sequences with read/write/remove/clear
 *    failures are compared against an explicit model of the new semantics
 *    (read-through fallback + tombstones + cleared-all). 0 mismatches.
 * 3. 300 backup-reminder cases: the port helpers now read through appStorage;
 *    results still match the v1.50 raw-localStorage implementation.
 *
 * Intentional differences from v1.50, all on failure paths only:
 *  - a throwing remove() flips isFallback and tombstones the key;
 *  - a throwing clear() flips isFallback and marks cleared-all;
 *  - after a flip, untouched keys are read through from the still-working
 *    backend instead of disappearing behind an empty memory map.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const port = require('../src/data/storage-port.js');

class SeqBackend {
  constructor(initial = {}) {
    this.map = new Map(Object.entries(initial));
    this.failGet = false;
    this.failSet = false;
    this.failRemove = false;
    this.failClear = false;
  }
  getItem(key) {
    if (this.failGet) throw new Error('SecurityError: blocked read');
    return this.map.has(key) ? this.map.get(key) : null;
  }
  setItem(key, value) {
    if (this.failSet) {
      const err = new Error('QuotaExceededError');
      err.name = 'QuotaExceededError';
      throw err;
    }
    this.map.set(key, String(value));
  }
  removeItem(key) {
    if (this.failRemove) throw new Error('SecurityError: blocked remove');
    this.map.delete(key);
  }
  clear() {
    if (this.failClear) throw new Error('SecurityError: blocked clear');
    this.map.clear();
  }
}

// Verbatim v1.50 bootstrap (git HEAD 193f0bd), minus the toast side effect.
function createOldPort(backend) {
  let isFallback = !backend;
  const memory = new Map();
  return {
    get isFallback() { return isFallback; },
    get(key) {
      if (isFallback) return memory.has(key) ? memory.get(key) : null;
      try {
        return backend.getItem(key);
      } catch (e) {
        isFallback = true;
        return memory.has(key) ? memory.get(key) : null;
      }
    },
    set(key, val) {
      const s = String(val);
      if (isFallback) { memory.set(key, s); return; }
      try {
        backend.setItem(key, s);
      } catch (e) {
        isFallback = true;
        memory.set(key, s);
      }
    },
    remove(key) {
      if (isFallback) { memory.delete(key); return; }
      try { backend.removeItem(key); } catch (e) { memory.delete(key); }
    },
    clear() {
      memory.clear();
      if (!isFallback && backend) { try { backend.clear(); } catch (e) {} }
    }
  };
}

// Explicit oracle for the new fallback semantics.
function createModelPort(backend) {
  let fallback = !backend;
  const memory = new Map();
  const tombstones = new Set();
  let clearedAll = false;

  function fallbackGet(key) {
    if (clearedAll) return memory.has(key) ? memory.get(key) : null;
    if (tombstones.has(key)) return null;
    if (memory.has(key)) return memory.get(key);
    if (!backend) return null;
    try {
      return backend.getItem(key);
    } catch (e) {
      return null;
    }
  }

  return {
    get isFallback() { return fallback; },
    get __memory() { return memory; },
    get(key) {
      if (fallback) return fallbackGet(key);
      try {
        return backend.getItem(key);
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
        backend.setItem(key, s);
      } catch (e) {
        fallback = true;
        memory.set(key, s);
        tombstones.delete(key);
      }
    },
    remove(key) {
      if (fallback) {
        memory.delete(key);
        tombstones.add(key);
        if (backend) {
          try { backend.removeItem(key); } catch (_) {}
        }
        return;
      }
      try {
        backend.removeItem(key);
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
        if (backend) {
          try { backend.clear(); } catch (_) {}
        }
        return;
      }
      try {
        backend.clear();
      } catch (e) {
        fallback = true;
        clearedAll = true;
      }
    }
  };
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const KEYS = [
  'german-arabic-progress-v1',
  'deutsch_starred_v1',
  'deutsch_daily_goal_v1',
  'deutsch_lern_v1',
  'deutsch_voice_v1',
  'kanz_ui_onboarded'
];
const VALUES = [
  '0', '1', '', 'false', 'true', 'hello', '{"a":1}', '[1,2]', 'مرحبا',
  '2026-01-15T10:00:00.000Z', 'A'.repeat(40)
];

function clearFailures(backend) {
  backend.failGet = false;
  backend.failSet = false;
  backend.failRemove = false;
  backend.failClear = false;
}

function sortedEntries(map) {
  return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
}

function snapshot(p, backend, memory) {
  clearFailures(backend);
  return {
    fallback: p.isFallback,
    values: KEYS.map((k) => p.get(k)),
    store: sortedEntries(backend.map),
    memory: sortedEntries(memory)
  };
}

afterEach(() => {
  port.memoryStore.clear();
  port.appStorage.isFallback = true;
  delete globalThis.localStorage;
  delete globalThis.stats;
  vi.useRealTimers();
});

describe('storage port differential vs v1.50 bootstrap (healthy mode)', () => {
  it('matches over 800 generated healthy sequences (>=1,000 operations)', () => {
    const rand = mulberry32(0x0c0ffee);
    let operations = 0;
    let mismatches = 0;
    let firstMismatch = null;

    for (let seq = 0; seq < 800; seq++) {
      const commonStore = {};
      if (rand() < 0.5) commonStore[KEYS[Math.floor(rand() * KEYS.length)]] = 'seeded';
      const backendNew = new SeqBackend(commonStore);
      const backendOld = new SeqBackend(commonStore);
      const memoryNew = new Map();
      const pNew = port.createStoragePort({ backend: backendNew, memoryStore: memoryNew, hooks: { onFallback: () => {} } });
      const pOld = createOldPort(backendOld);

      const steps = 6 + Math.floor(rand() * 7);
      for (let step = 0; step < steps; step++) {
        const key = KEYS[Math.floor(rand() * KEYS.length)];
        const roll = rand();
        if (roll < 0.35) {
          pNew.get(key); pOld.get(key);
        } else if (roll < 0.72) {
          const value = VALUES[Math.floor(rand() * VALUES.length)];
          pNew.set(key, value); pOld.set(key, value);
        } else if (roll < 0.9) {
          pNew.remove(key); pOld.remove(key);
        } else {
          pNew.clear(); pOld.clear();
        }
        operations++;

        const a = snapshot(pNew, backendNew, memoryNew);
        const b = snapshot(pOld, backendOld, new Map());
        if (JSON.stringify(a) !== JSON.stringify(b)) {
          mismatches++;
          if (!firstMismatch) firstMismatch = { seq, step, op: roll, a, b };
        }
      }
    }

    expect(mismatches, 'first mismatch: ' + JSON.stringify(firstMismatch)).toBe(0);
    expect(operations).toBeGreaterThanOrEqual(1000);
  });
});

describe('storage port differential vs explicit degraded-mode oracle', () => {
  it('matches over 1,200 generated failure sequences', () => {
    const rand = mulberry32(0x0badd1ce);
    let operations = 0;
    let mismatches = 0;
    let firstMismatch = null;

    for (let seq = 0; seq < 1200; seq++) {
      const commonStore = {};
      if (rand() < 0.5) commonStore[KEYS[Math.floor(rand() * KEYS.length)]] = 'seeded';
      const stickyPrivate = seq % 37 === 0; // setItem always throws (private mode)
      const backendNew = new SeqBackend(commonStore);
      const backendModel = new SeqBackend(commonStore);
      if (stickyPrivate) {
        backendNew.failSet = true;
        backendModel.failSet = true;
      }
      const memoryNew = new Map();
      const pNew = port.createStoragePort({ backend: backendNew, memoryStore: memoryNew, hooks: { onFallback: () => {} } });
      const pModel = createModelPort(backendModel);

      const steps = 6 + Math.floor(rand() * 7);
      for (let step = 0; step < steps; step++) {
        if (!stickyPrivate) {
          const failGet = rand() < 0.08;
          const failSet = rand() < 0.08;
          const failRemove = rand() < 0.08;
          const failClear = rand() < 0.05;
          backendNew.failGet = failGet; backendModel.failGet = failGet;
          backendNew.failSet = failSet; backendModel.failSet = failSet;
          backendNew.failRemove = failRemove; backendModel.failRemove = failRemove;
          backendNew.failClear = failClear; backendModel.failClear = failClear;
        }
        const key = KEYS[Math.floor(rand() * KEYS.length)];
        const roll = rand();
        if (roll < 0.30) {
          pNew.get(key); pModel.get(key);
        } else if (roll < 0.62) {
          const value = VALUES[Math.floor(rand() * VALUES.length)];
          pNew.set(key, value); pModel.set(key, value);
        } else if (roll < 0.82) {
          pNew.remove(key); pModel.remove(key);
        } else {
          pNew.clear(); pModel.clear();
        }
        operations++;

        const a = snapshot(pNew, backendNew, memoryNew);
        const b = snapshot(pModel, backendModel, (pModel.__memory || new Map()));
        if (JSON.stringify(a) !== JSON.stringify(b)) {
          mismatches++;
          if (!firstMismatch) firstMismatch = { seq, step, op: roll, a, b };
        }
      }
    }

    expect(mismatches, 'first mismatch: ' + JSON.stringify(firstMismatch)).toBe(0);
    expect(operations).toBeGreaterThanOrEqual(1000);
  });
});

describe('storage port backup helpers match v1.50 (healthy data)', () => {
  it('matches on 300 generated backup-reminder / last-backup cases', () => {
    const rand = mulberry32(0xbadc0de);
    vi.useFakeTimers();
    let mismatches = 0;
    let firstMismatch = null;

    function oldGetLastBackupDate() {
      try {
        if (typeof localStorage !== 'undefined' && localStorage) {
          return localStorage.getItem('deutsch_last_backup_v1');
        }
      } catch (_) {}
      return null;
    }
    function oldShouldShowBackupReminder() {
      if (typeof stats === 'undefined' || !stats || !stats.totalAnswered || stats.totalAnswered <= 0) {
        return false;
      }
      let dismissedAt = 0;
      try {
        if (typeof localStorage !== 'undefined' && localStorage) {
          const d = localStorage.getItem('deutsch_backup_reminder_dismissed_v1');
          if (d) dismissedAt = parseInt(d, 10) || 0;
        }
      } catch (_) {}
      const now = Date.now();
      if (dismissedAt && (now - dismissedAt) < 7 * 24 * 60 * 60 * 1000) return false;
      const last = oldGetLastBackupDate();
      if (!last) return true;
      const t = new Date(last).getTime();
      if (isNaN(t)) return true;
      return (now - t) > 14 * 24 * 60 * 60 * 1000;
    }

    for (let i = 0; i < 300; i++) {
      const now = Date.UTC(2026, 0, 1) + Math.floor(rand() * 365 * 24 * 3600 * 1000);
      vi.setSystemTime(new Date(now));
      globalThis.stats = { totalAnswered: Math.floor(rand() * 5) };

      const store = new Map();
      const dismissedRoll = rand();
      if (dismissedRoll < 0.3) {
        store.set('deutsch_backup_reminder_dismissed_v1', String(now - Math.floor(rand() * 10 * 24 * 3600 * 1000)));
      } else if (dismissedRoll < 0.4) {
        store.set('deutsch_backup_reminder_dismissed_v1', 'junk');
      }
      const backupRoll = rand();
      if (backupRoll < 0.6) {
        const age = Math.floor(rand() * 30 * 24 * 3600 * 1000);
        store.set('deutsch_last_backup_v1', new Date(now - age).toISOString());
      } else if (backupRoll < 0.8) {
        store.set('deutsch_last_backup_v1', 'not-a-date');
      }
      globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null) };

      port.memoryStore.clear();
      for (const [k, v] of store) port.memoryStore.set(k, v);
      port.appStorage.isFallback = true;

      const a = { date: port.getLastBackupDate(), remind: port.shouldShowBackupReminder() };
      const b = { date: oldGetLastBackupDate(), remind: oldShouldShowBackupReminder() };
      if (JSON.stringify(a) !== JSON.stringify(b)) {
        mismatches++;
        if (!firstMismatch) firstMismatch = { i, now: new Date(now).toISOString(), a, b, store: [...store] };
      }
    }

    expect(mismatches, 'first mismatch: ' + JSON.stringify(firstMismatch)).toBe(0);
  });
});
