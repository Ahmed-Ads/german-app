/**
 * tests/session_characterization.test.js
 *
 * Stage 4g-1 golden replay suite for the REAL review / quiz / flashcard /
 * conjugation session code in index.html, driven through the minimal fake DOM
 * in tests/helpers/fake-dom.js and the vm sandbox in
 * tests/helpers/session-harness.js.
 *
 * Every scenario recorded by tools/gen_session_traces.js in
 * tests/fixtures/session_traces.json must replay with the same:
 *   - setup state hash,
 *   - combined engine + session state hash,
 *   - compact exState / conjState snapshot (queue, position, counters),
 *   - UI/DOM + capture-log signature,
 *   - fixture-v2-compatible notify / storage / seeds effect logs,
 *   - exact Math.random draw sequence.
 *
 * The mutation self-tests at the bottom replay a throw-away copy of the session
 * source with one altered line and prove the golden trace FAILS, so a silent
 * behaviour change in session code cannot pass this suite.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { describe, it, expect } from 'vitest';
import {
  replayScenario,
  decodeNotifyLog,
  decodeStorageLog,
  decodeSeedLog,
  stableStringify,
  HASH_CHARS,
  VALUE_HASH_CHARS,
  SYNC_HOOK_TOKENS,
  STORAGE_EVENT_CODES,
  STORAGE_KEY_TOKENS,
  SEED_MODE_TOKENS
} from './helpers/session-harness.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FIXTURE_PATH = path.join(__dirname, 'fixtures', 'session_traces.json');
const MAX_FIXTURE_BYTES = 1.5 * 1024 * 1024;

const rawFixture = fs.readFileSync(FIXTURE_PATH, 'utf8');
const fixture = JSON.parse(rawFixture);
const HASH_RE = new RegExp('^[0-9a-f]{' + HASH_CHARS + '}$');

function diffTrace(trace, replayed) {
  const diff = {
    setupMismatch: false,
    lengthMismatch: null,
    stateSteps: [],
    uiSteps: [],
    sessionSteps: [],
    notifySteps: [],
    storageSteps: [],
    seedSteps: [],
    rngSteps: []
  };
  const actions = trace.actions || [];
  if (replayed.steps.length !== actions.length ||
      replayed.state.length !== actions.length ||
      replayed.ui.length !== actions.length ||
      replayed.session.length !== actions.length ||
      replayed.notify.length !== actions.length ||
      replayed.storage.length !== actions.length ||
      replayed.seeds.length !== actions.length ||
      replayed.rng.length !== actions.length) {
    diff.lengthMismatch = {
      steps: replayed.steps.length,
      state: replayed.state.length,
      ui: replayed.ui.length,
      session: replayed.session.length,
      notify: replayed.notify.length,
      storage: replayed.storage.length,
      seeds: replayed.seeds.length,
      rng: replayed.rng.length,
      golden: actions.length
    };
    return diff;
  }
  if (replayed.setupHash !== trace.setupHash) diff.setupMismatch = true;
  for (let i = 0; i < actions.length; i++) {
    if (replayed.state[i] !== trace.state[i]) diff.stateSteps.push(i);
    if (replayed.ui[i] !== trace.ui[i]) diff.uiSteps.push(i);
    if (stableStringify(replayed.session[i]) !== stableStringify(trace.session[i])) diff.sessionSteps.push(i);
    if (replayed.notify[i] !== trace.notify[i]) diff.notifySteps.push(i);
    if (replayed.storage[i] !== trace.storage[i]) diff.storageSteps.push(i);
    if (replayed.seeds[i] !== trace.seeds[i]) diff.seedSteps.push(i);
    if (stableStringify(replayed.rng[i]) !== stableStringify(trace.rng[i])) diff.rngSteps.push(i);
  }
  return diff;
}

function hasMismatch(diff) {
  return !!(
    diff.setupMismatch ||
    diff.lengthMismatch ||
    diff.stateSteps.length ||
    diff.uiSteps.length ||
    diff.sessionSteps.length ||
    diff.notifySteps.length ||
    diff.storageSteps.length ||
    diff.seedSteps.length ||
    diff.rngSteps.length
  );
}

function describeMismatch(trace, replayed, diff) {
  const firstIndices = [
    ...diff.stateSteps,
    ...diff.uiSteps,
    ...diff.sessionSteps,
    ...diff.notifySteps,
    ...diff.storageSteps,
    ...diff.seedSteps,
    ...diff.rngSteps
  ];
  const firstStep = firstIndices.length ? Math.min(...firstIndices) : null;
  const lines = [];
  lines.push('scenario ' + trace.id + ' (seed ' + trace.seed + ')' +
    (firstStep === null ? '' : ', first mismatch step ' + firstStep + ' (' + trace.actions[firstStep] + ')'));
  if (diff.setupMismatch) lines.push('  setupHash ' + replayed.setupHash + ' != ' + trace.setupHash);
  if (diff.lengthMismatch) lines.push('  step/log length mismatch ' + JSON.stringify(diff.lengthMismatch));
  if (diff.stateSteps.length) {
    const i = diff.stateSteps[0];
    lines.push('  state[' + i + ']: ' + replayed.state[i] + ' != ' + trace.state[i]);
  }
  if (diff.uiSteps.length) {
    const i = diff.uiSteps[0];
    lines.push('  ui[' + i + ']: ' + replayed.ui[i] + ' != ' + trace.ui[i]);
  }
  if (diff.sessionSteps.length) {
    const i = diff.sessionSteps[0];
    lines.push('  session[' + i + ']: ' + stableStringify(replayed.session[i]) + ' != ' + stableStringify(trace.session[i]));
  }
  if (diff.notifySteps.length) {
    const i = diff.notifySteps[0];
    lines.push('  notify[' + i + ']: ' + JSON.stringify(replayed.notify[i]) + ' != ' + JSON.stringify(trace.notify[i]));
  }
  if (diff.storageSteps.length) {
    const i = diff.storageSteps[0];
    lines.push('  storage[' + i + ']: ' + JSON.stringify(replayed.storage[i]) + ' != ' + JSON.stringify(trace.storage[i]));
  }
  if (diff.seedSteps.length) {
    const i = diff.seedSteps[0];
    lines.push('  seeds[' + i + ']: ' + JSON.stringify(replayed.seeds[i]) + ' != ' + JSON.stringify(trace.seeds[i]));
  }
  if (diff.rngSteps.length) {
    const i = diff.rngSteps[0];
    lines.push('  rng[' + i + ']: draws ' + replayed.rng[i].length + ' != ' + trace.rng[i].length +
      (replayed.rng[i].length && trace.rng[i].length
        ? ' (first golden=' + trace.rng[i][0] + ', replayed=' + replayed.rng[i][0] + ')'
        : ''));
  }
  const counts = {
    state: diff.stateSteps.length,
    ui: diff.uiSteps.length,
    session: diff.sessionSteps.length,
    notify: diff.notifySteps.length,
    storage: diff.storageSteps.length,
    seeds: diff.seedSteps.length,
    rng: diff.rngSteps.length
  };
  lines.push('  mismatched step counts: ' + JSON.stringify(counts));
  return lines.join('\n');
}

describe('session characterization fixture (shape)', () => {
  it('is under 1.5 MB and uses the documented session-trace schema', () => {
    expect(Buffer.byteLength(rawFixture, 'utf8')).toBeLessThanOrEqual(MAX_FIXTURE_BYTES);
    expect(fixture.version).toBe(1);
    expect(fixture.name).toBe('session_traces');
    expect(fixture.hashAlgo).toBe('sha256');
    expect(fixture.hashChars).toBe(HASH_CHARS);
    expect(fixture.valueHashChars).toBe(VALUE_HASH_CHARS);
    expect(fixture.startDate).toBe('2026-01-15');
    expect(fixture.notifyHookTokens).toEqual(SYNC_HOOK_TOKENS);
    expect(fixture.storageKeyTokens).toEqual(STORAGE_KEY_TOKENS);
    expect(fixture.seedModeTokens).toEqual(SEED_MODE_TOKENS);
    expect(fixture.storageEventCodes).toEqual(Object.fromEntries(
      Object.entries(STORAGE_EVENT_CODES).map(([code, meta]) => [code, meta.target + '.' + meta.op])
    ));
    expect(Array.isArray(fixture.seedCategoryOrder)).toBe(true);
    expect(fixture.seedCategoryOrder.length).toBeGreaterThan(0);
    expect(Array.isArray(fixture.traces)).toBe(true);
    expect(fixture.traces.length).toBeGreaterThanOrEqual(50);

    const ids = new Set();
    const seeds = new Set();
    for (const trace of fixture.traces) {
      expect(typeof trace.id).toBe('string');
      expect(ids.has(trace.id)).toBe(false);
      ids.add(trace.id);
      expect(Number.isInteger(trace.seed)).toBe(true);
      expect(seeds.has(trace.seed)).toBe(false);
      seeds.add(trace.seed);
      expect(Array.isArray(trace.setup)).toBe(true);
      expect(Array.isArray(trace.actions)).toBe(true);
      expect(trace.actions.length).toBeGreaterThan(0);
      expect(HASH_RE.test(trace.setupHash)).toBe(true);
      for (const key of ['state', 'ui', 'session', 'notify', 'storage', 'seeds', 'rng']) {
        expect(Array.isArray(trace[key]), key + ' array missing in ' + trace.id).toBe(true);
        expect(trace[key].length, key + ' length in ' + trace.id).toBe(trace.actions.length);
      }
      for (const h of trace.state) expect(HASH_RE.test(h)).toBe(true);
      for (const h of trace.ui) expect(HASH_RE.test(h)).toBe(true);
      for (let i = 0; i < trace.actions.length; i++) {
        expect(trace.session[i] && typeof trace.session[i] === 'object').toBe(true);
        decodeNotifyLog(trace.notify[i]);
        decodeStorageLog(trace.storage[i]);
        decodeSeedLog(trace.seeds[i], fixture.seedCategoryOrder);
        expect(Array.isArray(trace.rng[i])).toBe(true);
        for (const draw of trace.rng[i]) {
          expect(typeof draw).toBe('number');
          expect(draw).toBeGreaterThanOrEqual(0);
          expect(draw).toBeLessThan(1);
        }
      }
    }
    expect(seeds.size).toBe(fixture.traces.length);
  });

  it('contains scenarios for every required 4g-1 flow family', () => {
    const byId = new Map(fixture.traces.map((t) => [t.id, t]));
    const requiredIds = [
      'review-summary-empty', 'review-summary-populated',
      'review-summary-no-due-with-records', 'review-summary-due-nonarticle',
      'review-cat-builder-milch', 'review-cat-filtered-flow',
      'review-cat-noarticles-flow', 'review-cat-mastered-skip-undo', 'review-cat-empty',
      'global-modes-empty', 'global-modes-populated', 'global-step-empty',
      'global-mcq-flow', 'global-mcq-mastered-allskipped', 'global-allskipped-tomodes',
      'global-written-flow', 'quiz-flow', 'quiz-milch-builder',
      'diff-modes-empty', 'diff-modes-populated', 'diff-step-empty',
      'diff-mcq-flow', 'diff-written-flow', 'diff-mastered-undo',
      'flashcards-milch', 'flashcards-jahreszeiten-end', 'flashcards-unknown-category',
      'srs-mcq-flow', 'srs-written-flow', 'srs-mixed-box-flow',
      'srs-empty-no-records', 'srs-empty-with-records',
      'srs-review-skip-all', 'srs-review-mastered-undo',
      'starred-list-empty', 'starred-list-populated', 'starred-review-flow',
      'starred-review-empty', 'starred-review-mastered-undo',
      'mastered-list-empty', 'mastered-list-restore',
      'exercise-mcq', 'exercise-article', 'exercise-plural', 'exercise-listen',
      'exercise-written', 'exercise-written-skip-undo',
      'exercise-core-done-continue', 'exercise-core-done-next-cat', 'exercise-pick-null',
      'conj-main-flow', 'conj-empty-pool', 'conj-selection-order',
      'conj-check-direct', 'conj-back-reset'
    ];
    for (const id of requiredIds) {
      expect(byId.has(id), 'missing scenario ' + id).toBe(true);
    }

    const actionTags = new Set();
    let steps = 0;
    let rngDraws = 0;
    for (const trace of fixture.traces) {
      steps += trace.actions.length;
      for (const r of trace.rng) rngDraws += r.length;
      for (const action of trace.actions) actionTags.add(action.split('|')[0]);
    }
    for (const tag of ['R', 'CLICK', 'OPT', 'TYPE', 'ENTER', 'NEXT', 'SKIP', 'MASTER',
      'WORDSKIP', 'UNDO', 'KNOW', 'REPEAT', 'CALL']) {
      expect(actionTags.has(tag), 'missing action family ' + tag).toBe(true);
    }
    expect(steps).toBeGreaterThanOrEqual(300);
    expect(rngDraws).toBeGreaterThan(5000);

    // SRS box >= 2 chooses written input, box 1 chooses multiple choice.
    const srsMixed = byId.get('srs-mixed-box-flow');
    const mixedQueue = srsMixed.session[0].exState.queue;
    expect(mixedQueue.some((it) => it[2] >= 2)).toBe(true);
    expect(mixedQueue.some((it) => it[2] < 2)).toBe(true);
    expect(srsMixed.actions.includes('TYPE|ok')).toBe(true);
    expect(srsMixed.actions.some((a) => a.startsWith('OPT|'))).toBe(true);

    // Quiz reaches the result screen and retries with a fresh shuffled queue.
    const quiz = byId.get('quiz-flow');
    expect(quiz.session[0].exState.mode).toBe('quiz');
    expect(quiz.session[8].exState.pos).toBe(4);
    expect(quiz.session[9].exState.pos).toBe(0);
    expect(quiz.session[9].exState.queue).not.toEqual(quiz.session[0].exState.queue);

    // Conjugation covers all four stages, synonym acceptance, missing-prefix hint,
    // missed tracking, retry, new round and back reset.
    const conj = byId.get('conj-main-flow');
    const conjSessions = conj.session.map((s) => s.conjState).filter(Boolean);
    expect(conjSessions.some((c) => c.stageResults && c.stageResults.length === 4 && c.stageResults.every(Boolean))).toBe(true);
    expect(conjSessions.some((c) => c.missed && c.missed.length > 0)).toBe(true);
    expect(conjSessions.some((c) => c.lastResult && c.lastResult.matchedSynonym === 'verben.laufen')).toBe(true);
    expect(conjSessions.some((c) => c.lastResult && c.lastResult.missingPrefix === true)).toBe(true);
    expect(conj.session[conj.actions.length - 1].conjState).toBe(null);

    // Review summary scenarios are pure renders (no RNG) and preserve the
    // inline summary cards and navigation calls.
    for (const id of ['review-summary-empty', 'review-summary-populated',
      'review-summary-no-due-with-records', 'review-summary-due-nonarticle']) {
      const trace = byId.get(id);
      expect(trace.rng.every((r) => r.length === 0)).toBe(true);
      expect(trace.actions[0]).toBe('R|review');
      expect(trace.actions.some((a) => a.startsWith('CLICK|#startReviewBtn'))).toBe(true);
    }

    // Core-complete screen is rendered before continuing to extra words.
    expect(byId.get('exercise-core-done-continue').session[0].exState).toBe(null);
    expect(byId.get('exercise-core-done-continue').session[1].exState.catId).toBe('obst');
  });
});

describe('session characterization replay (golden traces)', () => {
  it('replays every scenario and matches state, session snapshot, UI, effects and RNG draws', () => {
    let stepsChecked = 0;
    let failingTraces = 0;
    let firstFailure = null;
    const failures = [];

    for (const trace of fixture.traces) {
      const replayed = replayScenario({ seed: trace.seed, setup: trace.setup, actions: trace.actions });
      const diff = diffTrace(trace, replayed);
      stepsChecked += trace.actions.length;
      if (hasMismatch(diff)) {
        failingTraces++;
        if (failures.length < 10) failures.push(describeMismatch(trace, replayed, diff));
        if (firstFailure === null) firstFailure = describeMismatch(trace, replayed, diff);
      }
    }

    expect(stepsChecked).toBeGreaterThanOrEqual(300);
    expect(failingTraces, 'golden replay mismatches:\n' + failures.join('\n')).toBe(0);
  }, 120000);
});

/* ------------------------------------------------------------------ *
 * Mutation self-tests: one changed line in throw-away production
 * session code must make the golden trace fail.
 * ------------------------------------------------------------------ */

const SESSION_MUTATIONS = [
  {
    name: 'review summary learned count (+1)',
    targetId: 'review-summary-populated',
    target: 'engine',
    patch: {
      from: '  const poolCount = poolsLearnedPool(state, categories).length;',
      to: '  const poolCount = poolsLearnedPool(state, categories).length + 1;'
    }
  },
  {
    name: 'category review queue filter ignores mastered words',
    targetId: 'review-cat-filtered-flow',
    target: 'engine',
    patch: {
      from: '    .filter(it => !(cat.words[it.idx] && cat.words[it.idx].id && isMasteredFn(cat.words[it.idx].id))));',
      to: '    .filter(it => true));'
    }
  },
  {
    name: 'SRS due queue shuffle removed',
    targetId: 'srs-written-flow',
    target: 'engine',
    patch: {
      from: 'function sessionBuildSrsReviewQueue(pool, shuffleFn){\n  const doShuffle = shuffleFn || SESSION_DEPS.shuffle;\n  return doShuffle(pool);',
      to: 'function sessionBuildSrsReviewQueue(pool, shuffleFn){\n  const doShuffle = shuffleFn || SESSION_DEPS.shuffle;\n  return pool;'
    }
  },
  {
    name: 'SRS box threshold raised from >=2 to >=3',
    targetId: 'srs-written-flow',
    target: 'engine',
    patch: {
      from: "  return item.box >= 2 ? 'written' : 'mcq';",
      to: "  return item.box >= 3 ? 'written' : 'mcq';"
    }
  },
  {
    name: 'flashcard know: updateSrs moved before recordActivity',
    targetId: 'flashcards-milch',
    patch: {
      from: "    recordActivity(true, item.catId, item.idx);\n    refreshGoalDisplay();\n    updateSrs(item.catId, item.idx, true, 'flashcard');",
      to: "    updateSrs(item.catId, item.idx, true, 'flashcard');\n    recordActivity(true, item.catId, item.idx);\n    refreshGoalDisplay();"
    }
  },
  {
    name: 'flashcard queue shuffle removed',
    targetId: 'flashcards-jahreszeiten-end',
    target: 'engine',
    patch: {
      from: 'function sessionBuildFlashcardQueue(cat, shuffleFn){\n  const doShuffle = shuffleFn || SESSION_DEPS.shuffle;\n  return doShuffle(cat.words.map((w, idx) => ({ catId: cat.id, cat, idx, word: w })));',
      to: 'function sessionBuildFlashcardQueue(cat, shuffleFn){\n  const doShuffle = shuffleFn || SESSION_DEPS.shuffle;\n  return cat.words.map((w, idx) => ({ catId: cat.id, cat, idx, word: w }));'
    }
  },
  {
    name: 'flashcard flip does not toggle flipped class',
    targetId: 'flashcards-milch',
    patch: {
      from: "  if(card) card.classList.toggle('flipped');",
      to: '  if(card) { /* mutation: no class toggle */ }'
    }
  },
  {
    name: 'mastered counter increments by 2',
    targetId: 'review-cat-mastered-skip-undo',
    target: 'engine',
    patch: {
      from: '  state.masteredCount = (state.masteredCount || 0) + 1;',
      to: '  state.masteredCount = (state.masteredCount || 0) + 2;'
    }
  },
  {
    name: 'skip counter adds an extra step',
    targetId: 'review-cat-noarticles-flow',
    target: 'engine',
    patch: {
      from: 'function sessionReviewSkipStep(state, steps){\n  if(!state || state.answered) return false;\n  state.skipped = (state.skipped || 0) + steps;',
      to: 'function sessionReviewSkipStep(state, steps){\n  if(!state || state.answered) return false;\n  state.skipped = (state.skipped || 0) + steps + 1;'
    }
  },
  {
    name: 'mastered undo does not restore the SRS record',
    targetId: 'review-cat-mastered-skip-undo',
    target: 'engine',
    patch: {
      from: '  restoreFn(plan.wid, plan.prev);',
      to: '  /* mutation: restoreFn(plan.wid, plan.prev); */'
    }
  },
  {
    name: 'conjugation stage-4 score increments by 2',
    targetId: 'conj-main-flow',
    target: 'engine',
    patch: {
      from: '  if(allOk) state.score++;',
      to: '  if(allOk) state.score += 2;'
    }
  },
  {
    name: 'conjugation misses are not recorded',
    targetId: 'conj-main-flow',
    target: 'engine',
    patch: {
      from: '  else state.missed.push({ verbIdx, stages: state.stageResults.slice() });',
      to: '  else { /* mutation: missed not recorded */ }'
    }
  },
  {
    name: 'conjugation stage-1 synonym acceptance disabled',
    targetId: 'conj-check-direct',
    target: 'engine',
    patch: {
      from: "      if(cleanInput === normalizeDe(syn.n).replace(/\\s+/g, ' ').trim()){",
      to: '      if(false){'
    }
  },
  {
    name: 'conjugation session selection capped at 2 verbs',
    targetId: 'conj-main-flow',
    patch: {
      from: "    const sessionIndices = selectConjSession(pool, i => getWordCount('verben', 'conj', i), 10);",
      to: "    const sessionIndices = selectConjSession(pool, i => getWordCount('verben', 'conj', i), 2);"
    }
  },
  {
    name: 'quiz queue shuffle removed',
    targetId: 'quiz-flow',
    target: 'engine',
    patch: {
      from: 'function sessionBuildQuizQueue(cat, shuffleFn){\n  const doShuffle = shuffleFn || SESSION_DEPS.shuffle;\n  return doShuffle(cat.words.map((_,i)=>i));',
      to: 'function sessionBuildQuizQueue(cat, shuffleFn){\n  const doShuffle = shuffleFn || SESSION_DEPS.shuffle;\n  return cat.words.map((_,i)=>i);'
    }
  },
  {
    name: 'difficult-bank sorted queue reversed',
    targetId: 'diff-mcq-flow',
    target: 'engine',
    patch: {
      from: 'function sessionBuildDifficultReviewQueue(pool){\n  return pool;',
      to: 'function sessionBuildDifficultReviewQueue(pool){\n  return pool.slice().reverse();'
    }
  },
  {
    name: 'global review learned queue shuffle removed',
    targetId: 'global-mcq-flow',
    target: 'engine',
    patch: {
      from: 'function sessionBuildGlobalReviewQueue(pool, shuffleFn){\n  const doShuffle = shuffleFn || SESSION_DEPS.shuffle;\n  return doShuffle(pool);',
      to: 'function sessionBuildGlobalReviewQueue(pool, shuffleFn){\n  const doShuffle = shuffleFn || SESSION_DEPS.shuffle;\n  return pool;'
    }
  },
  {
    name: 'written skip sets count to threshold + 1',
    targetId: 'exercise-written-skip-undo',
    patch: {
      from: '        setWordCount(cat.id, mode, idx, th);',
      to: '        setWordCount(cat.id, mode, idx, th + 1);'
    }
  }
];

describe('session characterization mutation self-tests', () => {
  const byId = new Map(fixture.traces.map((t) => [t.id, t]));
  for (const mutation of SESSION_MUTATIONS) {
    it('fails replay when mutating: ' + mutation.name, () => {
      const trace = byId.get(mutation.targetId);
      expect(trace, 'missing target scenario ' + mutation.targetId).toBeDefined();
      let detected = false;
      let detail = '';
      try {
        const mutationOptions = mutation.target === 'engine'
          ? { enginePatches: [mutation.patch] }
          : mutation.target === 'fn'
            ? { fnPatches: [mutation.patch] }
            : { sessionPatches: [mutation.patch] };
        const replayed = replayScenario(
          { id: trace.id, seed: trace.seed, setup: trace.setup, actions: trace.actions },
          { mutation: mutationOptions }
        );
        const diff = diffTrace(trace, replayed);
        detected = hasMismatch(diff);
        detail = detected ? '' : ' (no hash/state/log/RNG mismatch)';
      } catch (error) {
        // A mutated session may also fail earlier by rendering a different
        // screen (e.g. missing #retryReview or written input); that is still a
        // replay failure and counts as detected.
        detected = true;
        detail = ' (replay threw: ' + error.message + ')';
      }
      expect(detected, 'mutation was NOT detected by scenario ' + trace.id + detail).toBe(true);
    }, 30000);
  }
});
