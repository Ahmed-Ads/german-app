/*!
 * src/engine/stats.js - streak, activity accounting and daily-goal credit
 * (Stage 4e-2, extracted line-for-line from index.html).
 * Classic script: top-level declarations are globals for the inline app script.
 * No DOM, window, storage, Date or Math.random is touched here; the current
 * day, categories and the persistence hook are injected by the caller.
 */

const STATS_DEPS = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
  ? (function(){
      const config = require('./config.js');
      const ids = require('./ids.js');
      const dates = require('../core/dates.js');
      return {
        daysBetween: dates.daysBetween,
        threshFor: config.threshFor,
        PROGRESS_MODES: config.PROGRESS_MODES,
        resolveWordIdIn: ids.resolveWordIdIn
      };
    })()
  : {
      get daysBetween(){ return daysBetween; },
      get threshFor(){ return threshFor; },
      get PROGRESS_MODES(){ return PROGRESS_MODES; },
      get resolveWordIdIn(){ return resolveWordIdIn; }
    };

// The streak the learner should actually SEE right now — if it's been more
// than a day since their last recorded activity, the streak is broken even
// though we don't overwrite the stored number until they act again.
function statsDisplayStreak(state, today){
  const stats = state.stats;
  if(!stats.lastDate) return 0;
  const diff = STATS_DEPS.daysBetween(stats.lastDate, today);
  return diff <= 1 ? stats.current : 0;
}

// Call this on every answered question, anywhere in the app (normal
// practice modes, global review, difficult bank, quiz, section review).
function statsRecordActivity(state, ok, todayFn, onAnswered){
  const stats = state.stats;
  stats.totalAnswered = (stats.totalAnswered || 0) + 1;
  if(typeof onAnswered === 'function') onAnswered();
  if(ok) stats.totalCorrect = (stats.totalCorrect || 0) + 1;
  const today = typeof todayFn === 'function' ? todayFn() : todayFn;
  if(stats.lastDate !== today){
    if(stats.lastDate){
      const diff = STATS_DEPS.daysBetween(stats.lastDate, today);
      stats.current = (diff === 1) ? (stats.current || 0) + 1 : 1;
    } else {
      stats.current = 1;
    }
    stats.lastDate = today;
    stats.todayCount = 0;
    if(stats.current > (stats.longest || 0)) stats.longest = stats.current;
  }
}

function statsGetTodayCount(state, today){
  const stats = state.stats;
  if(!stats || stats.lastDate !== today) return 0;
  return stats.todayCount || 0;
}

function statsCreditMasteryIfNew(state, categories, catId, mode, idx, wid, th){
  if(typeof wid === 'number' && th === undefined){
    th = wid;
    wid = null;
  }
  const wordId = wid || STATS_DEPS.resolveWordIdIn(categories, catId, idx);
  if(!wordId) return false;
  const catProg = state.progress[catId];
  if(catProg){
    for(let i=0; i<STATS_DEPS.PROGRESS_MODES.length; i++){
      const m = STATS_DEPS.PROGRESS_MODES[i];
      if(m === mode) continue;
      const mProg = catProg[m];
      if(mProg && mProg.counts && (mProg.counts[wordId] || 0) >= STATS_DEPS.threshFor(m)){
        return false; // Already mastered in another mode; do not double count
      }
    }
  }
  state.stats.todayCount = (state.stats.todayCount || 0) + 1;
  return true;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    displayStreak: statsDisplayStreak,
    recordActivity: statsRecordActivity,
    getTodayCount: statsGetTodayCount,
    creditMasteryIfNew: statsCreditMasteryIfNew
  };
}
