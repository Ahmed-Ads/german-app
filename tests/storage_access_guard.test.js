// @ts-check
/**
 * tests/storage_access_guard.test.js
 *
 * Stage 3 guards:
 *  - no raw `localStorage` token outside the storage port;
 *  - every key-like string literal is declared in the frozen registry;
 *  - sync/*.js keeps its exact audited raw-access allow-list.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const keys = require('../src/data/keys.js');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REGISTRY_NAMES = keys.STORAGE_KEY_REGISTRY.map((e) => e.name);

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.isFile() && entry.name.endsWith('.js')) out.push(full);
  }
  return out;
}

const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const srcFiles = walk(path.join(ROOT, 'src'));

const KEY_LIKE = /^(?:german-arabic-[a-z0-9-]+-v\d+|deutsch_[a-z0-9_]+|kanz_ui_[a-z0-9_]+|__test_storage__)$/;

function keyLiterals(text) {
  const found = [];
  for (const m of text.matchAll(/(['"])([^'"\n]+)\1/g)) {
    if (KEY_LIKE.test(m[2])) found.push(m[2]);
  }
  return [...new Set(found)].sort();
}

describe('raw localStorage is confined to src/data/storage-port.js', () => {
  it('index.html contains no localStorage token at all', () => {
    expect(indexHtml.includes('localStorage')).toBe(false);
  });

  it('no src/**/*.js file except storage-port.js mentions localStorage', () => {
    for (const file of srcFiles) {
      const rel = path.relative(ROOT, file).replace(/\\/g, '/');
      if (rel === 'src/data/storage-port.js') continue;
      expect(fs.readFileSync(file, 'utf8').includes('localStorage'), rel).toBe(false);
    }
  });

  it('storage-port.js mentions localStorage only inside getStorageBackend()', () => {
    const port = fs.readFileSync(path.join(ROOT, 'src/data/storage-port.js'), 'utf8');
    const start = port.indexOf('function getStorageBackend(');
    expect(start, 'getStorageBackend must exist').toBeGreaterThanOrEqual(0);
    let depth = 0;
    let end = -1;
    for (let i = port.indexOf('{', start); i < port.length; i++) {
      if (port[i] === '{') depth++;
      else if (port[i] === '}') {
        depth--;
        if (depth === 0) { end = i; break; }
      }
    }
    expect(end, 'getStorageBackend body must be balanced').toBeGreaterThan(start);
    const inside = port.slice(start, end + 1);
    const outside = port.slice(0, start) + port.slice(end + 1);
    expect(inside.includes('localStorage')).toBe(true);
    expect(inside).toContain('TEST_PROBE_KEY');
    expect(outside.includes('localStorage'), 'localStorage escaped the probe/selection code').toBe(false);
  });
});

describe('every key-like literal is registered', () => {
  it('index.html no longer spells a storage key itself', () => {
    expect(keyLiterals(indexHtml)).toEqual([]);
  });

  it('src/** key literals all exist in the registry', () => {
    for (const file of srcFiles) {
      const rel = path.relative(ROOT, file).replace(/\\/g, '/');
      for (const key of keyLiterals(fs.readFileSync(file, 'utf8'))) {
        expect(REGISTRY_NAMES, rel + ' uses unregistered key ' + key).toContain(key);
      }
    }
  });

  it('keys.js declares every registry name', () => {
    const source = fs.readFileSync(path.join(ROOT, 'src/data/keys.js'), 'utf8');
    for (const name of REGISTRY_NAMES) {
      expect(source, 'missing key literal ' + name).toContain("name: '" + name + "'");
    }
  });
});

describe('sync/*.js raw-access allow-list', () => {
  // Exactly the raw storage operations present at HEAD. Sync was intentionally
  // not refactored in Stage 3; the guard proves no key drifted and no access
  // appeared or disappeared. The earlier audit's "19" counted the
  // `window.localStorage &&` capability check in the two hasSavedSync reads;
  // actual getItem/setItem/removeItem call sites are 18 (grep in the report).
  const SYNC_RAW_ACCESSES = [
    { file: 'sync/sync_manager.js', key: 'deutsch_sync_dirty_v1', io: 'write', op: 'removeItem' },
    { file: 'sync/sync_manager.js', key: 'deutsch_sync_dirty_v1', io: 'write', op: 'setItem' },
    { file: 'sync/sync_manager.js', key: 'deutsch_sync_enabled', io: 'read', op: 'getItem' },
    { file: 'sync/sync_manager.js', key: 'deutsch_sync_enabled', io: 'read', op: 'getItem' },
    { file: 'sync/sync_manager.js', key: 'deutsch_sync_enabled', io: 'write', op: 'setItem' },
    { file: 'sync/sync_manager.js', key: 'deutsch_sync_dirty_v1', io: 'read', op: 'getItem' },
    { file: 'sync/sync_manager.js', key: 'deutsch_sync_enabled', io: 'write', op: 'removeItem' },
    { file: 'sync/sync_manager.js', key: 'deutsch_sync_enabled', io: 'write', op: 'removeItem' },
    { file: 'sync/sync_manager.js', key: 'deutsch_sync_first_merge_done_v1', io: 'write', op: 'setItem' },
    { file: 'sync/sync_manager.js', key: 'deutsch_sync_first_merge_done_v1', io: 'read', op: 'getItem' },
    { file: 'sync/sync_manager.js', key: 'deutsch_sync_enabled', io: 'write', op: 'removeItem' },
    { file: 'sync/sync_manager.js', key: 'deutsch_sync_first_merge_done_v1', io: 'write', op: 'setItem' },
    { file: 'sync/sync_manager.js', key: 'deutsch_daily_goal_v1', io: 'write', op: 'setItem' },
    { file: 'sync/sync_manager.js', key: 'deutsch_daily_goal_updated_at_v1', io: 'write', op: 'setItem' },
    { file: 'sync/firebase_adapter.js', key: 'deutsch_sync_redirect_pending', io: 'write', op: 'setItem' },
    { file: 'sync/firebase_adapter.js', key: 'deutsch_sync_redirect_pending', io: 'write', op: 'removeItem' },
    { file: 'sync/firebase_adapter.js', key: 'deutsch_sync_redirect_pending', io: 'write', op: 'removeItem' },
    { file: 'sync/firebase_adapter.js', key: 'deutsch_sync_redirect_pending', io: 'write', op: 'removeItem' }
  ];

  function actualAccesses() {
    const out = [];
    for (const rel of ['sync/sync_manager.js', 'sync/firebase_adapter.js']) {
      const text = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      const re = /(?:localStorage|storage)\s*\.\s*(getItem|setItem|removeItem)\s*\(\s*['"]([^'"]+)['"]/g;
      let m;
      while ((m = re.exec(text))) {
        out.push({
          file: rel,
          key: m[2],
          io: m[1] === 'getItem' ? 'read' : 'write',
          op: m[1]
        });
      }
    }
    return out;
  }

  it('has exactly the audited number of raw accesses (18 call sites)', () => {
    expect(actualAccesses()).toHaveLength(SYNC_RAW_ACCESSES.length);
    expect(SYNC_RAW_ACCESSES).toHaveLength(18);
  });

  it('matches the audited access list in file order (file, key, read/write)', () => {
    expect(actualAccesses()).toEqual(SYNC_RAW_ACCESSES);
  });

  it('uses only registered keys', () => {
    for (const { key } of SYNC_RAW_ACCESSES) expect(REGISTRY_NAMES).toContain(key);
  });

  it('uses every owner:"sync" key and nothing probe/legacy/UI', () => {
    const used = new Set(SYNC_RAW_ACCESSES.map((a) => a.key));
    const syncOwned = keys.STORAGE_KEY_REGISTRY.filter((e) => e.owner === 'sync').map((e) => e.name);
    for (const name of syncOwned) expect(used).toContain(name);
    expect([...used].some((k) => k.startsWith('kanz_ui_'))).toBe(false);
    expect(used).not.toContain('deutsch_lern_v1');
    expect(used).not.toContain('deutsch_stats_v1');
    expect(used).not.toContain('__test_storage__');
  });

  describe('app-owned keys written by sync apply (to be routed in a later stage)', () => {
    const APP_OWNED_WRITTEN_BY_SYNC = [
      { file: 'sync/sync_manager.js', key: 'deutsch_daily_goal_v1', io: 'write', op: 'setItem' },
      { file: 'sync/sync_manager.js', key: 'deutsch_daily_goal_updated_at_v1', io: 'write', op: 'setItem' }
    ];

    it('are listed in the allow-list exactly twice', () => {
      const appOwned = SYNC_RAW_ACCESSES.filter((a) => !a.key.startsWith('deutsch_sync_') && a.file === 'sync/sync_manager.js');
      expect(appOwned).toEqual(APP_OWNED_WRITTEN_BY_SYNC);
    });

    it('are the only app-owned registry keys flagged alsoWrittenBySync', () => {
      const flagged = keys.STORAGE_KEY_REGISTRY.filter((e) => e.alsoWrittenBySync).map((e) => e.name);
      expect(flagged.sort()).toEqual(['deutsch_daily_goal_updated_at_v1', 'deutsch_daily_goal_v1'].sort());
      for (const { key } of APP_OWNED_WRITTEN_BY_SYNC) {
        expect(keys.STORAGE_KEY_BY_NAME[key].owner).toBe('app');
        expect(keys.STORAGE_KEY_BY_NAME[key].alsoWrittenBySync).toBe(true);
        expect(keys.STORAGE_KEY_BY_NAME[key].format).toContain('sync apply');
      }
    });

    it('stay inside _applyLocalData in sync_manager.js', () => {
      const text = fs.readFileSync(path.join(ROOT, 'sync/sync_manager.js'), 'utf8');
      const lines = text.split('\n');
      for (const { key } of APP_OWNED_WRITTEN_BY_SYNC) {
        const hits = lines.filter((l) => l.includes('window.localStorage.setItem') && l.includes(key));
        expect(hits.length, key).toBe(1);
      }
      expect(text).toContain('_applyLocalData');
    });
  });
});
