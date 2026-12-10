/*!
 * src/core/text.js — pure text helpers: HTML escaping, German/Arabic normalisation,
 * streak units and the shared empty-state markup (Stage 2, extracted verbatim from index.html).
 * Classic script: top-level declarations are globals in the browser.
 */

function escapeHtml(s){
  if(s === null || s === undefined) return '';
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeAttr(s){
  return escapeHtml(s);
}

function normalizeDe(s){
  return s.trim().toLowerCase()
    .replace(/ä/g,'ae').replace(/ö/g,'oe').replace(/ü/g,'ue').replace(/ß/g,'ss');
}

function normalizeAr(s){
  if(!s) return '';
  return s.trim().toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[\s\-_]+/g, ' ');
}

function streakUnit(n){
  if(n === 1) return 'يوم';
  if(n === 2) return 'يومان';
  if(n >= 3 && n <= 10) return 'أيام';
  return 'يوم';
}

function emptyStateHtml(opts){
  const o = opts || {};
  const icons = {
    star: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.6 9.7l5.8-.8z"/></svg>',
    book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M4 5.5A2.5 2.5 0 016.5 3H20v16H6.5A2.5 2.5 0 004 21V5.5z"/><path d="M4 18.5A2.5 2.5 0 016.5 16H20"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/></svg>',
    clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>'
  };
  const icon = icons[o.icon] || icons.book;
  const extra = o.extraClass ? ' ' + o.extraClass : '';
  const idAttr = o.actionId ? ` id="${escapeAttr(o.actionId)}"` : '';
  const routeAttr = o.actionRoute ? ` data-empty-route="${escapeAttr(JSON.stringify(o.actionRoute))}"` : '';
  const action = o.actionLabel
    ? `<button type="button" class="empty-state-action"${idAttr}${routeAttr}>${escapeHtml(o.actionLabel)}</button>`
    : '';
  return `<div class="empty-state${extra}">
    <span class="empty-state-icon" aria-hidden="true">${icon}</span>
    <p class="empty-state-title">${escapeHtml(o.title || '')}</p>
    ${o.text ? `<p class="empty-state-text">${escapeHtml(o.text)}</p>` : ''}
    ${action}
  </div>`;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { escapeHtml, escapeAttr, normalizeDe, normalizeAr, streakUnit, emptyStateHtml };
}
