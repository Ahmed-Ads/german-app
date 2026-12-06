/**
 * tests/firebase_key_build.test.js
 * B7 guard: the Firebase Web API key never lives in the repo and is injected only at build time.
 */
import { describe, it, expect, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execSync } from 'child_process';
import vm from 'vm';
import { buildSite, FIREBASE_KEY_PLACEHOLDER } from '../scripts/build_site.js';

const rootDir = path.resolve(__dirname, '..');
const KEY_PATTERN = new RegExp('AI' + 'za' + '[0-9A-Za-z_-]{35}');
const FAKE_KEY = 'AI' + 'za' + 'B'.repeat(35);

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'german-app-key-build-'));
}

function cleanup(dir) {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    // best effort
  }
}

function loadConfig(code) {
  const sandbox = {};
  vm.createContext(sandbox);
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInContext(code, sandbox);
  return sandbox;
}

describe('Firebase API key is not tracked', () => {
  it('no tracked text file contains a Google API key', () => {
    const trackedFiles = execSync('git ls-files', { cwd: rootDir, encoding: 'utf8' })
      .trim()
      .split('\n')
      .filter(Boolean);

    const violations = [];
    for (const relPath of trackedFiles) {
      const fullPath = path.join(rootDir, relPath);
      if (!fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) continue;
      let content;
      try {
        content = fs.readFileSync(fullPath, 'utf8');
      } catch {
        continue; // binary or unreadable
      }
      if (KEY_PATTERN.test(content)) {
        violations.push(relPath);
      }
    }

    expect(violations).toEqual([]);
  }, 30000);

  it('repo firebase-config.js has a placeholder and isFirebaseConfigured() is false', () => {
    const code = fs.readFileSync(path.join(rootDir, 'firebase-config.js'), 'utf8');
    const sandbox = loadConfig(code);

    expect(sandbox.FIREBASE_CONFIG.apiKey).toBe(FIREBASE_KEY_PLACEHOLDER);
    expect(sandbox.FIREBASE_CONFIG.apiKey).not.toMatch(KEY_PATTERN);
    expect(sandbox.isFirebaseConfigured(sandbox.FIREBASE_CONFIG)).toBe(false);
  });
});

describe('Build-time Firebase API key injection', () => {
  it('injects a valid key into site/firebase-config.js', () => {
    const dir = makeTempDir();
    try {
      buildSite(dir, { apiKey: FAKE_KEY });
      const code = fs.readFileSync(path.join(dir, 'firebase-config.js'), 'utf8');
      expect(code).toContain(FAKE_KEY);
      expect(code).not.toContain(FIREBASE_KEY_PLACEHOLDER);
      expect(loadConfig(code).isFirebaseConfigured).toBeTypeOf('function');
      expect(loadConfig(code).isFirebaseConfigured({ ...loadConfig(code).FIREBASE_CONFIG })).toBe(true);
    } finally {
      cleanup(dir);
    }
  });

  it('succeeds with one clear warning when the key is absent', () => {
    const dir = makeTempDir();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      expect(() => buildSite(dir, { apiKey: null })).not.toThrow();
      const code = fs.readFileSync(path.join(dir, 'firebase-config.js'), 'utf8');
      expect(code).toContain(FIREBASE_KEY_PLACEHOLDER);
      expect(code).not.toMatch(KEY_PATTERN);

      expect(warn).toHaveBeenCalledTimes(1);
      const warning = warn.mock.calls[0].join(' ');
      expect(warning).toContain('FIREBASE_API_KEY');
      expect(warning.toLowerCase()).toContain('not set');
      expect(warning).not.toMatch(KEY_PATTERN);
    } finally {
      warn.mockRestore();
      log.mockRestore();
      cleanup(dir);
    }
  });

  it('fails the build on an invalid key without logging its value', () => {
    const dir = makeTempDir();
    const invalid = 'AI' + 'za' + '!'.repeat(35);
    try {
      expect(() => buildSite(dir, { apiKey: invalid })).toThrow(/Invalid FIREBASE_API_KEY/);
      expect(fs.existsSync(path.join(dir, 'firebase-config.js'))).toBe(false);

      try {
        buildSite(dir, { apiKey: invalid });
      } catch (err) {
        expect(err.message).not.toContain(invalid);
      }
    } finally {
      cleanup(dir);
    }
  });
});
