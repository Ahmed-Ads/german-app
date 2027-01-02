/*!
 * src/engine/session.js - review, quiz, flashcard and review-control session
 * builders and pure state reducers (Stage 4g-2, extracted from index.html).
 * Classic script: top-level declarations are globals for the inline app script.
 * No DOM, window, storage, Date or Math.random is touched here; state, queues,
 * categories and callbacks are injected by the caller.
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
    writtenSkipUndoPlan: sessionWrittenSkipUndoPlan
  };
}
