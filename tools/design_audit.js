#!/usr/bin/env node
/**
 * tools/design_audit.js
 *
 * Read-only design-system report for styles.css. Plain Node, no dependencies.
 *
 *   node tools/design_audit.js
 *
 * Prints:
 *   1. token counts by group (groups come from the comments in the token block)
 *   2. tokens that are defined but never referenced
 *   3. off-scale literals: values in scaled properties that have no token
 *   4. WCAG contrast ratios for the main text/surface pairs, light and dark
 *
 * It never fails the process: this is a report, not a gate.
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const css = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');

const maskComments = s => s.replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' '));

function parseCss(text) {
  const masked = maskComments(text);
  const blocks = [];
  const decls = [];
  const stack = [];
  let start = 0;
  let paren = 0;
  for (let i = 0; i < masked.length; i++) {
    const ch = masked[i];
    if (ch === '(') { paren++; continue; }
    if (ch === ')') { paren = Math.max(0, paren - 1); continue; }
    if (paren > 0) continue;
    if (ch === '{') {
      const prelude = masked.slice(start, i).trim();
      const block = { prelude, isAt: prelude.startsWith('@'), decls: [] };
      stack.push(block);
      start = i + 1;
    } else if (ch === '}') {
      const b = stack.pop();
      if (b) blocks.push(b);
      start = i + 1;
    } else if (ch === ';') {
      const raw = text.slice(start, i);
      const colon = masked.slice(start, i).indexOf(':');
      const owner = stack[stack.length - 1];
      if (colon > 0 && owner && raw.trim()) {
        const d = { prop: masked.slice(start, start + colon).trim(), value: raw.slice(colon + 1).trim(), selector: owner.prelude };
        owner.decls.push(d);
        decls.push(d);
      }
      start = i + 1;
    }
  }
  return { blocks, decls };
}

const { blocks, decls } = parseCss(css);

/* ---------- token groups (comment-based, straight from the file) ---------- */
const rootBlock = blocks.find(b => b.prelude === ':root');

/* Re-slice the first :root block from the raw text for group comments. */
let firstRootStart = css.indexOf(':root{');
let depth = 0, firstRootEnd = -1;
for (let i = firstRootStart; i < css.length; i++) {
  if (css[i] === '{') depth++;
  else if (css[i] === '}') { depth--; if (depth === 0) { firstRootEnd = i; break; } }
}
const rawTokenBlock = css.slice(firstRootStart, firstRootEnd + 1);

const groups = new Map(); // group -> [{name, value}]
let currentGroup = '(ungrouped)';
for (const line of rawTokenBlock.split('\n')) {
  const comment = line.match(/\/\*\s*(.+?)\s*\*\//);
  if (comment) { currentGroup = comment[1]; continue; }
  const m = line.match(/^\s*(--[A-Za-z0-9_-]+)\s*:\s*(.+?);\s*$/);
  if (m) {
    if (!groups.has(currentGroup)) groups.set(currentGroup, []);
    groups.get(currentGroup).push({ name: m[1], value: m[2] });
  }
}

const tokens = new Map();
for (const list of groups.values()) for (const t of list) tokens.set(t.name, t.value);

/* ---------- 1. counts by group ---------- */
console.log('=== Token counts by group');
let total = 0;
for (const [group, list] of groups) {
  total += list.length;
  console.log(`  ${String(list.length).padStart(3)}  ${group}`);
}
console.log(`  ${String(total).padStart(3)}  TOTAL (${tokens.size} distinct)`);

/* ---------- 2. unused tokens ---------- */
const sources = [css,
  fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'),
  ...fs.readdirSync(path.join(ROOT, 'sync')).filter(f => f.endsWith('.js'))
    .map(f => fs.readFileSync(path.join(ROOT, 'sync', f), 'utf8'))
];
const unused = [...tokens.keys()].filter(name => {
  const re = new RegExp('var\\(\\s*' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*[,)]');
  return !sources.some(s => re.test(s));
}).sort();
console.log('\n=== Tokens defined but never referenced');
console.log(unused.length ? unused.map(n => '  ' + n).join('\n') : '  none');

/* ---------- 3. off-scale literals ---------- */
const SPACING = /^(padding|margin)(-(top|right|bottom|left))?$|^(row-|column-)?gap$/;
const MOTION = /^(transition|transition-duration|animation|animation-duration)$/;
const LEN = /(?<![\w.#-])-?(?:\d+\.?\d*|\.\d+)(?:px|rem|em|%)(?![\w.])/g;
const DUR = /(?<![\w.-])(?:\d+\.?\d*|\.\d+)(?:ms|s)(?![\w.])/g;
const EASE = /cubic-bezier\([^)]*\)|steps\([^)]*\)|ease-in-out|ease-in|ease-out|ease|linear|step-start|step-end/g;

const byPrefix = p => [...tokens.entries()].filter(([n]) => n.startsWith(p));
const valueSet = list => new Set(list.map(([, v]) => v));
const spaceValues = valueSet(byPrefix('--space-'));
const fontValues = valueSet(byPrefix('--font-size-'));
const lhValues = valueSet(byPrefix('--line-height-'));
const durValues = valueSet(byPrefix('--duration-'));
const easeValues = valueSet(byPrefix('--ease-'));

const off = new Map(); // group -> Map(value -> count)
const bump = (group, value) => {
  if (!off.has(group)) off.set(group, new Map());
  const m = off.get(group);
  m.set(value, (m.get(value) || 0) + 1);
};

for (const d of decls) {
  /* Skip declarations whose whole value is a single token reference. */
  if (/^var\(\s*--[A-Za-z0-9_-]+\s*\)$/.test(d.value.trim())) continue;
  if (SPACING.test(d.prop)) {
    for (const m of d.value.matchAll(LEN)) if (!spaceValues.has(m[0])) bump('spacing', m[0]);
  } else if (d.prop === 'font-size') {
    for (const m of d.value.matchAll(LEN)) if (!fontValues.has(m[0])) bump('font-size', m[0]);
  } else if (d.prop === 'line-height') {
    const v = d.value.trim();
    if (!lhValues.has(v)) bump('line-height', v);
  } else if (d.prop === 'z-index') {
    const v = d.value.trim();
    if (!valueSet(byPrefix('--z-')).has(v)) bump('z-index', v);
  } else if (MOTION.test(d.prop)) {
    for (const m of d.value.matchAll(DUR)) if (!durValues.has(m[0])) bump('duration', m[0]);
    for (const m of d.value.matchAll(EASE)) if (!easeValues.has(m[0])) bump('easing', m[0]);
  }
}

console.log('\n=== Off-scale literals (no token; left as-is by design)');
for (const [group, m] of off) {
  console.log(`  ${group}:`);
  for (const [value, n] of [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))) {
    console.log(`    ${String(n).padStart(2)}x  ${value}`);
  }
}
if (off.size === 0) console.log('  none');

/* ---------- 4. WCAG contrast (light palette) ---------- */

function parseColour(v) {
  v = (v || '').trim();
  let m = v.match(/^#([0-9a-f]{3,8})$/i);
  if (m) {
    let h = m[1];
    if (h.length === 3 || h.length === 4) h = h.split('').map(c => c + c).join('');
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1 };
  }
  m = v.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/i);
  if (m) return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] };
  return null;
}
const over = (fg, bg) => ({
  r: fg.a * fg.r + (1 - fg.a) * bg.r,
  g: fg.a * fg.g + (1 - fg.a) * bg.g,
  b: fg.a * fg.b + (1 - fg.a) * bg.b,
  a: 1
});
const lum = c => {
  const f = x => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); };
  return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
};
const ratio = (a, b) => {
  const l1 = lum(a), l2 = lum(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
};

const PAIRS = [
  ['--color-text', '--color-bg', 'normal', 'body text on page'],
  ['--color-text', '--color-surface', 'normal', 'body text on card'],
  ['--color-text-secondary', '--color-bg', 'normal', 'secondary text on page'],
  ['--color-text-secondary', '--color-surface', 'normal', 'secondary text on card'],
  ['--color-text-secondary', '--color-subtle', 'normal', 'secondary text on selected row'],
  ['--color-text', '--color-subtle', 'normal', 'active nav label on selected nav pill'],
  ['--color-text-tertiary', '--color-bg', 'normal', 'tertiary text on page'],
  ['--color-text-tertiary', '--color-surface', 'normal', 'tertiary text on card'],
  ['--color-text-tertiary', '--color-subtle', 'normal', 'tertiary text on selected row'],
  ['--color-text-tertiary', '--color-gold-tint', 'normal', 'tertiary text on gold tint'],
  ['--color-on-action', '--color-action', 'normal', 'white on primary navy'],
  ['--color-on-action', '--color-action-pressed', 'normal', 'white on pressed navy'],
  ['--color-text', '--color-gold', 'normal', 'ink on streak chip gold'],
  ['--color-gold-text', '--color-gold-tint', 'normal', 'gold text on gold tint'],
  ['--color-gold-text', '--color-surface', 'normal', 'gold text on card'],
  ['--color-der', '--color-der-tint', 'normal', 'der chip'],
  ['--color-der', '--color-surface', 'normal', 'der text on card'],
  ['--color-die', '--color-die-tint', 'normal', 'die chip'],
  ['--color-die', '--color-surface', 'normal', 'die text on card'],
  ['--color-das', '--color-das-tint', 'normal', 'das chip'],
  ['--color-das', '--color-surface', 'normal', 'das text on card'],
  ['--color-correct', '--color-correct-surface', 'normal', 'correct text on correct surface'],
  ['--color-correct', '--color-surface', 'normal', 'correct text on card'],
  ['--color-wrong', '--color-wrong-surface', 'normal', 'wrong text on wrong surface'],
  ['--color-wrong', '--color-surface', 'normal', 'wrong text on card'],
  ['--color-correct', '--color-surface', 'ui', 'B6 correct border on card'],
  ['--color-wrong', '--color-surface', 'ui', 'B6 wrong border on card'],
  ['--color-border-strong', '--color-surface', 'ui', 'control border on card'],
  ['--color-border-strong', '--color-bg', 'ui', 'control border on page'],
  ['--color-focus', '--color-surface', 'ui', 'B5 focus ring on card'],
  ['--color-focus', '--color-bg', 'ui', 'B5 focus ring on page'],
  ['--color-gold', '--color-surface', 'ui', 'star icon (decorative, shape also differs)']
];

console.log('\n=== WCAG contrast (light palette, report only)');
let fails = 0;
for (const [fgName, bgName, kind, label] of PAIRS) {
  const fgRaw = parseColour(tokens.get(fgName));
  const bgRaw = parseColour(tokens.get(bgName));
  if (!fgRaw || !bgRaw) { console.log(`  ?? ${label}: unparsed colour`); continue; }
  /* rgba backgrounds are composited over the page background; rgba foregrounds over the background. */
  const page = parseColour(tokens.get('--color-bg')) || { r: 255, g: 255, b: 255, a: 1 };
  const bg = bgRaw.a < 1 ? over(bgRaw, page) : bgRaw;
  const fg = fgRaw.a < 1 ? over(fgRaw, bg) : fgRaw;
  const r = ratio(fg, bg);
  const need = kind === 'normal' ? 4.5 : 3;
  const ok = r >= need;
  if (!ok) fails++;
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${r.toFixed(2).padStart(5)}:1  (need ${need}:1)  ${label}`);
}
console.log(`\nSummary: ${fails} pair(s) below threshold out of ${PAIRS.length}.`);
console.log('This report never fails the build.');
