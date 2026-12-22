/*!
 * src/engine/config.js — leaf learning-engine constants and threshold helpers
 * (Stage 4b, extracted verbatim from index.html).
 * Classic script: top-level declarations are globals for the inline app script.
 */

/* All modes that track and persist word learning progress */
const PROGRESS_MODES = ['mcq', 'written', 'article', 'plural', 'listen', 'conj'];
if(typeof window !== 'undefined'){ window.PROGRESS_MODES = PROGRESS_MODES; }

/* thresholds requested by user */
const THRESH = { mcq:10, written:10, article:8, plural:8, listen:8, conj:5 };
if(typeof window !== 'undefined'){ window.THRESH = THRESH; }
const UNLOCK_STEP = 5;

// "core" = the most essential/common words a learner should master first;
// the rest are "extra" bonus vocabulary. Categories can set an explicit
// `core` count; otherwise the first 20 words (already ordered by importance)
// are treated as core, or all of them if the category has fewer than 20.
function coreCountFor(cat){ return cat.core || Math.min(20, cat.words.length); }

function threshFor(mode){ return THRESH[mode] || 8; }

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { PROGRESS_MODES, THRESH, UNLOCK_STEP, coreCountFor, threshFor };
}
