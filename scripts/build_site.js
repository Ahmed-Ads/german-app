#!/usr/bin/env node
/**
 * scripts/build_site.js
 * Builds the production distribution folder `site/` for Cloudflare Pages.
 *
 * Copies ONLY:
 *  - index.html
 *  - styles.css
 *  - sw.js
 *  - manifest.json
 *  - _headers
 *  - data/categories.js
 *  - icons/
 *  - fonts/
 *
 * Injects the Firebase Web API key at build time:
 *  - source order: options.apiKey (tests) -> FIREBASE_API_KEY env -> .env.local
 *  - invalid value: build fails and the value is never logged
 *  - absent value: build succeeds with one clear warning, placeholder kept
 *
 * Never includes tests, audit, scripts, proof, node_modules, .bak, .git, or any auxiliary files.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const siteDir = path.join(rootDir, 'site');
const FIREBASE_KEY_PLACEHOLDER = 'PLACEHOLDER_SET_FIREBASE_API_KEY_AT_BUILD';
const FIREBASE_KEY_RE = /^AIza[0-9A-Za-z_-]{35}$/;

function parseEnvFile(filePath) {
  const result = {};
  if (!fs.existsSync(filePath)) return result;
  const content = fs.readFileSync(filePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const separator = line.indexOf('=');
    if (separator === -1) continue;
    const key = line.slice(0, separator).trim();
    let value = line.slice(separator + 1).trim();
    if (value.length >= 2) {
      const first = value[0];
      const last = value[value.length - 1];
      if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
        value = value.slice(1, -1);
      }
    }
    result[key] = value;
  }
  return result;
}

function resolveFirebaseApiKey(options = {}) {
  let raw;
  let source = null;

  if (Object.prototype.hasOwnProperty.call(options, 'apiKey')) {
    raw = options.apiKey;
    source = 'options';
  } else if (typeof process.env.FIREBASE_API_KEY === 'string' && process.env.FIREBASE_API_KEY.trim() !== '') {
    raw = process.env.FIREBASE_API_KEY.trim();
    source = 'environment';
  } else {
    const envLocal = parseEnvFile(path.join(rootDir, '.env.local'));
    raw = envLocal.FIREBASE_API_KEY;
    source = '.env.local';
  }

  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return { apiKey: null, source: null };
  }

  const value = String(raw).trim();
  if (!FIREBASE_KEY_RE.test(value)) {
    throw new Error(
      'Invalid FIREBASE_API_KEY' + (source ? ' from ' + source : '') +
      ': expected "AIza" followed by 35 URL-safe characters. The value was not logged.'
    );
  }
  return { apiKey: value, source };
}

function extractInlineScriptHashes(html) {
  const hashes = [];
  const scriptRe = /<script\b(?![^>]*\bsrc\s*=)[^>]*>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = scriptRe.exec(html)) !== null) {
    // HTML parsers normalize CRLF/CR to LF before a browser hashes inline script text.
    const source = match[1].replace(/\r\n?/g, '\n');
    const digest = crypto.createHash('sha256').update(source, 'utf8').digest('base64');
    hashes.push("'sha256-" + digest + "'");
  }
  return hashes;
}

function resolveAuthDomain(configCode) {
  const match = configCode.match(/authDomain\s*:\s*["']([^"']+)["']/);
  if (!match) {
    throw new Error('firebase-config.js is missing authDomain; cannot build CSP frame-src/connect-src safely.');
  }
  return match[1];
}

// Firebase Auth (popup/iframe flows) loads Google's gapi loader and one follow-up script from
// apis.google.com. They are allowed by exact file / path prefix, never by the whole host, because
// apis.google.com also serves endpoints that have been abused to bypass CSP allow-lists.
// Observed violations (during the report-only period): /js/api.js and /_/scs/abc-static/_/js/k=gapi...
const GOOGLE_API_SCRIPT_SOURCES = [
  'https://apis.google.com/js/api.js',
  'https://apis.google.com/_/scs/abc-static/_/js/'
];

function buildContentSecurityPolicy(inlineScriptHashes, authDomain) {
  if (!Array.isArray(inlineScriptHashes) || inlineScriptHashes.length !== 2) {
    throw new Error(
      'Expected exactly two inline <script> blocks in the final index.html for CSP hashes; found ' +
      (Array.isArray(inlineScriptHashes) ? inlineScriptHashes.length : 0) + '.'
    );
  }
  const firebaseOrigin = 'https://' + authDomain;
  return [
    "default-src 'self'",
    "script-src 'self' " + inlineScriptHashes.join(' ') + ' ' + GOOGLE_API_SCRIPT_SOURCES.join(' '),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    'connect-src \'self\' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com ' + firebaseOrigin,
    'frame-src ' + firebaseOrigin + ' https://accounts.google.com',
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "manifest-src 'self'",
    "worker-src 'self'"
  ].join('; ');
}

function injectCspIntoHeaders(headersText, policy) {
  const lines = headersText.split(/\r?\n/);
  const start = lines.findIndex((line) => line.trim() === '/*');
  if (start === -1) {
    throw new Error('_headers is missing the /* rule required for CSP injection.');
  }
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i += 1) {
    if (lines[i].trim() === '' || !/^\s/.test(lines[i])) {
      end = i;
      break;
    }
  }
  const already = lines.slice(start, end).some((line) =>
    /^\s*Content-Security-Policy(?:-Report-Only)?\s*:/i.test(line)
  );
  if (already) {
    throw new Error('_headers already contains a Content-Security-Policy or Content-Security-Policy-Report-Only header.');
  }
  lines.splice(end, 0, '  Content-Security-Policy: ' + policy);
  return lines.join('\n');
}

function copyRecursiveSync(src, dest) {
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    if (!fs.existsSync(dest)) {
      fs.mkdirSync(dest, { recursive: true });
    }
    const entries = fs.readdirSync(src);
    for (const entry of entries) {
      copyRecursiveSync(path.join(src, entry), path.join(dest, entry));
    }
  } else {
    fs.copyFileSync(src, dest);
  }
}

function buildSite(customSiteDir = null, options = {}) {
  const targetDir = customSiteDir ? path.resolve(customSiteDir) : siteDir;
  // Resolve and validate before touching the target directory: an invalid key must not wipe a good build.
  const firebase = resolveFirebaseApiKey(options);

  console.log('========================================================');
  console.log(`  BUILDING CLOUDFLARE PAGES SITE (${path.relative(rootDir, targetDir) || '.'})`);
  console.log('========================================================');
  console.log(`Source directory     : ${rootDir}`);
  console.log(`Target site directory : ${targetDir}`);
  console.log(`Firebase API key      : ${firebase.apiKey ? 'set (' + firebase.apiKey.length + ' chars)' : 'not set (placeholder kept)'}`);

  if (!firebase.apiKey) {
    console.warn('⚠️  WARNING: FIREBASE_API_KEY is not set. Keeping the placeholder; Firebase sync will stay disabled in this build. Set it in the environment or .env.local for production.');
  }

  // 1. Clean existing target directory
  if (fs.existsSync(targetDir)) {
    console.log(`Cleaning existing target directory: ${targetDir}...`);
    fs.rmSync(targetDir, { recursive: true, force: true });
  }
  fs.mkdirSync(targetDir, { recursive: true });

  // 2. Specific files to copy
  const filesToCopy = ['index.html', 'styles.css', 'sw.js', 'manifest.json', '_headers'];
  for (const file of filesToCopy) {
    const srcPath = path.join(rootDir, file);
    const destPath = path.join(targetDir, file);
    if (!fs.existsSync(srcPath)) {
      console.error(`❌ ERROR: Source file not found: ${srcPath}`);
      process.exit(1);
    }
    fs.copyFileSync(srcPath, destPath);
    console.log(`  ✓ Copied: ${file} -> ${file}`);
  }

  // 2b. firebase-config.js: inject the build-time key, or keep the deterministic placeholder.
  const configSrcPath = path.join(rootDir, 'firebase-config.js');
  if (!fs.existsSync(configSrcPath)) {
    console.error(`❌ ERROR: Source file not found: ${configSrcPath}`);
    process.exit(1);
  }
  let configCode = fs.readFileSync(configSrcPath, 'utf8');
  if (!configCode.includes(FIREBASE_KEY_PLACEHOLDER)) {
    throw new Error('firebase-config.js is missing the build placeholder ' + FIREBASE_KEY_PLACEHOLDER + '.');
  }
  if (firebase.apiKey) {
    configCode = configCode.split(FIREBASE_KEY_PLACEHOLDER).join(firebase.apiKey);
  }
  fs.writeFileSync(path.join(targetDir, 'firebase-config.js'), configCode, 'utf8');
  console.log(`  ✓ Copied: firebase-config.js -> firebase-config.js (${firebase.apiKey ? 'apiKey injected' : 'placeholder kept'})`);

  // 2c. ENFORCED CSP: hash the two inline scripts from the FINAL built index.html and
  // inject the policy into site/_headers. Hashes are never hand-pasted into the repository.
  // (Stage history: shipped report-only in v1.51.2, enforced after a clean observation period.)
  const builtHtml = fs.readFileSync(path.join(targetDir, 'index.html'), 'utf8');
  const inlineScriptHashes = extractInlineScriptHashes(builtHtml);
  const authDomain = resolveAuthDomain(configCode);
  const csp = buildContentSecurityPolicy(inlineScriptHashes, authDomain);
  const headersPath = path.join(targetDir, '_headers');
  const headersText = fs.readFileSync(headersPath, 'utf8');
  fs.writeFileSync(headersPath, injectCspIntoHeaders(headersText, csp), 'utf8');
  console.log(`  ✓ Generated enforced CSP (${inlineScriptHashes.length} inline script hashes) in _headers`);

  // 3. Sync modules, vocabulary data, and vendor bundle
  const syncFiles = [
    { src: 'data/categories.js', dest: 'data/categories.js' },
    { src: 'sync/legacy_index_ids.js', dest: 'sync/legacy_index_ids.js' },
    { src: 'sync/merge_policy.js', dest: 'sync/merge_policy.js' },
    { src: 'sync/firebase_adapter.js', dest: 'sync/firebase_adapter.js' },
    { src: 'sync/sync_manager.js', dest: 'sync/sync_manager.js' },
    { src: 'src/core/dates.js', dest: 'src/core/dates.js' },
    { src: 'src/core/text.js', dest: 'src/core/text.js' },
    { src: 'src/core/srs-pure.js', dest: 'src/core/srs-pure.js' },
    { src: 'src/data/keys.js', dest: 'src/data/keys.js' },
    { src: 'src/data/storage-port.js', dest: 'src/data/storage-port.js' },
    { src: 'src/engine/config.js', dest: 'src/engine/config.js' },
    { src: 'src/engine/ids.js', dest: 'src/engine/ids.js' },
    { src: 'src/engine/answer.js', dest: 'src/engine/answer.js' },
    { src: 'src/engine/state.js', dest: 'src/engine/state.js' },
    { src: 'src/engine/srs.js', dest: 'src/engine/srs.js' },
    { src: 'src/engine/starred.js', dest: 'src/engine/starred.js' },
    { src: 'src/engine/progress.js', dest: 'src/engine/progress.js' },
    { src: 'src/engine/unlocks.js', dest: 'src/engine/unlocks.js' },
    { src: 'src/engine/stats.js', dest: 'src/engine/stats.js' },
    { src: 'src/engine/goal.js', dest: 'src/engine/goal.js' },
    { src: 'src/engine/pools.js', dest: 'src/engine/pools.js' },
    { src: 'src/engine/scheduler.js', dest: 'src/engine/scheduler.js' },
    { src: 'src/engine/transactions.js', dest: 'src/engine/transactions.js' },
    { src: 'src/engine/session.js', dest: 'src/engine/session.js' },
    { src: 'src/data/engine-store.js', dest: 'src/data/engine-store.js' },
    { src: 'src/engine/index.js', dest: 'src/engine/index.js' },
    { src: 'vendor/firebase-sync.bundle.js', dest: 'vendor/firebase-sync.bundle.js' }
  ];
  for (const item of syncFiles) {
    const srcPath = path.join(rootDir, item.src);
    const destPath = path.join(targetDir, item.dest);
    if (!fs.existsSync(srcPath)) {
      console.error(`❌ ERROR: Source file not found: ${srcPath}`);
      process.exit(1);
    }
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    fs.copyFileSync(srcPath, destPath);
    console.log(`  ✓ Copied: ${item.src} -> ${item.dest}`);
  }

  // 4. Specific directories to copy
  const dirsToCopy = ['icons', 'fonts'];
  for (const dir of dirsToCopy) {
    const srcPath = path.join(rootDir, dir);
    const destPath = path.join(targetDir, dir);
    if (!fs.existsSync(srcPath)) {
      console.error(`❌ ERROR: Source directory not found: ${srcPath}`);
      process.exit(1);
    }
    copyRecursiveSync(srcPath, destPath);
    console.log(`  ✓ Copied: ${dir}/ -> ${dir}/`);
  }

  console.log('========================================================');
  console.log(`🎉 Site build completed successfully in ${targetDir}`);
  console.log('========================================================');
  return targetDir;
}

if (require.main === module) {
  try {
    buildSite();
  } catch (err) {
    console.error('❌ BUILD FAILED: ' + err.message);
    process.exit(1);
  }
}

module.exports = {
  buildSite,
  resolveFirebaseApiKey,
  FIREBASE_KEY_PLACEHOLDER,
  extractInlineScriptHashes,
  resolveAuthDomain,
  buildContentSecurityPolicy,
  injectCspIntoHeaders,
  GOOGLE_API_SCRIPT_SOURCES
};
