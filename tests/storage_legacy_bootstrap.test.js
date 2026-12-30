// @ts-check
/**
 * Stage 4c-1 characterization tests for the automatic legacy-key copy that runs
 * when src/data/storage-port.js is evaluated.
 *
 * These tests execute the real keys.js + storage-port.js sources in a vm with a
 * fake window.localStorage, so they pin the bootstrap copy order and the fact
 * that no migration marker or legacy-key removal happens there.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const keysSource = fs.readFileSync(path.join(rootDir, 'src', 'data', 'keys.js'), 'utf8');
const portSource = fs.readFileSync(path.join(rootDir, 'src', 'data', 'storage-port.js'), 'utf8');

function runBootstrap(initial) {
  const store = new Map(Object.entries(initial));
  const ops = [];
  const localStorage = {
    getItem(key) {
      ops.push(['getItem', key]);
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      ops.push(['setItem', key, String(value)]);
      store.set(key, String(value));
    },
    removeItem(key) {
      ops.push(['removeItem', key]);
      store.delete(key);
    }
  };
  const window = {
    localStorage,
    addEventListener() {}
  };
  window.window = window;
  const ctx = {
    window,
    console,
    Map,
    Set,
    Object,
    Array,
    JSON,
    String,
    Number,
    Boolean,
    Math,
    Date,
    RegExp
  };
  vm.createContext(ctx);
  vm.runInContext(keysSource + '\n' + portSource, ctx, {
    filename: 'storage-legacy-bootstrap.js'
  });
  const writes = ops.filter(([op]) =>
    op === 'setItem' || op === 'removeItem' || op === 'clear'
  );
  return { store, ops, writes, window };
}

describe('storage-port bootstrap legacy-key copy', () => {
  const progressJson = JSON.stringify({
    obst: { mcq: { unlocked: 1, counts: { 'obst.apfel': 2 } } }
  });
  const statsJson = JSON.stringify({
    lastDate: '2026-01-01',
    current: 2,
    longest: 3,
    totalAnswered: 5,
    totalCorrect: 4,
    todayCount: 1
  });

  it('copies legacy progress and stats into the new keys in order when the new keys are absent', async () => {
    const r = runBootstrap({
      deutsch_lern_v1: progressJson,
      deutsch_stats_v1: statsJson
    });

    expect(r.writes).toEqual([
      ['setItem', '__test_storage__', '1'],
      ['removeItem', '__test_storage__'],
      ['setItem', 'german-arabic-progress-v1', progressJson],
      ['setItem', 'german-arabic-stats-v1', statsJson]
    ]);
    expect(Array.from(r.store.entries())).toEqual([
      ['deutsch_lern_v1', progressJson],
      ['deutsch_stats_v1', statsJson],
      ['german-arabic-progress-v1', progressJson],
      ['german-arabic-stats-v1', statsJson]
    ]);
    expect(r.store.has('deutsch_data_format_v1')).toBe(false);
    await expect(r.window.storage.get('german-arabic-progress-v1')).resolves.toEqual({
      value: progressJson
    });
    await expect(r.window.storage.get('german-arabic-stats-v1')).resolves.toEqual({
      value: statsJson
    });
  });

  it('does not overwrite existing new keys and leaves legacy keys untouched', () => {
    const newProgress = '{"new":1}';
    const newStats = '{"new":2}';
    const oldProgress = '{"old":1}';
    const oldStats = '{"old":2}';
    const r = runBootstrap({
      'german-arabic-progress-v1': newProgress,
      'german-arabic-stats-v1': newStats,
      deutsch_lern_v1: oldProgress,
      deutsch_stats_v1: oldStats
    });

    expect(r.writes).toEqual([
      ['setItem', '__test_storage__', '1'],
      ['removeItem', '__test_storage__']
    ]);
    expect(Array.from(r.store.entries())).toEqual([
      ['german-arabic-progress-v1', newProgress],
      ['german-arabic-stats-v1', newStats],
      ['deutsch_lern_v1', oldProgress],
      ['deutsch_stats_v1', oldStats]
    ]);
  });

  it('copies only the legacy key that is present', () => {
    const r = runBootstrap({ deutsch_lern_v1: progressJson });

    expect(r.writes).toEqual([
      ['setItem', '__test_storage__', '1'],
      ['removeItem', '__test_storage__'],
      ['setItem', 'german-arabic-progress-v1', progressJson]
    ]);
    expect(Array.from(r.store.entries())).toEqual([
      ['deutsch_lern_v1', progressJson],
      ['german-arabic-progress-v1', progressJson]
    ]);
    expect(r.store.has('german-arabic-stats-v1')).toBe(false);
  });

  it('does not copy empty-string legacy values', () => {
    const r = runBootstrap({
      deutsch_lern_v1: '',
      deutsch_stats_v1: ''
    });

    expect(r.writes).toEqual([
      ['setItem', '__test_storage__', '1'],
      ['removeItem', '__test_storage__']
    ]);
    expect(Array.from(r.store.entries())).toEqual([
      ['deutsch_lern_v1', ''],
      ['deutsch_stats_v1', '']
    ]);
    expect(r.store.has('german-arabic-progress-v1')).toBe(false);
    expect(r.store.has('german-arabic-stats-v1')).toBe(false);
  });

  it('treats an empty-string new key as absent and copies the legacy value over it', () => {
    const r = runBootstrap({
      'german-arabic-progress-v1': '',
      deutsch_lern_v1: progressJson
    });

    expect(r.writes).toEqual([
      ['setItem', '__test_storage__', '1'],
      ['removeItem', '__test_storage__'],
      ['setItem', 'german-arabic-progress-v1', progressJson]
    ]);
    expect(Array.from(r.store.entries())).toEqual([
      ['german-arabic-progress-v1', progressJson],
      ['deutsch_lern_v1', progressJson]
    ]);
  });
});
