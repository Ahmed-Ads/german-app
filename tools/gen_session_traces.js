#!/usr/bin/env node
/**
 * tools/gen_session_traces.js
 * ===========================
 * Golden-trace generator for Stage 4g-1 (TEST-ONLY):
 * review / quiz / flashcard / conjugation session characterization.
 *
 * Drives the REAL production session functions in index.html through a
 * minimal fake DOM (tests/helpers/fake-dom.js) inside the same deterministic
 * vm sandbox used by the engine traces (tests/helpers/session-harness.js).
 * Every step records:
 *   - a combined engine + session state hash (and the compact exState /
 *     conjState snapshot, including full queue, position and counters),
 *   - a DOM/UI signature hash (rendered app + toast + captured calls),
 *   - fixture-v2-compatible notify / storage / seeds effect logs,
 *   - the exact Math.random draw values consumed during the step.
 *
 * Re-running the generator must produce a byte-identical file (no timestamps,
 * no unseeded randomness, fixed clock 2026-01-15T10:00:00.000Z).
 *
 * Usage: node tools/gen_session_traces.js [outPath]
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { pathToFileURL } = require('url');

const ROOT = path.resolve(__dirname, '..');
const DEFAULT_OUT = path.join(ROOT, 'tests', 'fixtures', 'session_traces.json');

function w(mode, cat, idx, value) {
  // Setup-only direct progress count for (cat, mode, word idx).
  return `W|${mode}|${cat}|${idx}|${value}|0`;
}
function mastered(cat, idx, slot) {
  return `U|${cat}|${idx}|${slot}`;
}
function star(cat, idx) {
  return `S|${cat}|${idx}`;
}
function srsDate(cat, idx, box, lastDate, nextDate) {
  return `SRSDATE|${cat}|${idx}|${box}|${lastDate}|${nextDate}`;
}

function buildScenarios(H) {
  const scenarios = [];
  const add = (id, seed, setup, actions) => {
    scenarios.push({ id, seed, setup, actions });
  };

  // ---------- Review summary (inline counts in renderReview; no production getReviewSummary) ----------
  add('review-summary-empty', 1001, [], [
    'R|review',
    'CLICK|#startReviewBtn',
    'CLICK|#globalReviewCard',
    'CLICK|#difficultBankCard',
    'CLICK|#srsReviewCard',
    'CLICK|#starredBankCard'
  ]);

  const summaryPopulatedSetup = [
    w('mcq', 'obst', 0, 1),
    w('written', 'obst', 0, 2),
    w('mcq', 'milch', 1, 4),
    w('article', 'milch', 1, 1),
    w('mcq', 'obst', 4, 1),
    mastered('obst', 4, 1),
    w('mcq', 'milch', 8, 1),
    star('milch', 2),
    star('obst', 4),
    star('jahreszeiten', 0),
    // due today: milch0 (die), milch1 (der), milch8 (das); milch3 is future.
    srsDate('milch', 0, 0, '2026-01-10', '2026-01-15'),
    srsDate('milch', 1, 0, '2026-01-10', '2026-01-15'),
    srsDate('milch', 8, 0, '2026-01-10', '2026-01-15'),
    srsDate('milch', 3, 0, '2026-01-10', '2026-02-20')
  ];
  add('review-summary-populated', 1002, summaryPopulatedSetup, [
    'R|review',
    'CLICK|#startReviewBtn'
  ]);

  add('review-summary-no-due-with-records', 1003, [
    srsDate('milch', 0, 0, '2026-01-10', '2026-02-20')
  ], [
    'R|review',
    'CLICK|#startReviewBtn'
  ]);
  // Due words from an article-less category: srsCount is 1 while artTotal is 0,
  // so the composition label falls back to "no due words" (documented quirk).
  add('review-summary-due-nonarticle', 1004, [
    srsDate('farben', 0, 0, '2026-01-10', '2026-01-15')
  ], [
    'R|review',
    'CLICK|#startReviewBtn'
  ]);

  // ---------- Per-category review: queue builder, stage 0/1, skip/mastered/undo, empty, retry ----------
  add('review-cat-builder-milch', 1010, [], [
    'R|cat|milch|review'
  ]);

  const catFilteredSetup = [];
  for (let i = 2; i <= 10; i++) catFilteredSetup.push(mastered('milch', i, 10 + i));
  add('review-cat-filtered-flow', 1011, catFilteredSetup, [
    'R|cat|milch|review',
    'OPT|ok', 'NEXT',
    'OPT|bad', 'NEXT',
    'OPT|ok', 'NEXT',
    'OPT|ok', 'NEXT',
    'CLICK|#retryReview'
  ]);

  add('review-cat-noarticles-flow', 1012, [], [
    'R|cat|jahreszeiten|review',
    'OPT|ok', 'NEXT',
    'OPT|bad', 'NEXT',
    'SKIP',
    'OPT|ok', 'NEXT',
    'CLICK|#backBtn'
  ]);

  const catMasteredSkipSetup = [];
  for (let i = 1; i <= 10; i++) catMasteredSkipSetup.push(mastered('milch', i, 30 + i));
  add('review-cat-mastered-skip-undo', 1013, catMasteredSkipSetup, [
    'R|cat|milch|review',
    'SKIP',
    'CLICK|#retryReview',
    'MASTER',
    'UNDO',
    'CLICK|#retryReview'
  ]);

  add('review-cat-plural-wrong', 1015, [], [
    'R|cat|obst|review',
    'OPT|ok', 'NEXT',
    'OPT|bad', 'NEXT',
    'OPT|ok', 'NEXT',
    'OPT|bad', 'NEXT'
  ]);

  add('review-cat-empty', 1014, [
    mastered('jahreszeiten', 0, 1),
    mastered('jahreszeiten', 1, 2),
    mastered('jahreszeiten', 2, 3),
    mastered('jahreszeiten', 3, 4)
  ], [
    'R|cat|jahreszeiten|review',
    'CLICK|#backBtn'
  ]);

  // ---------- Global review: modes, empty, mcq/written steps, skip/mastered/undo, end/retry ----------
  add('global-modes-empty', 1020, [], [
    'R|globalModes',
    'CLICK|#backBtn'
  ]);
  add('global-modes-populated', 1021, [
    w('mcq', 'obst', 0, 1),
    w('mcq', 'milch', 1, 1)
  ], [
    'R|globalModes',
    'CLICK|.mode-btn[data-gmode="written"]',
    'CLICK|.mode-btn[data-gmode="mcq"]'
  ]);
  add('global-step-empty', 1022, [], [
    'R|free|globalMcq',
    'CLICK|#backBtn'
  ]);
  add('global-mcq-flow', 1023, [
    w('mcq', 'obst', 0, 1),
    w('mcq', 'milch', 1, 1),
    w('mcq', 'farben', 0, 1)
  ], [
    'R|free|globalMcq',
    'OPT|ok',
    'CLICK|#reviewSkipBtn',
    'CLICK|#reviewMasteredBtn',
    'NEXT',
    'SKIP',
    'OPT|bad',
    'NEXT',
    'CLICK|#retryG'
  ]);
  add('global-mcq-mastered-allskipped', 1024, [
    w('mcq', 'milch', 0, 1)
  ], [
    'R|free|globalMcq',
    'MASTER',
    'UNDO',
    'CLICK|#retryG'
  ]);
  add('global-allskipped-tomodes', 1025, [
    w('mcq', 'milch', 0, 1)
  ], [
    'R|free|globalMcq',
    'SKIP',
    'CLICK|#toGModes'
  ]);
  add('global-written-flow', 1026, [
    w('written', 'obst', 0, 1),
    w('written', 'milch', 1, 1)
  ], [
    'R|free|globalWritten',
    'TYPE|ok', 'ENTER', 'NEXT',
    'TYPE|bad', 'CLICK|#wSub', 'NEXT'
  ]);

  // ---------- Section quiz: shuffled all-words queue, answer/next, result, retry, back ----------
  add('quiz-flow', 1028, [], [
    'R|cat|jahreszeiten|quiz',
    'OPT|ok', 'NEXT',
    'OPT|bad', 'NEXT',
    'OPT|ok', 'NEXT',
    'OPT|ok', 'NEXT',
    'CLICK|#retryQuiz',
    'CLICK|#backBtn'
  ]);
  add('quiz-milch-builder', 1029, [], [
    'R|cat|milch|quiz',
    'OPT|idx|0', 'NEXT',
    'OPT|idx|1'
  ]);

  // ---------- Difficult bank: modes, empty, sorted queue, mcq/written, skip, end ----------
  add('diff-modes-empty', 1030, [], [
    'R|diffModes',
    'CLICK|#backBtn'
  ]);
  add('diff-modes-populated', 1031, [
    w('mcq', 'obst', 0, 1),
    w('written', 'milch', 1, 1)
  ], [
    'R|diffModes',
    'CLICK|.mode-btn[data-dmode="written"]',
    'CLICK|.mode-btn[data-dmode="mcq"]'
  ]);
  add('diff-step-empty', 1032, [], [
    'R|free|diffMcq',
    'CLICK|#backBtn',
    'R|free|diffWritten',
    'CLICK|#backBtn'
  ]);
  add('diff-mcq-flow', 1033, [
    w('mcq', 'obst', 0, 1),
    w('mcq', 'milch', 1, 4),
    w('mcq', 'farben', 0, 2)
  ], [
    'R|free|diffMcq',
    'OPT|ok', 'NEXT',
    'OPT|bad', 'NEXT',
    'SKIP',
    'CLICK|#retryD'
  ]);
  add('diff-written-flow', 1034, [
    w('written', 'obst', 0, 1),
    w('written', 'milch', 1, 3),
    w('written', 'farben', 0, 2)
  ], [
    'R|free|diffWritten',
    'TYPE|ok', 'ENTER', 'NEXT',
    'TYPE|bad', 'ENTER', 'NEXT',
    'SKIP',
    'CLICK|#toDModes'
  ]);
  add('diff-mastered-undo', 1035, [
    w('written', 'obst', 0, 1)
  ], [
    'R|free|diffWritten',
    'MASTER',
    'UNDO',
    'CLICK|#retryD'
  ]);

  // ---------- Flashcards: queue builder, flip, know/repeat (recordActivity before updateSrs), end/restart ----------
  add('flashcards-milch', 1040, [
    srsDate('milch', 0, 0, '2026-01-10', '2026-01-15'),
    srsDate('milch', 1, 1, '2026-01-10', '2026-01-15')
  ], [
    'R|flashcards|milch',
    'CLICK|#flashcard',
    'CLICK|#flashcard',
    'REPEAT',
    ...Array.from({ length: 10 }, () => 'KNOW'),
    'CLICK|#restartFc'
  ]);
  add('flashcards-jahreszeiten-end', 1041, [], [
    'R|flashcards|jahreszeiten',
    'KNOW',
    'REPEAT',
    'KNOW',
    'KNOW',
    'CLICK|#restartFc'
  ]);
  add('flashcards-unknown-category', 1042, [], [
    'R|flashcards|does_not_exist'
  ]);

  // ---------- SRS review: box -> mode choice, due queue, empty with/without records, end ----------
  add('srs-mcq-flow', 1050, [
    srsDate('obst', 0, 0, '2026-01-10', '2026-01-15'),
    srsDate('milch', 1, 0, '2026-01-10', '2026-01-15')
  ], [
    'R|free|srsReview',
    'OPT|ok', 'NEXT',
    'OPT|bad', 'NEXT',
    'CLICK|#toHomeSrs'
  ]);
  add('srs-written-flow', 1051, [
    srsDate('obst', 0, 1, '2026-01-10', '2026-01-15'),
    srsDate('milch', 1, 2, '2026-01-10', '2026-01-15')
  ], [
    'R|free|srsReview',
    'TYPE|ok', 'ENTER', 'NEXT',
    'TYPE|bad', 'CLICK|#wSub', 'NEXT',
    'CLICK|#toHomeSrs'
  ]);

  // Mixed box values: probe the real shuffled queue once, then write explicit actions.
  const mixedSetup = [
    srsDate('obst', 0, 0, '2026-01-10', '2026-01-15'),   // box 1 -> mcq
    srsDate('milch', 1, 1, '2026-01-10', '2026-01-15'), // box 2 -> written
    srsDate('milch', 8, 2, '2026-01-10', '2026-01-15')  // box 3 -> written
  ];
  const probeSeed = 1052;
  const probe = H.replayScenario({ id: 'probe', seed: probeSeed, setup: mixedSetup, actions: ['R|free|srsReview'] });
  const mixedQueue = probe.steps[0].session.exState.queue;
  if (!mixedQueue.some((it) => it[2] >= 2) || !mixedQueue.some((it) => it[2] < 2)) {
    throw new Error('gen_session_traces: mixed SRS probe did not contain both box < 2 and box >= 2');
  }
  const mixedActions = ['R|free|srsReview'];
  mixedQueue.forEach((it, i) => {
    if (it[2] >= 2) {
      mixedActions.push('TYPE|ok', 'ENTER', 'NEXT');
    } else {
      mixedActions.push(i % 2 === 0 ? 'OPT|ok' : 'OPT|bad', 'NEXT');
    }
  });
  mixedActions.push('CLICK|#toHomeSrs');
  add('srs-mixed-box-flow', probeSeed, mixedSetup, mixedActions);

  add('srs-empty-no-records', 1053, [], [
    'R|review',
    'R|free|srsReview',
    'CLICK|#backBtn'
  ]);
  add('srs-empty-with-records', 1054, [
    srsDate('milch', 0, 0, '2026-01-10', '2026-02-20')
  ], [
    'R|review',
    'R|free|srsReview',
    'CLICK|#backBtn'
  ]);
  add('srs-review-skip-all', 1055, [
    srsDate('farben', 0, 0, '2026-01-10', '2026-01-15'), // display box 1 -> mcq
    srsDate('milch', 1, 1, '2026-01-10', '2026-01-15')  // display box 2 -> written
  ], [
    'R|free|srsReview',
    'SKIP',
    'SKIP',
    'CLICK|#toHomeSrs'
  ]);
  add('srs-review-mastered-undo', 1056, [
    srsDate('farben', 0, 0, '2026-01-10', '2026-01-15')
  ], [
    'R|free|srsReview',
    'MASTER',
    'UNDO',
    'CLICK|#toHomeSrs'
  ]);

  // ---------- Starred list and starred review ----------
  add('starred-list-empty', 1060, [], [
    'R|starredList',
    'CLICK|#backBtn'
  ]);
  add('starred-list-populated', 1061, [
    star('obst', 0),
    star('milch', 1),
    star('jahreszeiten', 0),
    mastered('obst', 0, 1)
  ], [
    'R|starredList',
    'CLICK|.wl-speak',
    'CLICK|#startStarReviewBtn'
  ]);
  add('starred-review-flow', 1062, [
    star('obst', 0),
    star('obst', 1),
    star('milch', 1),
    star('farben', 0),
    mastered('obst', 0, 1)
  ], [
    'R|starredList',
    'R|free|starredReview',
    'OPT|ok', 'NEXT',
    'OPT|bad', 'NEXT',
    'SKIP',
    'CLICK|#toStarList'
  ]);
  add('starred-review-empty', 1063, [
    star('milch', 0),
    mastered('milch', 0, 1)
  ], [
    'R|free|starredReview',
    'CLICK|#backBtn'
  ]);
  add('starred-review-mastered-undo', 1064, [
    star('milch', 0)
  ], [
    'R|free|starredReview',
    'MASTER',
    'UNDO',
    'CLICK|#toStarList'
  ]);

  // ---------- Mastered list: empty, fromList restore ----------
  add('mastered-list-empty', 1070, [], [
    'R|masteredList',
    'CLICK|#backBtn'
  ]);
  add('mastered-list-restore', 1071, [
    mastered('obst', 0, 1),
    mastered('milch', 1, 2)
  ], [
    'R|masteredList',
    'CLICK|.mastered-restore-btn',
    'CLICK|.mastered-restore-btn'
  ]);

  // ---------- Category exercises through renderExercise/renderQuestion ----------
  add('exercise-mcq', 1080, [], [
    'R|cat|jahreszeiten|mcq',
    'OPT|ok', 'NEXT',
    'OPT|bad', 'NEXT'
  ]);
  add('exercise-article', 1081, [], [
    'R|cat|milch|article',
    'OPT|ok', 'NEXT',
    'OPT|bad', 'NEXT'
  ]);
  add('exercise-plural', 1082, [], [
    'R|cat|obst|plural',
    'OPT|ok', 'NEXT',
    'OPT|bad', 'NEXT'
  ]);
  add('exercise-listen', 1083, [], [
    'R|cat|jahreszeiten|listen',
    'OPT|ok', 'NEXT',
    'OPT|bad', 'NEXT'
  ]);
  add('exercise-written', 1084, [], [
    'R|cat|milch|written',
    'TYPE|noart', 'ENTER', 'NEXT',
    'TYPE|ok', 'ENTER', 'NEXT'
  ]);
  add('exercise-written-skip-undo', 1085, [], [
    'R|cat|milch|written',
    'WORDSKIP',
    'UNDO',
    'WORDSKIP',
    'CLICK|#backBtn'
  ]);

  const coreSetup = [];
  for (let i = 0; i < 20; i++) coreSetup.push(w('mcq', 'obst', i, 10));
  add('exercise-core-done-continue', 1086, coreSetup, [
    'R|cat|obst|mcq',
    'CLICK|#continueExtra'
  ]);
  add('exercise-core-done-next-cat', 1087, coreSetup, [
    'R|cat|obst|mcq',
    'CLICK|#goNextCat'
  ]);

  add('exercise-pick-null', 1088, [
    'UNLOCKED|milch|mcq|0'
  ], [
    'R|cat|milch|mcq',
    'CLICK|#backBtn'
  ]);

  // ---------- Conjugation: selection, pronouns, stages 1-4, missing prefix, synonym, scoring, missed/retry/round ----------
  const verbIdx = {};
  const verbCat = H.createSessionEnv({ seed: 1 }).categories.find((c) => c.id === 'verben');
  for (const wid of ['verben.sein', 'verben.gehen', 'verben.essen', 'verben.aufstehen']) {
    verbIdx[wid] = verbCat.words.findIndex((x) => x.id === wid);
    if (verbIdx[wid] < 0) throw new Error('gen_session_traces: verb missing ' + wid);
  }
  const vSein = verbIdx['verben.sein'];
  const vGehen = verbIdx['verben.gehen'];
  const vEssen = verbIdx['verben.essen'];
  const vAufstehen = verbIdx['verben.aufstehen'];

  const conjMainSetup = [
    w('mcq', 'verben', vSein, 1),
    w('mcq', 'verben', vAufstehen, 1),
    w('mcq', 'verben', vGehen, 1),
    // Distinct conj counts force deterministic session order: sein(0), aufstehen(1), gehen(2).
    w('conj', 'verben', vSein, 0),
    w('conj', 'verben', vAufstehen, 1),
    w('conj', 'verben', vGehen, 2)
  ];
  const conjMainActions = [
    'R|free|conj',
    // verb 1: sein, all four stages correct
    'TYPE|ok', 'ENTER', 'NEXT',
    'TYPE|ok', 'ENTER', 'NEXT',
    'TYPE|ok', 'ENTER', 'NEXT',
    'TYPE|ok', 'ENTER', 'NEXT',
    // verb 2: aufstehen — stage 1 missing prefix, stage 2 wrong, stages 3-4 correct
    'TYPE|lit:stehen', 'ENTER', 'NEXT',
    'TYPE|bad', 'ENTER', 'NEXT',
    'TYPE|ok', 'ENTER', 'NEXT',
    'TYPE|ok', 'ENTER', 'NEXT',
    // verb 3: gehen — stage 1 synonym "laufen", stages 2-4 correct
    'TYPE|lit:laufen', 'ENTER', 'NEXT',
    'TYPE|ok', 'ENTER', 'NEXT',
    'TYPE|ok', 'ENTER', 'NEXT',
    'TYPE|ok', 'ENTER', 'NEXT',
    // result: retry missed (aufstehen only), all four stages correct
    'CLICK|#conjRetryMissedBtn',
    'TYPE|ok', 'ENTER', 'NEXT',
    'TYPE|ok', 'ENTER', 'NEXT',
    'TYPE|ok', 'ENTER', 'NEXT',
    'TYPE|ok', 'ENTER', 'NEXT',
    // result: start a new round, then navigate back from the exercise
    'CLICK|#conjNewRoundBtn',
    'CLICK|#backBtn'
  ];
  add('conj-main-flow', 1090, conjMainSetup, conjMainActions);

  add('conj-empty-pool', 1091, [
    w('mcq', 'verben', vSein, 1),
    w('mcq', 'verben', vGehen, 1)
  ], [
    'R|free|conj',
    'CLICK|#conjGoOtherQuizzes',
    'CLICK|#backBtn'
  ]);

  add('conj-selection-order', 1092, [
    w('mcq', 'verben', vSein, 1),
    w('mcq', 'verben', vAufstehen, 1),
    w('mcq', 'verben', vGehen, 1),
    w('mcq', 'verben', vEssen, 1),
    w('conj', 'verben', vSein, 2),
    w('conj', 'verben', vAufstehen, 0),
    w('conj', 'verben', vGehen, 0),
    w('conj', 'verben', vEssen, 5)
  ], [
    'R|free|conj'
  ]);

  add('conj-check-direct', 1093, [], [
    'CALL|checkConjAnswer|sein|verben.sein|1|0',
    'CALL|checkConjAnswer|laufen|verben.gehen|1|0',
    'CALL|checkConjAnswer|stehen|verben.aufstehen|1|0',
    'CALL|checkConjAnswer|ich sein|verben.sein|1|0',
    'CALL|checkConjAnswer|ich bin|verben.sein|2|0',
    'CALL|checkConjAnswer|du bin|verben.sein|2|0',
    'CALL|checkConjAnswer|stehe|verben.aufstehen|2|0',
    'CALL|checkConjAnswer|aßt|verben.essen|3|1',
    'CALL|checkConjAnswer|warst|verben.sein|3|1',
    'CALL|checkConjAnswer|ich warst|verben.sein|3|1',
    'CALL|checkConjAnswer|er ist gewesen|verben.sein|4|2',
    'CALL|checkConjAnswer|stand|verben.aufstehen|3|2',
    'CALL|checkConjAnswer||verben.sein|4|2',
    'CALL|checkConjAnswer|x|verben.unknown|1|0',
    'CALL|checkConjAnswer|bin|verben.sein|2|9'
  ]);

  add('conj-back-reset', 1094, [
    w('mcq', 'verben', vSein, 1),
    w('mcq', 'verben', vAufstehen, 1),
    w('mcq', 'verben', vGehen, 1)
  ], [
    'R|free|conj',
    'CLICK|#backBtn'
  ]);

  return scenarios;
}

function main() {
  const outPath = process.argv[2] ? path.resolve(process.argv[2]) : DEFAULT_OUT;
  return Promise.resolve().then(async () => {
    const H = await import(pathToFileURL(path.join(ROOT, 'tests', 'helpers', 'session-harness.js')).href);
    const scenarios = buildScenarios(H);
    const ids = new Set();
    const traces = [];
    let totalSteps = 0;
    let totalRngDraws = 0;

    for (const sc of scenarios) {
      if (ids.has(sc.id)) throw new Error('duplicate scenario id ' + sc.id);
      ids.add(sc.id);
      const res = H.replayScenario({ id: sc.id, seed: sc.seed, setup: sc.setup, actions: sc.actions });
      const trace = {
        id: sc.id,
        seed: sc.seed,
        setup: sc.setup.slice(),
        actions: sc.actions.slice(),
        setupHash: res.setupHash,
        state: res.steps.map((s) => s.state),
        ui: res.steps.map((s) => s.ui),
        session: res.steps.map((s) => s.session),
        notify: res.steps.map((s) => s.notify),
        storage: res.steps.map((s) => s.storage),
        seeds: res.steps.map((s) => s.seeds),
        rng: res.steps.map((s) => s.rng.slice())
      };
      totalSteps += trace.actions.length;
      for (const r of trace.rng) totalRngDraws += r.length;
      traces.push(trace);
    }

    const fixture = {
      version: 1,
      name: 'session_traces',
      description: 'Stage 4g-1 golden traces for real review/quiz/flashcard/conjugation session code driven through a minimal fake DOM',
      hashAlgo: 'sha256',
      hashChars: H.HASH_CHARS,
      valueHashChars: H.VALUE_HASH_CHARS,
      startDate: '2026-01-15',
      seedCategoryOrder: H.createSessionEnv({ seed: 1 }).categories.map((c) => c.id),
      effectNote: 'per-step effect logs: notify = sync hook tokens in call order; storage = comma-separated storage events (code + key token + value hash for sets); seeds = comma-separated ensureProgress read-with-write entries',
      sessionNote: 'per-step session snapshot: compact exState (queue = [catId, idx, (box), (sources)]; counters) and conjState (sessionIndices, current index/stage, pronoun indices, stageResults, score, missed, done)',
      uiNote: 'per-step UI hash: deterministic DOM signature of #app plus appToast/appActionToast and the ordered capture log (toast/actionToast/refreshGoalDisplay/speak/go/goBack/CALL return/fn:<side-effect call order>)',
      sessionActionsDoc: H.SESSION_ACTIONS_DOC,
      setupOpsDoc: 'W|mode|cat|idx|val[|unlock], PROG|cat|mode|idx|count, UNLOCKED|cat|mode|n, S|cat|idx, U|cat|idx|slot, r|slot|kind, SRSDATE|cat|idx|box|lastDate|nextDate, plus engine ops from engine-harness applyOp (setup effects are not recorded; setupHash covers resulting state)',
      notifyHookTokens: H.SYNC_HOOK_TOKENS,
      storageEventCodes: Object.fromEntries(Object.entries(H.STORAGE_EVENT_CODES).map(([code, meta]) => [code, meta.target + '.' + meta.op])),
      storageKeyTokens: H.STORAGE_KEY_TOKENS,
      seedModeTokens: H.SEED_MODE_TOKENS,
      traces
    };
    const text = JSON.stringify(fixture) + '\n';
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, text, 'utf8');
    const digest = crypto.createHash('sha256').update(text, 'utf8').digest('hex');
    process.stdout.write(JSON.stringify({
      output: outPath,
      version: 1,
      scenarios: traces.length,
      totalSteps,
      totalRngDraws,
      bytes: Buffer.byteLength(text, 'utf8'),
      sha256: digest
    }) + '\n');
  });
}

main().catch((err) => {
  process.stderr.write((err && err.stack) ? err.stack + '\n' : String(err) + '\n');
  process.exit(1);
});
