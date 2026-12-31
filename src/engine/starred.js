/*!
 * src/engine/starred.js - starred-word set and its read models
 * (Stage 4d, extracted line-for-line from index.html).
 * Classic script: top-level declarations are globals for the inline app script.
 * Pure state mutations: no DOM, window, storage or Date is touched here;
 * categories and word targets are injected by the caller.
 */

const STARRED_DEPS = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
  ? (function(){
      const ids = require('./ids.js');
      return { resolveWordIdIn: ids.resolveWordIdIn };
    })()
  : { resolveWordIdIn: resolveWordIdIn };

function starredIsStarred(state, categories, catId, target){
  const wid = STARRED_DEPS.resolveWordIdIn(categories, catId, target);
  if(wid && state.starred.has(wid)) return true;
  return false;
}

function starredToggle(state, categories, catId, target){
  const wid = STARRED_DEPS.resolveWordIdIn(categories, catId, target);
  if(!wid) return false;

  if(state.starred.has(wid)){
    state.starred.delete(wid);
    return false;
  } else {
    state.starred.add(wid);
    return true;
  }
}

function starredPoolEntries(state, categories){
  const pool = [];
  categories.forEach(c => {
    c.words.forEach((w, idx) => {
      if(w.id && state.starred.has(w.id)){
        pool.push({ catId: c.id, cat: c, idx, word: w });
      }
    });
  });
  return pool;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    isStarred: starredIsStarred,
    toggleStar: starredToggle,
    starredPool: starredPoolEntries
  };
}
