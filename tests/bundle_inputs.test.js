/**
 * tests/bundle_inputs.test.js
 * Proves what the vendored sync bundle's input hash actually covers.
 *
 * scripts/build_sync_bundle.js hashes: sync/firebase_entry.js, the firebase and
 * esbuild-wasm specs from package.json, and every package-lock.json entry whose
 * name contains "firebase" or "esbuild" (except the test-only rules-unit-testing
 * package). This test re-runs that hash against a sandbox copy and proves that
 * every Firebase/build-tool entry really is an input: mutating any one of them
 * changes the hash. It also proves the filter stays scoped: unrelated
 * devDependencies (lighthouse, vitest, rolldown) do not invalidate the bundle.
 *
 * Known gap (documented, not fixed here): node_modules/re2js is a real bundle
 * input (transitive dependency of @firebase/firestore) but its resolved version
 * is not hashed - only its spec inside the @firebase/firestore entry is. Fixing
 * that changes the input hash and therefore vendor/bundle_meta.json, so it is a
 * deliberate follow-up, not a silent edit. See audit/security/DEPS_STACK_REPORT.md.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const SANDBOX_FILES = ['package.json', 'package-lock.json', path.join('sync', 'firebase_entry.js')];
const UNRELATED_KEYS = [
  'node_modules/lighthouse',
  'node_modules/vitest',
  'node_modules/rolldown',
  'node_modules/@firebase/rules-unit-testing'
];

let tmpRoot;
let computeInputHash;
let baseline;
let meta;
let coveredKeys;

function sandboxFile(rel) {
  return path.join(tmpRoot, rel);
}

function readSandbox(rel) {
  return fs.readFileSync(sandboxFile(rel), 'utf8');
}

function writeSandbox(rel, text) {
  fs.writeFileSync(sandboxFile(rel), text);
}

/** Run fn() against a modified sandbox file, always restoring the original bytes. */
function withSandboxFile(rel, transform, fn) {
  const original = readSandbox(rel);
  try {
    writeSandbox(rel, transform(original));
    return fn();
  } finally {
    writeSandbox(rel, original);
  }
}

beforeAll(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-inputs-'));
  fs.mkdirSync(path.join(tmpRoot, 'scripts'));
  fs.mkdirSync(path.join(tmpRoot, 'sync'));
  fs.copyFileSync(path.join(rootDir, 'scripts', 'build_sync_bundle.js'), sandboxFile(path.join('scripts', 'build_sync_bundle.js')));
  for (const rel of SANDBOX_FILES) {
    fs.copyFileSync(path.join(rootDir, rel), sandboxFile(rel));
  }

  const sandboxRequire = createRequire(path.join(tmpRoot, 'scripts', 'sandbox-entry.js'));
  ({ computeInputHash } = sandboxRequire(path.join(tmpRoot, 'scripts', 'build_sync_bundle.js')));

  baseline = computeInputHash();
  meta = JSON.parse(fs.readFileSync(path.join(rootDir, 'vendor', 'bundle_meta.json'), 'utf8'));

  const lock = JSON.parse(readSandbox('package-lock.json'));
  coveredKeys = Object.keys(lock.packages)
    .filter((k) => (k.includes('firebase') || k.includes('esbuild')) && !k.includes('rules-unit-testing'))
    .sort();
});

afterAll(() => {
  if (tmpRoot) fs.rmSync(tmpRoot, { recursive: true, force: true });
});

describe('vendored bundle input hash coverage', () => {
  it('reproduces the repository hash and matches the committed bundle_meta.json', () => {
    expect(baseline).toBe(meta.inputHash);
    expect(baseline).toMatch(/^[0-9a-f]{64}$/);
  });

  it('covers every firebase/esbuild lockfile entry', () => {
    // The filter must never silently stop matching the build tool or Firebase.
    expect(coveredKeys.length).toBeGreaterThan(50);
    expect(coveredKeys).toContain('node_modules/esbuild');
    expect(coveredKeys).toContain('node_modules/esbuild-wasm');
    expect(coveredKeys).toContain('node_modules/@esbuild/linux-x64');
    expect(coveredKeys).toContain('node_modules/@esbuild/win32-x64');
    expect(coveredKeys).toContain('node_modules/firebase');
    expect(coveredKeys).toContain('node_modules/@firebase/firestore');
  });

  it('changes the hash when any single covered lockfile entry changes', () => {
    // The hash only depends on matched entries, so a reduced lockfile containing
    // exactly those entries reproduces the same hash and makes this loop fast.
    const full = JSON.parse(readSandbox('package-lock.json'));
    const reduced = { ...full, packages: { '': full.packages[''] } };
    for (const key of [...coveredKeys, ...UNRELATED_KEYS]) {
      if (full.packages[key]) reduced.packages[key] = full.packages[key];
    }
    const reducedText = JSON.stringify(reduced, null, 2);

    writeSandbox('package-lock.json', reducedText);
    try {
      expect(computeInputHash(), 'reduced lockfile must hash identically').toBe(baseline);

      const unchanged = [];
      for (const key of coveredKeys) {
        const lock = JSON.parse(reducedText);
        lock.packages[key] = { ...lock.packages[key], version: '99.99.99' };
        writeSandbox('package-lock.json', JSON.stringify(lock, null, 2));
        if (computeInputHash() === baseline) unchanged.push(key);
      }
      expect(unchanged, `entries that are matched but not actually hashed: ${unchanged.join(', ')}`).toEqual([]);
    } finally {
      // Restore the untouched repository lockfile into the sandbox.
      fs.copyFileSync(path.join(rootDir, 'package-lock.json'), sandboxFile('package-lock.json'));
    }
  });

  it('changes the hash when the bundle entry file changes', () => {
    const mutated = withSandboxFile(path.join('sync', 'firebase_entry.js'), (text) => text + '\n// drift probe\n', () => computeInputHash());
    expect(mutated).not.toBe(baseline);
  });

  it('changes the hash when the firebase or esbuild-wasm spec in package.json changes', () => {
    for (const dep of ['firebase', 'esbuild-wasm']) {
      const mutated = withSandboxFile('package.json', (text) => {
        const pkg = JSON.parse(text);
        pkg.devDependencies[dep] = '^99.0.0';
        return JSON.stringify(pkg, null, 2);
      }, () => computeInputHash());
      expect(mutated, `${dep} spec must be a bundle input`).not.toBe(baseline);
    }
  });

  it('ignores unrelated packages so the bundle is not marked stale needlessly', () => {
    for (const key of UNRELATED_KEYS) {
      const mutated = withSandboxFile('package-lock.json', (text) => {
        const lock = JSON.parse(text);
        lock.packages[key] = { ...lock.packages[key], version: '99.99.99' };
        return JSON.stringify(lock, null, 2);
      }, () => computeInputHash());
      expect(mutated, `${key} must not be a bundle input`).toBe(baseline);
    }
  });
});
