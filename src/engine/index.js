/*!
 * src/engine/index.js - learning-engine composition root (Stage 4c skeleton).
 * Classic script: top-level declarations are globals for the inline app script.
 * Stage 4c exposed state + hydration; Stage 4d adds the SRS/starred commands
 * and queries through the injected store and clock.
 */

function createEngine(options){
  const opts = options || {};
  const store = opts.store || null;
  const categories = opts.categories || [];
  const clock = opts.clock || { nowMs: function(){ return 0; }, today: function(){ return ''; } };
  const rng = typeof opts.rng === 'function' ? opts.rng : function(){ return 0; };
  const config = opts.config || { progressModes: [] };
  const state = createInitialState();
  const listeners = new Set();
  const hydrateProgressFn = hydrateProgress;
  const hydrateStatsFn = hydrateStats;
  const hydrateStarredFn = hydrateStarred;
  const hydrateSrsFn = hydrateSrs;

  function nowToday(){
    return typeof clock.today === 'function' ? clock.today() : '';
  }

  function persistSrs(){
    if(store && typeof store.saveSrs === 'function') store.saveSrs(state.srs);
    if(store && typeof store.notifyChange === 'function') store.notifyChange();
  }

  function persistStarred(){
    if(store && typeof store.saveStarred === 'function') store.saveStarred(state.starred);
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
    hydrateStarred: hydrateStarredState,
    hydrateSrs: hydrateSrsState,
    reset,
    snapshot
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { createEngine };
}
