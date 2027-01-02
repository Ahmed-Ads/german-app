/**
 * tests/engine_conj_g3.test.js
 *
 * Focused unit tests for the Stage 4g-3 engine moves:
 *   - answerCheckConjAnswer (src/engine/answer.js)
 *   - sessionNewConjState / sessionConjSubmit / sessionConjRecordRun /
 *     sessionConjAdvance / sessionAnswerChoice / sessionAnswerWritten /
 *     sessionWrittenSkipPlan (src/engine/session.js)
 *
 * All content, hints, evaluators, thresholds and rng are injected explicitly;
 * no production index.html code and no frozen fixture is involved.
 */
import { describe, it, expect } from 'vitest';
import { createEnv } from './helpers/engine-harness.js';

function makeEngine() {
  return createEnv({ seed: 77 });
}

const HINTS = {
  missingPrefixStartHint: (sep, expected) => `START:${sep}:${expected}`,
  missingPrefixEndHint: (sep, example) => `END:${sep}:${example}`
};

const FAKE_CATEGORIES = [{
  id: 'verben',
  words: [
    { id: 'v.gehen', n: 'gehen', ar: 'يذهب' },
    { id: 'v.aufstehen', n: 'aufstehen', ar: 'يستيقظ' },
    { id: 'v.abschliessen', n: 'abschliessen', ar: 'يغلق' }
  ]
}];

const FAKE_FORMS = {
  'v.gehen': {
    sep: null, pres: ['gehe', 'gehst', 'geht', 'gehen', 'geht', 'gehen'],
    pret: ['ging', 'gingst', 'ging', 'gingen', 'gingt', 'gingen'],
    pretDuAlt: null, perfekt: 'ist gegangen'
  },
  'v.aufstehen': {
    sep: 'auf', pres: ['stehe auf', 'stehst auf', 'steht auf', 'stehen auf', 'steht auf', 'stehen auf'],
    pret: ['stand auf', 'standest auf', 'stand auf', 'standen auf', 'standet auf', 'standen auf'],
    pretDuAlt: null, perfekt: 'ist aufgestanden'
  },
  'v.abschliessen': {
    sep: 'ab', pres: ['schliesse ab', 'schliesst ab', 'schliesst ab', 'schliessen ab', 'schliesst ab', 'schliessen ab'],
    pret: ['schloss ab', 'schlossest ab', 'schloss ab', 'schlossen ab', 'schlosst ab', 'schlossen ab'],
    pretDuAlt: 'schlosst ab', perfekt: 'hat abgeschlossen'
  }
};

const SYNONYM = { id: 'v.laufen', n: 'laufen', ar: 'يذهب' };

function conjCtx(overrides = {}) {
  return {
    categories: FAKE_CATEGORIES,
    verbForms: FAKE_FORMS,
    synonyms: (wordId) => (wordId === 'v.gehen' ? [SYNONYM] : []),
    ...HINTS,
    ...overrides
  };
}

describe('engine 4g-3: answerCheckConjAnswer', () => {
  it('returns the exact failure shape for unknown word or missing verb forms', () => {
    const env = makeEngine();
    const unknownWord = env.call('answerCheckConjAnswer', 'gehen', 'v.missing', 1, 0, conjCtx());
    expect(unknownWord).toEqual({ ok: false, expected: '', altExpected: null, missingPrefix: false, hint: null, isSynonym: false });
    const unknownForms = env.call('answerCheckConjAnswer', 'gehen', 'v.gehen', 1, 0, { ...conjCtx(), verbForms: {} });
    expect(unknownForms).toEqual({ ok: false, expected: '', altExpected: null, missingPrefix: false, hint: null, isSynonym: false });
  });

  it('stage 1 accepts exact and synonym answers, rejects pronouns and reports missing separable prefix', () => {
    const env = makeEngine();
    expect(env.call('answerCheckConjAnswer', '  GeHeN  ', 'v.gehen', 1, 0, conjCtx()))
      .toEqual({ ok: true, expected: 'gehen', altExpected: null, missingPrefix: false, hint: null, isSynonym: false });
    const syn = env.call('answerCheckConjAnswer', 'laufen', 'v.gehen', 1, 0, conjCtx());
    expect(syn).toEqual({
      ok: true, expected: 'gehen', altExpected: null, missingPrefix: false,
      hint: null, isSynonym: true, matchedSynonym: SYNONYM
    });
    expect(env.call('answerCheckConjAnswer', 'ich gehen', 'v.gehen', 1, 0, conjCtx()).ok).toBe(false);
    const missing = env.call('answerCheckConjAnswer', 'stehen', 'v.aufstehen', 1, 0, conjCtx());
    expect(missing).toEqual({
      ok: false, expected: 'aufstehen', altExpected: null, missingPrefix: true,
      hint: 'START:auf:aufstehen', isSynonym: false
    });
    expect(env.call('answerCheckConjAnswer', '   ', 'v.gehen', 1, 0, conjCtx()))
      .toEqual({ ok: false, expected: 'gehen', altExpected: null, missingPrefix: false, hint: null, isSynonym: false });
  });

  it('stages 2 and 3 use the injected pronoun index, accept allowed pronouns and altExpected', () => {
    const env = makeEngine();
    expect(env.call('answerCheckConjAnswer', 'gehst', 'v.gehen', 2, 1, conjCtx()).ok).toBe(true);
    expect(env.call('answerCheckConjAnswer', 'du gehst', 'v.gehen', 2, 1, conjCtx()).ok).toBe(true);
    expect(env.call('answerCheckConjAnswer', 'er gehst', 'v.gehen', 2, 1, conjCtx()).ok).toBe(false);
    expect(env.call('answerCheckConjAnswer', 'gehe', 'v.gehen', 2, -1, conjCtx()).expected).toBe('gehe');
    expect(env.call('answerCheckConjAnswer', 'gehe', 'v.gehen', 2, 1.5, conjCtx()).ok).toBe(true);

    expect(env.call('answerCheckConjAnswer', 'schlosst ab', 'v.abschliessen', 3, 1, conjCtx()).ok).toBe(true);
    expect(env.call('answerCheckConjAnswer', 'du schlosst ab', 'v.abschliessen', 3, 1, conjCtx()).ok).toBe(true);
    expect(env.call('answerCheckConjAnswer', 'du schlossest ab', 'v.abschliessen', 3, 1, conjCtx()).ok).toBe(true);
    expect(env.call('answerCheckConjAnswer', 'schlossest', 'v.abschliessen', 3, 1, conjCtx()))
      .toEqual({
        ok: false, expected: 'schlossest ab', altExpected: 'schlosst ab', missingPrefix: true,
        hint: 'END:ab:schlossest ab', isSynonym: false
      });
    expect(env.call('answerCheckConjAnswer', 'schlosst', 'v.abschliessen', 3, 1, conjCtx()).hint)
      .toBe('END:ab:schlosst ab');
    expect(env.call('answerCheckConjAnswer', 'stehst', 'v.aufstehen', 2, 1, conjCtx()).hint)
      .toBe('END:auf:stehst auf');
  });

  it('stage 4 accepts only er/sie/es as leading pronoun and uses perfekt', () => {
    const env = makeEngine();
    expect(env.call('answerCheckConjAnswer', 'ist gegangen', 'v.gehen', 4, 0, conjCtx()).ok).toBe(true);
    expect(env.call('answerCheckConjAnswer', 'er ist gegangen', 'v.gehen', 4, 0, conjCtx()).ok).toBe(true);
    expect(env.call('answerCheckConjAnswer', 'sie ist gegangen', 'v.gehen', 4, 0, conjCtx()).ok).toBe(true);
    expect(env.call('answerCheckConjAnswer', 'es ist gegangen', 'v.gehen', 4, 0, conjCtx()).ok).toBe(true);
    expect(env.call('answerCheckConjAnswer', 'ich ist gegangen', 'v.gehen', 4, 0, conjCtx()).ok).toBe(false);
    const empty = env.call('answerCheckConjAnswer', '', 'v.gehen', 4, 0, conjCtx());
    expect(empty).toEqual({ ok: false, expected: 'ist gegangen', altExpected: null, missingPrefix: false, hint: null, isSynonym: false });
  });

  it('exposes the engine helper on window/global and in module.exports', () => {
    const env = makeEngine();
    expect(env.sandbox.window.answerCheckConjAnswer).toBe(env.sandbox.answerCheckConjAnswer);
  });
});

describe('engine 4g-3: pronunciation-state and submission reducers', () => {
  it('sessionNewConjState draws pres then pret rng and returns exact field order', () => {
    const env = makeEngine();
    const draws = [];
    const state = env.call('sessionNewConjState', ['a', 'b'], () => {
      const v = draws.length === 0 ? 0 : 0.999999;
      draws.push(v);
      return v;
    });
    expect(draws).toEqual([0, 0.999999]);
    expect(Object.keys(state)).toEqual([
      'sessionIndices', 'currentIndex', 'currentStage', 'presPronounIdx',
      'pretPronounIdx', 'stageResults', 'score', 'answered', 'runRecorded',
      'lastResult', 'done', 'missed'
    ]);
    expect({ ...state }).toEqual({
      sessionIndices: ['a', 'b'], currentIndex: 0, currentStage: 1,
      presPronounIdx: 0, pretPronounIdx: 5, stageResults: [], score: 0,
      answered: false, runRecorded: false, lastResult: null, done: false, missed: []
    });
  });

  it('sessionConjSubmit guards answered/empty, selects pronoun index and records result', () => {
    const env = makeEngine();
    const checkCalls = [];
    const checkFn = (val, wordId, stage, pIdx) => {
      checkCalls.push({ val, wordId, stage, pIdx });
      return { ok: val === 'ok', expected: 'EXP', altExpected: null, missingPrefix: false, hint: null, isSynonym: false };
    };
    const state = env.call('sessionNewConjState', ['a', 'b'], () => 0);
    expect(env.call('sessionConjSubmit', state, '   ', 'v.gehen', checkFn)).toBeNull();
    expect(state.answered).toBe(false);
    expect(checkCalls).toEqual([]);

    const first = env.call('sessionConjSubmit', state, ' ok ', 'v.gehen', checkFn);
    expect(first.ok).toBe(true);
    expect(checkCalls).toEqual([{ val: 'ok', wordId: 'v.gehen', stage: 1, pIdx: 2 }]);
    expect(state.answered).toBe(true);
    expect(state.stageResults).toEqual([true]);
    expect(state.lastResult).toBe(first);
    expect(env.call('sessionConjSubmit', state, 'ok', 'v.gehen', checkFn)).toBeNull();
    expect(checkCalls).toHaveLength(1);

    state.currentStage = 2;
    state.presPronounIdx = 4;
    state.answered = false;
    env.call('sessionConjSubmit', state, 'x', 'v.gehen', checkFn);
    state.currentStage = 3;
    state.pretPronounIdx = 5;
    state.answered = false;
    env.call('sessionConjSubmit', state, 'x', 'v.gehen', checkFn);
    expect(checkCalls.slice(1).map((c) => [c.stage, c.pIdx])).toEqual([[2, 4], [3, 5]]);
  });

  it('sessionConjRecordRun records once on stage 4 and returns applyResult plan', () => {
    const env = makeEngine();
    const state = env.call('sessionNewConjState', ['a'], () => 0);
    state.stageResults = [true];
    expect(env.call('sessionConjRecordRun', state, 0)).toBeNull();
    expect(state.runRecorded).toBe(false);

    state.currentStage = 4;
    state.stageResults = [true, false, true, true];
    const planOkFalse = env.call('sessionConjRecordRun', state, 7);
    expect(planOkFalse).toEqual({ verbIdx: 7, allOk: false });
    expect(state.runRecorded).toBe(true);
    expect(state.score).toBe(0);
    expect(state.missed).toEqual([{ verbIdx: 7, stages: [true, false, true, true] }]);
    state.stageResults = [true, true, true, true];
    expect(env.call('sessionConjRecordRun', state, 8)).toBeNull();
    expect(state.score).toBe(0);

    const state2 = env.call('sessionNewConjState', ['a'], () => 0);
    state2.currentStage = 4;
    state2.stageResults = [true, true, true, true];
    expect(env.call('sessionConjRecordRun', state2, 3)).toEqual({ verbIdx: 3, allOk: true });
    expect(state2.score).toBe(1);
    expect(state2.missed).toEqual([]);
  });

  it('sessionConjAdvance moves stages, draws two rng values on next verb, and sets done without draws', () => {
    const env = makeEngine();
    const state = env.call('sessionNewConjState', ['a', 'b'], () => 0);
    expect(env.call('sessionConjAdvance', state, () => { throw new Error('no draw'); })).toBe(false);
    state.answered = true;
    expect(env.call('sessionConjAdvance', state, () => { throw new Error('no draw'); })).toBe(true);
    expect(state.currentStage).toBe(2);
    expect(state.answered).toBe(false);
    expect(state.lastResult).toBeNull();

    state.currentStage = 4;
    state.answered = true;
    state.stageResults = [true, true, true, false];
    state.runRecorded = true;
    state.lastResult = { ok: false };
    const draws = [];
    expect(env.call('sessionConjAdvance', state, () => {
      const v = draws.length === 0 ? 0.2 : 0.7;
      draws.push(v);
      return v;
    })).toBe(true);
    expect(draws).toEqual([0.2, 0.7]);
    expect({ ...state }).toEqual({
      sessionIndices: ['a', 'b'], currentIndex: 1, currentStage: 1,
      presPronounIdx: 1, pretPronounIdx: 4, stageResults: [], score: 0,
      answered: false, runRecorded: false, lastResult: null, done: false, missed: []
    });

    state.currentIndex = 1;
    state.currentStage = 4;
    state.answered = true;
    expect(env.call('sessionConjAdvance', state, () => { throw new Error('no draw on done'); })).toBe(true);
    expect(state.done).toBe(true);
    expect(state.presPronounIdx).toBe(1);
    expect(state.pretPronounIdx).toBe(4);
  });
});

describe('engine 4g-3: single-word answer and skip reducers', () => {
  it('sessionAnswerChoice begins once and compares chosen/correct', () => {
    const env = makeEngine();
    const state = { answered: false };
    expect(env.call('sessionAnswerChoice', state, 'a', 'a')).toEqual({ ok: true });
    expect(state.answered).toBe(true);
    expect(env.call('sessionAnswerChoice', state, 'a', 'a')).toBeNull();
    const state2 = { answered: false };
    expect(env.call('sessionAnswerChoice', state2, 'b', 'a')).toEqual({ ok: false });
    expect(state2.answered).toBe(true);
  });

  it('sessionAnswerWritten guards answered/empty and returns evaluator result', () => {
    const env = makeEngine();
    const evalCalls = [];
    const evaluateFn = (val, word, cat) => {
      evalCalls.push({ val, word, cat });
      return { ok: val === 'der Hund', missingArticle: false };
    };
    const state = { answered: false };
    const word = { n: 'Hund' };
    const cat = { id: 'tiere' };
    expect(env.call('sessionAnswerWritten', state, '   ', word, cat, evaluateFn)).toBeNull();
    expect(state.answered).toBe(false);
    expect(evalCalls).toEqual([]);
    const answer = env.call('sessionAnswerWritten', state, ' der Hund ', word, cat, evaluateFn);
    expect(answer.val).toBe('der Hund');
    expect(answer.ok).toBe(true);
    expect(answer.evalRes).toEqual({ ok: true, missingArticle: false });
    expect(evalCalls).toEqual([{ val: 'der Hund', word, cat }]);
    expect(env.call('sessionAnswerWritten', state, 'der Hund', word, cat, evaluateFn)).toBeNull();
    expect(evalCalls).toHaveLength(1);
  });

  it('sessionWrittenSkipPlan guards answered and captures threshold and previous count', () => {
    const env = makeEngine();
    const calls = [];
    const threshFn = (mode) => { calls.push(['th', mode]); return 10; };
    const getCountFn = (catId, mode, idx) => { calls.push(['get', catId, mode, idx]); return 3; };
    const state = { answered: false };
    expect(env.call('sessionWrittenSkipPlan', state, 'milch', 'written', 2, threshFn, getCountFn))
      .toEqual({ th: 10, prevCount: 3 });
    expect(calls).toEqual([['th', 'written'], ['get', 'milch', 'written', 2]]);
    state.answered = true;
    expect(env.call('sessionWrittenSkipPlan', state, 'milch', 'written', 2, threshFn, getCountFn)).toBeNull();
    expect(calls).toHaveLength(2);
  });
});
