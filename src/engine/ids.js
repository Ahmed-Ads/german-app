/*!
 * src/engine/ids.js — leaf learning-engine word-id resolution
 * (Stage 4b, extracted verbatim from index.html).
 * Classic script: top-level declarations are globals for the inline app script.
 * CATEGORIES is resolved lazily at call time; nothing is read at load time.
 */

function resolveWordIdIn(categories, catId, target){
  if(!target && target !== 0) return null;
  const actualCatId = catId || (typeof target === 'string' && target.includes('.') ? target.split('.')[0] : null);
  const cat = categories.find(c => c.id === actualCatId);
  if(!cat || !Array.isArray(cat.words)) return null;

  if(typeof target === 'object' && target !== null && target.id){
    return cat.words.some(w => w.id === target.id) ? target.id : null;
  }
  if(typeof target === 'number' && Number.isInteger(target)){
    if(target >= 0 && target < cat.words.length){
      return cat.words[target].id;
    }
    return null;
  }
  if(typeof target === 'string'){
    if(/^\d+$/.test(target)){
      const idx = parseInt(target, 10);
      if(idx >= 0 && idx < cat.words.length){
        return cat.words[idx].id;
      }
      return null;
    }
    if(cat.words.some(w => w.id === target)){
      return target;
    }
    return null;
  }
  return null;
}

function resolveWordId(catId, target){
  return resolveWordIdIn(CATEGORIES, catId, target);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { resolveWordId, resolveWordIdIn };
}
