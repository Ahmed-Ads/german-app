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

module.exports = { buildSite, resolveFirebaseApiKey, FIREBASE_KEY_PLACEHOLDER };
