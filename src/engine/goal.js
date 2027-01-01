/*!
 * src/engine/goal.js - daily-goal normalisation and store-backed goal record
 * (Stage 4e-2, extracted from index.html).
 * Classic script: top-level declarations are globals for the inline app script.
 * No DOM, window, storage, Date or Math.random is touched here; the store port
 * is injected by the caller.
 */

function goalNormalizeDailyGoal(g){
  return Math.max(5, Math.min(200, Math.round(Number(g) || 20)));
}

function goalGetDailyGoalRecord(store){
  if(store && typeof store.loadDailyGoal === 'function') return store.loadDailyGoal();
  let target = 20;
  let updatedAt = '';
  if(store && typeof store.getDailyGoal === 'function'){
    try { target = store.getDailyGoal(); } catch(e){ target = 20; }
  }
  if(store && typeof store.getDailyGoalUpdatedAt === 'function'){
    try { updatedAt = store.getDailyGoalUpdatedAt(); } catch(e){ updatedAt = ''; }
  }
  return { target, updatedAt };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    normalizeDailyGoal: goalNormalizeDailyGoal,
    getDailyGoalRecord: goalGetDailyGoalRecord
  };
}
