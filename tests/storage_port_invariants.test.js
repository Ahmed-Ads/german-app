// @ts-check
/**
 * tests/storage_port_invariants.test.js
 *
 * Implementation-independent safety invariants of the storage port. Unlike the
 * model-based differential test, nothing here re-implements the port: each
 * property is stated from the learner's point of view and checked over
 * thousands of random operation sequences with random backend failures.
 *
 *  P1  Read-your-writes: after set(k, v) the next read of k returns String(v).
 *  P2  Removal sticks: after remove(k) the next read of k is null.
 *  P3  Clear sticks: after clear(), keys not set since are null.
 *  P4  The port never throws, whatever the backend does.
 *  P5  Data safety: once the port has flipped to fallback it never attempts
 *      another backend write (setItem), so a half-broken disk is never
 *      overwritten with partial state.
 *  P6  Healthy mode is transparent: the backend holds exactly what was set.
 *
 * Reads are checked with the backend's read path healthy: a read that itself
 * hits a failing backend cannot be expected to return disk content.
 */
import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const port = require('../src/data/storage-port.js');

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

class FlakyBackend {
  constructor(initial) {
    this.map = new Map(Object.entries(initial || {}));
    this.fail = { get: false, set: false, remove: false, clear: false };
    this.flipped = false;
    this.writesAfterFlip = 0;
  }
  getItem(key) {
    if (this.fail.get) throw new Error('read blocked');
    return this.map.has(key) ? this.map.get(key) : null;
  }
  setItem(key, value) {
    if (this.flipped) this.writesAfterFlip++;
    if (this.fail.set) throw new Error('QuotaExceededError');
    this.map.set(key, String(value));
  }
  removeItem(key) {
    if (this.fail.remove) throw new Error('remove blocked');
    this.map.delete(key);
  }
  clear() {
    if (this.fail.clear) throw new Error('clear blocked');
    this.map.clear();
  }
}

const KEYS = ['a', 'b', 'c', 'd', 'kanz_ui_onboarded', 'deutsch_daily_goal_v1'];
const VALUES = ['0', '1', '', 'x', '{"a":1}', 'مرحبا', 'A'.repeat(64)];

describe('storage port invariants (random sequences, random backend failures)', () => {
  it('holds P1-P5 over 3,000 sequences with failures', () => {
    const rand = mulberry32(0x5afe0001);
    const violations = [];

    for (let seq = 0; seq < 3000 && violations.length === 0; seq++) {
      const initial = {};
      for (const key of KEYS) if (rand() < 0.4) initial[key] = 'disk-' + key;
      const backend = new FlakyBackend(initial);
      const port1 = port.createStoragePort({ backend, memoryStore: new Map(), hooks: { onFallback: () => {} } });
      const expected = new Map(); // key -> string | null, from our own operations only
      let cleared = false;

      const steps = 5 + Math.floor(rand() * 10);
      for (let i = 0; i < steps && violations.length === 0; i++) {
        backend.fail.get = rand() < 0.1;
        backend.fail.set = rand() < 0.1;
        backend.fail.remove = rand() < 0.1;
        backend.fail.clear = rand() < 0.06;
        if (port1.isFallback) backend.flipped = true;

        const key = KEYS[Math.floor(rand() * KEYS.length)];
        const roll = rand();
        try {
          if (roll < 0.3) {
            port1.get(key);
          } else if (roll < 0.65) {
            const value = VALUES[Math.floor(rand() * VALUES.length)];
            port1.set(key, value);
            expected.set(key, String(value));
          } else if (roll < 0.88) {
            port1.remove(key);
            expected.set(key, null);
          } else {
            port1.clear();
            expected.clear();
            cleared = true;
          }
        } catch (error) {
          violations.push({ seq, i, property: 'P4 threw', error: String(error) });
          break;
        }

        backend.fail.get = false;
        for (const [k, v] of expected) {
          const got = port1.get(k);
          if (got !== v) violations.push({ seq, i, property: v === null ? 'P2/P3 removal' : 'P1 read-your-writes', key: k, expected: v, got });
        }
        if (cleared) {
          for (const k of KEYS) {
            if (!expected.has(k) && port1.get(k) !== null) {
              violations.push({ seq, i, property: 'P3 clear', key: k });
            }
          }
        }
      }
      if (backend.writesAfterFlip > 0) {
        violations.push({ seq, property: 'P5 wrote to the backend after the flip', count: backend.writesAfterFlip });
      }
    }

    expect(violations, JSON.stringify(violations.slice(0, 3))).toEqual([]);
  });

  it('P6: in healthy mode the backend holds exactly what was set', () => {
    const rand = mulberry32(0x5afe0002);
    for (let seq = 0; seq < 500; seq++) {
      const backend = new FlakyBackend({});
      const p = port.createStoragePort({ backend, memoryStore: new Map(), hooks: { onFallback: () => {} } });
      const model = new Map();
      for (let i = 0; i < 12; i++) {
        const key = KEYS[Math.floor(rand() * KEYS.length)];
        const roll = rand();
        if (roll < 0.6) {
          const value = VALUES[Math.floor(rand() * VALUES.length)];
          p.set(key, value);
          model.set(key, value);
        } else if (roll < 0.9) {
          p.remove(key);
          model.delete(key);
        } else {
          p.clear();
          model.clear();
        }
      }
      expect(p.isFallback).toBe(false);
      expect([...backend.map.entries()].sort()).toEqual([...model.entries()].sort());
    }
  });
});
