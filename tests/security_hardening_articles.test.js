import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';
import { loadFunction } from './helpers/app-source.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CATEGORIES_PATH = path.join(ROOT, 'data', 'categories.js');
const VALID_ARTICLES = new Set(['der', 'die', 'das']);

function loadRealCategories() {
  const code = fs.readFileSync(CATEGORIES_PATH, 'utf8');
  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(code + '\n;this.__CATEGORIES = CATEGORIES;', sandbox);
  const categories = sandbox.__CATEGORIES;
  if (!Array.isArray(categories) || categories.length === 0) {
    throw new Error('data/categories.js did not expose a non-empty CATEGORIES array');
  }
  return categories;
}

function loadSafeArticle() {
  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(
    loadFunction('safeArticle') + '\n;this.__safeArticle = safeArticle;',
    sandbox
  );
  return sandbox.__safeArticle;
}

const CATEGORIES = loadRealCategories();
const safeArticle = loadSafeArticle();

describe('L-1: real vocabulary only uses whitelisted articles', () => {
  it('every word in a hasArticles category has exactly der/die/das', () => {
    const invalid = [];
    let checked = 0;
    for (const cat of CATEGORIES) {
      if (!cat.hasArticles) continue;
      for (const word of cat.words) {
        checked++;
        if (!VALID_ARTICLES.has(word.a)) {
          invalid.push(`${cat.id}/${word.n}: ${JSON.stringify(word.a)}`);
        }
      }
    }
    expect(invalid).toEqual([]);
    expect(checked).toBeGreaterThan(1000);
  });

  it('every word outside article categories has no article field', () => {
    const invalid = [];
    let checked = 0;
    for (const cat of CATEGORIES) {
      if (cat.hasArticles) continue;
      for (const word of cat.words) {
        checked++;
        if (word.a !== undefined) {
          invalid.push(`${cat.id}/${word.n}: ${JSON.stringify(word.a)}`);
        }
      }
    }
    expect(invalid).toEqual([]);
    expect(checked).toBeGreaterThan(0);
  });

  it('safeArticle is the identity on every real article value', () => {
    const invalid = [];
    let checked = 0;
    for (const cat of CATEGORIES) {
      for (const word of cat.words) {
        if (typeof word.a !== 'string') continue;
        checked++;
        const result = safeArticle(word.a);
        if (result !== word.a) {
          invalid.push(`${cat.id}/${word.n}: ${JSON.stringify(word.a)} -> ${JSON.stringify(result)}`);
        }
      }
    }
    expect(invalid).toEqual([]);
    expect(checked).toBeGreaterThan(1000);
  });
});
