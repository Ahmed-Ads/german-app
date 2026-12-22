/*!
 * src/engine/answer.js — leaf learning-engine written-answer evaluation
 * (Stage 4b, extracted verbatim from index.html).
 * Classic script: top-level declarations are globals for the inline app script.
 * normalizeDe (src/core/text.js) and CATEGORIES are resolved lazily at call time.
 */

function verbSynonyms(wordId){
  const cat = typeof CATEGORIES !== 'undefined' ? CATEGORIES.find(c => c.id === 'verben') : null;
  if(!cat || !Array.isArray(cat.words)) return [];
  const target = cat.words.find(w => w.id === wordId || w.n === wordId || (wordId && typeof wordId === 'object' && wordId.id === w.id));
  if(!target || !target.ar) return [];
  const targetParts = target.ar.split('/').map(s => s.trim()).filter(Boolean);
  if(targetParts.length === 0) return [];
  const targetSet = new Set(targetParts);

  return cat.words.filter(w => {
    if(w.id === target.id) return false;
    if(!w.ar) return false;
    const parts = w.ar.split('/').map(s => s.trim()).filter(Boolean);
    return parts.some(p => targetSet.has(p));
  });
}

function evaluateWrittenAnswer(inputVal, targetWord, category){
  const val = (inputVal || '').trim();
  if(!val) return { ok: false, empty: true };

  const given = normalizeDe(val).replace(/\s+/g, ' ');
  const normWordOnly = normalizeDe(targetWord.n);

  let ok = false;
  let casingNotice = false;
  let isSynonym = false;
  let matchedSynonym = null;

  const articleRegex = /^(der|die|das)\s+/i;
  const matchArt = val.match(articleRegex);

  if(category && category.id === 'verben'){
    if(given === normWordOnly){
      ok = true;
    } else {
      const syns = typeof verbSynonyms === 'function' ? verbSynonyms(targetWord.id) : [];
      for(const syn of syns){
        if(given === normalizeDe(syn.n)){
          ok = true;
          isSynonym = true;
          matchedSynonym = syn;
          break;
        }
      }
    }
  } else {
    // Non-verb categories: existing logic completely unchanged
    const matchingWords = (category && category.words) ? category.words.filter(w => w.ar.trim() === targetWord.ar.trim()) : [targetWord];

    for(const mw of matchingWords){
      const mwWantArticle = category && category.hasArticles && Boolean(mw.a);
      if(mwWantArticle){
        // الأداة إلزامية: الإجابة لازم تكون "der Apfel" (مع تجاهل حالة الحروف)
        if(matchArt && matchArt[1].toLowerCase() === mw.a.toLowerCase() &&
          given === normalizeDe(`${mw.a} ${mw.n}`)){
          ok = true;
          break;
        }
      } else if(given === normalizeDe(mw.n)){
        ok = true;
        break;
      }
    }
  }

  // الكلمة صحيحة لكن بدون أداة التعريف: تُحسب خطأ مع تنبيه
  let missingArticle = false;
  if(!ok && !matchArt && category && category.hasArticles){
    const matchingWords = category.words ? category.words.filter(w => w.ar.trim() === targetWord.ar.trim()) : [targetWord];
    missingArticle = matchingWords.some(mw => mw.a && given === normalizeDe(mw.n));
  }

  // Educational hint for lowercase German nouns
  if(ok && targetWord.n && /^[A-ZÄÖÜ]/.test(targetWord.n)){
    const nounPart = matchArt ? val.slice(matchArt[0].length).trim() : val.trim();
    if(nounPart.length > 0 && /^[a-zäöü]/.test(nounPart)){
      casingNotice = true;
    }
  }

  const out = { ok, casingNotice, missingArticle };
  if(isSynonym){
    out.isSynonym = true;
    out.matchedSynonym = matchedSynonym;
  }
  return out;
}

if(typeof window !== 'undefined'){
  window.verbSynonyms = verbSynonyms;
  window.evaluateWrittenAnswer = evaluateWrittenAnswer;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { verbSynonyms, evaluateWrittenAnswer };
}
