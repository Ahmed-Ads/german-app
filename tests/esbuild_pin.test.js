/**
 * tests/esbuild_pin.test.js
 * Guards the vendored sync bundle against silent build-tool drift.
 *
 * Why this exists: vite 8 (rolldown) no longer installs a native esbuild, so
 * scripts/build_sync_bundle.js would fall back to esbuild-wasm@0.28.2 and emit a
 * bundle that differs from the committed one (it drops one empty `finally{}`).
 * esbuild is therefore pinned to an EXACT version in package.json. This test fails
 * if the pin is loosened (^, ~, >=, x, *, ranges), if the installed esbuild is not
 * the pinned version, or if the platform packages needed by CI (linux-x64) and the
 * Windows dev machine (win32-x64) are missing from the lockfile.
 *
 * Note: vendor/bundle_meta.json intentionally does not record the builder version
 * (adding it would change the committed meta). The builder version that
 * scripts/build_sync_bundle.js actually uses is getEsbuild()'s first branch,
 * `require('esbuild')`, which is what this test resolves from the repository root.
 */

import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const requireFromRepo = createRequire(path.join(rootDir, 'package.json'));

const EXACT_SEMVER = /^\d+\.\d+\.\d+$/;

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

describe('esbuild build-tool pin (vendored bundle determinism)', () => {
  it('package.json pins esbuild to an exact version (no range operator)', () => {
    const pkg = readJson(path.join(rootDir, 'package.json'));
    const spec = pkg.devDependencies && pkg.devDependencies.esbuild;

    expect(spec, 'esbuild must be a devDependency').toBeTruthy();
    expect(spec, `esbuild spec "${spec}" must be an exact version like 0.25.12`).toMatch(EXACT_SEMVER);
    // Explicitly reject the range shapes that would silently allow drift.
    expect(spec).not.toMatch(/[\^~><=*xX|]|\s/);
  });

  it('the esbuild that scripts/build_sync_bundle.js actually uses matches the pin', () => {
    const pkg = readJson(path.join(rootDir, 'package.json'));
    const pinned = pkg.devDependencies.esbuild;

    // getEsbuild() prefers require('esbuild'); resolve it from the repo root.
    const esbuild = requireFromRepo('esbuild');
    expect(esbuild.version).toBe(pinned);

    // It must be the native package, never the esbuild-wasm fallback.
    const resolved = requireFromRepo.resolve('esbuild');
    expect(resolved.toLowerCase()).not.toContain('esbuild-wasm');
    expect(resolved.toLowerCase()).toContain(path.join('node_modules', 'esbuild').toLowerCase());
  });

  it('the installed tree and the lockfile agree with the pin', () => {
    const pkg = readJson(path.join(rootDir, 'package.json'));
    const pinned = pkg.devDependencies.esbuild;
    const lock = readJson(path.join(rootDir, 'package-lock.json'));

    const installedPkg = readJson(path.join(rootDir, 'node_modules', 'esbuild', 'package.json'));
    expect(installedPkg.version).toBe(pinned);

    expect(lock.packages[''].devDependencies.esbuild).toBe(pinned);
    expect(lock.packages['node_modules/esbuild'].version).toBe(pinned);
  });

  it('the lockfile still carries the native platform packages for CI (linux-x64) and Windows (win32-x64)', () => {
    const pkg = readJson(path.join(rootDir, 'package.json'));
    const pinned = pkg.devDependencies.esbuild;
    const lock = readJson(path.join(rootDir, 'package-lock.json'));

    for (const platformKey of ['node_modules/@esbuild/linux-x64', 'node_modules/@esbuild/win32-x64']) {
      const entry = lock.packages[platformKey];
      expect(entry, `${platformKey} missing from package-lock.json`).toBeTruthy();
      expect(entry.version, `${platformKey} must match the esbuild pin`).toBe(pinned);
      expect(entry.optional).toBe(true);
    }
  });

  it('esbuild-wasm stays available as the documented fallback and is not the active builder', () => {
    const pkg = readJson(path.join(rootDir, 'package.json'));
    expect(pkg.devDependencies['esbuild-wasm']).toBeTruthy();

    const esbuild = requireFromRepo('esbuild');
    const wasm = requireFromRepo('esbuild-wasm');
    expect(esbuild.version).not.toBe(wasm.version);
  });
});
