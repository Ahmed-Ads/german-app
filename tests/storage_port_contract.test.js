// @ts-check
/**
 * tests/storage_port_contract.test.js
 *
 * Stage 3 contract for src/data/storage-port.js. Uses a fake backend: no
 * browser, no real localStorage.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const port = require('../src/data/storage-port.js');

class FakeBackend {
  constructor(initial = {}) {
    this.map = new Map(Object.entries(initial));
    this.fail = { get: false, set: false, remove: false, clear: false };
    this.calls = [];
  }
  getItem(key) {
    this.calls.push(['get', key]);
    if (this.fail.get) throw new Error('SecurityError: storage blocked');
    return this.map.has(key) ? this.map.get(key) : null;
  }
  setItem(key, value) {
    this.calls.push(['set', key, String(value)]);
    if (this.fail.set) {
      const err = new Error('QuotaExceededError: quota');
      err.name = 'QuotaExceededError';
      throw err;
    }
    this.map.set(key, String(value));
  }
  removeItem(key) {
    this.calls.push(['remove', key]);
    if (this.fail.remove) throw new Error('SecurityError: storage blocked');
    this.map.delete(key);
  }
  clear() {
    this.calls.push(['clear']);
    if (this.fail.clear) throw new Error('SecurityError: storage blocked');
    this.map.clear();
  }
}

afterEach(() => {
  port.memoryStore.clear();
  port.appStorage.isFallback = true;
  delete globalThis.window;
  delete globalThis.localStorage;
  delete globalThis.stats;
  delete globalThis.progress;
  vi.useRealTimers();
});

describe('storage port: basic API', () => {
  it('round-trips, returns null for missing keys and coerces values with String()', () => {
    const backend = new FakeBackend();
    const p = port.createStoragePort({ backend });
    expect(p.isFallback).toBe(false);
    expect(p.get('missing')).toBeNull();

    p.set('a', 'text');
    p.set('n', 42);
    p.set('zero', 0);
    p.set('empty', '');
    p.set('bool', false);
    p.set('obj', { x: 1 });

    expect(p.get('a')).toBe('text');
    expect(p.get('n')).toBe('42');
    expect(p.get('zero')).toBe('0');
    expect(p.get('empty')).toBe('');
    expect(p.get('bool')).toBe('false');
    expect(p.get('obj')).toBe('[object Object]');
    expect(backend.map.get('n')).toBe('42');
  });

  it('removes one key and clears everything', () => {
    const backend = new FakeBackend({ a: '1', b: '2' });
    const p = port.createStoragePort({ backend });
    p.remove('a');
    expect(p.get('a')).toBeNull();
    expect(p.get('b')).toBe('2');
    p.clear();
    expect(p.get('b')).toBeNull();
    expect(backend.map.size).toBe(0);
  });

  it('starts in fallback when there is no backend', () => {
    const p = port.createStoragePort({ backend: null });
    expect(p.isFallback).toBe(true);
    p.set('a', '1');
    expect(p.get('a')).toBe('1');
    p.remove('a');
    expect(p.get('a')).toBeNull();
  });
});

describe('storage port: unified failure semantics', () => {
  it('a throwing get flips to memory and never throws', () => {
    const backend = new FakeBackend({ a: 'disk' });
    const onFallback = vi.fn();
    const p = port.createStoragePort({ backend, hooks: { onFallback } });
    backend.fail.get = true;
    expect(() => p.get('a')).not.toThrow();
    // The failing read returns memory (empty) and flips the port.
    expect(p.get('a')).toBeNull();
    expect(p.isFallback).toBe(true);
    expect(onFallback).not.toHaveBeenCalled();
    // Once the backend recovers, read-through finds the persisted value again.
    backend.fail.get = false;
    expect(p.get('a')).toBe('disk');
  });

  it('a blocked write flips to memory, calls onFallback once and later reads use memory', () => {
    const backend = new FakeBackend({ a: 'disk' });
    const onFallback = vi.fn();
    const p = port.createStoragePort({ backend, hooks: { onFallback } });
    backend.fail.set = true;
    p.set('a', 'memory');
    expect(p.isFallback).toBe(true);
    expect(onFallback).toHaveBeenCalledTimes(1);
    expect(p.get('a')).toBe('memory');
    p.set('b', 'two');
    expect(p.get('b')).toBe('two');
    expect(onFallback).toHaveBeenCalledTimes(1);
    // Backend was never updated after the first failure.
    expect(backend.map.has('b')).toBe(false);
  });

  it('treats a quota-style failure as a normal fallback', () => {
    const backend = new FakeBackend();
    backend.fail.set = true;
    const p = port.createStoragePort({ backend, hooks: { onFallback: () => {} } });
    p.set('deutsch_daily_goal_v1', '35');
    expect(p.isFallback).toBe(true);
    expect(p.get('deutsch_daily_goal_v1')).toBe('35');
  });

  it('keeps a coherent mixed state after a mid-session failure', () => {
    const backend = new FakeBackend();
    const p = port.createStoragePort({ backend });
    p.set('before', 'disk');
    backend.fail.get = true;
    expect(p.get('before')).toBeNull(); // the failing read itself cannot read disk
    expect(p.isFallback).toBe(true);
    backend.fail.get = false;
    p.set('after', 'memory');
    expect(p.get('after')).toBe('memory');
    expect(p.get('before')).toBe('disk'); // read-through for untouched keys
  });

  it('a throwing remove also flips to memory consistently', () => {
    const backend = new FakeBackend({ a: '1' });
    const p = port.createStoragePort({ backend });
    backend.fail.remove = true;
    expect(() => p.remove('a')).not.toThrow();
    expect(p.isFallback).toBe(true);
    expect(p.get('a')).toBeNull();
  });

  it('a throwing clear also flips to memory consistently', () => {
    const backend = new FakeBackend({ a: '1' });
    const p = port.createStoragePort({ backend });
    backend.fail.clear = true;
    expect(() => p.clear()).not.toThrow();
    expect(p.isFallback).toBe(true);
  });
});

describe('storage port: read-through fallback (post-flip)', () => {
  it('a quota error on one write keeps previously persisted keys readable', () => {
    const backend = new FakeBackend({
      'kanz_ui_onboarded': '1',
      'deutsch_daily_goal_v1': '30',
      'deutsch_starred_v1': JSON.stringify(['obst.apfel']),
      'deutsch_srs_v1': JSON.stringify({ 'obst.apfel': { box: 2, lastDate: '2026-01-10', nextDate: '2026-01-13' } })
    });
    const p = port.createStoragePort({ backend, hooks: { onFallback: () => {} } });
    backend.fail.set = true;
    p.set('german-arabic-progress-v1', JSON.stringify({ obst: { mcq: { unlocked: 3 } } }));

    expect(p.isFallback).toBe(true);
    expect(p.get('kanz_ui_onboarded')).toBe('1');
    expect(p.get('deutsch_daily_goal_v1')).toBe('30');
    expect(JSON.parse(p.get('deutsch_starred_v1'))).toEqual(['obst.apfel']);
    expect(JSON.parse(p.get('deutsch_srs_v1'))['obst.apfel'].box).toBe(2);
    // The failed write itself is kept in memory.
    expect(JSON.parse(p.get('german-arabic-progress-v1')).obst.mcq.unlocked).toBe(3);
  });

  it('keys written after the flip read back from memory', () => {
    const backend = new FakeBackend();
    const p = port.createStoragePort({ backend, hooks: { onFallback: () => {} } });
    backend.fail.set = true;
    p.set('flip', '1');
    expect(p.isFallback).toBe(true);
    p.set('later', 'memory-value');
    expect(p.get('later')).toBe('memory-value');
    expect(backend.map.has('later')).toBe(false);
  });

  it('removed keys stay null even when the backend removal fails', () => {
    const backend = new FakeBackend({ a: 'disk' });
    const p = port.createStoragePort({ backend, hooks: { onFallback: () => {} } });
    backend.fail.set = true;
    p.set('flip', '1');
    expect(p.isFallback).toBe(true);

    backend.fail.remove = true;
    p.remove('a');
    expect(p.get('a')).toBeNull(); // tombstoned, not resurrected from disk
    expect(backend.map.get('a')).toBe('disk');
  });

  it('clear() in fallback hides backend values and then reads memory only', () => {
    const backend = new FakeBackend({ a: 'disk' });
    const p = port.createStoragePort({ backend, hooks: { onFallback: () => {} } });
    backend.fail.set = true;
    p.set('flip', '1');
    expect(p.isFallback).toBe(true);

    backend.fail.clear = true;
    p.clear();
    expect(p.get('a')).toBeNull(); // cleared-all: disk still holds it but is ignored
    p.set('b', 'memory');
    expect(p.get('b')).toBe('memory');
    expect(p.get('a')).toBeNull();
  });

  it('a port blocked from the start is pure memory (no backend reads)', () => {
    const p = port.createStoragePort({ backend: null });
    expect(p.isFallback).toBe(true);
    expect(p.get('missing')).toBeNull();
    p.set('a', '1');
    expect(p.get('a')).toBe('1');
    p.remove('a');
    expect(p.get('a')).toBeNull();
  });
});

describe('storage port: probe backend', () => {
  it('writes and immediately removes the probe key on a healthy backend', () => {
    const calls = [];
    globalThis.window = {
      localStorage: {
        setItem: (k, v) => calls.push(['set', k, v]),
        removeItem: (k) => calls.push(['remove', k])
      }
    };
    const backend = port.getStorageBackend();
    expect(backend).toBe(globalThis.window.localStorage);
    expect(calls).toEqual([['set', '__test_storage__', '1'], ['remove', '__test_storage__']]);
  });

  it('returns null when the probe throws', () => {
    globalThis.window = {
      localStorage: {
        setItem: () => { throw new Error('blocked'); },
        removeItem: () => {}
      }
    };
    expect(port.getStorageBackend()).toBeNull();
  });
});

describe('storage port: UI hooks', () => {
  it('fires onFallback at DOMContentLoaded + 1500 ms when the initial probe failed', async () => {
    vi.useFakeTimers();
    vi.resetModules();
    let domReady = null;
    globalThis.window = {
      addEventListener: (event, cb) => { if (event === 'DOMContentLoaded') domReady = cb; },
      localStorage: { setItem: () => { throw new Error('blocked'); }, removeItem: () => {} }
    };
    const mod = await import('../src/data/storage-port.js');
    expect(mod.appStorage.isFallback).toBe(true);
    const onFallback = vi.fn();
    mod.appStorage.setHooks({ onFallback });
    expect(onFallback).not.toHaveBeenCalled();
    domReady();
    vi.advanceTimersByTime(1499);
    expect(onFallback).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onFallback).toHaveBeenCalledTimes(1);
  });

  it('fires onPersistRequest exactly once when there is activity', async () => {
    vi.resetModules();
    const mod = await import('../src/data/storage-port.js');
    const calls = [];
    mod.appStorage.setHooks({ onPersistRequest: () => calls.push('persist') });
    globalThis.stats = { totalAnswered: 1 };
    mod.requestPersistentStorageOnce();
    mod.requestPersistentStorageOnce();
    expect(calls).toEqual(['persist']);
  });

  it('does not request persistence before the first activity', async () => {
    vi.resetModules();
    const mod = await import('../src/data/storage-port.js');
    const calls = [];
    mod.appStorage.setHooks({ onPersistRequest: () => calls.push('persist') });
    globalThis.stats = { totalAnswered: 0 };
    globalThis.progress = {};
    mod.requestPersistentStorageOnce();
    expect(calls).toEqual([]);
  });
});

describe('storage port: moved backup helpers', () => {
  it('getLastBackupDate reads through appStorage', () => {
    port.memoryStore.clear();
    port.appStorage.isFallback = true;
    port.memoryStore.set('deutsch_last_backup_v1', '2026-01-01T00:00:00.000Z');
    const spy = vi.spyOn(port.appStorage, 'get');
    expect(port.getLastBackupDate()).toBe('2026-01-01T00:00:00.000Z');
    expect(spy).toHaveBeenCalledWith('deutsch_last_backup_v1');
    spy.mockRestore();
  });

  it('getLastBackupDate tolerates a throwing port read', () => {
    const original = port.appStorage.get;
    port.appStorage.get = () => { throw new Error('blocked'); };
    try {
      expect(port.getLastBackupDate()).toBeNull();
    } finally {
      port.appStorage.get = original;
    }
  });

  it('shouldShowBackupReminder follows the dismissed / 14-day rules via appStorage', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-15T10:00:00.000Z'));
    globalThis.stats = { totalAnswered: 1 };
    port.memoryStore.clear();
    port.appStorage.isFallback = true;

    expect(port.shouldShowBackupReminder()).toBe(true); // never exported

    port.memoryStore.set('deutsch_last_backup_v1', '2026-01-14T10:00:00.000Z');
    expect(port.shouldShowBackupReminder()).toBe(false); // 1 day ago

    port.memoryStore.set('deutsch_last_backup_v1', '2025-12-31T10:00:00.000Z');
    expect(port.shouldShowBackupReminder()).toBe(true); // 15 days ago

    port.memoryStore.set('deutsch_last_backup_v1', 'not-a-date');
    expect(port.shouldShowBackupReminder()).toBe(true);

    port.memoryStore.set('deutsch_last_backup_v1', '2025-12-31T10:00:00.000Z');
    port.memoryStore.set('deutsch_backup_reminder_dismissed_v1', String(Date.now() - 1000));
    expect(port.shouldShowBackupReminder()).toBe(false); // dismissed recently
  });

  it('never reminds when the learner has no activity', () => {
    globalThis.stats = { totalAnswered: 0 };
    expect(port.shouldShowBackupReminder()).toBe(false);
  });
});
