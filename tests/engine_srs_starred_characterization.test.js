/**
 * tests/engine_srs_starred_characterization.test.js
 *
 * Stage 4d characterization net for the SRS, mastery and starred helpers:
 *   updateSrs, setMastered, restoreMastered, isMastered, masteredSrsEntries,
 *   srsDuePool, isStarred, toggleStar, starredPool.
 *
 * Runs the real production functions through createEngineSandbox (app-source
 * resolves src/** before index.html, so the same tests execute the real
 * wrappers after Stage 4d moves the logic into src/engine/srs.js and
 * src/engine/starred.js).
 */
import { describe, it, expect } from 'vitest';
import { createEngineSandbox, FIXED_TODAY } from './helpers/load-save-sandbox.js';

const STAR_ADD_TOAST = '\u062a\u0645\u062a \u0625\u0636\u0627\u0641\u0629 \u0627\u0644\u0643\u0644\u0645\u0629 \u0625\u0644\u0649 \u0627\u0644\u0645\u0641\u0636\u0644\u0629 \u2b50';
const STAR_REMOVE_TOAST = '\u062a\u0645\u062a \u0625\u0632\u0627\u0644\u0629 \u0627\u0644\u0643\u0644\u0645\u0629 \u0645\u0646 \u0627\u0644\u0645\u0645\u064a\u0632\u0629 \u2b50';

function sideEffects(sb) {
  return sb.events.filter((e) => e.target === 'appStorage' || e.target === 'window.storage' || e.target === 'syncManager' || e.target === 'ui');
}

function masteredRec(lastDate = FIXED_TODAY) {
  return { box: 4, lastDate, nextDate: '9999-12-31' };
}

describe('updateSrs characterization', () => {
  it('returns undefined and stores box 1 with the +3 day interval for a new word on a non-recognition success', () => {
    const sb = createEngineSandbox();
    const ret = sb.updateSrs('obst', 0, true, 'written');
    expect(ret).toBeUndefined();
    expect(sb.getSrs()).toEqual({
      'obst.apfel': { box: 1, lastDate: FIXED_TODAY, nextDate: '2026-01-18' }
    });
    expect(sideEffects(sb)).toEqual([
      { target: 'appStorage', op: 'set', key: 'deutsch_srs_v1', value: JSON.stringify(sb.getSrs()) },
      { target: 'syncManager', op: 'notifyChange' }
    ]);
  });

  it('uses the exact interval for every non-recognition success box and caps at box 4', () => {
    const cases = [
      { box: 1, mode: 'written', expectedBox: 2, expectedNext: '2026-01-22' },
      { box: 2, mode: 'article', expectedBox: 3, expectedNext: '2026-01-29' },
      { box: 3, mode: 'plural', expectedBox: 4, expectedNext: '2026-02-14' },
      { box: 3, mode: 'listen', expectedBox: 4, expectedNext: '2026-02-14' },
      { box: 3, mode: 'conj', expectedBox: 4, expectedNext: '2026-02-14' },
      { box: 4, mode: 'written', expectedBox: 4, expectedNext: '2026-02-14' },
      { box: 0, mode: 'unknown-mode', expectedBox: 1, expectedNext: '2026-01-18' }
    ];
    for (const c of cases) {
      const sb = createEngineSandbox({
        srs: { 'obst.apfel': { box: c.box, lastDate: '2026-01-01', nextDate: '2026-01-10' } }
      });
      sb.updateSrs('obst', 0, true, c.mode);
      expect(sb.getSrs()['obst.apfel'], JSON.stringify(c)).toEqual({
        box: c.expectedBox,
        lastDate: FIXED_TODAY,
        nextDate: c.expectedNext
      });
      expect(sideEffects(sb).map((e) => e.target + ':' + e.op)).toEqual([
        'appStorage:set', 'syncManager:notifyChange'
      ]);
    }
  });

  it('recognition modes (mcq, flashcard) bring a box-0/new word to box 1 (+3 days) only', () => {
    for (const mode of ['mcq', 'flashcard']) {
      const fresh = createEngineSandbox();
      fresh.updateSrs('obst', 0, true, mode);
      expect(fresh.getSrs()['obst.apfel'], mode + ' fresh').toEqual({
        box: 1, lastDate: FIXED_TODAY, nextDate: '2026-01-18'
      });
      const box0 = createEngineSandbox({
        srs: { 'obst.apfel': { box: 0, lastDate: '2026-01-01', nextDate: '2026-01-02' } }
      });
      box0.updateSrs('obst', 0, true, mode);
      expect(box0.getSrs()['obst.apfel'], mode + ' box0').toEqual({
        box: 1, lastDate: FIXED_TODAY, nextDate: '2026-01-18'
      });
    }
  });

  it('recognition success at box >= 1 is an early return: unchanged record, no save, no notify', () => {
    for (const mode of ['mcq', 'flashcard']) {
      for (const box of [1, 2, 3, 4]) {
        const prior = { box, lastDate: '2026-01-01', nextDate: '2026-01-10' };
        const sb = createEngineSandbox({ srs: { 'obst.apfel': { ...prior } } });
        const ret = sb.updateSrs('obst', 0, true, mode);
        expect(ret).toBeUndefined();
        expect(sb.getSrs()['obst.apfel']).toEqual(prior);
        expect(sideEffects(sb)).toEqual([]);
      }
    }
  });

  it('a correct answer on a mastered record is an early return: unchanged, no save, no notify', () => {
    for (const mode of ['written', 'mcq', 'flashcard', 'article', 'plural', 'listen', 'conj']) {
      const sb = createEngineSandbox({ srs: { 'obst.apfel': masteredRec('2026-01-05') } });
      const ret = sb.updateSrs('obst', 0, true, mode);
      expect(ret).toBeUndefined();
      expect(sb.getSrs()['obst.apfel']).toEqual(masteredRec('2026-01-05'));
      expect(sideEffects(sb)).toEqual([]);
    }
  });

  it('a wrong answer lowers the box by one with a floor at 0 and reschedules from today', () => {
    const cases = [
      { box: 2, expectedBox: 1, expectedNext: '2026-01-18' },
      { box: 4, expectedBox: 3, expectedNext: '2026-01-29' },
      { box: 0, expectedBox: 0, expectedNext: '2026-01-16' }
    ];
    for (const c of cases) {
      const sb = createEngineSandbox({
        srs: { 'obst.apfel': { box: c.box, lastDate: '2026-01-01', nextDate: '2026-01-10' } }
      });
      sb.updateSrs('obst', 0, false, 'written');
      expect(sb.getSrs()['obst.apfel'], 'box ' + c.box).toEqual({
        box: c.expectedBox, lastDate: FIXED_TODAY, nextDate: c.expectedNext
      });
      expect(sideEffects(sb).map((e) => e.target + ':' + e.op)).toEqual([
        'appStorage:set', 'syncManager:notifyChange'
      ]);
    }
  });

  it('a wrong answer with no prior record creates a due-today box-0 record (+1 day)', () => {
    const sb = createEngineSandbox();
    sb.updateSrs('obst', 0, false, 'written');
    expect(sb.getSrs()['obst.apfel']).toEqual({
      box: 0, lastDate: FIXED_TODAY, nextDate: '2026-01-16'
    });
    expect(sideEffects(sb).length).toBe(2);
  });

  it('a wrong answer demotes a mastered record to box 3 (not mastered) and reschedules +14 days', () => {
    const sb = createEngineSandbox({ srs: { 'obst.apfel': masteredRec('2026-01-05') } });
    sb.updateSrs('obst', 0, false, 'written');
    expect(sb.getSrs()['obst.apfel']).toEqual({
      box: 3, lastDate: FIXED_TODAY, nextDate: '2026-01-29'
    });
    expect(sb.isMastered('obst.apfel')).toBe(false);
    expect(sideEffects(sb).map((e) => e.target + ':' + e.op)).toEqual([
      'appStorage:set', 'syncManager:notifyChange'
    ]);
  });

  it('unknown targets are silent no-ops with no save, no notify and no SRS key', () => {
    for (const target of [9999, -1, 'obst.nonexistent', null, undefined]) {
      const sb = createEngineSandbox();
      const ret = sb.updateSrs('obst', target, true, 'written');
      expect(ret).toBeUndefined();
      expect(sb.getSrs()).toEqual({});
      expect(sideEffects(sb)).toEqual([]);
    }
  });

  it('accepts index, word id, numeric string and word object targets', () => {
    const targets = [0, 'obst.apfel', '0', { id: 'obst.apfel' }];
    for (const target of targets) {
      const sb = createEngineSandbox();
      sb.updateSrs('obst', target, true, 'written');
      expect(sb.getSrs()['obst.apfel'], JSON.stringify(target)).toEqual({
        box: 1, lastDate: FIXED_TODAY, nextDate: '2026-01-18'
      });
    }
  });
});

describe('setMastered characterization', () => {
  it('marks the word mastered, saves immediately then notifies, and returns null when there was no prior record', () => {
    const sb = createEngineSandbox();
    const ret = sb.setMastered('obst', 0);
    expect(ret).toBeNull();
    expect(sb.getSrs()).toEqual({ 'obst.apfel': masteredRec() });
    expect(sb.isMastered('obst.apfel')).toBe(true);
    expect(sideEffects(sb)).toEqual([
      { target: 'appStorage', op: 'set', key: 'deutsch_srs_v1', value: JSON.stringify({ 'obst.apfel': masteredRec() }) },
      { target: 'syncManager', op: 'notifyChange' }
    ]);
  });

  it('returns a fresh copy of the previous record, replaces the stored record, saves then notifies', () => {
    const prior = { box: 2, lastDate: '2026-11-20', nextDate: '2026-12-04' };
    const sb = createEngineSandbox({ srs: { 'obst.apfel': { ...prior } } });
    const initialRef = sb.getSrs()['obst.apfel'];
    const prev = sb.setMastered('obst', 0);
    expect(prev).toEqual(prior);
    expect(prev).not.toBe(initialRef);
    expect(sb.getSrs()['obst.apfel']).toEqual(masteredRec());
    expect(sideEffects(sb).map((e) => e.target + ':' + e.op)).toEqual([
      'appStorage:set', 'syncManager:notifyChange'
    ]);
  });

  it('works on an already-mastered word: returns the sentinel copy and still saves then notifies', () => {
    const sb = createEngineSandbox({ srs: { 'obst.apfel': masteredRec('2026-01-05') } });
    const prev = sb.setMastered('obst', 0);
    expect(prev).toEqual(masteredRec('2026-01-05'));
    expect(prev).not.toBe(masteredRec('2026-01-05'));
    expect(sb.getSrs()['obst.apfel']).toEqual(masteredRec());
    expect(sideEffects(sb).map((e) => e.target + ':' + e.op)).toEqual([
      'appStorage:set', 'syncManager:notifyChange'
    ]);
  });

  it('unknown targets return null with no save, no notify and unchanged state', () => {
    for (const idx of [9999, -1, null, undefined]) {
      const sb = createEngineSandbox();
      const ret = sb.setMastered('obst', idx);
      expect(ret).toBeNull();
      expect(sb.getSrs()).toEqual({});
      expect(sideEffects(sb)).toEqual([]);
    }
    const sb = createEngineSandbox();
    expect(sb.setMastered('nope', 0)).toBeNull();
    expect(sideEffects(sb)).toEqual([]);
  });
});

describe('restoreMastered characterization', () => {
  it('restores the previous record exactly, saves then notifies, and returns undefined', () => {
    const prior = { box: 2, lastDate: '2026-11-20', nextDate: '2026-12-04' };
    const sb = createEngineSandbox({ srs: { 'obst.apfel': masteredRec('2026-01-05') } });
    const ret = sb.restoreMastered('obst.apfel', prior);
    expect(ret).toBeUndefined();
    expect(sb.getSrs()['obst.apfel']).toEqual(prior);
    expect(sb.getSrs()['obst.apfel']).not.toBe(prior);
    expect(sb.isMastered('obst.apfel')).toBe(false);
    expect(sideEffects(sb)).toEqual([
      { target: 'appStorage', op: 'set', key: 'deutsch_srs_v1', value: JSON.stringify({ 'obst.apfel': prior }) },
      { target: 'syncManager', op: 'notifyChange' }
    ]);
  });

  it('restores only box/lastDate/nextDate from the previous record, ignoring extra keys', () => {
    const sb = createEngineSandbox();
    sb.restoreMastered('obst.apfel', { box: 1, lastDate: '2026-01-02', nextDate: '2026-01-05', extra: 'x' });
    expect(sb.getSrs()['obst.apfel']).toEqual({ box: 1, lastDate: '2026-01-02', nextDate: '2026-01-05' });
  });

  it('previous-record branch takes precedence over fromList', () => {
    const prior = { box: 1, lastDate: '2026-01-02', nextDate: '2026-01-05' };
    const sb = createEngineSandbox();
    sb.restoreMastered('obst.apfel', prior, { fromList: true });
    expect(sb.getSrs()['obst.apfel']).toEqual(prior);
    expect(sb.isMastered('obst.apfel')).toBe(false);
  });

  it('fromList without a previous record writes a due-today box-4 record (not mastered)', () => {
    for (const opts of [{ fromList: true }, { fromList: 1 }]) {
      const sb = createEngineSandbox();
      sb.restoreMastered('obst.apfel', null, opts);
      expect(sb.getSrs()['obst.apfel']).toEqual({
        box: 4, lastDate: FIXED_TODAY, nextDate: FIXED_TODAY
      });
      expect(sb.isMastered('obst.apfel')).toBe(false);
      expect(sideEffects(sb).map((e) => e.target + ':' + e.op)).toEqual([
        'appStorage:set', 'syncManager:notifyChange'
      ]);
    }
  });

  it('no previous record and no fromList writes a due-today box-0 record', () => {
    for (const opts of [undefined, null, {}, { fromList: false }]) {
      const sb = createEngineSandbox();
      sb.restoreMastered('obst.apfel', null, opts);
      expect(sb.getSrs()['obst.apfel'], JSON.stringify(opts)).toEqual({
        box: 0, lastDate: FIXED_TODAY, nextDate: FIXED_TODAY
      });
      expect(sb.isMastered('obst.apfel')).toBe(false);
    }
  });

  it('truthy non-object prev falls through to the fromList/box-0 branches', () => {
    const withList = createEngineSandbox();
    withList.restoreMastered('obst.apfel', 'not-an-object', { fromList: true });
    expect(withList.getSrs()['obst.apfel']).toEqual({ box: 4, lastDate: FIXED_TODAY, nextDate: FIXED_TODAY });

    const withoutList = createEngineSandbox();
    withoutList.restoreMastered('obst.apfel', 42, {});
    expect(withoutList.getSrs()['obst.apfel']).toEqual({ box: 0, lastDate: FIXED_TODAY, nextDate: FIXED_TODAY });
  });

  it('falsy wid is an early return with no save, no notify and unchanged state', () => {
    for (const wid of [null, undefined, '']) {
      const sb = createEngineSandbox({ srs: { 'obst.apfel': masteredRec() } });
      const ret = sb.restoreMastered(wid, null, { fromList: true });
      expect(ret).toBeUndefined();
      expect(sb.getSrs()).toEqual({ 'obst.apfel': masteredRec() });
      expect(sideEffects(sb)).toEqual([]);
    }
  });
});

describe('isMastered and masteredSrsEntries characterization', () => {
  it('isMastered is true only for box 4 with nextDate 9999-12-31, with no side effects', () => {
    const sb = createEngineSandbox({
      srs: {
        'obst.apfel': masteredRec(),
        'obst.banane': { box: 4, lastDate: FIXED_TODAY, nextDate: FIXED_TODAY },
        'obst.kiwi': { box: 3, lastDate: FIXED_TODAY, nextDate: '9999-12-31' },
        'zahlen.eins': { box: 0, lastDate: FIXED_TODAY, nextDate: '9999-12-31' }
      }
    });
    expect(sb.isMastered('obst.apfel')).toBe(true);
    expect(sb.isMastered('obst.banane')).toBe(false);
    expect(sb.isMastered('obst.kiwi')).toBe(false);
    expect(sb.isMastered('zahlen.eins')).toBe(false);
    expect(sb.isMastered('ghost.word')).toBe(false);
    expect(sb.isMastered(null)).toBe(false);
    expect(sb.isMastered(undefined)).toBe(false);
    expect(sideEffects(sb)).toEqual([]);
  });

  it('masteredSrsEntries returns mastered words in category/word order with the full entry shape', () => {
    const srs = {
      'obst.apfel': masteredRec(),
      'obst.banane': { box: 4, lastDate: FIXED_TODAY, nextDate: FIXED_TODAY },
      'obst.kiwi': masteredRec('2026-01-01'),
      'zahlen.eins': masteredRec(),
      'zahlen.zwei': { box: 2, lastDate: FIXED_TODAY, nextDate: '2026-01-20' },
      'ghost.word': masteredRec()
    };
    const sb = createEngineSandbox({ srs });
    const before = JSON.stringify(sb.getSrs());
    const entries = sb.masteredSrsEntries();
    expect(entries.map((e) => [e.catId, e.idx, e.word.id])).toEqual([
      ['obst', 0, 'obst.apfel'],
      ['obst', 2, 'obst.kiwi'],
      ['zahlen', 0, 'zahlen.eins']
    ]);
    for (const entry of entries) {
      expect(Object.keys(entry).sort()).toEqual(['cat', 'catId', 'idx', 'word']);
    }
    expect(entries[0].catId).toBe('obst');
    expect(entries[0].word.n).toBe('Apfel');
    expect(entries[0].cat.words[0]).toBe(entries[0].word);
    expect(JSON.stringify(sb.getSrs())).toBe(before);
    expect(sideEffects(sb)).toEqual([]);
  });

  it('masteredSrsEntries returns [] for empty SRS and skips words without an id', () => {
    expect(createEngineSandbox().masteredSrsEntries()).toEqual([]);
    const categories = [{
      id: 'odd',
      words: [{ n: 'no-id' }, { id: 'odd.ok', n: 'Ok' }, { id: '', n: 'empty-id' }]
    }];
    const sb = createEngineSandbox({
      categories,
      srs: { 'odd.ok': masteredRec(), odd_0: masteredRec(), odd_2: masteredRec() }
    });
    expect(sb.masteredSrsEntries().map((e) => [e.catId, e.idx, e.word.id])).toEqual([['odd', 1, 'odd.ok']]);
  });
});

describe('srsDuePool characterization', () => {
  it('includes records due on or before today in category/word order, with box = rec.box + 1', () => {
    const sb = createEngineSandbox({
      srs: {
        'obst.apfel': { box: 0, lastDate: '2026-01-10', nextDate: '2026-01-14' },
        'obst.banane': { box: 2, lastDate: '2026-01-10', nextDate: FIXED_TODAY },
        'obst.kiwi': { box: 1, lastDate: '2026-01-10', nextDate: '2026-01-16' },
        'zahlen.eins': { box: 4, lastDate: FIXED_TODAY, nextDate: FIXED_TODAY },
        'zahlen.zwei': { box: 3, lastDate: '2026-01-01', nextDate: '2025-12-31' },
        'ghost.word': { box: 0, lastDate: FIXED_TODAY, nextDate: FIXED_TODAY }
      }
    });
    const before = JSON.stringify(sb.getSrs());
    const pool = sb.srsDuePool();
    expect(pool.map((x) => [x.catId, x.idx, x.word.id, x.box])).toEqual([
      ['obst', 0, 'obst.apfel', 1],
      ['obst', 1, 'obst.banane', 3],
      ['zahlen', 0, 'zahlen.eins', 5],
      ['zahlen', 1, 'zahlen.zwei', 4]
    ]);
    for (const item of pool) {
      expect(Object.keys(item).sort()).toEqual(['box', 'cat', 'catId', 'idx', 'word']);
    }
    expect(pool[0].word.n).toBe('Apfel');
    expect(pool[0].cat.id).toBe('obst');
    expect(JSON.stringify(sb.getSrs())).toBe(before);
    expect(sideEffects(sb)).toEqual([]);
  });

  it('the date boundary is inclusive for nextDate == today and exclusive for tomorrow', () => {
    const sb = createEngineSandbox({
      srs: {
        'obst.apfel': { box: 1, lastDate: '2026-01-01', nextDate: '2026-01-15' },
        'obst.banane': { box: 1, lastDate: '2026-01-01', nextDate: '2026-01-16' }
      }
    });
    expect(sb.srsDuePool().map((x) => x.word.id)).toEqual(['obst.apfel']);
  });

  it('skips records with missing/empty nextDate and words without an id', () => {
    const sb = createEngineSandbox({
      srs: {
        'obst.apfel': { box: 1, lastDate: FIXED_TODAY, nextDate: '' },
        'obst.banane': { box: 1, lastDate: FIXED_TODAY },
        'obst.kiwi': { box: 0, lastDate: '2026-01-01', nextDate: '2026-01-14' }
      }
    });
    expect(sb.srsDuePool().map((x) => x.word.id)).toEqual(['obst.kiwi']);

    const categories = [{ id: 'odd', words: [{ n: 'no-id' }, { id: 'odd.ok', n: 'Ok' }] }];
    const sb2 = createEngineSandbox({
      categories,
      srs: {
        odd_0: { box: 0, lastDate: '2026-01-01', nextDate: '2026-01-01' },
        'odd.ok': { box: 1, lastDate: '2026-01-01', nextDate: '2026-01-01' }
      }
    });
    expect(sb2.srsDuePool().map((x) => [x.catId, x.idx, x.word.id, x.box])).toEqual([
      ['odd', 1, 'odd.ok', 2]
    ]);
  });

  it('returns [] when there are no SRS records or none are due', () => {
    expect(createEngineSandbox().srsDuePool()).toEqual([]);
    const sb = createEngineSandbox({
      srs: { 'obst.apfel': { box: 0, lastDate: FIXED_TODAY, nextDate: '2026-01-20' } }
    });
    expect(sb.srsDuePool()).toEqual([]);
  });
});

describe('isStarred characterization', () => {
  it('resolves index/id/numeric-string/object targets and reports membership without side effects', () => {
    const sb = createEngineSandbox({ starred: ['obst.apfel'] });
    const before = Array.from(sb.getStarredSet());
    expect(sb.isStarred('obst', 0)).toBe(true);
    expect(sb.isStarred('obst', 'obst.apfel')).toBe(true);
    expect(sb.isStarred('obst', '0')).toBe(true);
    expect(sb.isStarred('obst', { id: 'obst.apfel' })).toBe(true);
    expect(sb.isStarred('obst', 1)).toBe(false);
    expect(sb.isStarred('obst', 'obst.banane')).toBe(false);
    expect(sb.isStarred('obst', 9999)).toBe(false);
    expect(sb.isStarred('obst', 'obst.nonexistent')).toBe(false);
    expect(sb.isStarred('nope', 0)).toBe(false);
    expect(sb.isStarred('obst', null)).toBe(false);
    expect(sb.isStarred('obst', undefined)).toBe(false);
    expect(Array.from(sb.getStarredSet())).toEqual(before);
    expect(sideEffects(sb)).toEqual([]);
  });
});

describe('toggleStar characterization', () => {
  it('star returns true; saves the array, notifies, then shows the add toast, in that order', () => {
    const sb = createEngineSandbox();
    const ret = sb.toggleStar('obst', 0);
    expect(ret).toBe(true);
    expect(sb.getStarredSet().has('obst.apfel')).toBe(true);
    expect(sb.store.get('deutsch_starred_v1')).toBe('["obst.apfel"]');
    expect(sb.events).toEqual([
      { target: 'appStorage', op: 'set', key: 'deutsch_starred_v1', value: '["obst.apfel"]' },
      { target: 'syncManager', op: 'notifyChange' },
      { target: 'ui', op: 'showToast', message: STAR_ADD_TOAST }
    ]);
  });

  it('unstar returns false; saves the array, notifies, then shows the remove toast, in that order', () => {
    const sb = createEngineSandbox({ starred: ['obst.apfel', 'obst.banane'] });
    const ret = sb.toggleStar('obst', 0);
    expect(ret).toBe(false);
    expect(sb.getStarredSet().has('obst.apfel')).toBe(false);
    expect(sb.store.get('deutsch_starred_v1')).toBe('["obst.banane"]');
    expect(sb.events).toEqual([
      { target: 'appStorage', op: 'set', key: 'deutsch_starred_v1', value: '["obst.banane"]' },
      { target: 'syncManager', op: 'notifyChange' },
      { target: 'ui', op: 'showToast', message: STAR_REMOVE_TOAST }
    ]);
    expect(STAR_ADD_TOAST).not.toBe(STAR_REMOVE_TOAST);
  });

  it('preserves insertion order across toggles and stores [] after removing the last star', () => {
    const sb = createEngineSandbox();
    expect(sb.toggleStar('obst', 1)).toBe(true);
    expect(sb.toggleStar('obst', 0)).toBe(true);
    expect(sb.store.get('deutsch_starred_v1')).toBe('["obst.banane","obst.apfel"]');
    expect(sb.toggleStar('obst', 1)).toBe(false);
    expect(sb.store.get('deutsch_starred_v1')).toBe('["obst.apfel"]');
    expect(sb.toggleStar('obst', 0)).toBe(false);
    expect(sb.store.get('deutsch_starred_v1')).toBe('[]');
    expect(sb.getStarredSet().size).toBe(0);
  });

  it('accepts id, numeric-string and word-object targets', () => {
    const sb = createEngineSandbox();
    expect(sb.toggleStar('obst', 'obst.apfel')).toBe(true);
    expect(sb.toggleStar('obst', '1')).toBe(true);
    expect(sb.toggleStar('zahlen', { id: 'zahlen.eins' })).toBe(true);
    expect(Array.from(sb.getStarredSet())).toEqual(['obst.apfel', 'obst.banane', 'zahlen.eins']);
  });

  it('unknown targets return false with no save, no notify, no toast and unchanged state', () => {
    const cases = [9999, -1, 'obst.nonexistent', null, undefined];
    for (const target of cases) {
      const sb = createEngineSandbox({ starred: ['obst.apfel'] });
      const ret = sb.toggleStar('obst', target);
      expect(ret, JSON.stringify(target)).toBe(false);
      expect(Array.from(sb.getStarredSet())).toEqual(['obst.apfel']);
      expect(sb.events).toEqual([]);
    }
    const sb = createEngineSandbox();
    expect(sb.toggleStar('nope', 0)).toBe(false);
    expect(sb.events).toEqual([]);
  });
});

describe('starredPool characterization', () => {
  it('returns starred words in category/word order regardless of set insertion order', () => {
    const sb = createEngineSandbox({ starred: ['zahlen.zwei', 'obst.kiwi', 'ghost.word', 'obst.apfel'] });
    const before = Array.from(sb.getStarredSet());
    const pool = sb.starredPool();
    expect(pool.map((x) => [x.catId, x.idx, x.word.id])).toEqual([
      ['obst', 0, 'obst.apfel'],
      ['obst', 2, 'obst.kiwi'],
      ['zahlen', 1, 'zahlen.zwei']
    ]);
    for (const item of pool) {
      expect(Object.keys(item).sort()).toEqual(['cat', 'catId', 'idx', 'word']);
    }
    expect(pool[0].word.n).toBe('Apfel');
    expect(pool[0].cat.id).toBe('obst');
    expect(Array.from(sb.getStarredSet())).toEqual(before);
    expect(sideEffects(sb)).toEqual([]);
  });

  it('returns [] for empty stars and skips words without an id', () => {
    expect(createEngineSandbox().starredPool()).toEqual([]);
    const categories = [{ id: 'odd', words: [{ n: 'no-id' }, { id: 'odd.ok', n: 'Ok' }, { id: '', n: 'empty' }] }];
    const sb = createEngineSandbox({ categories, starred: ['odd.ok'] });
    expect(sb.starredPool().map((x) => [x.catId, x.idx, x.word.id])).toEqual([['odd', 1, 'odd.ok']]);
  });
});
