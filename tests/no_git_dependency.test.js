import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SELF = path.join(__dirname, 'no_git_dependency.test.js');
const CODE_EXT = /\.(?:js|mjs|cjs|ts|mts|cts)$/;

/**
 * Explicit, documented exceptions.
 *
 * The goal is an empty list. These three pre-existing files were already in the
 * repository before the hardening work and are recorded here so the guard fails
 * for any *new* git dependency (including tag/history lookups such as the old
 * `git show <tag>:index.html` oracle).
 */
const ALLOW_LIST = new Map([
  [
    'tests/firebase_config_guard.test.js',
    'Pre-existing tracked-file secret scan: git ls-files only. No tag/history dependency; works in shallow, tagless checkouts.'
  ],
  [
    'tests/firebase_key_build.test.js',
    'Pre-existing tracked-file API-key scan: git ls-files only. No tag/history dependency; works in shallow, tagless checkouts.'
  ],
  [
    'tests/data_safety_runner.js',
    'Pre-existing manual Chrome runner (not a vitest test, never run by CI). Optionally accepts a caller-supplied base ref and then uses git show.'
  ]
]);

const CHILD_PROCESS = /(?:from\s*['"](?:node:)?child_process['"]|require\s*\(\s*['"](?:node:)?child_process['"]\s*\)|import\s*\(\s*['"](?:node:)?child_process['"]\s*\))/;
const GIT_COMMAND = /(?:['"`]git['"`]|\bgit\s+(?:show|log|rev-parse|cat-file|ls-files|describe|diff|status|grep|fetch|clone|checkout)\b)/;
const HISTORY_GIT = /\bgit\s+(?:show|log|rev-parse|cat-file|describe)\b/;

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.isFile() && CODE_EXT.test(entry.name)) out.push(full);
  }
  return out;
}

function relative(file) {
  return path.relative(ROOT, file).split(path.sep).join('/');
}

describe('tests/ does not depend on git history', () => {
  it('only documented allow-list entries spawn git', () => {
    const violations = [];
    for (const file of walk(__dirname)) {
      if (file === SELF) continue;
      const text = fs.readFileSync(file, 'utf8');
      if (!CHILD_PROCESS.test(text)) continue;
      if (!GIT_COMMAND.test(text)) continue;
      const name = relative(file);
      if (!ALLOW_LIST.has(name)) violations.push(name);
    }
    expect(violations).toEqual([]);
  });

  it('the allow-list is small, current, and contains only revision-independent test entries', () => {
    expect(ALLOW_LIST.size).toBeLessThanOrEqual(3);
    for (const [name, reason] of ALLOW_LIST) {
      const file = path.join(ROOT, name);
      expect(fs.existsSync(file), `stale allow-list entry: ${name}`).toBe(true);
      expect(reason.length).toBeGreaterThan(40);
      const text = fs.readFileSync(file, 'utf8');
      expect(GIT_COMMAND.test(text), `allow-listed file no longer uses git: ${name}`).toBe(true);
      if (name.endsWith('.test.js')) {
        expect(
          HISTORY_GIT.test(text),
          `allow-listed vitest file must not depend on tags/history: ${name}`
        ).toBe(false);
      }
    }
  });
});
