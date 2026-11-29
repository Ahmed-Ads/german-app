import fs from 'fs';
import path from 'path';
import { describe, it, expect } from 'vitest';

/*
 * Design-system guard.
 *
 * Phase A3 wrote rules (a)-(d); Phase B1 (light palette) extended them.
 * These assertions describe the rules the token layer must keep:
 *  (a) no var(--x) in styles.css may point at a token that is not defined;
 *  (b) no token may be defined and then never used;
 *  (c) no raw colour may live outside the single :root token block;
 *  (d) the stylesheet must stay syntactically sane (balanced braces, no empty rules);
 *  (e) index.html may not hard-code theme colours in inline styles/template
 *      strings, except for the documented allow-list below;
 *  (f) the app is light-only: no prefers-color-scheme block, color-scheme pinned.
 *
 * They intentionally read the real files, so they also protect the
 * "palette swap by changing token values only" plan.
 */

const ROOT = path.resolve(__dirname, '..');
const css = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const syncDir = path.join(ROOT, 'sync');
const syncSources = fs.readdirSync(syncDir)
  .filter(f => f.endsWith('.js'))
  .map(f => fs.readFileSync(path.join(syncDir, f), 'utf8'));

/* Replace comments with spaces so offsets and brace counts stay aligned. */
const maskComments = s => s.replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' '));

/**
 * Minimal CSS block/declaration parser.
 * Returns every block (selector or at-rule prelude) with the declarations that
 * belong directly to it, plus a flat declaration list.
 */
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
      const block = { prelude, isAt: prelude.startsWith('@'), decls: [], start: i, end: -1 };
      stack.push(block);
      start = i + 1;
    } else if (ch === '}') {
      const block = stack.pop();
      if (block) { block.end = i; blocks.push(block); }
      start = i + 1;
    } else if (ch === ';') {
      const raw = text.slice(start, i);
      const colon = masked.slice(start, i).indexOf(':');
      const owner = stack[stack.length - 1];
      if (colon > 0 && owner && raw.trim()) {
        const decl = {
          prop: masked.slice(start, start + colon).trim(),
          value: raw.slice(colon + 1).trim(),
          selector: owner.prelude,
          block: owner
        };
        owner.decls.push(decl);
        decls.push(decl);
      }
      start = i + 1;
    }
  }

  return { blocks, decls, masked };
}

const { blocks, masked } = parseCss(css);

/* The token layer lives in :root blocks: the light block and the dark override. */
const rootBlocks = blocks.filter(b => b.prelude === ':root');
const tokens = new Map();
for (const block of rootBlocks) {
  for (const decl of block.decls) {
    if (decl.prop.startsWith('--')) tokens.set(decl.prop, decl.value);
  }
}

describe('Design tokens (styles.css)', () => {
  it('finds the token block', () => {
    /* Phase B1 made the app light-only, so there is exactly one :root block. */
    expect(rootBlocks.length).toBe(1);
    expect(tokens.size).toBeGreaterThan(50);
  });

  it('(a) every var(--x) in styles.css is defined', () => {
    const used = new Set();
    for (const m of css.matchAll(/var\(\s*(--[A-Za-z0-9_-]+)/g)) used.add(m[1]);
    const missing = [...used].filter(name => !tokens.has(name)).sort();
    expect(missing).toEqual([]);
  });

  it('(b) every defined token is referenced at least once', () => {
    const sources = [css, html, ...syncSources];
    const unused = [...tokens.keys()].filter(name => {
      const re = new RegExp('var\\(\\s*' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*[,)]');
      return !sources.some(text => re.test(text));
    }).sort();
    expect(unused).toEqual([]);
  });

  it('(c) no raw colour outside the :root token blocks', () => {
    let outside = css;
    for (const block of [...rootBlocks].sort((a, b) => b.start - a.start)) {
      outside = outside.slice(0, block.start) + ' '.repeat(block.end - block.start + 1) + outside.slice(block.end + 1);
    }
    const literals = outside.match(/#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\)/g) || [];
    expect(literals).toEqual([]);
  });

  it('(d) braces are balanced and there are no empty rules', () => {
    const open = (masked.match(/\{/g) || []).length;
    const close = (masked.match(/\}/g) || []).length;
    expect(open).toBe(close);

    const empty = blocks.filter(b => !b.isAt && b.decls.length === 0).map(b => b.prelude);
    expect(empty).toEqual([]);
  });

  it('(e) index.html has no hard-coded theme colours outside the allow-list', () => {
    /*
     * Everything in index.html must use var(--token). The only literal that is
     * allowed is the browser-chrome theme colour, which cannot be a CSS
     * variable because the browser reads it from the HTML attribute.
     */
    const ALLOW = [
      { re: /<meta name="theme-color" content="#10242F">/, why: 'browser chrome colour must be a literal' }
    ];
    const offenders = [];
    html.split('\n').forEach((line, i) => {
      const literals = line.match(/#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\)/g);
      if (!literals) return;
      if (ALLOW.some(a => a.re.test(line))) return;
      offenders.push(`line ${i + 1}: ${literals.join(' ')}`);
    });
    expect(offenders).toEqual([]);
  });

  it('(f) is light-only: no dark-mode block, color-scheme pinned to light', () => {
    expect(masked).not.toMatch(/prefers-color-scheme\s*:\s*dark/);
    expect(masked).toMatch(/:root\s*\{[\s\S]*?color-scheme\s*:\s*light\s*;/);
  });
});
