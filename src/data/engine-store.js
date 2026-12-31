/*!
 * src/data/engine-store.js - legacy EngineStore adapter (Stage 4c).
 * Owns every storage key, debounce timer and reset-key removal for progress,
 * stats, starred, SRS and the daily goal. window.storage / appStorage are read
 * at call time, never captured when the adapter is created.
 */

function createLegacyEngineStore(){
  let progressSaveTimer = null;
  let statsSaveTimer = null;

  function getAppStorage(){
    if(typeof appStorage !== 'undefined' && appStorage) return appStorage;
    if(typeof window !== 'undefined' && window && window.appStorage) return window.appStorage;
    return null;
  }

  function getWindowStorage(){
    if(typeof window !== 'undefined' && window && window.storage) return window.storage;
    return null;
  }

  function requestPersist(){
    if(typeof requestPersistentStorageOnce === 'function') return requestPersistentStorageOnce();
    if(typeof window !== 'undefined' && window && typeof window.requestPersistentStorageOnce === 'function'){
      return window.requestPersistentStorageOnce();
    }
  }

  async function readProgress(){
    try {
      const storage = getWindowStorage();
      if(!storage || typeof storage.get !== 'function') return null;
      const res = await storage.get(PROGRESS_KEY, false);
      if(res && res.value){
        try {
          return JSON.parse(res.value);
        } catch(e){
          return null;
        }
      }
      return null;
    } catch(e){
      return null;
    }
  }

  async function readStats(){
    try {
      const storage = getWindowStorage();
      if(!storage || typeof storage.get !== 'function') return null;
      const res = await storage.get(STATS_KEY, false);
      if(res && res.value){
        try {
          return JSON.parse(res.value);
        } catch(e){
          return null;
        }
      }
      return null;
    } catch(e){
      return null;
    }
  }

  function readStarred(){
    try {
      const s = getAppStorage();
      if(!s) return null;
      const raw = s.get(STARRED_KEY) || '[]';
      return JSON.parse(raw);
    } catch(e){
      return null;
    }
  }

  function readSrs(){
    try {
      const s = getAppStorage();
      if(!s) return null;
      const raw = s.get(SRS_KEY) || '{}';
      return JSON.parse(raw);
    } catch(e){
      return null;
    }
  }

  function readDailyGoalUpdatedAt(){
    try {
      return getAppStorage().get(DAILY_GOAL_UPDATED_AT_KEY) || '';
    } catch(e){ return ''; }
  }

  function writeDailyGoalUpdatedAt(ts){
    try {
      const s = getAppStorage();
      if(s) s.set(DAILY_GOAL_UPDATED_AT_KEY, ts || '');
    } catch(e){}
  }

  function readDailyGoal(){
    try {
      const v = getAppStorage().get(DAILY_GOAL_KEY);
      if(v !== null){
        const parsed = parseInt(v, 10);
        if(Number.isInteger(parsed) && parsed >= 5 && parsed <= 200){
          return parsed;
        }
      }
      return 20;
    } catch(e){ return 20; }
  }

  function loadDailyGoal(){
    return {
      target: readDailyGoal(),
      updatedAt: readDailyGoalUpdatedAt()
    };
  }

  function saveProgress(source){
    requestPersist();
    clearTimeout(progressSaveTimer);
    progressSaveTimer = setTimeout(async ()=>{
      try {
        const value = typeof source === 'function' ? source() : source;
        const storage = getWindowStorage();
        await storage.set(PROGRESS_KEY, JSON.stringify(value), false);
      }
      catch(e){ /* saving failed silently; progress still works in-memory this session */ }
    }, 250);
  }

  function saveStats(source){
    requestPersist();
    clearTimeout(statsSaveTimer);
    statsSaveTimer = setTimeout(async ()=>{
      try {
        const value = typeof source === 'function' ? source() : source;
        const storage = getWindowStorage();
        await storage.set(STATS_KEY, JSON.stringify(value), false);
      }
      catch(e){ /* saving failed silently; stats still work in-memory this session */ }
    }, 250);
  }

  function saveStarred(starred){
    try {
      const s = getAppStorage();
      s.set(STARRED_KEY, JSON.stringify(Array.from(starred)));
    } catch(e){}
  }

  function saveSrs(srs){
    try {
      const s = getAppStorage();
      s.set(SRS_KEY, JSON.stringify(srs));
    } catch(e){}
  }

  function saveDailyGoal(target, updatedAt, opts){
    const o = opts || {};
    const s = getAppStorage();
    if(s) s.set(DAILY_GOAL_KEY, String(target));
    if(o.customTimestamp !== undefined && o.customTimestamp !== null){
      writeDailyGoalUpdatedAt(o.customTimestamp);
    } else if(updatedAt !== undefined && updatedAt !== null){
      writeDailyGoalUpdatedAt(updatedAt);
    } else if(!o.preserveTimestamp){
      writeDailyGoalUpdatedAt(new Date().toISOString());
    }
  }

  function resetAll(){
    const s = getAppStorage();
    if(s){
      for(const resetKey of STORAGE_RESET_KEYS){
        s.remove(resetKey);
      }
    }
  }

  function notifyChange(){
    if(typeof window !== 'undefined' && window && window.syncManager) window.syncManager.notifyChange();
  }

  return {
    loadProgress: readProgress,
    loadStats: readStats,
    loadStarred: readStarred,
    loadSrs: readSrs,
    loadDailyGoal,
    getDailyGoal: readDailyGoal,
    getDailyGoalUpdatedAt: readDailyGoalUpdatedAt,
    setDailyGoalUpdatedAt: writeDailyGoalUpdatedAt,
    saveProgress,
    saveStats,
    saveStarred,
    saveSrs,
    saveDailyGoal,
    resetAll,
    notifyChange
  };
}

if (typeof module !== 'undefined' && module.exports && typeof require === 'function') {
  require('./keys.js');
  module.exports = { createLegacyEngineStore };
}
