import fs from 'fs';
import path from 'path';
import os from 'os';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { fileURLToPath } from 'url';
import { buildSite } from '../scripts/build_site.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const tempSiteDir = fs.mkdtempSync(path.join(os.tmpdir(), 'german-app-site-contents-'));
const swPath = path.join(rootDir, 'sw.js');

function extractArray(swCode, name) {
  const match = swCode.match(new RegExp('const\\s+' + name + '\\s*=\\s*\\[([\\s\\S]*?)\\];'));
  if (!match) {
    throw new Error('Could not find ' + name + ' array in sw.js');
  }
  return match[1]
    .split(',')
    .map(s => s.trim().replace(/^['"]|['"]$/g, ''))
    .filter(Boolean);
}

// PRECACHE_ASSETS is derived in sw.js as [...CRITICAL_ASSETS, ...OPTIONAL_ASSETS]
function extractPrecacheAssets(swCode) {
  expect(swCode).toMatch(/const\s+PRECACHE_ASSETS\s*=\s*\[\s*\.\.\.CRITICAL_ASSETS\s*,\s*\.\.\.OPTIONAL_ASSETS\s*\]/);
  return [...extractArray(swCode, 'CRITICAL_ASSETS'), ...extractArray(swCode, 'OPTIONAL_ASSETS')];
}

function getAllFiles(dir, baseDir = dir) {
  const fileList = [];
  if (!fs.existsSync(dir)) return fileList;
  const items = fs.readdirSync(dir);
  for (const item of items) {
    const fullPath = path.join(dir, item);
    const relPath = path.relative(baseDir, fullPath).replace(/\\/g, '/');
    const stat = fs.statSync(fullPath);
    if (stat.isDirectory()) {
      fileList.push(...getAllFiles(fullPath, baseDir));
    } else {
      fileList.push(relPath);
    }
  }
  return fileList;
}

describe('Site Build & Distribution Integrity (site/)', () => {
  beforeAll(() => {
    buildSite(tempSiteDir);
  });

  afterAll(() => {
    try {
      fs.rmSync(tempSiteDir, { recursive: true, force: true });
    } catch (e) {}
  });

  const swContent = fs.readFileSync(swPath, 'utf8');
  const precacheAssets = extractPrecacheAssets(swContent);

  it('contains all precached assets defined in sw.js', () => {
    for (const asset of precacheAssets) {
      let relFile = asset.replace(/^\.\//, '').split('?')[0];
      if (relFile === '' || relFile === '.') relFile = 'index.html';
      const filePath = path.join(tempSiteDir, relFile);
      expect(fs.existsSync(filePath), `Missing precached asset in site/: ${relFile}`).toBe(true);
    }
  });

  it('contains sw.js, index.html, and manifest.json', () => {
    expect(fs.existsSync(path.join(tempSiteDir, 'sw.js')), 'Missing site/sw.js').toBe(true);
    expect(fs.existsSync(path.join(tempSiteDir, 'index.html')), 'Missing site/index.html').toBe(true);
    expect(fs.existsSync(path.join(tempSiteDir, 'manifest.json')), 'Missing site/manifest.json').toBe(true);
    expect(fs.existsSync(path.join(tempSiteDir, 'styles.css')), 'Missing site/styles.css').toBe(true);
    expect(fs.existsSync(path.join(tempSiteDir, 'data', 'categories.js')), 'Missing site/data/categories.js').toBe(true);
  });

  it('contains zero forbidden directories or files (tests, audit, scripts, proof, node_modules, .bak, .git, etc.)', () => {
    const actualFiles = getAllFiles(tempSiteDir);
    const forbiddenKeywords = ['test', 'audit', 'script', 'proof', 'node_modules', '.bak', '.git'];

    for (const file of actualFiles) {
      const lower = file.toLowerCase();
      for (const kw of forbiddenKeywords) {
        expect(lower, `Forbidden keyword "${kw}" found in site/ file: ${file}`).not.toContain(kw);
      }
      expect(file).not.toMatch(/\.(py|bat|md|sh)$/i);
    }
  });

  it('contains ONLY allowed production files and directories', () => {
    const actualFiles = getAllFiles(tempSiteDir);
    const allowedFiles = new Set([
      'index.html',
      'styles.css',
      'sw.js',
      'manifest.json',
      '_headers',
      'firebase-config.js',
      'data/categories.js',
      'sync/legacy_index_ids.js',
      'sync/merge_policy.js',
      'sync/firebase_adapter.js',
      'sync/sync_manager.js',
      'src/core/dates.js',
      'src/core/text.js',
      'src/core/srs-pure.js',
      'src/data/keys.js',
      'src/data/storage-port.js',
      'src/engine/config.js',
      'src/engine/ids.js',
      'src/engine/answer.js',
      'src/engine/state.js',
      'src/engine/srs.js',
      'src/engine/starred.js',
      'src/engine/progress.js',
      'src/engine/unlocks.js',
      'src/engine/stats.js',
      'src/engine/goal.js',
      'src/engine/pools.js',
      'src/engine/scheduler.js',
      'src/engine/transactions.js',
      'src/engine/session.js',
      'src/data/engine-store.js',
      'src/engine/index.js',
      'vendor/firebase-sync.bundle.js',
      'fonts/fonts.css',
      'fonts/OFL-IBM-Plex.txt',
      'fonts/plex-arabic-400.woff2',
      'fonts/plex-arabic-500.woff2',
      'fonts/plex-arabic-600.woff2',
      'fonts/plex-arabic-700.woff2',
      'fonts/plex-latin-400.woff2',
      'fonts/plex-latin-500.woff2',
      'fonts/plex-latin-600.woff2',
      'fonts/plex-latin-ext-400.woff2',
      'fonts/plex-latin-ext-500.woff2',
      'fonts/plex-latin-ext-600.woff2',
      'icons/icon.svg',
      'icons/icon-192.png',
      'icons/icon-512.png',
      'icons/icon-maskable-512.png',
      'icons/apple-touch-icon-180.png',
      'icons/favicon-32.png'
    ]);

    for (const file of actualFiles) {
      expect(allowedFiles.has(file), `Unexpected non-production file in site/: ${file}`).toBe(true);
    }
  });

  it('contains valid _headers file with Cache-Control: no-cache for sw.js and manifest.json', () => {
    const headersPath = path.join(tempSiteDir, '_headers');
    expect(fs.existsSync(headersPath), 'Missing site/_headers').toBe(true);
    const content = fs.readFileSync(headersPath, 'utf8');
    expect(content).toContain('/sw.js');
    expect(content).toContain('/manifest.json');
    expect(content).toContain('Cache-Control: no-cache');
  });

  it('_headers also sets baseline security headers for all paths', () => {
    const content = fs.readFileSync(path.join(tempSiteDir, '_headers'), 'utf8');
    expect(content).toMatch(/^\/\*\s*$/m);
    expect(content).toContain('X-Content-Type-Options: nosniff');
    expect(content).toContain('Referrer-Policy: strict-origin-when-cross-origin');
    expect(content).toContain('X-Frame-Options: DENY');
  });
});

