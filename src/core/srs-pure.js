/*!
 * src/core/srs-pure.js — pure SRS constants/predicates, Arabic counted-noun agreement
 * and the shuffle helper (Stage 2, extracted verbatim from index.html).
 * Classic script: top-level declarations are globals in the browser.
 */

// <ar-count>
// Arabic counted-noun agreement: 2 -> dual, 3-10 -> plural, others keep the singular form.
// opts.obl: oblique dual (كلمتين) instead of nominative (كلمتان); opts.adj: adjective that must agree;
// opts.one: spell out «واحدة» for 1 (used inside sentences). By default 1 stays "1 كلمة" so labels do not change.
const AR_COUNTED = {
  word:   { one:'كلمة واحدة',  unit:'كلمة',  dualNom:'كلمتان',  dualObl:'كلمتين',  few:'كلمات', many:'كلمة' },
  answer: { one:'إجابة واحدة', unit:'إجابة', dualNom:'إجابتان', dualObl:'إجابتين', few:'إجابات', many:'إجابة' },
  day:    { one:'يوم واحد',    unit:'يوم',   dualNom:'يومان',   dualObl:'يومين',   few:'أيام',   many:'يوم' }
};
function arCount(n, kind, opts){
  const f = AR_COUNTED[kind] || AR_COUNTED.word;
  const o = opts || {};
  const v = Math.abs(Math.trunc(Number(n) || 0));
  const adj = o.adj || '';
  if(v === 2){
    const dualAdj = adj ? ' ' + adj.replace(/ة$/, o.obl ? 'تين' : 'تان') : '';
    return (o.obl ? f.dualObl : f.dualNom) + dualAdj;
  }
  const tail = adj ? ' ' + adj : '';
  if(v === 1) return (o.one ? f.one : '1 ' + f.unit) + tail;
  if(v >= 3 && v <= 10) return v + ' ' + f.few + tail;
  return v + ' ' + f.many + tail;
}
// </ar-count>

const SRS_INTERVALS = [1, 3, 7, 14, 30]; // days per box (0, 1, 2, 3, 4)

function isMasteredRecord(rec){
  return !!(rec && typeof rec === 'object' && rec.box === 4 && rec.nextDate === '9999-12-31');
}

function shuffle(arr){
  const a = arr.slice();
  for(let i=a.length-1;i>0;i--){
    const j = Math.floor(Math.random()*(i+1));
    [a[i],a[j]] = [a[j],a[i]];
  }
  return a;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { AR_COUNTED, arCount, SRS_INTERVALS, isMasteredRecord, shuffle };
}
