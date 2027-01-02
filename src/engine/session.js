/*!
 * src/engine/session.js - review, quiz, flashcard, review-control and
 * conjugation session builders and pure state reducers (Stage 4g-2 / 4g-3,
 * extracted from index.html).
 * Classic script: top-level declarations are globals for the inline app script.
 * No DOM, window, storage, Date or Math.random is touched here; state, queues,
 * categories, content and callbacks are injected by the caller.
 */

const SESSION_DEPS = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
  ? (function(){
      const srsPure = require('../core/srs-pure.js');
      return { shuffle: srsPure.shuffle };
    })()
  : { get shuffle(){ return shuffle; } };

/* ---------- queue / pool builders ---------- */

function sessionBuildQuizQueue(cat, shuffleFn){
  const doShuffle = shuffleFn || SESSION_DEPS.shuffle;
  return doShuffle(cat.words.map((_,i)=>i));
}

function sessionBuildCatReviewQueue(cat, isMasteredFn, shuffleFn){
  const doShuffle = shuffleFn || SESSION_DEPS.shuffle;
  return doShuffle(cat.words
    .map((w,i)=>({ catId: cat.id, idx: i }))
    .filter(it => !(cat.words[it.idx] && cat.words[it.idx].id && isMasteredFn(cat.words[it.idx].id))));
}

function sessionBuildGlobalReviewQueue(pool, shuffleFn){
  const doShuffle = shuffleFn || SESSION_DEPS.shuffle;
  return doShuffle(pool);
}

// The difficult-words pool is already sorted hardest-first by difficultPool();
// it is deliberately not shuffled.
function sessionBuildDifficultReviewQueue(pool){
  return pool;
}

function sessionBuildSrsReviewQueue(pool, shuffleFn){
  const doShuffle = shuffleFn || SESSION_DEPS.shuffle;
  return doShuffle(pool);
}

function sessionBuildStarredReviewQueue(pool, isMasteredFn, shuffleFn){
  const doShuffle = shuffleFn || SESSION_DEPS.shuffle;
  return doShuffle(pool.filter(it => !(it.word && it.word.id && isMasteredFn(it.word.id))));
}

function sessionBuildFlashcardQueue(cat, shuffleFn){
  const doShuffle = shuffleFn || SESSION_DEPS.shuffle;
  return doShuffle(cat.words.map((w, idx) => ({ catId: cat.id, cat, idx, word: w })));
}

function sessionReviewTotalQ(queue, categories){
  return queue.reduce((sum, it) => {
    const c = categories.find(x => x.id === it.catId);
    return sum + (c.hasArticles ? 2 : 1);
  }, 0);
}

// new or lapsed words (box 1) are reviewed by multiple choice; words already in
// box 2 or higher are reviewed by typing.
function sessionSrsModeForItem(item){
  return item.box >= 2 ? 'written' : 'mcq';
}

/* ---------- answer / step reducers ---------- */

function sessionBeginAnswer(state){
  if(!state || state.answered) return false;
  state.answered = true;
  return true;
}

function sessionScoreAnswer(state, ok){
  if(!state) return false;
  if(ok) state.correct++; else state.wrongCount++;
  return true;
}

// Consume the lastOk flag recorded by applyResult (global/diff/SRS/starred
// flows) and advance to the next review step.
function sessionReviewAnswerStep(state, ok){
  if(!state || !state.answered) return false;
  sessionScoreAnswer(state, ok);
  state.pos++;
  state.answered = false;
  return true;
}

function sessionNextPosition(state){
  if(!state) return false;
  state.pos++;
  return true;
}

function sessionReviewStepStart(state){
  if(!state) return false;
  state.answered = false;
  return true;
}

// Category review "next": step 0 -> step 1 for noun categories, otherwise the
// next word (and back to step 0).
function sessionReviewNextStage(state, hasArticles){
  if(!state) return false;
  if(state.stage === 0 && hasArticles){
    state.stage = 1;
  } else {
    state.pos++;
    state.stage = 0;
  }
  return true;
}

// Advance after a step was skipped or mastered (bypasses the plural stage).
function sessionReviewAdvance(state, resetStage){
  if(!state) return false;
  state.pos++;
  if(resetStage) state.stage = 0;
  state.answered = false;
  return true;
}

function sessionReviewSkipStep(state, steps){
  if(!state || state.answered) return false;
  state.skipped = (state.skipped || 0) + steps;
  return true;
}

function sessionReviewMasteredToggle(state, steps, apply){
  if(!state || state.answered) return null;
  const plan = typeof apply === 'function' ? apply() : null;
  if(!plan) return null;
  state.masteredCount = (state.masteredCount || 0) + 1;
  state.skipped = (state.skipped || 0) + steps;
  return plan;
}

function sessionReviewMasteredUndo(restoreFn, plan){
  if(!plan || typeof restoreFn !== 'function') return false;
  restoreFn(plan.wid, plan.prev);
  return true;
}

function sessionFlashcardAnswer(state, ok){
  if(!state) return false;
  if(ok) state.known++; else state.repeated++;
  state.pos++;
  return true;
}

function sessionAnsweredTotal(total, skipped){
  return Math.max(0, total - (skipped || 0));
}

// Written-skip undo: only re-render when the learner is still on the exact
// same category written exercise; otherwise keep the current screen.
function sessionWrittenSkipUndoPlan(view, catId, mode, idx, exState){
  const stillSameExercise = view && view.screen === 'exercise' && view.catId === catId && view.mode === 'written' && (!exState || !exState.kind);
  return {
    stillSameExercise,
    nextExState: stillSameExercise ? { catId, mode, idx, answered: false } : null
  };
}

/* ---------- conjugation session reducers (Stage 4g-3) ---------- */

// Build a fresh conjugation run state. The two rng draws happen in literal
// property order (pres pronoun, then pret pronoun) and are part of the
// behavioural contract.
function sessionNewConjState(sessionIndices, rng){
  return {
    sessionIndices,
    currentIndex: 0,
    currentStage: 1,
    presPronounIdx: Math.floor(rng() * 6),
    pretPronounIdx: Math.floor(rng() * 6),
    stageResults: [],
    score: 0,
    answered: false,
    runRecorded: false,
    lastResult: null,
    done: false,
    missed: []
  };
}

// Score one conjugation stage: marks the stage answered, chooses the pronoun
// index for stages 2/3, runs the injected checker and records the result.
// Returns null for an already answered stage or empty input.
function sessionConjSubmit(state, inputVal, wordId, checkFn){
  if(!state || state.answered) return null;
  const val = (inputVal == null ? '' : String(inputVal)).trim();
  if(!val) return null;
  state.answered = true;
  const stage = state.currentStage;
  const pIdx = stage === 2 ? state.presPronounIdx : (stage === 3 ? state.pretPronounIdx : 2);
  const res = checkFn(val, wordId, stage, pIdx);
  state.stageResults.push(res.ok);
  state.lastResult = res;
  return res;
}

// Stage-4 run bookkeeping: records the run once, updates score/missed and
// returns the applyResult plan for the UI (null when not a stage-4 run or the
// run was already recorded).
function sessionConjRecordRun(state, verbIdx){
  if(!state || state.currentStage !== 4 || state.runRecorded) return null;
  state.runRecorded = true;
  const allOk = state.stageResults.length === 4 && state.stageResults.every(Boolean);
  if(allOk) state.score++;
  else state.missed.push({ verbIdx, stages: state.stageResults.slice() });
  return { verbIdx, allOk };
}

// Advance after an answered conjugation stage: next stage, next verb with two
// fresh pronoun rng draws and reset run fields, or done. Returns true when a
// transition happened.
function sessionConjAdvance(state, rng){
  if(!state || !state.answered) return false;
  if(state.currentStage < 4){
    state.currentStage++;
    state.answered = false;
    state.lastResult = null;
    return true;
  }
  if(state.currentIndex + 1 < state.sessionIndices.length){
    state.currentIndex++;
    state.currentStage = 1;
    state.presPronounIdx = Math.floor(rng() * 6);
    state.pretPronounIdx = Math.floor(rng() * 6);
    state.stageResults = [];
    state.answered = false;
    state.runRecorded = false;
    state.lastResult = null;
    return true;
  }
  state.done = true;
  return true;
}

/* ---------- single-word exercise answer / skip reducers (Stage 4g-3) ---------- */

// Choice modes (listen / mcq / article / plural): begin the answer once and
// compare the chosen option with the expected one. Returns null if already
// answered.
function sessionAnswerChoice(state, chosen, correct){
  if(!sessionBeginAnswer(state)) return null;
  return { ok: chosen === correct };
}

// Written mode: ignore already-answered states and empty input, mark answered
// and evaluate through the injected evaluator (evaluateWrittenAnswer).
function sessionAnswerWritten(state, inputVal, targetWord, category, evaluateFn){
  if(!state || state.answered) return null;
  const val = (inputVal == null ? '' : String(inputVal)).trim();
  if(!val) return null;
  state.answered = true;
  const evalRes = evaluateFn(val, targetWord, category);
  return { ok: evalRes.ok, evalRes, val };
}

// Written skip: guard already-answered, capture the threshold and the previous
// counter. The UI performs setWordCount/maybeUnlockMore/renderExercise/toast.
function sessionWrittenSkipPlan(state, catId, mode, idx, threshFn, getCountFn){
  if(!state || state.answered) return null;
  const th = threshFn(mode);
  const prevCount = getCountFn(catId, mode, idx);
  return { th, prevCount };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    buildQuizQueue: sessionBuildQuizQueue,
    buildCatReviewQueue: sessionBuildCatReviewQueue,
    buildGlobalReviewQueue: sessionBuildGlobalReviewQueue,
    buildDifficultReviewQueue: sessionBuildDifficultReviewQueue,
    buildSrsReviewQueue: sessionBuildSrsReviewQueue,
    buildStarredReviewQueue: sessionBuildStarredReviewQueue,
    buildFlashcardQueue: sessionBuildFlashcardQueue,
    reviewTotalQ: sessionReviewTotalQ,
    srsModeForItem: sessionSrsModeForItem,
    beginAnswer: sessionBeginAnswer,
    scoreAnswer: sessionScoreAnswer,
    reviewAnswerStep: sessionReviewAnswerStep,
    nextPosition: sessionNextPosition,
    reviewStepStart: sessionReviewStepStart,
    reviewNextStage: sessionReviewNextStage,
    reviewAdvance: sessionReviewAdvance,
    reviewSkipStep: sessionReviewSkipStep,
    reviewMasteredToggle: sessionReviewMasteredToggle,
    reviewMasteredUndo: sessionReviewMasteredUndo,
    flashcardAnswer: sessionFlashcardAnswer,
    answeredTotal: sessionAnsweredTotal,
    writtenSkipUndoPlan: sessionWrittenSkipUndoPlan,
    newConjState: sessionNewConjState,
    conjSubmit: sessionConjSubmit,
    conjRecordRun: sessionConjRecordRun,
    conjAdvance: sessionConjAdvance,
    answerChoice: sessionAnswerChoice,
    answerWritten: sessionAnswerWritten,
    writtenSkipPlan: sessionWrittenSkipPlan
  };
}
