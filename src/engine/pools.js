/*!
 * src/engine/pools.js - cross-category learned and difficult word pools
 * (Stage 4e-2, extracted line-for-line from index.html).
 * Classic script: top-level declarations are globals for the inline app script.
 * No DOM, window, storage, Date or Math.random is touched here; state and
 * categories are injected by the caller.
 */

const POOLS_DEPS = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
  ? (function(){
      const config = require('./config.js');
      const srs = require('./srs.js');
      const starred = require('./starred.js');
      return {
        threshFor: config.threshFor,
        isMastered: srs.isMastered,
        srsDuePoolEntries: srs.srsDuePool,
        starredPoolEntries: starred.starredPool
      };
    })()
  : {
      get threshFor(){ return threshFor; },
      get isMastered(){ return srsIsMastered; },
      get srsDuePoolEntries(){ return srsDuePoolEntries; },
      get starredPoolEntries(){ return starredPoolEntries; }
    };

// Pool of {catId, idx} for every word the learner has already been
// introduced to (unlocked) in any category they've started practicing.
// Used by the global "review all" screen.
function poolsLearnedPool(state, categories){
  // A word only counts as "learned" if the learner has actually answered it
  // correctly at least once in some mode (counts[idx] > 0) — NOT just because
  // it fell inside the default "unlocked" window, which gets seeded (and can
  // get bumped) as a side effect of simply rendering progress bars on the
  // home/modes screens, even for modes the learner never actually opened.
  const pool = [];
  categories.forEach(cat=>{
    const catProg = state.progress[cat.id];
    if(!catProg) return; // never opened this category at all
    const modes = cat.hasArticles ? ['mcq','written','article'] : ['mcq','written'];
    for(let i=0;i<cat.words.length;i++){
      const w = cat.words[i];
      if(w && w.id && POOLS_DEPS.isMastered(state, w.id)) continue;
      const sources = modes.filter(m => catProg[m] && (((w && w.id && catProg[m].counts && catProg[m].counts[w.id]) || 0) > 0));
      if(sources.length) pool.push({ catId: cat.id, idx: i, sources });
    }
  });
  return pool;
}

// Pool of {catId, idx, count, th} for words the learner has attempted in a
// given mode but hasn't mastered yet (count < threshold) — including words
// that got knocked all the way down to 0 by repeated wrong answers, which
// are exactly the words worth surfacing. Sorted hardest (lowest count/th
// ratio) first. Used by the "بنك الكلمات الصعبة" difficult-words bank.
function poolsDifficultPool(state, categories, mode){
  const th = POOLS_DEPS.threshFor(mode);
  const pool = [];
  categories.forEach(cat=>{
    if(mode === 'article' && !cat.hasArticles) return;
    const catProg = state.progress[cat.id];
    if(!catProg || !catProg[mode]) return;
    const counts = catProg[mode].counts || {};
    const wordMap = new Map();
    cat.words.forEach((w, i) => { wordMap.set(w.id, i); });
    Object.keys(counts).forEach(k=>{
      const idx = wordMap.get(k);
      if(idx === undefined) return; // tolerate and silently drop deleted/unknown ids
      if(POOLS_DEPS.isMastered(state, k)) return;
      const c = counts[k] || 0;
      if(c < th) pool.push({ catId: cat.id, idx, count: c, th });
    });
  });
  pool.sort((a,b) => (a.count/a.th) - (b.count/b.th));
  return pool;
}

// Review-screen summary counts and due-article composition. Preserves the
// inline renderReview semantics, including the article-less due word quirk
// (srsCount can be > 0 while artTotal stays 0).
function poolsGetReviewSummary(state, categories, today){
  const poolCount = poolsLearnedPool(state, categories).length;
  const diffCount = poolsDifficultPool(state, categories, 'mcq').length + poolsDifficultPool(state, categories, 'written').length;
  const starredCount = POOLS_DEPS.starredPoolEntries(state, categories).filter(it => !(it.word && it.word.id && POOLS_DEPS.isMastered(state, it.word.id))).length;
  const due = POOLS_DEPS.srsDuePoolEntries(state, categories, today);
  const srsCount = due.length;
  const hasSrsRecords = Object.keys(state.srs || {}).length > 0;

  const artCounts = { der:0, die:0, das:0 };
  due.forEach(item => {
    const a = item.word && item.word.a;
    if(a === 'der' || a === 'die' || a === 'das') artCounts[a]++;
  });
  return { poolCount, diffCount, starredCount, srsCount, artCounts, hasSrsRecords };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    learnedPool: poolsLearnedPool,
    difficultPool: poolsDifficultPool,
    getReviewSummary: poolsGetReviewSummary
  };
}
