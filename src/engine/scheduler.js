/*!
 * src/engine/scheduler.js - question/conjugation selection and scheduling
 * (Stage 4e-2, extracted line-for-line from index.html).
 * Classic script: top-level declarations are globals for the inline app script.
 * No DOM, window, storage, Date or Math.random is touched here; state,
 * categories and the rng function are injected by the caller.
 */

const SCHEDULER_DEPS = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
  ? (function(){
      const config = require('./config.js');
      const progress = require('./progress.js');
      const unlocks = require('./unlocks.js');
      return {
        threshFor: config.threshFor,
        getWordCount: progress.getWordCount,
        maybeUnlockMore: unlocks.maybeUnlockMore,
        activeIndices: unlocks.activeIndices,
        masteredUnlockedIndices: unlocks.masteredUnlockedIndices
      };
    })()
  : {
      get threshFor(){ return threshFor; },
      get getWordCount(){ return progressGetWordCount; },
      get maybeUnlockMore(){ return unlocksMaybeUnlockMore; },
      get activeIndices(){ return unlocksActiveIndices; },
      get masteredUnlockedIndices(){ return unlocksMasteredUnlockedIndices; }
    };

function schedulerPickQuestionIndex(state, categories, catId, mode, lastIdx, rng){
  SCHEDULER_DEPS.maybeUnlockMore(state, categories, catId, mode);
  const active = SCHEDULER_DEPS.activeIndices(state, categories, catId, mode);
  const mastered = SCHEDULER_DEPS.masteredUnlockedIndices(state, categories, catId, mode);
  if(active.length === 0 && mastered.length === 0) return null; // done entirely

  // Never pick the exact same word twice in a row when alternatives are available
  if(mastered.length > 0 && active.length > 0 && rng() < 0.2){
    let pool = mastered;
    if(pool.length > 1 && lastIdx !== undefined && lastIdx !== null) pool = pool.filter(i => i !== lastIdx);
    return { idx: pool[Math.floor(rng()*pool.length)], review:true };
  }
  if(active.length === 0){
    let pool = mastered;
    if(pool.length > 1 && lastIdx !== undefined && lastIdx !== null) pool = pool.filter(i => i !== lastIdx);
    return { idx: pool[Math.floor(rng()*pool.length)], review:true };
  }
  let pool = active;
  if(pool.length > 1 && lastIdx !== undefined && lastIdx !== null) pool = pool.filter(i => i !== lastIdx);
  return { idx: pool[Math.floor(rng()*pool.length)], review:false };
}

function schedulerGetVerbConjPool(state, categories){
  const cat = categories.find(c => c.id === 'verben');
  if(!cat || !Array.isArray(cat.words)) return [];
  if(!state.progress || !state.progress['verben']) return [];
  const catProg = state.progress['verben'];
  const modes = ['mcq', 'written', 'listen'];
  const pool = [];
  for(let i=0; i<cat.words.length; i++){
    const w = cat.words[i];
    if(!w || !w.id) continue;
    const isUnlocked = modes.some(m => catProg[m] && catProg[m].counts && ((catProg[m].counts[w.id] || 0) > 0));
    if(isUnlocked){
      pool.push(i);
    }
  }
  return pool;
}

function schedulerSelectConjSession(state, categories, pool, getCountFn, maxCount, rng){
  if(!Array.isArray(pool) || pool.length < 3) return [];
  const limit = maxCount === undefined ? 10 : maxCount;
  const fn = typeof getCountFn === 'function'
    ? getCountFn
    : (idx => SCHEDULER_DEPS.getWordCount(state, categories, 'verben', 'conj', idx));

  const items = pool.map(idx => ({
    idx,
    count: fn(idx),
    rnd: rng()
  }));

  items.sort((a, b) => (a.count - b.count) || (a.rnd - b.rnd));

  const countToTake = Math.min(limit, items.length);
  return items.slice(0, countToTake).map(item => item.idx);
}

function schedulerComputeConjMasteredCount(state, categories){
  const cat = categories.find(c => c.id === 'verben');
  if(!cat || !Array.isArray(cat.words)) return 0;
  const th = SCHEDULER_DEPS.threshFor('conj');
  let mastered = 0;
  for(let i=0; i<cat.words.length; i++){
    if(SCHEDULER_DEPS.getWordCount(state, categories, 'verben', 'conj', i) >= th) mastered++;
  }
  return mastered;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    pickQuestionIndex: schedulerPickQuestionIndex,
    getVerbConjPool: schedulerGetVerbConjPool,
    selectConjSession: schedulerSelectConjSession,
    computeConjMasteredCount: schedulerComputeConjMasteredCount
  };
}
