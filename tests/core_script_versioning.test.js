// @ts-check
/**
 * tests/core_script_versioning.test.js
 *
 * Stage 2 guard: the pure core modules are classic scripts loaded by index.html
 * and precached by sw.js under the same cache-busting `?v=N`, where N is the
 * number in `CACHE_NAME`. If the version drifts, a returning user can receive
 * new HTML with an old cached module.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { describe, it, expect } from 'vitest';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const swCode = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

const cacheMatch = swCode.match(/const\s+CACHE_NAME\s*=\s*['"]deutsch-lernen-v(\d+)['"]/);
const cacheVersion = cacheMatch ? Number(cacheMatch[1]) : null;

function extractArray(name) {
  const match = swCode.match(new RegExp('const\\s+' + name + '\\s*=\\s*\\[([\\s\\S]*?)\\];'));
  if (!match) throw new Error('Missing ' + name + ' in sw.js');
  return match[1]
    .split(',')
    .map((s) => s.trim().replace(/^['"]|['"]$/g, ''))
    .filter(Boolean);
}

const coreTags = [...html.matchAll(/<script\s+src="(src\/core\/[^"]+)"\s*><\/script>/g)]
  .map((m) => ({ tag: m[0], url: m[1], index: m.index }));

describe('Stage 2 core module versioning', () => {
  it('reads a numeric CACHE_NAME version', () => {
    expect(cacheVersion, 'CACHE_NAME must look like deutsch-lernen-v<number>').not.toBeNull();
  });

  it('loads at least the three core modules with ?v=<CACHE_NAME number>', () => {
    expect(coreTags.length).toBeGreaterThanOrEqual(3);
    for (const { url } of coreTags) {
      const match = /^src\/core\/[\w.-]+\.js\?v=(\d+)$/.exec(url);
      expect(match, 'core script must carry an explicit ?v=N: ' + url).not.toBeNull();
      expect(Number(match[1])).toBe(cacheVersion);
    }
  });

  it('ships every referenced core module file', () => {
    for (const { url } of coreTags) {
      const rel = url.split('?')[0];
      expect(fs.existsSync(path.join(ROOT, rel)), 'missing core module: ' + rel).toBe(true);
    }
  });

  it('precaches the exact same core URLs in CRITICAL_ASSETS (and not as optional)', () => {
    const critical = extractArray('CRITICAL_ASSETS');
    const optional = extractArray('OPTIONAL_ASSETS');
    for (const { url } of coreTags) {
      expect(critical, 'core module must be critical for offline start: ' + url).toContain('./' + url);
      expect(optional, 'core module must not be optional: ' + url).not.toContain('./' + url);
    }
  });

  it('places the core tags before the first inline script that uses them', () => {
    const exported = [];
    for (const { url } of coreTags) {
      const code = fs.readFileSync(path.join(ROOT, url.split('?')[0]), 'utf8');
      for (const m of code.matchAll(/(?:^|\n)\s*(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/g)) {
        exported.push(m[1]);
      }
      for (const m of code.matchAll(/(?:^|\n)\s*const\s+([A-Za-z_$][\w$]*)\s*=/g)) {
        exported.push(m[1]);
      }
    }
    const inlineScripts = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)];
    const firstUser = inlineScripts.find((m) =>
      exported.some((name) => new RegExp('\\b' + name + '\\b').test(m[1]))
    );
    expect(firstUser, 'no inline script references the core modules').toBeDefined();
    for (const { index, url } of coreTags) {
      expect(index, 'core tag must precede the inline logic: ' + url).toBeLessThan(firstUser.index);
    }
  });

  it('does not declare the same function in index.html and a core module', () => {
    for (const { url } of coreTags) {
      const code = fs.readFileSync(path.join(ROOT, url.split('?')[0]), 'utf8');
      for (const m of code.matchAll(/(?:^|\n)\s*(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/g)) {
        const name = m[1];
        expect(html, 'duplicate declaration of ' + name + ' in index.html').not.toMatch(
          new RegExp('(?:^|\\n)\\s*(?:async\\s+)?function\\s+' + name + '\\s*\\(')
        );
      }
    }
  });
});
