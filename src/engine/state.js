/*!
 * src/engine/state.js - pure learning-state factory, hydration and reset
 * (Stage 4c, extracted line-for-line from index.html load/reset logic).
 * Classic script: top-level declarations are globals for the inline app script.
 * No DOM, window, storage, Date or other host globals are touched here.
 */

function createInitialState(){
  return {
    progress: {},
    stats: { lastDate:null, current:0, longest:0, totalAnswered:0, totalCorrect:0, todayCount:0 },
    starred: new Set(),
    srs: {},
    goal: { target: 20, updatedAt: '' }
  };
}

function hydrateProgress(parsed, categories, config){
  if(!(typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed))) return {};
  const progressModes = config.progressModes;
  const cleaned = {};
  const knownCatIds = new Set(categories.map(c => c.id));
  const catMap = new Map(categories.map(c => [c.id, c]));
  const allActiveWordIds = new Set();
  categories.forEach(c => {
    if(Array.isArray(c.words)){
      c.words.forEach(w => { if(w && w.id) allActiveWordIds.add(w.id); });
    }
  });
  for(const [catId, val] of Object.entries(parsed)){
    if(knownCatIds.has(catId) && typeof val === 'object' && val !== null && !Array.isArray(val)){
      const cat = catMap.get(catId);
      const maxWords = cat && Array.isArray(cat.words) ? cat.words.length : 0;
      const catProg = {};
      for(const [m, mVal] of Object.entries(val)){
        if(progressModes.includes(m) || m === 'coreAcked'){
          if(m === 'coreAcked'){
            catProg[m] = mVal;
          } else if(typeof mVal === 'object' && mVal !== null && !Array.isArray(mVal)){
            let unlocked = Number.isInteger(mVal.unlocked) ? Math.max(0, mVal.unlocked) : 0;
            unlocked = Math.min(unlocked, maxWords);
            const modeObj = {
              unlocked,
              counts: {}
            };
            if(mVal.coreAcked !== undefined) modeObj.coreAcked = mVal.coreAcked;
            if(typeof mVal.counts === 'object' && mVal.counts !== null && !Array.isArray(mVal.counts)){
              for(const [wKey, cnt] of Object.entries(mVal.counts)){
                if(!Number.isInteger(cnt) || cnt < 0) continue;
                if(/^\d+$/.test(wKey) || allActiveWordIds.has(wKey)){
                  modeObj.counts[wKey] = cnt;
                }
              }
            }
            catProg[m] = modeObj;
          }
        }
      }
      cleaned[catId] = catProg;
    }
  }
  return cleaned;
}

function hydrateStats(parsed){
  const defaultStats = { lastDate:null, current:0, longest:0, totalAnswered:0, totalCorrect:0, todayCount:0 };
  if(!(typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed))){
    return { ...defaultStats };
  }
  const stats = {
    lastDate: (typeof parsed.lastDate === 'string') ? parsed.lastDate : null,
    current: Number.isInteger(parsed.current) && parsed.current >= 0 ? parsed.current : 0,
    longest: Number.isInteger(parsed.longest) && parsed.longest >= 0 ? parsed.longest : 0,
    totalAnswered: Number.isInteger(parsed.totalAnswered) && parsed.totalAnswered >= 0 ? parsed.totalAnswered : 0,
    totalCorrect: Number.isInteger(parsed.totalCorrect) && parsed.totalCorrect >= 0 ? parsed.totalCorrect : 0,
    todayCount: Number.isInteger(parsed.todayCount) && parsed.todayCount >= 0 ? parsed.todayCount : 0
  };
  if(stats.totalCorrect > stats.totalAnswered){
    stats.totalCorrect = stats.totalAnswered;
  }
  return stats;
}

function hydrateGoal(parsed){
  const defaultGoal = { target: 20, updatedAt: '' };
  if(!(typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed))){
    return defaultGoal;
  }
  const target = Number.isInteger(parsed.target) && parsed.target >= 5 && parsed.target <= 200 ? parsed.target : 20;
  const updatedAt = typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '';
  return { target, updatedAt };
}

function hydrateStarred(parsed, categories){
  const starredSet = new Set();
  if(Array.isArray(parsed)){
    const knownCatIds = new Set(categories.map(c => c.id));
    const catWordCounts = new Map(categories.map(c => [c.id, c.words.length]));
    const allActiveWordIds = new Set();
    categories.forEach(c => {
      if(Array.isArray(c.words)) c.words.forEach(w => { if(w && w.id) allActiveWordIds.add(w.id); });
    });
    parsed.forEach(item => {
      if(typeof item === 'string'){
        if(item.includes('.')){
          if(allActiveWordIds.has(item)){
            starredSet.add(item);
          }
        } else {
          const parts = item.split('_');
          if(parts.length === 2 && knownCatIds.has(parts[0])){
            const idx = parseInt(parts[1], 10);
            if(Number.isInteger(idx) && idx >= 0 && idx < catWordCounts.get(parts[0])){
              const cat = categories.find(c => c.id === parts[0]);
              if(cat && cat.words[idx] && cat.words[idx].id && allActiveWordIds.has(cat.words[idx].id)){
                starredSet.add(cat.words[idx].id);
              }
            }
          }
        }
      }
    });
  }
  return starredSet;
}

function hydrateSrs(parsed, categories, today){
  const srsStore = {};
  if(!(typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed))) return srsStore;
  const knownCatIds = new Set(categories.map(c => c.id));
  const catWordCounts = new Map(categories.map(c => [c.id, c.words.length]));
  const allActiveWordIds = new Set();
  categories.forEach(c => {
    if(Array.isArray(c.words)) c.words.forEach(w => { if(w && w.id) allActiveWordIds.add(w.id); });
  });
  for(const [k, rec] of Object.entries(parsed)){
    if(typeof rec === 'object' && rec !== null && !Array.isArray(rec)){
      const entry = {
        box: Number.isInteger(rec.box) && rec.box >= 0 && rec.box <= 4 ? rec.box : 0,
        lastDate: typeof rec.lastDate === 'string' ? rec.lastDate : today,
        nextDate: typeof rec.nextDate === 'string' ? rec.nextDate : today
      };
      if(k.includes('.')){
        if(allActiveWordIds.has(k)){
          srsStore[k] = entry;
        }
      } else {
        const parts = k.split('_');
        if(parts.length === 2 && knownCatIds.has(parts[0])){
          const idx = parseInt(parts[1], 10);
          if(Number.isInteger(idx) && idx >= 0 && idx < catWordCounts.get(parts[0])){
            const cat = categories.find(c => c.id === parts[0]);
            if(cat && cat.words[idx] && cat.words[idx].id && allActiveWordIds.has(cat.words[idx].id)){
              srsStore[cat.words[idx].id] = entry;
            }
          }
        }
      }
    }
  }
  return srsStore;
}

function resetState(state){
  const fresh = createInitialState();
  state.progress = fresh.progress;
  state.stats = fresh.stats;
  state.starred = fresh.starred;
  state.srs = fresh.srs;
  state.goal = fresh.goal;
  return state;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    createInitialState,
    hydrateProgress,
    hydrateStats,
    hydrateGoal,
    hydrateStarred,
    hydrateSrs,
    resetState
  };
}
