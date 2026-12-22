// @ts-check
/**
 * tests/core_script_versioning.test.js
 *
 * Stage 2/3 guard: every classic script loaded from src/ by index.html is
 * precached by sw.js under the same cache-busting `?v=N`, where N is the
 * number in `CACHE_NAME`. If the version drifts, a returning user can receive
 * new HTML with an old cached module (or the reverse).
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

const srcTags = [...html.matchAll(/<script\s+src="(src\/[^"]+)"\s*><\/script>/g)]
  .map((m) => ({ tag: m[0], url: m[1], index: m.index }));

function topLevelNames(code) {
  const names = [];
  for (const m of code.matchAll(/(?:^|\n)(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/g)) {
    names.push(m[1]);
  }
  for (const m of code.matchAll(/(?:^|\n)(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=/g)) {
    names.push(m[1]);
  }
  return names;
}

describe('src script versioning (all src/ classic scripts)', () => {
  it('reads a numeric CACHE_NAME version', () => {
    expect(cacheVersion, 'CACHE_NAME must look like deutsch-lernen-v<number>').not.toBeNull();
  });

  it('loads every src/ script with ?v=<CACHE_NAME number>', () => {
    expect(srcTags.length, 'index.html no longer loads any src/ script').toBeGreaterThanOrEqual(8);
    for (const { url } of srcTags) {
      const match = /^src\/[\w./-]+\.js\?v=(\d+)$/.exec(url);
      expect(match, 'src script must carry an explicit ?v=N: ' + url).not.toBeNull();
      expect(Number(match[1]), 'src script version must equal CACHE_NAME: ' + url).toBe(cacheVersion);
    }
  });

  it('covers src/core, src/data and src/engine', () => {
    const urls = srcTags.map((t) => t.url);
    expect(urls.some((u) => u.startsWith('src/core/'))).toBe(true);
    expect(urls.some((u) => u.startsWith('src/data/'))).toBe(true);
    expect(urls.some((u) => u.startsWith('src/engine/'))).toBe(true);
  });

  it('ships every referenced src module file', () => {
    for (const { url } of srcTags) {
      const rel = url.split('?')[0];
      expect(fs.existsSync(path.join(ROOT, rel)), 'missing src module: ' + rel).toBe(true);
    }
  });

  it('precaches the exact same src URLs in CRITICAL_ASSETS (and not as optional)', () => {
    const critical = extractArray('CRITICAL_ASSETS');
    const optional = extractArray('OPTIONAL_ASSETS');
    for (const { url } of srcTags) {
      expect(critical, 'src module must be critical for offline start: ' + url).toContain('./' + url);
      expect(optional, 'src module must not be optional: ' + url).not.toContain('./' + url);
    }
  });

  it('places the src tags before the first inline script that uses them', () => {
    const exported = [];
    for (const { url } of srcTags) {
      const code = fs.readFileSync(path.join(ROOT, url.split('?')[0]), 'utf8');
      exported.push(...topLevelNames(code));
    }
    const inlineScripts = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)];
    const firstUser = inlineScripts.find((m) =>
      exported.some((name) => new RegExp('\\b' + name + '\\b').test(m[1]))
    );
    expect(firstUser, 'no inline script references the src modules').toBeDefined();
    for (const { index, url } of srcTags) {
      expect(index, 'src tag must precede the inline logic: ' + url).toBeLessThan(firstUser.index);
    }
  });

  it('does not declare the same function in index.html and a src module', () => {
    for (const { url } of srcTags) {
      const code = fs.readFileSync(path.join(ROOT, url.split('?')[0]), 'utf8');
      for (const m of code.matchAll(/(?:^|\n)(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/g)) {
        const name = m[1];
        expect(html, 'duplicate declaration of ' + name + ' in index.html').not.toMatch(
          new RegExp('(?:^|\\n)\\s*(?:async\\s+)?function\\s+' + name + '\\s*\\(')
        );
      }
    }
  });

  it('does not declare the same top-level const in index.html and a src module', () => {
    for (const { url } of srcTags) {
      const code = fs.readFileSync(path.join(ROOT, url.split('?')[0]), 'utf8');
      for (const m of code.matchAll(/(?:^|\n)const\s+([A-Za-z_$][\w$]*)\s*=/g)) {
        const name = m[1];
        expect(html, 'duplicate top-level const ' + name + ' in index.html').not.toMatch(
          new RegExp('(?:^|\\n)const\\s+' + name + '\\s*=')
        );
      }
    }
  });
});
