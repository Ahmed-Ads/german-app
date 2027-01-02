/**
 * tests/session_g3_characterization.test.js
 *
 * Stage 4g-3 characterization tests for branches of conjugation answering,
 * conjugation session advance/scoring, single-word exercise answering and
 * written skip/undo that are NOT exercised by the frozen 4g-1 golden traces.
 *
 * Green on unchanged production and green after extraction; no frozen fixture
 * is modified or regenerated here.
 */
import { describe, it, expect } from 'vitest';
import {
  createSessionEnv,
  executeStep,
  applySetupOp,
  sessionSnapshot,
  hashSessionState,
  stableStringify
} from './helpers/session-harness.js';

function makeEnv(seed = 1) {
  const env = createSessionEnv({ seed });
  env.flushShortTimers(1000);
  env.closeTransientUI();
  env.resetStepLogs();
  return env;
}

function step(env, action) {
  env.resetStepLogs();
  executeStep(env, action, { lastPick: new Map(), mastered: new Map() });
  env.flushShortTimers(1000);
}

function setupOps(env, ops) {
  for (const op of ops) applySetupOp(env, op, { lastPick: new Map(), mastered: new Map() });
  env.flushShortTimers(1000);
  env.closeTransientUI();
  env.resetStepLogs();
}

function calls(env, prefix) {
  return env.callLog.filter((entry) => typeof entry === 'string' && entry.startsWith(prefix));
}

const CONJ_SETUP = [
  'W|mcq|verben|0|1|0',
  'W|mcq|verben|64|1|0',
  'W|mcq|verben|10|1|0',
  'W|conj|verben|0|0|0',
  'W|conj|verben|64|1|0',
  'W|conj|verben|10|2|0'
];

function conjEnv(seed = 1090) {
  const env = makeEnv(seed);
  setupOps(env, CONJ_SETUP);
  step(env, 'R|free|conj');
  return env;
}

function conjCurrent(env) {
  const cs = env.sandbox.conjState;
  const cat = env.categories.find((c) => c.id === 'verben');
  const w = cat.words[cs.sessionIndices[cs.currentIndex]];
  const vf = env.sandbox.VERB_FORMS[w.id];
  let expected;
  if (cs.currentStage === 1) expected = w.n;
  else if (cs.currentStage === 2) expected = vf.pres[cs.presPronounIdx];
  else if (cs.currentStage === 3) expected = vf.pret[cs.pretPronounIdx];
  else expected = vf.perfekt;
  return { cs, cat, w, vf, expected };
}

function answerConj(env, value) {
  const input = env.sandbox.document.getElementById('conjIn');
  input.value = value === undefined ? conjCurrent(env).expected : value;
  step(env, 'ENTER');
}

function answerVerbCorrect(env) {
  for (let s = 1; s <= 4; s++) {
    expect(conjCurrent(env).cs.currentStage).toBe(s);
    answerConj(env);
    if (s < 4) step(env, 'NEXT');
  }
}

function currentWritten(env) {
  const ex = env.sandbox.exState;
  const cat = env.categories.find((c) => c.id === ex.catId);
  const w = cat.words[ex.idx];
  return { ex, cat, w, text: (cat.hasArticles && w.a ? w.a + ' ' : '') + w.n };
}

describe('4g-3 characterization: checkConjAnswer uncovered branches', () => {
  it('stage 3 altExpected (pretDuAlt) exact match and missing-separable-prefix hint for abschliessen', () => {
    const env = makeEnv(11);
    const check = env.sandbox.checkConjAnswer;

    const primaryMissing = check('schlossest', 'verben.abschliessen', 3, 1);
    expect(primaryMissing.ok).toBe(false);
    expect(primaryMissing.expected).toBe('schlossest ab');
    expect(primaryMissing.altExpected).toBe('schlosst ab');
    expect(primaryMissing.missingPrefix).toBe(true);
    expect(primaryMissing.hint).toContain('«ab»');
    expect(primaryMissing.hint).toContain('(مثال: schlossest ab).');

    const altMissing = check('schlosst', 'verben.abschliessen', 3, 1);
    expect(altMissing.ok).toBe(false);
    expect(altMissing.missingPrefix).toBe(true);
    expect(altMissing.hint).toContain('«ab»');
    expect(altMissing.hint).toContain('(مثال: schlosst ab).');

    expect(check('schlossest ab', 'verben.abschliessen', 3, 1).ok).toBe(true);
    expect(check('schlosst ab', 'verben.abschliessen', 3, 1).ok).toBe(true);
    expect(check('du schlosst ab', 'verben.abschliessen', 3, 1).ok).toBe(true);
    expect(check('du schlosst', 'verben.abschliessen', 3, 1).missingPrefix).toBe(true);
    expect(check('du schlosst', 'verben.abschliessen', 3, 1).hint).toContain('(مثال: schlosst ab).');

    const wrongPronoun = check('ich schlosst ab', 'verben.abschliessen', 3, 1);
    expect(wrongPronoun).toEqual({
      ok: false,
      expected: 'schlossest ab',
      altExpected: 'schlosst ab',
      missingPrefix: false,
      hint: null,
      isSynonym: false
    });
  });

  it('stage 4 rejects a leading pronoun outside er/sie/es and accepts all three allowed pronouns', () => {
    const env = makeEnv(12);
    const check = env.sandbox.checkConjAnswer;
    expect(check('er ist gewesen', 'verben.sein', 4, 2).ok).toBe(true);
    expect(check('sie ist gewesen', 'verben.sein', 4, 2).ok).toBe(true);
    expect(check('es ist gewesen', 'verben.sein', 4, 2).ok).toBe(true);
    expect(check('wir ist gewesen', 'verben.sein', 4, 2).ok).toBe(false);
    expect(check('ich ist gewesen', 'verben.sein', 4, 2)).toEqual({
      ok: false,
      expected: 'ist gewesen',
      altExpected: null,
      missingPrefix: false,
      hint: null,
      isSynonym: false
    });
  });

  it('stages 2 and 3 missing-prefix hints, invalid pronoun index fallback and empty/unknown stage inputs', () => {
    const env = makeEnv(13);
    const check = env.sandbox.checkConjAnswer;

    const stage2Hint = check('stehst', 'verben.aufstehen', 2, 1);
    expect(stage2Hint.ok).toBe(false);
    expect(stage2Hint.missingPrefix).toBe(true);
    expect(stage2Hint.hint).toContain('«auf»');
    expect(stage2Hint.hint).toContain('(مثال: stehst auf).');

    const stage3Hint = check('standest', 'verben.aufstehen', 3, 1);
    expect(stage3Hint.ok).toBe(false);
    expect(stage3Hint.missingPrefix).toBe(true);
    expect(stage3Hint.hint).toContain('«auf»');
    expect(stage3Hint.hint).toContain('(مثال: standest auf).');

    expect(check('bin', 'verben.sein', 2, -1).expected).toBe('bin');
    expect(check('bin', 'verben.sein', 2, -1).ok).toBe(true);
    expect(check('bin', 'verben.sein', 2, 1.5).ok).toBe(true);
    expect(check('bin', 'verben.sein', 2, 6).ok).toBe(true);

    expect(check('   ', 'verben.sein', 1, 0)).toEqual({
      ok: false,
      expected: 'sein',
      altExpected: null,
      missingPrefix: false,
      hint: null,
      isSynonym: false
    });

    expect(check('sein', 'verben.sein', 5, 0)).toEqual({
      ok: false,
      expected: '',
      altExpected: null,
      missingPrefix: false,
      hint: null,
      isSynonym: false
    });

    const leadingNonPronoun = check('der ist gewesen', 'verben.sein', 4, 2);
    expect(leadingNonPronoun.ok).toBe(false);
    expect(leadingNonPronoun.missingPrefix).toBe(false);
  });

  it('handles verb forms with missing pres/pret/perfekt arrays or fields defensively', () => {
    const env = makeEnv(14);
    const original = env.sandbox.VERB_FORMS['verben.sein'];
    try {
      env.sandbox.VERB_FORMS['verben.sein'] = {
        level: 'A1', sep: null, aux: 'sein',
        pres: null, pret: null, pp: null, perfekt: null, pretDuAlt: null
      };
      const check = env.sandbox.checkConjAnswer;
      expect(check('x', 'verben.sein', 2, 0)).toEqual({
        ok: false, expected: '', altExpected: null, missingPrefix: false, hint: null, isSynonym: false
      });
      expect(check('x', 'verben.sein', 3, 1)).toEqual({
        ok: false, expected: '', altExpected: null, missingPrefix: false, hint: null, isSynonym: false
      });
      expect(check('x', 'verben.sein', 4, 2)).toEqual({
        ok: false, expected: '', altExpected: null, missingPrefix: false, hint: null, isSynonym: false
      });
    } finally {
      env.sandbox.VERB_FORMS['verben.sein'] = original;
    }
  });
});

describe('4g-3 characterization: newConjState draw order and shape', () => {
  it('draws exactly two RNG values (pres then pret) and returns the full state shape', () => {
    const env = makeEnv(15);
    env.resetStepLogs();
    const state = env.call('newConjState', ['a', 'b']);
    const draws = env.rngLog.slice();
    expect(draws).toHaveLength(2);
    expect(Object.keys(state)).toEqual([
      'sessionIndices', 'currentIndex', 'currentStage', 'presPronounIdx',
      'pretPronounIdx', 'stageResults', 'score', 'answered', 'runRecorded',
      'lastResult', 'done', 'missed'
    ]);
    expect(state).toEqual({
      sessionIndices: ['a', 'b'],
      currentIndex: 0,
      currentStage: 1,
      presPronounIdx: Math.floor(draws[0] * 6),
      pretPronounIdx: Math.floor(draws[1] * 6),
      stageResults: [],
      score: 0,
      answered: false,
      runRecorded: false,
      lastResult: null,
      done: false,
      missed: []
    });
  });
});

describe('4g-3 characterization: renderConjExercise uncovered branches', () => {
  it('ignores empty/whitespace submits without marking answered or calling side effects', () => {
    const env = conjEnv();
    const before = stableStringify(sessionSnapshot(env));
    const input = env.sandbox.document.getElementById('conjIn');

    input.value = '   ';
    step(env, 'ENTER');
    expect(stableStringify(sessionSnapshot(env))).toBe(before);
    expect(env.sandbox.conjState.answered).toBe(false);
    expect(calls(env, 'fn:applyResult')).toEqual([]);
    expect(calls(env, 'speak:')).toEqual([]);

    input.value = '';
    env.resetStepLogs();
    env.sandbox.document.getElementById('conjSub').click();
    env.flushShortTimers(1000);
    expect(stableStringify(sessionSnapshot(env))).toBe(before);
    expect(calls(env, 'fn:applyResult')).toEqual([]);
    expect(calls(env, 'speak:')).toEqual([]);
  });

  it('ignores a repeated submit after the stage was already answered', () => {
    const env = conjEnv();
    const expected = conjCurrent(env).expected;
    answerConj(env, expected);
    expect(calls(env, 'fn:applyResult')).toEqual([]);
    expect(calls(env, 'speak:')).toHaveLength(1);
    expect(env.sandbox.conjState.stageResults).toEqual([true]);

    const before = stableStringify(sessionSnapshot(env));
    const input = env.sandbox.document.getElementById('conjIn');
    input.value = expected;
    step(env, 'ENTER');
    expect(stableStringify(sessionSnapshot(env))).toBe(before);
    expect(env.sandbox.conjState.stageResults).toEqual([true]);
    expect(calls(env, 'fn:applyResult')).toEqual([]);
    expect(calls(env, 'speak:')).toEqual([]);

    env.sandbox.document.getElementById('conjSub').click();
    env.flushShortTimers(1000);
    expect(stableStringify(sessionSnapshot(env))).toBe(before);
  });

  it('ignores NEXT before answering and a second synchronous click on the old next button', () => {
    const env = conjEnv();
    const before = stableStringify(sessionSnapshot(env));
    step(env, 'NEXT');
    expect(stableStringify(sessionSnapshot(env))).toBe(before);
    expect(env.rngLog).toEqual([]);

    answerConj(env);
    const oldNext = env.sandbox.document.getElementById('nextBtn');
    env.resetStepLogs();
    oldNext.click();
    oldNext.click();
    env.flushShortTimers(1000);
    expect(env.sandbox.conjState.currentStage).toBe(2);
    expect(env.sandbox.conjState.answered).toBe(false);
    expect(env.rngLog).toEqual([]);
  });

  it('records a missed verb when stage 4 itself is wrong, with applyResult before speak', () => {
    const env = conjEnv();
    for (let s = 1; s <= 3; s++) {
      answerConj(env);
      step(env, 'NEXT');
    }
    answerConj(env, 'zzz falsch');
    const cs = env.sandbox.conjState;
    expect(cs.stageResults).toEqual([true, true, true, false]);
    expect(cs.score).toBe(0);
    expect(cs.runRecorded).toBe(true);
    expect(cs.missed).toEqual([
      { verbIdx: cs.sessionIndices[0], stages: [true, true, true, false] }
    ]);
    expect(calls(env, 'fn:applyResult')).toHaveLength(1);
    expect(calls(env, 'speak:')).toHaveLength(1);
    const log = env.callLog;
    expect(log.indexOf('fn:applyResult')).toBeGreaterThanOrEqual(0);
    expect(log.indexOf('fn:applyResult')).toBeLessThan(log.indexOf('speak:zzz falsch') === -1
      ? log.findIndex((entry) => entry.startsWith('speak:'))
      : log.indexOf('speak:zzz falsch'));
  });

  it('records the run on stage-4 submit before BACK resets the transition state', () => {
    const env = conjEnv();
    const verbIdx = env.sandbox.conjState.sessionIndices[0];
    const beforeCount = env.call('getWordCount', 'verben', 'conj', verbIdx);
    answerVerbCorrect(env);
    expect(calls(env, 'fn:applyResult')).toHaveLength(1);
    expect(calls(env, 'speak:')).toHaveLength(1);
    const log = env.callLog;
    expect(log.indexOf('fn:applyResult')).toBeLessThan(log.findIndex((entry) => entry.startsWith('speak:')));
    const countAfterSubmit = env.call('getWordCount', 'verben', 'conj', verbIdx);
    expect(countAfterSubmit).toBe(Math.min(env.call('threshFor', 'conj'), beforeCount + 1));

    step(env, 'CLICK|#backBtn');
    expect(env.sandbox.conjState).toBe(null);
    expect(env.call('getWordCount', 'verben', 'conj', verbIdx)).toBe(countAfterSubmit);
  });

  it('does not re-record a stage-4 run when answered is cleared after runRecorded is already true', () => {
    const env = conjEnv();
    answerVerbCorrect(env);
    const cs = env.sandbox.conjState;
    const scoreBefore = cs.score;
    const missedBefore = JSON.stringify(cs.missed);
    const resultsBefore = cs.stageResults.length;
    env.run('conjState.answered = false;', 'test:reset-answered');
    const input = env.sandbox.document.getElementById('conjIn');
    input.value = conjCurrent(env).expected;
    step(env, 'ENTER');
    expect(cs.stageResults.length).toBe(resultsBefore + 1);
    expect(cs.score).toBe(scoreBefore);
    expect(JSON.stringify(cs.missed)).toBe(missedBefore);
    expect(calls(env, 'fn:applyResult')).toEqual([]);
    expect(calls(env, 'speak:')).toHaveLength(1);
  });

  it('creates a fresh state when sessionIndices is empty or null and tolerates non-array missed on the done screen', () => {
    const env = conjEnv();
    for (const bad of ['[]', 'null']) {
      const old = env.sandbox.conjState;
      env.run(`conjState.sessionIndices = ${bad};`, 'test:bad-indices');
      env.call('renderConjExercise');
      env.flushShortTimers(1000);
      const next = env.sandbox.conjState;
      expect(next).not.toBe(old);
      expect(Array.isArray(next.sessionIndices)).toBe(true);
      expect(next.sessionIndices.length).toBeGreaterThan(0);
      expect(next.currentStage).toBe(1);
      expect(next.answered).toBe(false);
    }

    env.run('conjState.done = true; conjState.missed = null;', 'test:bad-missed');
    env.call('renderConjExercise');
    const app = env.sandbox.document.getElementById('app');
    expect(app.innerHTML).toContain('اكتملت الجولة!');
    expect(env.sandbox.document.getElementById('conjRetryMissedBtn')).toBeNull();
  });
});

describe('4g-3 characterization: renderQuestion uncovered branches', () => {
  it('written mode ignores empty/whitespace and repeated answered submits', () => {
    const env = makeEnv(1084);
    step(env, 'R|cat|milch|written');
    const { ex, text } = currentWritten(env);
    const input = env.sandbox.document.getElementById('wIn');

    input.value = '   ';
    step(env, 'ENTER');
    expect(ex.answered).toBe(false);
    expect(calls(env, 'fn:applyResult')).toEqual([]);
    expect(calls(env, 'speak:')).toEqual([]);

    input.value = '';
    env.resetStepLogs();
    env.sandbox.document.getElementById('wSub').click();
    env.flushShortTimers(1000);
    expect(ex.answered).toBe(false);

    input.value = text;
    step(env, 'ENTER');
    expect(ex.answered).toBe(true);
    expect(calls(env, 'fn:applyResult')).toHaveLength(1);
    expect(calls(env, 'speak:')).toHaveLength(1);
    const afterAnswer = hashSessionState(env);

    input.value = text;
    step(env, 'ENTER');
    expect(hashSessionState(env)).toBe(afterAnswer);
    expect(calls(env, 'fn:applyResult')).toEqual([]);
    expect(calls(env, 'speak:')).toEqual([]);

    env.sandbox.document.getElementById('wSub').click();
    env.flushShortTimers(1000);
    expect(hashSessionState(env)).toBe(afterAnswer);
  });

  it('written mode wrong non-empty answer scores false without the missing-article note', () => {
    const env = makeEnv(1084);
    step(env, 'R|cat|milch|written');
    const { ex } = currentWritten(env);
    const input = env.sandbox.document.getElementById('wIn');
    input.value = 'zzz falsch';
    step(env, 'ENTER');
    expect(ex.answered).toBe(true);
    expect(calls(env, 'fn:applyResult')).toHaveLength(1);
    expect(calls(env, 'speak:')).toHaveLength(1);
    expect(env.call('getWordCount', 'milch', 'written', ex.idx)).toBe(0);
  });

  it('written mode accepts a verb synonym and shows the synonym feedback note', () => {
    const env = makeEnv(1);
    const cat = env.categories.find((c) => c.id === 'verben');
    const idx = cat.words.findIndex((w) => w.n === 'gehen');
    const w = cat.words[idx];
    env.setView({ screen: 'exercise', catId: 'verben', mode: 'written' });
    env.sandbox.app.innerHTML = '<div id="qzone"></div>';
    env.run(`exState = { catId: 'verben', mode: 'written', idx: ${idx}, answered: false };`, 'test:exstate');
    env.resetStepLogs();
    env.call('renderQuestion', cat, 'written', idx, w);
    env.flushShortTimers(1000);
    env.resetStepLogs();

    const input = env.sandbox.document.getElementById('wIn');
    input.value = 'laufen';
    step(env, 'ENTER');
    expect(env.sandbox.exState.answered).toBe(true);
    expect(calls(env, 'fn:applyResult')).toHaveLength(1);
    const fb = env.sandbox.document.getElementById('fb');
    expect(fb.innerHTML).toContain('مقبول أيضاً');
    expect(fb.innerHTML).toContain('gehen');
    expect(env.call('getWordCount', 'verben', 'written', idx)).toBe(1);
  });

  it('written skip button is ignored once the word is answered', () => {
    const env = makeEnv(1084);
    step(env, 'R|cat|milch|written');
    const { ex, text } = currentWritten(env);
    const input = env.sandbox.document.getElementById('wIn');
    input.value = text;
    step(env, 'ENTER');
    expect(ex.answered).toBe(true);
    const idx = ex.idx;
    expect(env.call('getWordCount', 'milch', 'written', idx)).toBe(1);

    step(env, 'WORDSKIP');
    expect(env.call('getWordCount', 'milch', 'written', idx)).toBe(1);
    expect(calls(env, 'actionToast:')).toEqual([]);
    expect(calls(env, 'fn:setWordCount')).toEqual([]);
  });

  it('written skip undo restores the counter but does not re-render after leaving the exercise', () => {
    const env = makeEnv(1084);
    step(env, 'R|cat|milch|written');
    const { ex } = currentWritten(env);
    const idx = ex.idx;
    expect(env.call('getWordCount', 'milch', 'written', idx)).toBe(0);

    step(env, 'WORDSKIP');
    expect(env.call('getWordCount', 'milch', 'written', idx)).toBe(env.call('threshFor', 'written'));
    expect(env.sandbox.document.getElementById('appActionToast')).not.toBeNull();

    env.setView({ screen: 'home', catId: null, mode: null });
    const appBefore = env.sandbox.app.innerHTML;
    const exBefore = stableStringify(sessionSnapshot(env).exState);
    step(env, 'UNDO');

    expect(env.call('getWordCount', 'milch', 'written', idx)).toBe(0);
    expect(calls(env, 'fn:setWordCount')).toHaveLength(1);
    expect(calls(env, 'fn:maybeUnlockMore')).toEqual([]);
    expect(calls(env, 'toast:')).toContain('toast:تم استعادة التقدم');
    expect(env.sandbox.app.innerHTML).toBe(appBefore);
    expect(stableStringify(sessionSnapshot(env).exState)).toBe(exBefore);
  });

  it('choice modes ignore clicks on options after the first answer', () => {
    const cases = [
      ['mcq', 'jahreszeiten', 2001],
      ['article', 'milch', 2002],
      ['plural', 'obst', 2003],
      ['listen', 'jahreszeiten', 2004]
    ];
    for (const [mode, catId, seed] of cases) {
      const env = makeEnv(seed);
      step(env, `R|cat|${catId}|${mode}`);
      step(env, 'OPT|ok');
      expect(calls(env, 'fn:applyResult'), mode).toHaveLength(1);
      expect(calls(env, 'speak:').length, mode).toBeGreaterThanOrEqual(1);
      expect(env.sandbox.exState.answered, mode).toBe(true);

      const opts = env.sandbox.document.getElementById('qzone').querySelectorAll('.opt');
      env.resetStepLogs();
      opts[0].click();
      env.flushShortTimers(1000);
      expect(calls(env, 'fn:applyResult'), mode + ' second click').toEqual([]);
      expect(calls(env, 'speak:'), mode + ' second click').toEqual([]);
    }
  });
});
