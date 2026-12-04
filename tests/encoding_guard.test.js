// @ts-check
/**
 * Encoding guard for Phase B5.
 *
 * Fails when a UTF-8 source file contains a UTF-8 BOM, U+FFFD, or a mojibake
 * signature. The B5 blocker was Arabic text copied through a tool using the
 * wrong code page (box-drawing characters plus Latin-1 letters mixed into
 * Arabic strings), so the detector is deliberately broader than a single
 * character:
 *   - any mojibake signature character (built from code points so this file
 *     does not flag itself),
 *   - any run of 2+ such characters,
 *   - any box-drawing / C1 control character outside the small set that is
 *     legitimately used by the README tree and the test separators.
 *
 * It also pins the v1.43 Arabic text of the reset confirmation, the
 * cloud-delete confirmation and the reset toast so a wrong-code-page copy
 * cannot pass silently again.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Mojibake signatures seen in this project's corruption (U+256A, U+2518, ...)
// plus the classic Latin-1 "O/U/A" mojibake family. Built from code points.
const SIG_CODES = [
  0x256a, 0x2518, 0x256b, 0x2261, 0x0393, 0x00c7, 0x00ff,
  0x00d8, 0x00d9, 0x00c3, 0x00c2, 0x252c
];
const SIG_CHARS = SIG_CODES.map(c => String.fromCharCode(c));
const SIG_RUN = new RegExp('[' + SIG_CHARS.join('') + ']{2,}');
// Box chars used legitimately: README tree (─ │ ├ └) and the heavy line ━.
const BOX_ALLOWED = new Set([0x2500, 0x2501, 0x2502, 0x2514, 0x251c]);

const FIXED_FILES = [
  'index.html',
  'styles.css',
  'sw.js',
  'manifest.json',
  'README.md',
  'fonts/fonts.css',
  'docs/design-tokens.md'
];

const TEST_FILES = fs.readdirSync(path.join(ROOT, 'tests'))
  .filter(name => /\.(test|spec)\.js$/.test(name))
  .map(name => 'tests/' + name);

const FILES = [...FIXED_FILES, ...TEST_FILES];

function badBoxOrC1(line) {
  const bad = [];
  for (const ch of line) {
    const cp = ch.codePointAt(0);
    if (cp >= 0x80 && cp <= 0x9f) bad.push(ch);
    else if (cp >= 0x2500 && cp <= 0x259f && !BOX_ALLOWED.has(cp)) bad.push(ch);
  }
  return bad;
}

function problemsIn(file) {
  const raw = fs.readFileSync(path.join(ROOT, file));
  const issues = [];
  if (raw.length >= 3 && raw[0] === 0xef && raw[1] === 0xbb && raw[2] === 0xbf) {
    issues.push(file + ': starts with a UTF-8 BOM');
  }
  const text = raw.toString('utf8');
  if (text.includes('\uFFFD')) {
    issues.push(file + ': contains U+FFFD replacement character');
  }
  text.split('\n').forEach((line, i) => {
    const n = i + 1;
    if (line.includes('\uFFFD')) {
      issues.push(file + ':' + n + ': U+FFFD');
    }
    if (SIG_RUN.test(line)) {
      issues.push(file + ':' + n + ': mojibake signature run');
    }
    if (SIG_CHARS.some(ch => line.includes(ch))) {
      issues.push(file + ':' + n + ': mojibake signature character');
    }
    if (badBoxOrC1(line).length) {
      issues.push(file + ':' + n + ': unexpected box-drawing/C1 character');
    }
  });
  return issues;
}

describe('encoding guard', () => {
  it('all source and test files are clean UTF-8 without mojibake', () => {
    const all = [];
    for (const file of FILES) {
      all.push(...problemsIn(file));
    }
    expect(all).toEqual([]);
  });

  it('keeps the v1.43 Arabic reset and cloud-delete text', () => {
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    // Reset confirmation (built as `msg` in attachAccountControls).
    expect(html).toContain('هل أنت متأكد');
    expect(html).toContain('من تصفير كافة بياناتك');
    // Cloud-delete confirmation.
    expect(html).toContain('من رغبتك في حذف بيانات تقدمك من السحابة');
    // Reset success toast.
    expect(html).toContain('تم تصفير جميع بيانات التقدم بنجاح');
  });
});
