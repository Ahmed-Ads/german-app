// @ts-check
/**
 * tests/engine_store.test.js
 * Direct unit tests for src/data/engine-store.js (Stage 4c legacy adapter).
 * Verifies call-time storage resolution, sync/async read semantics, 250 ms
 * debounce with latest-state serialisation, daily-goal timestamp rules and
 * exact reset-key removal order.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const keys = require('../src/data/keys.js');
const { createLegacyEngineStore } = require('../src/data/engine-store.js');

function makeAppStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    get(key) { return data.has(key) ? data.get(key) : null; },
    set(key, value) { data.set(key, String(value)); return true; },
    remove(key) { data.delete(key); }
  };
}

describe('engine-store adapter', () => {
  let savedWindow;
  let savedAppStorage;
  let savedRequestPersist;

  beforeEach(() => {
    savedWindow = globalThis.window;
    savedAppStorage = globalThis.appStorage;
    savedRequestPersist = globalThis.requestPersistentStorageOnce;
  });

  afterEach(() => {
    vi.useRealTimers();
    if (savedWindow === undefined) delete globalThis.window; else globalThis.window = savedWindow;
    if (savedAppStorage === undefined) delete globalThis.appStorage; else globalThis.appStorage = savedAppStorage;
    if (savedRequestPersist === undefined) delete globalThis.requestPersistentStorageOnce;
    else globalThis.requestPersistentStorageOnce = savedRequestPersist;
  });

  describe('async progress/stats reads', () => {
    it('reads window.storage at call time and returns parsed value or null', async () => {
      const store = createLegacyEngineStore();
      const calls = [];
      globalThis.window = {
        storage: {
          async get(key, flag) {
            calls.push([key, flag]);
            if (key === keys.PROGRESS_KEY) return { value: '{"obst":{"mcq":{"unlocked":1,"counts":{}}}}' };
            return { value: '{bad json' };
          }
        }
      };
      await expect(store.loadProgress()).resolves.toEqual({ obst: { mcq: { unlocked: 1, counts: {} } } });
      await expect(store.loadStats()).resolves.toBeNull();
      expect(calls).toEqual([
        [keys.PROGRESS_KEY, false],
        [keys.STATS_KEY, false]
      ]);

      globalThis.window.storage = {
        async get(key) {
          if (key === keys.STATS_KEY) return { value: '{"current":2}' };
          return { value: '' };
        }
      };
      await expect(store.loadStats()).resolves.toEqual({ current: 2 });
      await expect(store.loadProgress()).resolves.toBeNull();
    });

    it('returns null when storage is missing, throws, or rejects', async () => {
      const store = createLegacyEngineStore();
      globalThis.window = {};
      await expect(store.loadProgress()).resolves.toBeNull();
      await expect(store.loadStats()).resolves.toBeNull();

      globalThis.window = { storage: { get() { throw new Error('sync boom'); } } };
      await expect(store.loadProgress()).resolves.toBeNull();
      await expect(store.loadStats()).resolves.toBeNull();

      globalThis.window = { storage: { async get() { throw new Error('async boom'); } } };
      await expect(store.loadProgress()).resolves.toBeNull();
      await expect(store.loadStats()).resolves.toBeNull();
    });
  });

  describe('synchronous starred/SRS reads', () => {
    it('reads appStorage at call time and parses array/object payloads', () => {
      const store = createLegacyEngineStore();
      const app = makeAppStorage({
        [keys.STARRED_KEY]: '["obst.apfel"]',
        [keys.SRS_KEY]: '{"obst.apfel":{"box":2,"lastDate":"a","nextDate":"b"}}'
      });
      globalThis.appStorage = app;
      expect(store.loadStarred()).toEqual(['obst.apfel']);
      expect(store.loadSrs()).toEqual({ 'obst.apfel': { box: 2, lastDate: 'a', nextDate: 'b' } });

      globalThis.appStorage = makeAppStorage({ [keys.STARRED_KEY]: '{bad', [keys.SRS_KEY]: '[]' });
      expect(store.loadStarred()).toBeNull();
      expect(store.loadSrs()).toEqual([]);

      globalThis.appStorage = makeAppStorage();
      expect(store.loadStarred()).toEqual([]);
      expect(store.loadSrs()).toEqual({});
    });

    it('is synchronous even though index wrappers are async functions', () => {
      const store = createLegacyEngineStore();
      globalThis.appStorage = makeAppStorage({ [keys.STARRED_KEY]: '["x.y"]' });
      const result = store.loadStarred();
      expect(result).toEqual(['x.y']);
      expect(typeof result.then).toBe('undefined');
    });
  });

  describe('daily goal read/write helpers', () => {
    it('loadDailyGoal applies 5..200 integer semantics and empty-string timestamp default', () => {
      const store = createLegacyEngineStore();
      globalThis.appStorage = makeAppStorage();
      expect(store.loadDailyGoal()).toEqual({ target: 20, updatedAt: '' });

      globalThis.appStorage = makeAppStorage({
        [keys.DAILY_GOAL_KEY]: '50',
        [keys.DAILY_GOAL_UPDATED_AT_KEY]: '2026-01-01T00:00:00.000Z'
      });
      expect(store.loadDailyGoal()).toEqual({ target: 50, updatedAt: '2026-01-01T00:00:00.000Z' });
      expect(store.getDailyGoal()).toBe(50);

      for (const bad of ['4', '201', 'abc', '', '0']) {
        globalThis.appStorage = makeAppStorage({ [keys.DAILY_GOAL_KEY]: bad });
        expect(store.getDailyGoal()).toBe(20);
      }
      globalThis.appStorage = makeAppStorage({ [keys.DAILY_GOAL_KEY]: '50abc' });
      expect(store.getDailyGoal()).toBe(50);
    });

    it('swallows throwing appStorage reads and timestamp writes', () => {
      const store = createLegacyEngineStore();
      globalThis.appStorage = {
        get() { throw new Error('read boom'); },
        set() { throw new Error('write boom'); }
      };
      expect(store.loadDailyGoal()).toEqual({ target: 20, updatedAt: '' });
      expect(() => store.setDailyGoalUpdatedAt('2026-01-01')).not.toThrow();
    });

    it('saveDailyGoal writes target then timestamp using custom > explicit updatedAt > now, unless preserved', () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-31T10:20:30.000Z'));
      const store = createLegacyEngineStore();
      const app = makeAppStorage();
      globalThis.appStorage = app;

      store.saveDailyGoal(35, null, { preserveTimestamp: true });
      expect(app.get(keys.DAILY_GOAL_KEY)).toBe('35');
      expect(app.get(keys.DAILY_GOAL_UPDATED_AT_KEY)).toBeNull();

      store.saveDailyGoal(40, null, { customTimestamp: '' });
      expect(app.get(keys.DAILY_GOAL_KEY)).toBe('40');
      expect(app.get(keys.DAILY_GOAL_UPDATED_AT_KEY)).toBe('');

      store.saveDailyGoal(45, null, { customTimestamp: '2025-05-05T05:05:05.000Z' });
      expect(app.get(keys.DAILY_GOAL_KEY)).toBe('45');
      expect(app.get(keys.DAILY_GOAL_UPDATED_AT_KEY)).toBe('2025-05-05T05:05:05.000Z');

      store.saveDailyGoal(55, '2024-04-04T04:04:04.000Z', {});
      expect(app.get(keys.DAILY_GOAL_UPDATED_AT_KEY)).toBe('2024-04-04T04:04:04.000Z');

      store.saveDailyGoal(60, null, {});
      expect(app.get(keys.DAILY_GOAL_KEY)).toBe('60');
      expect(app.get(keys.DAILY_GOAL_UPDATED_AT_KEY)).toBe('2026-12-31T10:20:30.000Z');
    });
  });

  describe('debounced progress/stats saves', () => {
    it('waits 250 ms, requests persistence at schedule time, and serialises the latest thunk value', async () => {
      vi.useFakeTimers();
      const events = [];
      const writes = [];
      globalThis.requestPersistentStorageOnce = () => events.push('persist');
      globalThis.window = {
        storage: {
          async set(key, value, flag) {
            writes.push([key, value, flag]);
            events.push('write:' + key);
          }
        }
      };
      const store = createLegacyEngineStore();
      let current = { v: 1 };
      store.saveProgress(() => current);
      expect(events).toEqual(['persist']);
      current = { v: 2 };
      await vi.advanceTimersByTimeAsync(249);
      expect(writes).toEqual([]);
      await vi.advanceTimersByTimeAsync(1);
      expect(writes).toEqual([[keys.PROGRESS_KEY, JSON.stringify({ v: 2 }), false]]);
    });

    it('reschedules with clearTimeout and only writes once for the latest schedule', async () => {
      vi.useFakeTimers();
      const writes = [];
      globalThis.requestPersistentStorageOnce = () => {};
      globalThis.window = {
        storage: {
          async set(key, value, flag) { writes.push([key, value, flag]); }
        }
      };
      const store = createLegacyEngineStore();
      let current = { a: 1 };
      store.saveStats(() => current);
      await vi.advanceTimersByTimeAsync(100);
      current = { a: 2 };
      store.saveStats(() => current);
      await vi.advanceTimersByTimeAsync(200);
      expect(writes).toEqual([]);
      await vi.advanceTimersByTimeAsync(50);
      expect(writes).toEqual([[keys.STATS_KEY, JSON.stringify({ a: 2 }), false]]);
    });

    it('accepts a plain value and swallows rejected/throwing timer writes', async () => {
      vi.useFakeTimers();
      globalThis.requestPersistentStorageOnce = () => {};
      const writes = [];
      globalThis.window = {
        storage: {
          async set(key, value, flag) {
            writes.push([key, value, flag]);
            if (key === keys.STATS_KEY) throw new Error('reject');
          }
        }
      };
      const store = createLegacyEngineStore();
      store.saveProgress({ p: 1 });
      store.saveStats({ s: 1 });
      await expect(vi.advanceTimersByTimeAsync(250)).resolves.not.toThrow();
      expect(writes).toEqual([
        [keys.PROGRESS_KEY, '{"p":1}', false],
        [keys.STATS_KEY, '{"s":1}', false]
      ]);
    });
  });

  describe('immediate starred/SRS saves and reset/notify', () => {
    it('writes starred as array JSON and SRS as object JSON immediately via appStorage', () => {
      const store = createLegacyEngineStore();
      const app = makeAppStorage();
      globalThis.appStorage = app;
      store.saveStarred(new Set(['obst.apfel', 'zahlen.eins']));
      store.saveSrs({ 'obst.apfel': { box: 1, lastDate: 'a', nextDate: 'b' } });
      expect(app.get(keys.STARRED_KEY)).toBe('["obst.apfel","zahlen.eins"]');
      expect(app.get(keys.SRS_KEY)).toBe('{"obst.apfel":{"box":1,"lastDate":"a","nextDate":"b"}}');
    });

    it('swallows throwing starred/SRS writes', () => {
      const store = createLegacyEngineStore();
      globalThis.appStorage = {
        get() { return null; },
        set() { throw new Error('quota'); },
        remove() {}
      };
      expect(() => store.saveStarred(new Set())).not.toThrow();
      expect(() => store.saveSrs({})).not.toThrow();
    });

    it('resetAll removes exactly STORAGE_RESET_KEYS in order and is unguarded', () => {
      const store = createLegacyEngineStore();
      const removed = [];
      globalThis.appStorage = {
        get() { return null; },
        set() {},
        remove(key) {
          removed.push(key);
          if (removed.length === 1) throw new Error('remove failed');
        }
      };
      expect(() => store.resetAll()).toThrow('remove failed');
      expect(removed).toEqual([keys.STORAGE_RESET_KEYS[0]]);

      const removed2 = [];
      globalThis.appStorage.remove = (key) => removed2.push(key);
      store.resetAll();
      expect(removed2).toEqual([...keys.STORAGE_RESET_KEYS]);
      expect(removed2).toHaveLength(13);
    });

    it('notifyChange calls window.syncManager.notifyChange only when present', () => {
      const store = createLegacyEngineStore();
      let calls = 0;
      globalThis.window = { syncManager: { notifyChange() { calls++; } } };
      store.notifyChange();
      expect(calls).toBe(1);
      globalThis.window = {};
      expect(() => store.notifyChange()).not.toThrow();
      expect(calls).toBe(1);
    });
  });
});
