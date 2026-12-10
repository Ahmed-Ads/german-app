/*!
 * src/core/dates.js — pure date helpers (Stage 2, extracted verbatim from index.html).
 * Classic script: top-level declarations are globals in the browser.
 */

function todayStr(){
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
}

function addDaysToStr(dateStr, numDays){
  const d = new Date(dateStr + 'T12:00:00');
  d.setDate(d.getDate() + numDays);
  return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
}

function daysBetween(d1, d2){
  if(!d1 || !d2) return 0;
  const [y1, m1, day1] = d1.split('-').map(Number);
  const [y2, m2, day2] = d2.split('-').map(Number);
  const utc1 = Date.UTC(y1, m1 - 1, day1);
  const utc2 = Date.UTC(y2, m2 - 1, day2);
  return Math.round((utc2 - utc1) / 86400000);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { todayStr, addDaysToStr, daysBetween };
}
