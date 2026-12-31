/*!
 * src/engine/srs.js - Leitner SRS box transitions, mastery and due pools
 * (Stage 4d, extracted line-for-line from index.html).
 * Classic script: top-level declarations are globals for the inline app script.
 * Pure state mutations: no DOM, window, storage or Date is touched here; the
 * current day (YYYY-MM-DD) and categories are injected by the caller.
 */

const SRS_DEPS = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
  ? (function(){
      const srsPure = require('../core/srs-pure.js');
      const dates = require('../core/dates.js');
      const ids = require('./ids.js');
      return {
        SRS_INTERVALS: srsPure.SRS_INTERVALS,
        isMasteredRecord: srsPure.isMasteredRecord,
        addDaysToStr: dates.addDaysToStr,
        resolveWordIdIn: ids.resolveWordIdIn
      };
    })()
  : {
      SRS_INTERVALS: SRS_INTERVALS,
      isMasteredRecord: isMasteredRecord,
      addDaysToStr: addDaysToStr,
      resolveWordIdIn: resolveWordIdIn
    };

function srsIsMastered(state, wid){
  return SRS_DEPS.isMasteredRecord(state.srs[wid]);
}

function srsMasteredEntries(state, categories){
  const out = [];
  categories.forEach(c => {
    (c.words || []).forEach((w, idx) => {
      if(w && w.id && srsIsMastered(state, w.id)) out.push({ catId:c.id, cat:c, idx, word:w });
    });
  });
  return out;
}

function srsSetMastered(state, categories, today, catId, idx){
  const wid = SRS_DEPS.resolveWordIdIn(categories, catId, idx);
  if(!wid) return null;
  const prev = state.srs[wid]
    ? { box:state.srs[wid].box, lastDate:state.srs[wid].lastDate, nextDate:state.srs[wid].nextDate }
    : null;
  state.srs[wid] = { box:4, lastDate:today, nextDate:'9999-12-31' };
  return prev;
}

function srsRestoreMastered(state, today, wid, prev, opts){
  if(!wid) return;
  const fromList = !!(opts && opts.fromList);
  if(prev && typeof prev === 'object'){
    state.srs[wid] = { box:prev.box, lastDate:prev.lastDate, nextDate:prev.nextDate };
  } else if(fromList){
    // Restore from the Progress > «كلمات أتقنتها» list. mergeSrs unions keys, so
    // deleting the key would let a cloud copy resurrect it. This record uses the
    // same lastDate and box 4 as the mastered sentinel but a due-today nextDate:
    // under the unchanged mergeSrs a same-day tie (same lastDate, same box) is won
    // by the earlier nextDate, so it beats the mastered record. It is not
    // "mastered" because nextDate is not '9999-12-31', and it is due today.
    const now = today;
    state.srs[wid] = { box:4, lastDate:now, nextDate:now };
  } else {
    // Toast undo with no prior record: a due-now box-0 record wins the lastDate
    // merge and is immediately reviewable.
    const now = today;
    state.srs[wid] = { box:0, lastDate:now, nextDate:now };
  }
}

function srsUpdate(state, categories, today, catId, target, ok, mode){
  // Recognition-only successes (multiple choice, or the self-rated flashcard "I know it") can
  // bring a new or lapsed word into box 1 but never push it further: only typed recall,
  // listening, article/plural/conjugation practice can advance a word to the longer intervals.
  // (kept inside the function so the function stays self-contained)
  const recognitionModes = ['mcq', 'flashcard'];
  const wid = SRS_DEPS.resolveWordIdIn(categories, catId, target);
  if(!wid) return false;
  const now = today;
  const rec = state.srs[wid] || { box: 0, lastDate: now, nextDate: now };
  if(ok && SRS_DEPS.isMasteredRecord(rec)) return false;
  if(ok){
    if(recognitionModes.includes(mode)){
      if((rec.box || 0) >= 1) return false;
      rec.box = 1;
    } else {
      rec.box = Math.min((rec.box || 0) + 1, SRS_DEPS.SRS_INTERVALS.length - 1);
    }
  } else {
    // a miss moves the word back one box (not all the way to the start)
    rec.box = Math.max((rec.box || 0) - 1, 0);
  }
  const interval = SRS_DEPS.SRS_INTERVALS[rec.box];
  rec.lastDate = now;
  rec.nextDate = SRS_DEPS.addDaysToStr(now, interval);
  state.srs[wid] = rec;
  return true;
}

function srsDuePoolEntries(state, categories, today){
  const now = today;
  const pool = [];
  categories.forEach(c => {
    c.words.forEach((w, idx) => {
      const rec = w.id && state.srs[w.id];
      if(rec && rec.nextDate && rec.nextDate <= now){
        pool.push({ catId: c.id, cat: c, idx, word: w, box: rec.box + 1 });
      }
    });
  });
  return pool;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    isMastered: srsIsMastered,
    masteredSrsEntries: srsMasteredEntries,
    setMastered: srsSetMastered,
    restoreMastered: srsRestoreMastered,
    updateSrs: srsUpdate,
    srsDuePool: srsDuePoolEntries
  };
}
