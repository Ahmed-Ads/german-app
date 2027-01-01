/**
 * tests/engine_progress_unlocks_characterization.test.js
 *
 * Stage 4e-1 characterization net for the progress and unlock helpers:
 *   ensureProgress, getWordCount, setWordCount, reinforceWord, reinforcePlural,
 *   unlockedIndices, activeIndices, masteredUnlockedIndices, maybeUnlockMore,
 *   categoryProgressPct, computeMasteredCount, coreDone, wordIsMastered,
 *   computeArticleMastery.
 *
 * Runs the real production functions through createEngineSandbox (app-source
 * resolves src/** before index.html, so the same tests execute the legacy
 * wrappers after Stage 4e-1 moves the logic into src/engine/progress.js and
 * src/engine/unlocks.js).
 */
import { describe, it, expect } from 'vitest';
import { createEngineSandbox } from './helpers/load-save-sandbox.js';

const PROG_CATEGORIES = [
  {
    id: 'obst',
    hasArticles: true,
    words: [
      { id: 'obst.apfel', a: 'der', n: 'Apfel', pl: 'Apfel' },
      { id: 'obst.banane', a: 'die', n: 'Banane', pl: 'Bananen' },
      { id: 'obst.kiwi', a: 'das', n: 'Kiwi', pl: null },
      { id: 'obst.brot', a: 'das', n: 'Brot', pl: 'Brote' },
      { id: 'obst.wasser', a: 'das', n: 'Wasser', pl: null },
      { id: 'obst.kaese', a: 'der', n: 'Kaese', pl: 'Kaese' },
      { id: 'obst.milch', a: 'die', n: 'Milch', pl: null },
      { id: 'obst.ei', a: 'das', n: 'Ei', pl: 'Eier' }
    ]
  },
  {
    id: 'zahlen',
    hasArticles: false,
    words: [
      { id: 'zahlen.eins', n: 'eins' },
      { id: 'zahlen.zwei', n: 'zwei' },
      { id: 'zahlen.drei', n: 'drei' }
    ]
  },
  {
    id: 'klein',
    hasArticles: true,
    core: 2,
    words: [
      { id: 'klein.eins', a: 'der', n: 'Eins', pl: 'Einsen' },
      { id: 'klein.zwei', a: 'die', n: 'Zwei', pl: 'Zweien' },
      { id: 'klein.drei', a: 'das', n: 'Drei', pl: 'Dreien' }
    ]
  }
];

const PROGRESS_KEY = 'german-arabic-progress-v1';

function make(overrides = {}) {
  return createEngineSandbox({ categories: PROG_CATEGORIES, ...overrides });
}

function persistedEvents(sb) {
  return sb.events.filter((e) =>
    e.target === 'persist' || e.target === 'timer' || e.target === 'syncManager' ||
    e.target === 'window.storage' || e.target === 'appStorage' || e.target === 'ui'
  );
}

function writeEvents(sb) {
  return sb.events.filter((e) =>
    (e.target === 'window.storage' || e.target === 'appStorage') &&
    (e.op === 'set' || e.op === 'remove' || e.op === 'clear')
  );
}

describe('ensureProgress characterization', () => {
  it('seeds a missing mode with unlocked=min(UNLOCK_STEP, words), empty counts and coreAcked=false', () => {
    const sb = make();
    const p = sb.ensureProgress('obst', 'mcq');
    expect(p).toEqual({ unlocked: 5, counts: {}, coreAcked: false });
    expect(sb.getProgress()).toEqual({
      obst: { mcq: { unlocked: 5, counts: {}, coreAcked: false } }
    });
    expect(persistedEvents(sb)).toEqual([]);
  });

  it('caps the initial unlock window at the category word count', () => {
    const sb = make();
    expect(sb.ensureProgress('zahlen', 'written').unlocked).toBe(3);
    expect(sb.ensureProgress('klein', 'article').unlocked).toBe(3);
  });

  it('uses UNLOCK_STEP (5) when the category does not exist and still creates the progress entry', () => {
    const sb = make();
    const p = sb.ensureProgress('ghost', 'mcq');
    expect(p).toEqual({ unlocked: 5, counts: {}, coreAcked: false });
    expect(sb.getProgress()).toEqual({
      ghost: { mcq: { unlocked: 5, counts: {}, coreAcked: false } }
    });
    expect(persistedEvents(sb)).toEqual([]);
  });

  it('returns the existing entry object untouched instead of resetting custom values', () => {
    const prior = { unlocked: 2, counts: { 'obst.apfel': 4 }, coreAcked: true, extra: 'keep' };
    const sb = make({ progress: { obst: { mcq: { ...prior } } } });
    const p1 = sb.ensureProgress('obst', 'mcq');
    const p2 = sb.ensureProgress('obst', 'mcq');
    expect(p1).toBe(p2);
    expect(p1).toEqual(prior);
    expect(persistedEvents(sb)).toEqual([]);
  });

  it('accepts every progress mode and throws the exact error for unknown modes without touching progress', () => {
    const sb = make();
    for (const mode of ['mcq', 'written', 'article', 'plural', 'listen', 'conj']) {
      expect(sb.ensureProgress('zahlen', mode).unlocked).toBe(3);
    }
    const fresh = make();
    for (const bad of ['bogus', '', null, undefined, 'MCQ']) {
      expect(() => fresh.ensureProgress('obst', bad)).toThrow('Unknown progress mode: ' + bad);
    }
    expect(fresh.getProgress()).toEqual({});
    expect(persistedEvents(fresh)).toEqual([]);
  });
});

describe('getWordCount characterization', () => {
  it('returns 0 and seeds the mode entry on a fresh read (read-with-write), without saving or notifying', () => {
    const sb = make();
    expect(sb.getWordCount('obst', 'mcq', 0)).toBe(0);
    expect(sb.getWordCount('obst', 'mcq', 999)).toBe(0);
    expect(sb.getWordCount('obst', 'mcq', 'obst.apfel')).toBe(0);
    expect(sb.getProgress()).toEqual({
      obst: { mcq: { unlocked: 5, counts: {}, coreAcked: false } }
    });
    expect(persistedEvents(sb)).toEqual([]);
  });

  it('returns stored counts including explicit zero, and resolves index, id, numeric string and object targets', () => {
    const progress = {
      obst: {
        mcq: {
          unlocked: 5,
          counts: { 'obst.apfel': 7, 'obst.banane': 0 }
        }
      }
    };
    const sb = make({ progress });
    expect(sb.getWordCount('obst', 'mcq', 0)).toBe(7);
    expect(sb.getWordCount('obst', 'mcq', 'obst.apfel')).toBe(7);
    expect(sb.getWordCount('obst', 'mcq', '0')).toBe(7);
    expect(sb.getWordCount('obst', 'mcq', { id: 'obst.apfel' })).toBe(7);
    expect(sb.getWordCount('obst', 'mcq', 1)).toBe(0);
    expect(sb.getWordCount('obst', 'mcq', 2)).toBe(0);
    expect(sb.getProgress().obst.mcq.coreAcked).toBeUndefined();
    expect(persistedEvents(sb)).toEqual([]);
  });

  it('does not create count keys for missing words and preserves an existing counts object', () => {
    const counts = { 'obst.apfel': 3 };
    const sb = make({ progress: { obst: { written: { unlocked: 5, counts } } } });
    expect(sb.getWordCount('obst', 'written', 0)).toBe(3);
    expect(sb.getWordCount('obst', 'written', 1)).toBe(0);
    expect(sb.getProgress().obst.written.counts).toEqual({ 'obst.apfel': 3 });
  });

  it('throws for an unknown mode before resolving the word, with no progress change', () => {
    const sb = make();
    expect(() => sb.getWordCount('obst', 'bogus', 0)).toThrow('Unknown progress mode: bogus');
    expect(sb.getProgress()).toEqual({});
    expect(persistedEvents(sb)).toEqual([]);
  });
});

describe('setWordCount characterization', () => {
  it('stores a non-negative count and schedules the debounced progress save, then notifies sync', () => {
    const sb = make();
    const ret = sb.setWordCount('obst', 'mcq', 0, 4);
    expect(ret).toBeUndefined();
    expect(sb.getWordCount('obst', 'mcq', 0)).toBe(4);
    expect(sb.getProgress().obst.mcq).toEqual({
      unlocked: 5,
      counts: { 'obst.apfel': 4 },
      coreAcked: false
    });
    expect(sb.events).toEqual([
      { target: 'persist', op: 'requestPersistentStorageOnce' },
      { target: 'timer', op: 'clearTimeout', id: null },
      { target: 'timer', op: 'setTimeout', id: 1, delay: 250 },
      { target: 'syncManager', op: 'notifyChange' }
    ]);
    expect(writeEvents(sb)).toEqual([]);
    sb.advance(250);
    expect(writeEvents(sb)).toEqual([
      {
        target: 'window.storage',
        op: 'set',
        key: PROGRESS_KEY,
        value: JSON.stringify(sb.getProgress()),
        flag: false
      }
    ]);
    expect(JSON.parse(sb.store.get(PROGRESS_KEY)).obst.mcq.counts['obst.apfel']).toBe(4);
  });

  it('clamps negative and non-positive values to 0', () => {
    const sb = make();
    sb.setWordCount('obst', 'written', 0, -5);
    expect(sb.getWordCount('obst', 'written', 0)).toBe(0);
    sb.setWordCount('obst', 'written', 1, 0);
    expect(sb.getWordCount('obst', 'written', 1)).toBe(0);
    sb.setWordCount('obst', 'written', 2, '7');
    expect(sb.getWordCount('obst', 'written', 2)).toBe(7);
    expect(sb.getProgress().obst.written.counts).toEqual({
      'obst.apfel': 0,
      'obst.banane': 0,
      'obst.kiwi': 7
    });
  });

  it('resolves id, numeric-string and object targets', () => {
    const sb = make();
    sb.setWordCount('obst', 'mcq', 'obst.apfel', 2);
    sb.setWordCount('obst', 'mcq', '1', 3);
    sb.setWordCount('obst', 'mcq', { id: 'obst.kiwi' }, 4);
    expect(sb.getProgress().obst.mcq.counts).toEqual({
      'obst.apfel': 2,
      'obst.banane': 3,
      'obst.kiwi': 4
    });
  });

  it('unknown word is a silent no-op before ensureProgress: no seed, no save, no notify', () => {
    for (const target of [999, -1, 'obst.nope', null, undefined]) {
      const sb = make();
      const ret = sb.setWordCount('obst', 'mcq', target, 5);
      expect(ret).toBeUndefined();
      expect(sb.getProgress()).toEqual({});
      expect(sb.events).toEqual([]);
    }
    const sb = make();
    expect(sb.setWordCount('nope', 0, 5)).toBeUndefined();
    expect(sb.getProgress()).toEqual({});
    expect(sb.events).toEqual([]);
  });

  it('unknown word with unknown mode still no-ops silently (resolve happens before ensureProgress)', () => {
    const sb = make();
    expect(sb.setWordCount('obst', 'bogus', 999, 5)).toBeUndefined();
    expect(sb.getProgress()).toEqual({});
    expect(sb.events).toEqual([]);
  });

  it('unknown mode with a valid word throws before saving or mutating', () => {
    const sb = make();
    expect(() => sb.setWordCount('obst', 'bogus', 0, 5)).toThrow('Unknown progress mode: bogus');
    expect(sb.getProgress()).toEqual({});
    expect(sb.events).toEqual([]);
  });

  it('rapid writes replace the pending debounce timer and flush only the latest progress', () => {
    const sb = make();
    sb.setWordCount('obst', 'mcq', 0, 1);
    sb.setWordCount('obst', 'mcq', 1, 2);
    const notify = sb.events.filter((e) => e.target === 'syncManager');
    expect(notify).toHaveLength(2);
    sb.advance(250);
    const writes = writeEvents(sb);
    expect(writes).toHaveLength(1);
    expect(JSON.parse(writes[0].value)).toEqual({
      obst: { mcq: { unlocked: 5, counts: { 'obst.apfel': 1, 'obst.banane': 2 }, coreAcked: false } }
    });
  });
});

describe('reinforceWord characterization', () => {
  it('updates only the targeted word across mcq/written/article, bumps unlock, and saves without notifying', () => {
    const progress = {
      obst: {
        mcq: { unlocked: 2, counts: { 'obst.apfel': 9, 'obst.brot': 9 } },
        written: { unlocked: 1, counts: { 'obst.kiwi': 10, 'obst.brot': 10 } },
        article: { unlocked: 1, counts: { 'obst.apfel': 8, 'obst.brot': 8 } }
      }
    };
    const sb = make({ progress });
    const ret = sb.reinforceWord('obst', 3);
    expect(ret).toBeUndefined();
    expect(sb.getProgress()).toEqual({
      obst: {
        mcq: {
          unlocked: 4,
          counts: { 'obst.apfel': 9, 'obst.brot': 7 }
        },
        written: {
          unlocked: 4,
          counts: { 'obst.kiwi': 10, 'obst.brot': 7 }
        },
        article: {
          unlocked: 4,
          counts: { 'obst.apfel': 8, 'obst.brot': 5 }
        }
      }
    });
    expect(sb.events).toEqual([
      { target: 'persist', op: 'requestPersistentStorageOnce' },
      { target: 'timer', op: 'clearTimeout', id: null },
      { target: 'timer', op: 'setTimeout', id: 1, delay: 250 }
    ]);
    expect(sb.events.some((e) => e.target === 'syncManager')).toBe(false);
    sb.advance(250);
    expect(JSON.parse(sb.store.get(PROGRESS_KEY))).toEqual(sb.getProgress());
  });

  it('leaves counts below the th-3 floor unchanged and creates only mcq/written for non-article categories', () => {
    const progress = {
      obst: {
        mcq: { unlocked: 5, counts: { 'obst.apfel': 6 } },
        written: { unlocked: 5, counts: { 'obst.apfel': 0 } },
        article: { unlocked: 5, counts: { 'obst.apfel': 4 } }
      }
    };
    const sb = make({ progress });
    sb.reinforceWord('obst', 0);
    expect(sb.getProgress().obst.mcq.counts['obst.apfel']).toBe(6);
    expect(sb.getProgress().obst.written.counts['obst.apfel']).toBe(0);
    expect(sb.getProgress().obst.article.counts['obst.apfel']).toBe(4);

    const z = make();
    z.reinforceWord('zahlen', 2);
    expect(z.getProgress()).toEqual({
      zahlen: {
        mcq: { unlocked: 3, counts: { 'zahlen.drei': 0 }, coreAcked: false },
        written: { unlocked: 3, counts: { 'zahlen.drei': 0 }, coreAcked: false }
      }
    });
    expect(z.getProgress().zahlen.article).toBeUndefined();
  });

  it('sets a missing target count to 0 and supports indexes beyond the default window', () => {
    const z = make();
    z.reinforceWord('zahlen', 2);
    expect(z.getProgress().zahlen.mcq.counts).toEqual({ 'zahlen.drei': 0 });
    expect(z.getProgress().zahlen.written.counts).toEqual({ 'zahlen.drei': 0 });

    const sb = make();
    sb.reinforceWord('obst', 7);
    expect(sb.getProgress().obst.mcq.unlocked).toBe(8);
    expect(sb.getProgress().obst.written.unlocked).toBe(8);
    expect(sb.getProgress().obst.article.unlocked).toBe(8);

    const keep = make({ progress: { zahlen: { mcq: { unlocked: 3, counts: {} }, written: { unlocked: 3, counts: {} } } } });
    keep.reinforceWord('zahlen', 1);
    expect(keep.getProgress().zahlen.mcq.unlocked).toBe(3);
    expect(keep.getProgress().zahlen.written.unlocked).toBe(3);
  });

  it('unknown category, category without words or unknown word are silent no-ops with no save', () => {
    const categories = [...PROG_CATEGORIES, { id: 'nowords', hasArticles: true }];
    for (const [catId, idx] of [['nope', 0], ['nowords', 0], ['obst', 999], ['obst', -1], ['obst', null]]) {
      const sb = createEngineSandbox({ categories });
      expect(sb.reinforceWord(catId, idx)).toBeUndefined();
      expect(sb.getProgress()).toEqual({});
      expect(sb.events).toEqual([]);
    }
  });
});

describe('reinforcePlural characterization', () => {
  it('updates only the targeted word in plural mode to max(0, min(cur, 5)), bumps unlock, and saves without notifying', () => {
    const progress = {
      obst: {
        mcq: { unlocked: 2, counts: { 'obst.apfel': 9 } },
        plural: { unlocked: 2, counts: { 'obst.apfel': 8, 'obst.brot': 8 } }
      }
    };
    const sb = make({ progress });
    const ret = sb.reinforcePlural('obst', 3);
    expect(ret).toBeUndefined();
    expect(sb.getProgress()).toEqual({
      obst: {
        mcq: { unlocked: 2, counts: { 'obst.apfel': 9 } },
        plural: {
          unlocked: 4,
          counts: { 'obst.apfel': 8, 'obst.brot': 5 }
        }
      }
    });
    expect(sb.events.map((e) => e.target + ':' + e.op)).toEqual([
      'persist:requestPersistentStorageOnce',
      'timer:clearTimeout',
      'timer:setTimeout'
    ]);
    expect(sb.events.some((e) => e.target === 'syncManager')).toBe(false);
    sb.advance(250);
    expect(JSON.parse(sb.store.get(PROGRESS_KEY))).toEqual(sb.getProgress());
  });

  it('leaves counts below the floor unchanged, stores 0 for a missing target and seeds only plural', () => {
    const sb = make({ progress: { obst: { plural: { unlocked: 5, counts: { 'obst.apfel': 4 } } } } });
    sb.reinforcePlural('obst', 0);
    expect(sb.getProgress().obst).toEqual({
      plural: { unlocked: 5, counts: { 'obst.apfel': 4 } }
    });

    const fresh = make();
    fresh.reinforcePlural('zahlen', 1);
    expect(fresh.getProgress()).toEqual({
      zahlen: { plural: { unlocked: 3, counts: { 'zahlen.zwei': 0 }, coreAcked: false } }
    });
  });

  it('unknown category, category without words or unknown word are silent no-ops with no save', () => {
    const categories = [...PROG_CATEGORIES, { id: 'nowords', hasArticles: true }];
    for (const [catId, idx] of [['nope', 0], ['nowords', 0], ['obst', 999], ['obst', -1]]) {
      const sb = createEngineSandbox({ categories });
      expect(sb.reinforcePlural(catId, idx)).toBeUndefined();
      expect(sb.getProgress()).toEqual({});
      expect(sb.events).toEqual([]);
    }
  });
});

describe('unlockedIndices characterization', () => {
  it('returns 0..min(unlocked, words.length)-1 and seeds missing progress without saving', () => {
    const fresh = make();
    expect(fresh.unlockedIndices('obst', 'mcq')).toEqual([0, 1, 2, 3, 4]);
    expect(fresh.getProgress()).toEqual({
      obst: { mcq: { unlocked: 5, counts: {}, coreAcked: false } }
    });
    expect(persistedEvents(fresh)).toEqual([]);

    const sb = make({ progress: { obst: { mcq: { unlocked: 7, counts: {} } } } });
    expect(sb.unlockedIndices('obst', 'mcq')).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it('clamps unlocked above the word count and returns [] for unlocked 0', () => {
    const sb = make({ progress: { obst: { mcq: { unlocked: 99, counts: {} }, written: { unlocked: 0, counts: {} } } } });
    expect(sb.unlockedIndices('obst', 'mcq')).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(sb.unlockedIndices('obst', 'written')).toEqual([]);
  });

  it('throws for an unknown mode before seeding, and for an unknown category after seeding', () => {
    const sb = make();
    expect(() => sb.unlockedIndices('obst', 'bogus')).toThrow('Unknown progress mode: bogus');
    expect(sb.getProgress()).toEqual({});

    const ghost = make();
    expect(() => ghost.unlockedIndices('ghost', 'mcq')).toThrow();
    expect(ghost.getProgress()).toEqual({
      ghost: { mcq: { unlocked: 5, counts: {}, coreAcked: false } }
    });
    expect(ghost.events).toEqual([]);
  });
});

describe('activeIndices characterization', () => {
  it('returns unlocked, non-mastered indexes and excludes counts at or above threshold', () => {
    const progress = {
      obst: {
        mcq: {
          unlocked: 5,
          counts: { 'obst.apfel': 10, 'obst.banane': 9, 'obst.brot': 99 }
        }
      }
    };
    const sb = make({ progress });
    expect(sb.activeIndices('obst', 'mcq')).toEqual([1, 2, 4]);
    expect(persistedEvents(sb)).toEqual([]);
  });

  it('skips words without a plural only in plural mode', () => {
    const progress = {
      obst: {
        plural: { unlocked: 5, counts: { 'obst.apfel': 8, 'obst.brot': 0 } },
        mcq: { unlocked: 5, counts: { 'obst.apfel': 10 } }
      }
    };
    const sb = make({ progress });
    expect(sb.activeIndices('obst', 'plural')).toEqual([1, 3]);
    expect(sb.activeIndices('obst', 'mcq')).toEqual([1, 2, 3, 4]);
  });

  it('seeds the mode on read and ignores words outside the unlocked window', () => {
    const sb = make();
    expect(sb.activeIndices('obst', 'written')).toEqual([0, 1, 2, 3, 4]);
    expect(sb.getProgress()).toEqual({
      obst: { written: { unlocked: 5, counts: {}, coreAcked: false } }
    });
    const sb2 = make({
      progress: { obst: { written: { unlocked: 2, counts: { 'obst.apfel': 10 } } } }
    });
    expect(sb2.activeIndices('obst', 'written')).toEqual([1]);
  });
});

describe('masteredUnlockedIndices characterization', () => {
  it('returns unlocked indexes whose count reached the mode threshold and excludes lower counts', () => {
    const progress = {
      obst: {
        mcq: {
          unlocked: 5,
          counts: { 'obst.apfel': 10, 'obst.banane': 9, 'obst.brot': 99 }
        }
      }
    };
    const sb = make({ progress });
    expect(sb.masteredUnlockedIndices('obst', 'mcq')).toEqual([0, 3]);
    const sb2 = make({ progress: { obst: { mcq: { unlocked: 3, counts: { 'obst.brot': 10 } } } } });
    expect(sb2.masteredUnlockedIndices('obst', 'mcq')).toEqual([]);
  });

  it('skips words without a plural only in plural mode and uses the plural threshold (8)', () => {
    const progress = {
      obst: {
        plural: { unlocked: 5, counts: { 'obst.apfel': 8, 'obst.banane': 7, 'obst.kiwi': 99, 'obst.brot': 8 } },
        mcq: { unlocked: 5, counts: { 'obst.apfel': 10, 'obst.banane': 9 } }
      }
    };
    const sb = make({ progress });
    expect(sb.masteredUnlockedIndices('obst', 'plural')).toEqual([0, 3]);
    expect(sb.masteredUnlockedIndices('obst', 'mcq')).toEqual([0]);
  });

  it('seeds the mode entry on read without saving', () => {
    const sb = make();
    expect(sb.masteredUnlockedIndices('obst', 'article')).toEqual([]);
    expect(sb.getProgress()).toEqual({
      obst: { article: { unlocked: 5, counts: {}, coreAcked: false } }
    });
    expect(persistedEvents(sb)).toEqual([]);
  });
});

describe('maybeUnlockMore characterization', () => {
  it('keeps the unlock window while any unlocked word is still active', () => {
    const sb = make({ progress: { obst: { mcq: { unlocked: 5, counts: { 'obst.apfel': 10 } } } } });
    expect(sb.maybeUnlockMore('obst', 'mcq')).toBeUndefined();
    expect(sb.getProgress().obst.mcq.unlocked).toBe(5);
    expect(sb.events).toEqual([]);
  });

  it('raises unlocked by UNLOCK_STEP until an active word appears or all words are unlocked', () => {
    const allFirstFiveMastered = {
      'obst.apfel': 10, 'obst.banane': 10, 'obst.kiwi': 10, 'obst.brot': 10, 'obst.wasser': 10
    };
    const sb = make({ progress: { obst: { mcq: { unlocked: 5, counts: { ...allFirstFiveMastered } } } } });
    sb.maybeUnlockMore('obst', 'mcq');
    expect(sb.getProgress().obst.mcq.unlocked).toBe(8);
    expect(sb.events).toEqual([]);

    const sb2 = make({ progress: { obst: { mcq: { unlocked: 2, counts: { ...allFirstFiveMastered } } } } });
    sb2.maybeUnlockMore('obst', 'mcq');
    expect(sb2.getProgress().obst.mcq.unlocked).toBe(7);

    const sb3 = make({ progress: { obst: { mcq: { unlocked: 1, counts: { 'obst.apfel': 10, 'obst.banane': 10 } } } } });
    sb3.maybeUnlockMore('obst', 'mcq');
    expect(sb3.getProgress().obst.mcq.unlocked).toBe(6);
  });

  it('loops more than once when every word unlocked so far is mastered', () => {
    const counts = {};
    for (const w of PROG_CATEGORIES[0].words) counts[w.id] = 10;
    const sb = make({ progress: { obst: { mcq: { unlocked: 2, counts } } } });
    sb.maybeUnlockMore('obst', 'mcq');
    expect(sb.getProgress().obst.mcq.unlocked).toBe(8);
  });

  it('plural mode ignores words without plurals when testing for active words', () => {
    const counts = { 'obst.apfel': 8, 'obst.banane': 8, 'obst.brot': 8 };
    const sb = make({ progress: { obst: { plural: { unlocked: 5, counts } } } });
    sb.maybeUnlockMore('obst', 'plural');
    expect(sb.getProgress().obst.plural.unlocked).toBe(8);
  });

  it('seeds missing progress, never saves, and stops at the last word without mutating mastered entries', () => {
    const sb = make({ progress: { obst: { mcq: { unlocked: 8, counts: { 'obst.apfel': 10 } } } } });
    sb.maybeUnlockMore('obst', 'mcq');
    expect(sb.getProgress().obst.mcq.unlocked).toBe(8);
    expect(sb.getProgress().obst.mcq.counts).toEqual({ 'obst.apfel': 10 });
    expect(sb.events).toEqual([]);

    const fresh = make();
    fresh.maybeUnlockMore('zahlen', 'conj');
    expect(fresh.getProgress()).toEqual({
      zahlen: { conj: { unlocked: 3, counts: {}, coreAcked: false } }
    });
    expect(fresh.events).toEqual([]);
  });

  it('throws for an unknown mode without seeding progress', () => {
    const sb = make();
    expect(() => sb.maybeUnlockMore('obst', 'bogus')).toThrow('Unknown progress mode: bogus');
    expect(sb.getProgress()).toEqual({});
    expect(sb.events).toEqual([]);
  });
});

describe('categoryProgressPct characterization', () => {
  it('sums min(count, threshold) over all words and rounds to an integer percentage', () => {
    const sb = make({
      progress: {
        obst: {
          mcq: { unlocked: 5, counts: { 'obst.apfel': 10, 'obst.banane': 5 } }
        }
      }
    });
    // (10 + 5) / (8 words * 10) = 18.75% -> 19
    expect(sb.categoryProgressPct('obst', 'mcq')).toBe(19);

    const sb2 = make({
      progress: { obst: { mcq: { unlocked: 5, counts: { 'obst.apfel': 1, 'obst.banane': 0 } } } }
    });
    // 1 / 80 = 1.25% -> 1
    expect(sb2.categoryProgressPct('obst', 'mcq')).toBe(1);

    const sb3 = make({
      progress: { zahlen: { mcq: { unlocked: 3, counts: { 'zahlen.eins': 1 } } } }
    });
    // 1 / 30 = 3.33% -> 3
    expect(sb3.categoryProgressPct('zahlen', 'mcq')).toBe(3);
  });

  it('caps each word at the threshold and ignores counts beyond the threshold', () => {
    const sb = make({
      progress: {
        zahlen: { written: { unlocked: 3, counts: { 'zahlen.eins': 10, 'zahlen.zwei': 10, 'zahlen.drei': 99 } } }
      }
    });
    expect(sb.categoryProgressPct('zahlen', 'written')).toBe(100);
  });

  it('uses only plural-capable words in both numerator and denominator for plural mode', () => {
    const sb = make({
      progress: {
        obst: {
          plural: {
            unlocked: 5,
            counts: { 'obst.apfel': 8, 'obst.banane': 4, 'obst.kiwi': 8, 'obst.brot': 2, 'obst.wasser': 8 }
          }
        }
      }
    });
    // plural words: apfel, banane, brot, kaese, ei (5 * 8 = 40); sum = 8 + 4 + 2 = 14 -> 35%
    expect(sb.categoryProgressPct('obst', 'plural')).toBe(35);

    const allPluralMastered = make({
      progress: {
        obst: {
          plural: {
            unlocked: 5,
            counts: { 'obst.apfel': 8, 'obst.banane': 8, 'obst.brot': 8, 'obst.kaese': 8, 'obst.ei': 8 }
          }
        }
      }
    });
    expect(allPluralMastered.categoryProgressPct('obst', 'plural')).toBe(100);
  });

  it('returns 0 before seeding progress when a plural category has no plural-capable words', () => {
    const sb = make();
    expect(sb.categoryProgressPct('zahlen', 'plural')).toBe(0);
    expect(sb.getProgress()).toEqual({});
    expect(sb.events).toEqual([]);
  });

  it('seeds the mode via getWordCount on a non-plural read and does not save', () => {
    const sb = make();
    expect(sb.categoryProgressPct('zahlen', 'mcq')).toBe(0);
    expect(sb.getProgress()).toEqual({
      zahlen: { mcq: { unlocked: 3, counts: {}, coreAcked: false } }
    });
    expect(sb.events).toEqual([]);
  });

  it('throws for an unknown mode when words are counted', () => {
    const sb = make();
    expect(() => sb.categoryProgressPct('obst', 'bogus')).toThrow('Unknown progress mode: bogus');
    expect(sb.getProgress()).toEqual({});
  });
});

describe('computeMasteredCount and wordIsMastered characterization', () => {
  const CATS = [
    {
      id: 'nomen',
      hasArticles: true,
      words: [
        { id: 'nomen.a', a: 'der', n: 'A' },
        { id: 'nomen.b', a: 'die', n: 'B' },
        { id: 'nomen.c', a: 'das', n: 'C' },
        { id: 'nomen.d', a: 'der', n: 'D' },
        { n: 'no-id' }
      ]
    },
    {
      id: 'zahlen',
      hasArticles: false,
      words: [
        { id: 'zahlen.eins', n: 'eins' },
        { id: 'zahlen.zwei', n: 'zwei' }
      ]
    }
  ];

  it('counts a hasArticles word only when mcq>=10, written>=10 and article>=8', () => {
    const sb = createEngineSandbox({
      categories: CATS,
      progress: {
        nomen: {
          mcq: { counts: { 'nomen.a': 10, 'nomen.b': 10, 'nomen.c': 10, 'nomen.d': 11 } },
          written: { counts: { 'nomen.a': 10, 'nomen.b': 10, 'nomen.c': 9, 'nomen.d': 10 } },
          article: { counts: { 'nomen.a': 8, 'nomen.b': 7, 'nomen.c': 99, 'nomen.d': 8 } },
          conj: { counts: { 'nomen.b': 99 } }
        }
      }
    });
    // Only nomen.a (10/10/8) and nomen.d (11/10/8) pass; extra conj does not rescue nomen.b.
    expect(sb.computeMasteredCount()).toBe(2);
    expect(sb.events).toEqual([]);
  });

  it('counts a non-article word when mcq and written both reach threshold only', () => {
    const sb = createEngineSandbox({
      categories: CATS,
      progress: {
        zahlen: {
          mcq: { counts: { 'zahlen.eins': 10, 'zahlen.zwei': 10 } },
          written: { counts: { 'zahlen.eins': 10, 'zahlen.zwei': 9 } }
        }
      }
    });
    expect(sb.computeMasteredCount()).toBe(1);
  });

  it('skips categories without progress and ignores words without ids, without seeding or saving', () => {
    const sb = createEngineSandbox({ categories: CATS, progress: {} });
    expect(sb.computeMasteredCount()).toBe(0);
    expect(sb.getProgress()).toEqual({});
    expect(sb.events).toEqual([]);

    const sb2 = createEngineSandbox({
      categories: CATS,
      progress: {
        nomen: {
          mcq: { counts: { 'nomen.a': 10 } },
          written: { counts: { 'nomen.a': 10 } },
          article: { counts: { 'nomen.a': 8 } }
        }
      }
    });
    expect(sb2.computeMasteredCount()).toBe(1);
    expect(sb2.getProgress()).toEqual({
      nomen: {
        mcq: { counts: { 'nomen.a': 10 } },
        written: { counts: { 'nomen.a': 10 } },
        article: { counts: { 'nomen.a': 8 } }
      }
    });
  });

  it('wordIsMastered returns false for missing progress, missing word/id and missing modes', () => {
    const nomen = CATS[0];
    const sb = createEngineSandbox({ categories: CATS, progress: {} });
    expect(sb.wordIsMastered(nomen, nomen.words[0])).toBe(false);
    expect(sb.wordIsMastered(nomen, null)).toBe(false);
    expect(sb.wordIsMastered(nomen, nomen.words[4])).toBe(false);
    expect(sb.getProgress()).toEqual({});
    expect(sb.events).toEqual([]);

    const partial = createEngineSandbox({
      categories: CATS,
      progress: { nomen: { mcq: { counts: { 'nomen.a': 10 } }, written: { counts: { 'nomen.a': 10 } } } }
    });
    expect(partial.wordIsMastered(nomen, nomen.words[0])).toBe(false);
  });

  it('wordIsMastered checks thresholds directly without seeding and ignores extra modes', () => {
    const nomen = CATS[0];
    const zahlen = CATS[1];
    const sb = createEngineSandbox({
      categories: CATS,
      progress: {
        nomen: {
          mcq: { counts: { 'nomen.a': 10, 'nomen.b': 10 } },
          written: { counts: { 'nomen.a': 10, 'nomen.b': 10 } },
          article: { counts: { 'nomen.a': 8, 'nomen.b': 8 } },
          listen: { counts: { 'nomen.c': 99 } }
        },
        zahlen: {
          mcq: { counts: { 'zahlen.eins': 10, 'zahlen.zwei': 10 } },
          written: { counts: { 'zahlen.eins': 10, 'zahlen.zwei': 10 } }
        }
      }
    });
    expect(sb.wordIsMastered(nomen, nomen.words[0])).toBe(true);
    expect(sb.wordIsMastered(nomen, nomen.words[1])).toBe(true);
    expect(sb.wordIsMastered(nomen, nomen.words[2])).toBe(false);
    expect(sb.wordIsMastered(zahlen, zahlen.words[0])).toBe(true);
    expect(sb.wordIsMastered(zahlen, zahlen.words[1])).toBe(true);
    expect(sb.events).toEqual([]);
  });
});

describe('coreDone characterization', () => {
  it('requires every core word (default min(20, words.length)) to reach threshold', () => {
    const counts = {};
    for (const w of PROG_CATEGORIES[0].words.slice(0, 7)) counts[w.id] = 10;
    const sb = make({ progress: { obst: { mcq: { unlocked: 5, counts } } } });
    expect(sb.coreDone('obst', 'mcq')).toBe(false);
    const allCounts = { ...counts, 'obst.ei': 10 };
    const sbAll = make({ progress: { obst: { mcq: { unlocked: 5, counts: allCounts } } } });
    expect(sbAll.coreDone('obst', 'mcq')).toBe(true);
  });

  it('honours an explicit category core count and ignores extra words beyond it', () => {
    const progress = {
      klein: {
        mcq: { unlocked: 3, counts: { 'klein.eins': 10, 'klein.zwei': 10 } },
        written: { unlocked: 3, counts: { 'klein.eins': 10, 'klein.zwei': 10 } },
        article: { unlocked: 3, counts: { 'klein.eins': 8, 'klein.zwei': 8 } }
      }
    };
    const sb = make({ progress });
    expect(sb.coreDone('klein', 'mcq')).toBe(true);
    expect(sb.coreDone('klein', 'article')).toBe(true);
    progress.klein.article.counts['klein.zwei'] = 7;
    const sb2 = make({ progress });
    expect(sb2.coreDone('klein', 'article')).toBe(false);
  });

  it('skips words without a plural in plural mode and uses only the core window', () => {
    const pluralCounts = { 'obst.apfel': 8, 'obst.banane': 8, 'obst.brot': 8, 'obst.kaese': 8, 'obst.ei': 8 };
    const sb = make({ progress: { obst: { plural: { unlocked: 5, counts: pluralCounts } } } });
    expect(sb.coreDone('obst', 'plural')).toBe(true);
    pluralCounts['obst.ei'] = 7;
    const sb2 = make({ progress: { obst: { plural: { unlocked: 5, counts: pluralCounts } } } });
    expect(sb2.coreDone('obst', 'plural')).toBe(false);
  });

  it('seeds the mode via getWordCount on read and does not save', () => {
    const sb = make();
    expect(sb.coreDone('zahlen', 'written')).toBe(false);
    expect(sb.getProgress()).toEqual({
      zahlen: { written: { unlocked: 3, counts: {}, coreAcked: false } }
    });
    expect(sb.events).toEqual([]);
  });

  it('throws for an unknown mode when there is at least one core word', () => {
    const sb = make();
    expect(() => sb.coreDone('zahlen', 'bogus')).toThrow('Unknown progress mode: bogus');
    expect(sb.getProgress()).toEqual({});
  });
});

describe('computeArticleMastery characterization', () => {
  it('aggregates der/die/das totals and done counts only over hasArticles words with a valid article', () => {
    const cats = [
      {
        id: 'nomen',
        hasArticles: true,
        words: [
          { id: 'nomen.der1', a: 'der', n: 'Der1' },
          { id: 'nomen.der2', a: 'der', n: 'Der2' },
          { id: 'nomen.die1', a: 'die', n: 'Die1' },
          { id: 'nomen.die2', a: 'die', n: 'Die2' },
          { id: 'nomen.das1', a: 'das', n: 'Das1' },
          { id: 'nomen.kein', a: 'kein', n: 'Kein' },
          { id: 'nomen.ohne', n: 'Ohne' },
          { a: 'die', n: 'NoId' }
        ]
      },
      {
        id: 'zahlen',
        hasArticles: false,
        words: [{ id: 'zahlen.eins', a: 'der', n: 'eins' }]
      }
    ];
    const mastered = (id) => ({ mcq: { counts: { [id]: 10 } }, written: { counts: { [id]: 10 } }, article: { counts: { [id]: 8 } } });
    const progress = { nomen: {} };
    for (const id of ['nomen.der1', 'nomen.die1', 'nomen.der2', 'nomen.das1']) {
      const m = mastered(id);
      for (const mode of Object.keys(m)) {
        progress.nomen[mode] = progress.nomen[mode] || { counts: {} };
        Object.assign(progress.nomen[mode].counts, m[mode].counts);
      }
    }
    // Unmaster der2 by one point.
    progress.nomen.article.counts['nomen.der2'] = 7;

    const sb = createEngineSandbox({ categories: cats, progress });
    expect(sb.computeArticleMastery()).toEqual({
      der: { done: 1, total: 2 },
      die: { done: 1, total: 3 },
      das: { done: 1, total: 1 }
    });
    expect(sb.events).toEqual([]);
  });

  it('returns zeroed buckets when there are no article categories or no valid articles', () => {
    const noArticles = createEngineSandbox({
      categories: [{ id: 'zahlen', hasArticles: false, words: [{ id: 'zahlen.eins', a: 'der' }] }]
    });
    expect(noArticles.computeArticleMastery()).toEqual({
      der: { done: 0, total: 0 },
      die: { done: 0, total: 0 },
      das: { done: 0, total: 0 }
    });
    const empty = createEngineSandbox({
      categories: [{ id: 'nomen', hasArticles: true, words: [{ id: 'nomen.x', a: 'xyz' }] }]
    });
    expect(empty.computeArticleMastery()).toEqual({
      der: { done: 0, total: 0 },
      die: { done: 0, total: 0 },
      das: { done: 0, total: 0 }
    });
  });
});
