/*!
 * src/engine/index.js - learning-engine composition root (Stage 4c skeleton).
 * Classic script: top-level declarations are globals for the inline app script.
 * Stage 4c exposed state + hydration; Stage 4d adds the SRS/starred commands
 * and queries through the injected store and clock. Stage 4e-1 adds the
 * progress and unlock commands/queries with their exact persistence points.
 * Stage 4e-2 adds stats, daily-goal, pool and scheduler commands/queries and
 * goal hydration. Stage 4f adds the applyResult transaction and
 * resetLearningState command.
 */

function createEngine(options){
  const opts = options || {};
  const store = opts.store || null;
  const categories = opts.categories || [];
  const clock = opts.clock || { nowMs: function(){ return 0; }, today: function(){ return ''; } };
  const rng = typeof opts.rng === 'function' ? opts.rng : function(){
    return (typeof Math !== 'undefined' && Math && typeof Math.random === 'function') ? Math.random() : 0;
  };
  const config = opts.config || { progressModes: [] };
  const state = createInitialState();
  const listeners = new Set();
  const hydrateProgressFn = hydrateProgress;
  const hydrateStatsFn = hydrateStats;
  const hydrateGoalFn = hydrateGoal;
  const hydrateStarredFn = hydrateStarred;
  const hydrateSrsFn = hydrateSrs;

  function nowToday(){
    return typeof clock.today === 'function' ? clock.today() : '';
  }

  function nowMs(){
    return typeof clock.nowMs === 'function' ? clock.nowMs() : 0;
  }

  function requestPersistNow(){
    if(typeof requestPersistentStorageOnce === 'function') return requestPersistentStorageOnce();
    if(typeof window !== 'undefined' && window && typeof window.requestPersistentStorageOnce === 'function'){
      return window.requestPersistentStorageOnce();
    }
  }

  function persistSrs(){
    if(store && typeof store.saveSrs === 'function') store.saveSrs(state.srs);
    if(store && typeof store.notifyChange === 'function') store.notifyChange();
  }

  function persistStarred(){
    if(store && typeof store.saveStarred === 'function') store.saveStarred(state.starred);
    if(store && typeof store.notifyChange === 'function') store.notifyChange();
  }

  function persistProgress(){
    if(store && typeof store.saveProgress === 'function') store.saveProgress(() => state.progress);
    if(store && typeof store.notifyChange === 'function') store.notifyChange();
  }

  function saveProgressOnly(){
    if(store && typeof store.saveProgress === 'function') store.saveProgress(() => state.progress);
  }

  function persistStats(){
    if(store && typeof store.saveStats === 'function') store.saveStats(() => state.stats);
    if(store && typeof store.notifyChange === 'function') store.notifyChange();
  }

  function subscribe(fn){
    if(typeof fn !== 'function') return function(){};
    listeners.add(fn);
    return function(){ listeners.delete(fn); };
  }

  function emit(event){
    for(const fn of Array.from(listeners)) fn(event);
  }

  function hydrateProgressState(parsed){
    state.progress = hydrateProgressFn(parsed, categories, config);
    return state.progress;
  }

  function hydrateStatsState(parsed){
    state.stats = hydrateStatsFn(parsed);
    return state.stats;
  }

  function hydrateGoalState(parsed){
    state.goal = hydrateGoalFn(parsed);
    return state.goal;
  }

  function hydrateStarredState(parsed){
    state.starred = hydrateStarredFn(parsed, categories);
    return state.starred;
  }

  function hydrateSrsState(parsed){
    const today = typeof clock.today === 'function' ? clock.today() : '';
    state.srs = hydrateSrsFn(parsed, categories, today);
    return state.srs;
  }

  function reset(){
    resetState(state);
    return state;
  }

  function snapshot(){
    return {
      progress: JSON.parse(JSON.stringify(state.progress || {})),
      stats: JSON.parse(JSON.stringify(state.stats || {})),
      starred: Array.from(state.starred || []).map(String).sort(),
      srs: JSON.parse(JSON.stringify(state.srs || {})),
      goal: { target: state.goal.target, updatedAt: state.goal.updatedAt }
    };
  }

  const commands = {
    updateSrs(catId, target, ok, mode){
      const changed = srsUpdate(state, categories, nowToday(), catId, target, ok, mode);
      if(changed) persistSrs();
    },
    setMastered(catId, idx){
      if(!resolveWordIdIn(categories, catId, idx)) return null;
      const prev = srsSetMastered(state, categories, nowToday(), catId, idx);
      persistSrs();
      return prev;
    },
    restoreMastered(wid, prev, opts){
      if(!wid) return;
      srsRestoreMastered(state, nowToday(), wid, prev, opts);
      persistSrs();
    },
    toggleStar(catId, target){
      if(!resolveWordIdIn(categories, catId, target)) return null;
      const active = starredToggle(state, categories, catId, target);
      persistStarred();
      return active;
    },
    ensureProgress(catId, mode){
      return progressEnsure(state, categories, catId, mode);
    },
    setWordCount(catId, mode, target, val){
      if(!progressSetWordCount(state, categories, catId, mode, target, val)) return;
      persistProgress();
    },
    reinforceWord(catId, idx){
      if(unlocksReinforceWord(state, categories, catId, idx)) saveProgressOnly();
    },
    reinforcePlural(catId, idx){
      if(unlocksReinforcePlural(state, categories, catId, idx)) saveProgressOnly();
    },
    maybeUnlockMore(catId, mode){
      unlocksMaybeUnlockMore(state, categories, catId, mode);
    },
    recordActivity(ok){
      statsRecordActivity(state, ok, nowToday, requestPersistNow);
      persistStats();
    },
    creditMasteryIfNew(catId, mode, idx, wid, th){
      const credited = statsCreditMasteryIfNew(state, categories, catId, mode, idx, wid, th);
      if(!credited) return false;
      persistStats();
      emit({ type: 'goalProgress', catId: catId, mode: mode, idx: idx });
      return true;
    },
    applyResult(catId, mode, idx, ok, opts){
      return transactionsApplyResult({ commands, queries, emit }, catId, mode, idx, ok, opts);
    },
    resetLearningState(){
      return reset();
    },
    setDailyGoal(g, preserveTimestamp = false, customTimestamp = null){
      const clamped = goalNormalizeDailyGoal(g);
      let goalUpdatedAt = state.goal.updatedAt;
      if(customTimestamp !== null){
        goalUpdatedAt = customTimestamp || '';
        if(store && typeof store.saveDailyGoal === 'function'){
          store.saveDailyGoal(clamped, undefined, { customTimestamp });
        }
      } else if(!preserveTimestamp){
        goalUpdatedAt = new Date(nowMs()).toISOString();
        if(store && typeof store.saveDailyGoal === 'function'){
          store.saveDailyGoal(clamped, goalUpdatedAt);
        }
      } else {
        if(store && typeof store.saveDailyGoal === 'function'){
          store.saveDailyGoal(clamped, undefined, { preserveTimestamp: true });
        }
      }
      state.goal.target = clamped;
      state.goal.updatedAt = goalUpdatedAt;
      return clamped;
    }
  };

  const queries = {
    isStarred(catId, target){
      return starredIsStarred(state, categories, catId, target);
    },
    starredPool(){
      return starredPoolEntries(state, categories);
    },
    isMastered(wid){
      return srsIsMastered(state, wid);
    },
    masteredSrsEntries(){
      return srsMasteredEntries(state, categories);
    },
    srsDuePool(){
      return srsDuePoolEntries(state, categories, nowToday());
    },
    getWordCount(catId, mode, target){
      return progressGetWordCount(state, categories, catId, mode, target);
    },
    computeMasteredCount(){
      return progressComputeMasteredCount(state, categories);
    },
    coreDone(catId, mode){
      return progressCoreDone(state, categories, catId, mode);
    },
    unlockedIndices(catId, mode){
      return unlocksUnlockedIndices(state, categories, catId, mode);
    },
    activeIndices(catId, mode){
      return unlocksActiveIndices(state, categories, catId, mode);
    },
    masteredUnlockedIndices(catId, mode){
      return unlocksMasteredUnlockedIndices(state, categories, catId, mode);
    },
    categoryProgressPct(catId, mode){
      return progressCategoryProgressPct(state, categories, catId, mode);
    },
    wordIsMastered(cat, w){
      return progressWordIsMastered(state, cat, w);
    },
    computeArticleMastery(){
      return progressComputeArticleMastery(state, categories);
    },
    displayStreak(){
      return statsDisplayStreak(state, nowToday());
    },
    getTodayCount(){
      return statsGetTodayCount(state, nowToday());
    },
    getDailyGoalRecord(){
      return goalGetDailyGoalRecord(store);
    },
    learnedPool(){
      return poolsLearnedPool(state, categories);
    },
    difficultPool(mode){
      return poolsDifficultPool(state, categories, mode);
    },
    pickQuestionIndex(catId, mode, lastIdx){
      return schedulerPickQuestionIndex(state, categories, catId, mode, lastIdx, rng);
    },
    getVerbConjPool(){
      return schedulerGetVerbConjPool(state, categories);
    },
    selectConjSession(pool, getCountFn, maxCount = 10){
      return schedulerSelectConjSession(state, categories, pool, getCountFn, maxCount, rng);
    },
    computeConjMasteredCount(){
      return schedulerComputeConjMasteredCount(state, categories);
    }
  };

  return {
    state,
    store,
    categories,
    clock,
    rng,
    config,
    subscribe,
    emit,
    commands,
    queries,
    hydrateProgress: hydrateProgressState,
    hydrateStats: hydrateStatsState,
    hydrateGoal: hydrateGoalState,
    hydrateStarred: hydrateStarredState,
    hydrateSrs: hydrateSrsState,
    reset,
    snapshot
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { createEngine };
}
