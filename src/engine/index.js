/*!
 * src/engine/index.js - learning-engine composition root (Stage 4c skeleton).
 * Classic script: top-level declarations are globals for the inline app script.
 * Stage 4c exposes state + hydration only; commands/queries/events arrive later.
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

  return {
    state,
    store,
    categories,
    clock,
    rng,
    config,
    subscribe,
    emit,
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
