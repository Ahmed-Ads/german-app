/*!
 * src/engine/transactions.js - central answer transaction
 * (Stage 4f, extracted from index.html applyResult).
 * Classic script: top-level declarations are globals for the inline app script.
 * No DOM, window, storage, Date or Math.random is touched here; state, commands,
 * queries and event delivery are injected by the caller through the engine.
 */

const TRANSACTIONS_DEPS = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
  ? (function(){
      const config = require('./config.js');
      return {
        PROGRESS_MODES: config.PROGRESS_MODES,
        threshFor: config.threshFor
      };
    })()
  : {
      get PROGRESS_MODES(){ return PROGRESS_MODES; },
      get threshFor(){ return threshFor; }
    };

// Central answer transaction: validates the mode, writes the review-step
// lastOk flag, then delegates persistence and scoring to engine commands in
// the exact legacy order. Goal refreshes are emitted synchronously at the two
// legacy refresh points (after recordActivity and after credited mastery).
function transactionsApplyResult(engine, catId, mode, idx, ok, options){
  if(!TRANSACTIONS_DEPS.PROGRESS_MODES.includes(mode)){
    throw new Error(`Unknown progress mode: ${mode}`);
  }
  const session = options && options.session;
  if(session && (session.kind === 'globalStep' || session.kind === 'diffStep' || session.kind === 'srsStep' || session.kind === 'starStep')){
    session.lastOk = ok;
  }
  engine.commands.updateSrs(catId, idx, ok, mode);
  engine.commands.recordActivity(ok);
  engine.emit({ type: 'goalProgress', catId: catId, mode: mode, idx: idx, ok: ok });
  const th = TRANSACTIONS_DEPS.threshFor(mode);
  const cur = engine.queries.getWordCount(catId, mode, idx);
  if(ok){
    engine.commands.setWordCount(catId, mode, idx, Math.min(th, cur + 1));
    if(cur < th && cur + 1 >= th){
      engine.commands.creditMasteryIfNew(catId, mode, idx, null, th);
    }
  } else {
    // wrong: if it was mastered (review), demote it back into active practice
    // otherwise just reset streak-ish progress down a bit (not to zero, to avoid discouragement)
    if(cur >= th){
      engine.commands.setWordCount(catId, mode, idx, Math.max(0, th - 3));
    } else {
      engine.commands.setWordCount(catId, mode, idx, Math.max(0, cur - 1));
    }
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { applyResult: transactionsApplyResult };
}
