/*!
 * src/engine/answer.js — leaf learning-engine answer evaluation
 * (Stage 4b written answers; Stage 4g-3 conjugation answer check).
 * Classic script: top-level declarations are globals for the inline app script.
 * normalizeDe (src/core/text.js) and CATEGORIES are resolved lazily at call time;
 * answerCheckConjAnswer receives content and hint templates through ctx.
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

const CONJ_ALL_PRONOUNS = new Set(['ich', 'du', 'er', 'sie', 'es', 'wir', 'ihr']);

// Conjugation answer checker (Stage 4g-3, extracted verbatim from index.html).
// Content and UI hint templates are injected through ctx:
//   { categories, verbForms, synonyms, missingPrefixStartHint, missingPrefixEndHint }.
function answerCheckConjAnswer(inputVal, wordId, stage, pronounIndex, ctx){
  const options = ctx || {};
  const categories = options.categories || null;
  const verbForms = options.verbForms || null;
  const synonyms = options.synonyms || null;
  const cat = categories ? categories.find(c => c.id === 'verben') : null;
  const word = cat && Array.isArray(cat.words) ? cat.words.find(w => w.id === wordId) : null;
  const vf = verbForms ? verbForms[wordId] : null;

  if(!vf || !word){
    return { ok: false, expected: '', altExpected: null, missingPrefix: false, hint: null, isSynonym: false };
  }

  let expected = '';
  let altExpected = null;

  if(stage === 1){
    // Stage 1: Infinitive
    expected = word.n;
  } else if(stage === 2){
    // Stage 2: Praesens for given pronoun
    const pIdx = (Number.isInteger(pronounIndex) && pronounIndex >= 0 && pronounIndex < 6) ? pronounIndex : 0;
    expected = (vf.pres && vf.pres[pIdx]) ? vf.pres[pIdx] : '';
  } else if(stage === 3){
    // Stage 3: Praeteritum for given pronoun
    const pIdx = (Number.isInteger(pronounIndex) && pronounIndex >= 0 && pronounIndex < 6) ? pronounIndex : 0;
    expected = (vf.pret && vf.pret[pIdx]) ? vf.pret[pIdx] : '';
    if(pIdx === 1 && vf.pretDuAlt){
      altExpected = vf.pretDuAlt;
    }
  } else if(stage === 4){
    // Stage 4: Perfekt for er/sie/es
    expected = vf.perfekt || '';
  }

  const cleanInput = normalizeDe(inputVal || '').replace(/\s+/g, ' ').trim();
  const cleanExpected = normalizeDe(expected).replace(/\s+/g, ' ').trim();
  const cleanAlt = altExpected ? normalizeDe(altExpected).replace(/\s+/g, ' ').trim() : null;

  if(!cleanInput){
    return { ok: false, expected, altExpected, missingPrefix: false, hint: null, isSynonym: false };
  }

  // --- STAGE 1: Infinitive (never accepts a leading pronoun; accepts synonyms) ---
  if(stage === 1){
    if(cleanInput === cleanExpected){
      return { ok: true, expected, altExpected, missingPrefix: false, hint: null, isSynonym: false };
    }
    const syns = typeof synonyms === 'function' ? synonyms(wordId) : [];
    for(const syn of syns){
      if(cleanInput === normalizeDe(syn.n).replace(/\s+/g, ' ').trim()){
        return { ok: true, expected, altExpected, missingPrefix: false, hint: null, isSynonym: true, matchedSynonym: syn };
      }
    }
    if(vf.sep && expected.startsWith(vf.sep)){
      const stem = expected.slice(vf.sep.length).trim();
      if(cleanInput === normalizeDe(stem).replace(/\s+/g, ' ').trim()){
        return {
          ok: false,
          expected,
          altExpected,
          missingPrefix: true,
          hint: options.missingPrefixStartHint(vf.sep, expected),
          isSynonym: false
        };
      }
    }
    return { ok: false, expected, altExpected, missingPrefix: false, hint: null, isSynonym: false };
  }

  // --- STAGES 2-4: Optional leading pronoun ---
  let verbInput = cleanInput;
  let pronounValid = true;

  let allowedPronouns = null;
  if(stage === 2 || stage === 3){
    const pIdx = (Number.isInteger(pronounIndex) && pronounIndex >= 0 && pronounIndex < 6) ? pronounIndex : 0;
    if(pIdx === 0) allowedPronouns = new Set(['ich']);
    else if(pIdx === 1) allowedPronouns = new Set(['du']);
    else if(pIdx === 2) allowedPronouns = new Set(['er', 'sie', 'es']);
    else if(pIdx === 3) allowedPronouns = new Set(['wir']);
    else if(pIdx === 4) allowedPronouns = new Set(['ihr']);
    else if(pIdx === 5) allowedPronouns = new Set(['sie']); // lowercase normalized
  } else if(stage === 4){
    allowedPronouns = new Set(['er', 'sie', 'es']);
  }

  const pronounMatch = cleanInput.match(/^([a-zäöüß]+)\s+(.+)$/i);
  if(pronounMatch){
    const leadingWord = pronounMatch[1].toLowerCase();
    if(CONJ_ALL_PRONOUNS.has(leadingWord)){
      if(allowedPronouns && allowedPronouns.has(leadingWord)){
        verbInput = pronounMatch[2].trim();
      } else {
        pronounValid = false;
      }
    }
  }

  if(!pronounValid){
    return { ok: false, expected, altExpected, missingPrefix: false, hint: null, isSynonym: false };
  }

  if(verbInput === cleanExpected || (cleanAlt && verbInput === cleanAlt)){
    return { ok: true, expected, altExpected, missingPrefix: false, hint: null, isSynonym: false };
  }

  // Check for missing separable prefix in stages 2 & 3:
  let missingPrefix = false;
  let hint = null;

  if(vf.sep && (stage === 2 || stage === 3)){
    if(expected.endsWith(' ' + vf.sep)){
      const stem = expected.slice(0, -(vf.sep.length + 1)).trim();
      if(verbInput === normalizeDe(stem).replace(/\s+/g, ' ').trim()){
        missingPrefix = true;
        hint = options.missingPrefixEndHint(vf.sep, expected);
      }
    }
    if(!missingPrefix && altExpected && altExpected.endsWith(' ' + vf.sep)){
      const stem = altExpected.slice(0, -(vf.sep.length + 1)).trim();
      if(verbInput === normalizeDe(stem).replace(/\s+/g, ' ').trim()){
        missingPrefix = true;
        hint = options.missingPrefixEndHint(vf.sep, altExpected);
      }
    }
  }

  return { ok: false, expected, altExpected, missingPrefix, hint, isSynonym: false };
}

if(typeof window !== 'undefined'){
  window.verbSynonyms = verbSynonyms;
  window.evaluateWrittenAnswer = evaluateWrittenAnswer;
  window.answerCheckConjAnswer = answerCheckConjAnswer;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { verbSynonyms, evaluateWrittenAnswer, answerCheckConjAnswer };
}
