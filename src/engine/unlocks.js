/*!
 * src/engine/unlocks.js - unlocked/active/mastered index sets, unlocking and reinforcement
 * (Stage 4e-1, extracted line-for-line from index.html).
 * Classic script: top-level declarations are globals for the inline app script.
 * No DOM, window, storage or Date is touched here; state and categories are injected.
 */

const UNLOCKS_DEPS = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
  ? (function(){
      const progress = require('./progress.js');
      const config = require('./config.js');
      const ids = require('./ids.js');
      return {
        ensureProgress: progress.ensureProgress,
        getWordCount: progress.getWordCount,
        UNLOCK_STEP: config.UNLOCK_STEP,
        threshFor: config.threshFor,
        resolveWordIdIn: ids.resolveWordIdIn
      };
    })()
  : {
      get ensureProgress(){ return progressEnsure; },
      get getWordCount(){ return progressGetWordCount; },
      get UNLOCK_STEP(){ return UNLOCK_STEP; },
      get threshFor(){ return threshFor; },
      get resolveWordIdIn(){ return resolveWordIdIn; }
    };

function unlocksUnlockedIndices(state, categories, catId, mode){
  const cat = categories.find(c=>c.id===catId);
  const p = UNLOCKS_DEPS.ensureProgress(state, categories, catId, mode);
  const n = Math.min(p.unlocked, cat.words.length);
  return Array.from({length:n}, (_,i)=>i);
}

function unlocksActiveIndices(state, categories, catId, mode){
  // words currently unlocked but not yet mastered
  const cat = categories.find(c=>c.id===catId);
  const th = UNLOCKS_DEPS.threshFor(mode);
  let idxs = unlocksUnlockedIndices(state, categories, catId, mode);
  if(mode === 'plural') idxs = idxs.filter(i => cat.words[i].pl); // skip words with no plural (pl: null)
  return idxs.filter(i => UNLOCKS_DEPS.getWordCount(state, categories, catId, mode, i) < th);
}
function unlocksMasteredUnlockedIndices(state, categories, catId, mode){
  const cat = categories.find(c=>c.id===catId);
  const th = UNLOCKS_DEPS.threshFor(mode);
  let idxs = unlocksUnlockedIndices(state, categories, catId, mode);
  if(mode === 'plural') idxs = idxs.filter(i => cat.words[i].pl);
  return idxs.filter(i => UNLOCKS_DEPS.getWordCount(state, categories, catId, mode, i) >= th);
}

function unlocksMaybeUnlockMore(state, categories, catId, mode){
  const cat = categories.find(c=>c.id===catId);
  const p = UNLOCKS_DEPS.ensureProgress(state, categories, catId, mode);
  while(unlocksActiveIndices(state, categories, catId, mode).length === 0 && p.unlocked < cat.words.length){
    p.unlocked = Math.min(p.unlocked + UNLOCKS_DEPS.UNLOCK_STEP, cat.words.length);
  }
}

// Used by the section quiz: force a word back into active practice
// across all of its normal modes when the learner gets it wrong.
function unlocksReinforceWord(state, categories, catId, idx){
  const cat = categories.find(c=>c.id===catId);
  if(!cat || !cat.words) return false;
  const wid = UNLOCKS_DEPS.resolveWordIdIn(categories, catId, idx);
  if(!wid) return false;
  const modes = cat.hasArticles ? ['mcq','written','article'] : ['mcq','written'];
  modes.forEach(m=>{
    const p = UNLOCKS_DEPS.ensureProgress(state, categories, catId, m);
    p.unlocked = Math.max(p.unlocked, idx+1);
    const th = UNLOCKS_DEPS.threshFor(m);
    const cur = (p.counts && p.counts[wid] !== undefined) ? p.counts[wid] : 0;
    const nextVal = Math.max(0, Math.min(cur, th - 3));
    p.counts[wid] = nextVal;
  });
  return true;
}

// Used by review mode: degrade only the 'plural' mode progress for one word
// (word+article progress is handled separately by reinforceWord).
function unlocksReinforcePlural(state, categories, catId, idx){
  const cat = categories.find(c=>c.id===catId);
  if(!cat || !cat.words) return false;
  const wid = UNLOCKS_DEPS.resolveWordIdIn(categories, catId, idx);
  if(!wid) return false;
  const p = UNLOCKS_DEPS.ensureProgress(state, categories, catId, 'plural');
  p.unlocked = Math.max(p.unlocked, idx+1);
  const th = UNLOCKS_DEPS.threshFor('plural');
  const cur = (p.counts && p.counts[wid] !== undefined) ? p.counts[wid] : 0;
  const nextVal = Math.max(0, Math.min(cur, th - 3));
  p.counts[wid] = nextVal;
  return true;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    unlockedIndices: unlocksUnlockedIndices,
    activeIndices: unlocksActiveIndices,
    masteredUnlockedIndices: unlocksMasteredUnlockedIndices,
    maybeUnlockMore: unlocksMaybeUnlockMore,
    reinforceWord: unlocksReinforceWord,
    reinforcePlural: unlocksReinforcePlural
  };
}
