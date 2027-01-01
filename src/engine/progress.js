/*!
 * src/engine/progress.js - progress entries, counts, thresholds and mastery read models
 * (Stage 4e-1, extracted line-for-line from index.html).
 * Classic script: top-level declarations are globals for the inline app script.
 * No DOM, window, storage or Date is touched here; state and categories are injected.
 */

const PROGRESS_DEPS = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
  ? (function(){
      const config = require('./config.js');
      const ids = require('./ids.js');
      return {
        PROGRESS_MODES: config.PROGRESS_MODES,
        UNLOCK_STEP: config.UNLOCK_STEP,
        coreCountFor: config.coreCountFor,
        threshFor: config.threshFor,
        resolveWordIdIn: ids.resolveWordIdIn
      };
    })()
  : {
      get PROGRESS_MODES(){ return PROGRESS_MODES; },
      get UNLOCK_STEP(){ return UNLOCK_STEP; },
      get coreCountFor(){ return coreCountFor; },
      get threshFor(){ return threshFor; },
      get resolveWordIdIn(){ return resolveWordIdIn; }
    };

// A word counts as fully "mastered" only once every mode it can be tested
// in (mcq/written, plus article for noun categories) has reached threshold.
function progressComputeMasteredCount(state, categories){
  let count = 0;
  categories.forEach(cat=>{
    const catProg = state.progress[cat.id];
    if(!catProg) return;
    const modes = cat.hasArticles ? ['mcq','written','article'] : ['mcq','written'];
    for(let i=0;i<cat.words.length;i++){
      const w = cat.words[i];
      const allMastered = modes.every(m => catProg[m] && ((w && w.id && catProg[m].counts && catProg[m].counts[w.id]) || 0) >= PROGRESS_DEPS.threshFor(m));
      if(allMastered) count++;
    }
  });
  return count;
}

function progressEnsure(state, categories, catId, mode){
  if(!PROGRESS_DEPS.PROGRESS_MODES.includes(mode)){
    throw new Error(`Unknown progress mode: ${mode}`);
  }
  state.progress[catId] = state.progress[catId] || {};
  if(!state.progress[catId][mode]){
    const cat = categories.find(c => c.id === catId);
    const maxWords = cat && Array.isArray(cat.words) ? cat.words.length : PROGRESS_DEPS.UNLOCK_STEP;
    state.progress[catId][mode] = { unlocked: Math.min(PROGRESS_DEPS.UNLOCK_STEP, maxWords), counts:{}, coreAcked:false };
  }
  return state.progress[catId][mode];
}

// true once the learner has mastered every "core" word for this mode
function progressCoreDone(state, categories, catId, mode){
  const cat = categories.find(c=>c.id===catId);
  const core = PROGRESS_DEPS.coreCountFor(cat);
  const th = PROGRESS_DEPS.threshFor(mode);
  for(let i=0;i<core;i++){
    if(mode === 'plural' && !cat.words[i].pl) continue; // no plural to test for this word
    if(progressGetWordCount(state, categories, catId, mode, i) < th) return false;
  }
  return true;
}

function progressGetWordCount(state, categories, catId, mode, target){
  const p = progressEnsure(state, categories, catId, mode);
  const wid = PROGRESS_DEPS.resolveWordIdIn(categories, catId, target);
  if(wid && p.counts && p.counts[wid] !== undefined) return p.counts[wid];
  return 0;
}
function progressSetWordCount(state, categories, catId, mode, target, val){
  const wid = PROGRESS_DEPS.resolveWordIdIn(categories, catId, target);
  if(!wid) return false;
  const p = progressEnsure(state, categories, catId, mode);
  const countVal = Math.max(0, val);
  p.counts[wid] = countVal;
  return true;
}

function progressCategoryProgressPct(state, categories, catId, mode){
  const cat = categories.find(c=>c.id===catId);
  const th = PROGRESS_DEPS.threshFor(mode);
  const words = mode === 'plural' ? cat.words.filter(w=>w.pl) : cat.words;
  if(words.length === 0) return 0;
  let sum = 0;
  cat.words.forEach((w,i)=>{ if(mode!=='plural' || w.pl) sum += Math.min(progressGetWordCount(state, categories, catId, mode, i), th); });
  return Math.round((sum / (words.length*th)) * 100);
}

/* A word is "mastered" under the same rule the app has always used. */
function progressWordIsMastered(state, cat, w){
  const catProg = state.progress[cat.id];
  if(!catProg || !w || !w.id) return false;
  const modes = cat.hasArticles ? ['mcq','written','article'] : ['mcq','written'];
  return modes.every(m => catProg[m] && ((catProg[m].counts && catProg[m].counts[w.id]) || 0) >= PROGRESS_DEPS.threshFor(m));
}

/* Derived on render from progress + categories only; nothing is stored. */
function progressComputeArticleMastery(state, categories){
  const out = { der:{done:0,total:0}, die:{done:0,total:0}, das:{done:0,total:0} };
  categories.forEach(cat=>{
    if(!cat.hasArticles) return;
    cat.words.forEach(w=>{
      if(!w || (w.a !== 'der' && w.a !== 'die' && w.a !== 'das')) return;
      out[w.a].total++;
      if(progressWordIsMastered(state, cat, w)) out[w.a].done++;
    });
  });
  return out;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    ensureProgress: progressEnsure,
    getWordCount: progressGetWordCount,
    setWordCount: progressSetWordCount,
    computeMasteredCount: progressComputeMasteredCount,
    coreDone: progressCoreDone,
    categoryProgressPct: progressCategoryProgressPct,
    wordIsMastered: progressWordIsMastered,
    computeArticleMastery: progressComputeArticleMastery
  };
}
