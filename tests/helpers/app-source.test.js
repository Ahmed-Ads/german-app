/**
 * tests/helpers/app-source.test.js
 * Tests for the source-extraction helper itself. A wrong extraction would
 * silently feed a wrong snippet to other tests, so the scanner is pinned here.
 */
import { describe, it, expect } from 'vitest';
import vm from 'vm';
import { extractFunction, loadFunction, loadFunctions, loadBlock, readIndexHtml } from './app-source.js';

const run = (code, name, ...args) => new Function(`${code}\nreturn ${name};`)()(...args);

describe('app-source: extractFunction scanner', () => {
  it('handles nested template literals with apostrophes and braces', () => {
    const src = [
      'function f(list){',
      "  const a = list.length ? `<ul>${list.map(m => `<li>it's ${m}</li>`).join('')}</ul>` : '';",
      '  return a;',
      '}',
      'function after(){ return 1; }'
    ].join('\n');
    const code = extractFunction(src, 'f');
    expect(code.endsWith('return a;\n}')).toBe(true);
    expect(code).not.toContain('function after');
    expect(run(code, 'f', ['x', 'y'])).toBe("<ul><li>it's x</li><li>it's y</li></ul>");
  });

  it('handles regex literals that contain quotes, braces and slashes', () => {
    const src = [
      'function g(s){',
      "  return s.replace(/'/g, '').replace(/[{}]/g, '').replace(/\\/\\//g, '/');",
      '}',
      'function after(){ return 1; }'
    ].join('\n');
    const code = extractFunction(src, 'g');
    expect(code).not.toContain('function after');
    expect(run(code, 'g', "a'b{c}d//e")).toBe('abcd/e');
  });

  it('ignores braces and quotes inside comments and strings', () => {
    const src = [
      'function h(){',
      "  // a comment with } and ' and `",
      '  /* block } { " */',
      "  const s = '}' + \"{\" + `}`;",
      '  return s;',
      '}',
      'function after(){}'
    ].join('\n');
    const code = extractFunction(src, 'h');
    expect(code).not.toContain('function after');
    expect(run(code, 'h')).toBe('}{}');
  });

  it('tells division from a regex literal', () => {
    const src = 'function d(a, b){ return (a + b) / 2 / 1; }\nfunction after(){}';
    const code = extractFunction(src, 'd');
    expect(code).not.toContain('function after');
    expect(run(code, 'd', 2, 4)).toBe(3);
  });

  it('copes with default parameters that contain braces and with async functions', () => {
    const src = 'async function p(o = { a: 1 }){ return o.a; }\nfunction after(){}';
    const code = extractFunction(src, 'p');
    expect(code.startsWith('function p(') || code.startsWith('async function p(')).toBe(true);
    expect(code).not.toContain('function after');
  });

  it('throws for a missing function and for an unterminated body', () => {
    expect(() => extractFunction('function a(){}', 'nope')).toThrow(/not found/);
    expect(() => extractFunction('function a(){ if (x) {', 'a')).toThrow(/Unterminated/);
  });
});

describe('app-source: loaders on the real index.html', () => {
  const html = readIndexHtml();
  const names = [...new Set(
    [...html.matchAll(/^(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/gm)].map((m) => m[1])
  )];

  it('finds a realistic number of top-level functions', () => {
    expect(names.length).toBeGreaterThan(150);
  });

  it('every top-level function extracts to valid JavaScript that ends at its own closing brace', () => {
    const bad = [];
    for (const name of names) {
      const code = loadFunction(name);
      try {
        new vm.Script(code);
      } catch (e) {
        bad.push(`${name}: ${e.message}`);
        continue;
      }
      // A correct extraction of a top-level function never swallows a following
      // top-level declaration.
      if (/\n(async\s+)?function\s/.test(code)) bad.push(`${name}: swallowed a following function`);
      if (!/\}$/.test(code)) bad.push(`${name}: does not end with a closing brace`);
    }
    expect(bad, bad.join('\n')).toEqual([]);
  });

  it('regression: functions with nested template literals stop at their own end', () => {
    for (const name of ['resultSummaryHtml', 'renderVerbPanel', 'emptyStateHtml']) {
      const code = loadFunction(name);
      expect(code.length, `${name} extraction is suspiciously long`).toBeLessThan(15000);
    }
  });

  it('loadFunctions joins in the requested order and loadBlock returns both markers', () => {
    const code = loadFunctions(['escapeHtml', 'escapeAttr']);
    expect(code.indexOf('function escapeHtml')).toBeLessThan(code.indexOf('function escapeAttr'));
    const block = loadBlock('// <ar-count>', '// </ar-count>');
    expect(block.startsWith('// <ar-count>')).toBe(true);
    expect(block.endsWith('// </ar-count>')).toBe(true);
  });

  it('reports a missing function with the searched files', () => {
    expect(() => loadFunction('definitelyMissingFunction')).toThrow(/not found in production sources/);
  });
});
