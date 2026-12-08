import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, '..');

// User-facing files that render Arabic UI copy. Vocabulary data
// (data/categories.js) is intentionally excluded: it is protected content
// whose canonical SHA-256 is verified separately by verify_vocab.py.
const UI_FILES = [
  'index.html',
  'firebase-config.js',
  'sync/sync_manager.js',
  'sync/firebase_adapter.js',
  'sync/merge_policy.js',
  'sync/legacy_index_ids.js',
  'sync/memory_adapter.js',
  'sync/firebase_entry.js'
];

// Egyptian-dialect markers. They are matched as whole Arabic words so that
// innocent MSA words such as «صحيحة» or «سيبقى» are never flagged.
const DIALECT_MARKERS = [
  'دلوقتي', 'دلوقت', 'عشان', 'علشان', 'مفيش', 'مافيش', 'هترجع', 'هتفضل',
  'هنعمل', 'لسه', 'لسة', 'أوي', 'اوي', 'كده', 'كدا', 'ده', 'دي', 'دا',
  'ازاي', 'إزاي', 'امتى', 'إمتى', 'فين', 'إيه', 'ايه', 'بتاع', 'كمان',
  'برضه', 'برضو', 'بقى', 'خلاص', 'جامد', 'حاجة', 'اللي', 'أكتر', 'اكتر',
  'لحد', 'لازم', 'صح', 'غلط', 'رجّع', 'ذاكرت', 'تقدر', 'تكمّل', 'كمّل',
  'عايز', 'عاوز', 'شوية', 'قوي', 'روح'
];

// Documented legitimate-MSA exceptions: these whole phrases are correct MSA,
// not dialect, so they are removed before the marker scan.
const ALLOWED_MSA = [
  'لا حاجة لحساب' // "no need for an account" — MSA noun, not dialect "thing"
];

function stripComments(source) {
  return source
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .map((line) => (line.trimStart().startsWith('//') ? '' : line))
    .join('\n');
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function containsMarker(text, marker) {
  const re = new RegExp(
    '(?<![\\u0600-\\u06FF])' + escapeRegExp(marker) + '(?![\\u0600-\\u06FF])'
  );
  return re.test(text);
}

describe('MSA UI strings guard', () => {
  it('contains no Egyptian-dialect copy in user-facing files', () => {
    const findings = [];

    for (const rel of UI_FILES) {
      const full = path.join(root, rel);
      let source = stripComments(fs.readFileSync(full, 'utf8'));
      for (const phrase of ALLOWED_MSA) source = source.split(phrase).join('');

      source.split('\n').forEach((line, index) => {
        for (const marker of DIALECT_MARKERS) {
          if (containsMarker(line, marker)) {
            findings.push(
              `${rel}:${index + 1}: «${marker}» — ${line.trim().slice(0, 120)}`
            );
          }
        }
      });
    }

    expect(findings, findings.join('\n')).toEqual([]);
  });

  it('keeps the converted results and question copy in MSA', () => {
    const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    const expectedCopy = [
      'ستعود هذه الكلمة إلى تدريب القسم العادي',
      'يمكنك الآن إكمال ${words.length-core} من الكلمات الإضافية',
      'أكمل الكلمات الإضافية الآن',
      'انتقل إلى قسم "${nextCat.ar}" التالي',
      "عادت ${arCount(exState.wrongCount,'word',{one:true})} إلى التدريب العادي (MCQ/كتابة) في هذا القسم لتراجعها",
      'ممتاز! أجبت إجابة صحيحة على كل كلمات القسم',
      "عادت ${arCount(exState.wrongCount,'word',{one:true})} إلى التدريب العادي في قسمها لتراجعها",
      "تحتاج ${arCount(exState.wrongCount,'word',{one:true})} إلى تدريب أكثر — ستبقى الكلمات في البنك حتى تتقنها",
      'ممتاز! راجعت كل الكلمات الصعبة بشكل صحيح',
      "عادت ${arCount(exState.wrongCount,'word',{one:true})} إلى التدريب العادي لتراجعها",
      'ممتاز! أجبت إجابة صحيحة على كل الكلمات في المراجعة',
      'ما صيغة الجمع الصحيحة لهذه الكلمة؟',
      'ما صيغة الجمع الصحيحة؟',
      'تنبيه: الكلمة صحيحة لكن يجب أن تكتب أداة التعريف (der / die / das) معها'
    ];

    for (const text of expectedCopy) {
      expect(html, `missing MSA copy: ${text}`).toContain(text);
    }
  });
});
