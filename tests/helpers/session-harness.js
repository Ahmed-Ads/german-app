/**
 * tests/helpers/session-harness.js
 *
 * Stage 4g-1 characterization harness for REAL review / quiz / flashcard /
 * conjugation session code in index.html.
 *
 * It builds on tests/helpers/engine-harness.js (same deterministic clock,
 * seeded mulberry32 RNG, storage fakes, engine modules and effect encodings)
 * and adds:
 *   - tests/helpers/fake-dom.js (minimal fake DOM: innerHTML parsing, selectors,
 *     click/keydown events, classList/dataset/style/toasts),
 *   - loading the production render* / helper functions from index.html into
 *     the same vm context (no re-implementation of session logic),
 *   - a scenario runner that executes real clicks / typing / key presses and
 *     records, after every step:
 *       * compact exState / conjState session state (queue, position, counters),
 *       * a combined engine + session state hash,
 *       * a DOM/UI signature hash,
 *       * the fixture-v2-compatible notify/storage/seeds effect logs,
 *       * the exact RNG draw values consumed during the step.
 *
 * Used by tools/gen_session_traces.js and tests/session_characterization.test.js.
 */

import crypto from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  createEnv,
  applyOp,
  emptyStepEffects,
  encodeNotifyEvents,
  encodeStorageEvent,
  encodeSeedEvent,
  decodeNotifyLog,
  decodeStorageLog,
  decodeSeedLog,
  stateSnapshot,
  stableStringify,
  shortHash,
  diffStateObjects,
  DEFAULT_NOW_MS,
  HASH_CHARS,
  VALUE_HASH_CHARS,
  SYNC_HOOK_TOKENS,
  STORAGE_EVENT_CODES,
  STORAGE_KEY_TOKENS,
  SEED_MODE_TOKENS
} from './engine-harness.js';
import { loadFunctions, loadBlock, readIndexHtml } from './app-source.js';
import { createFakeDocument, domSignature, FakeEvent } from './fake-dom.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..', '..');
const INDEX_PATH = path.join(ROOT, 'index.html');

/** Production functions that make up the 4g session/UI surface under test. */
export const SESSION_FUNCTIONS = [
  // Session render / flow functions.
  'checkConjAnswer',
  'newConjState',
  'renderConjExercise',
  'renderReview',
  'renderReviewCat',
  'renderGlobalReviewModes',
  'renderGlobalReviewStep',
  'renderDifficultModes',
  'renderDifficultStep',
  'renderReviewScreen',
  'renderFlashcards',
  'flipFlashcard',
  'renderStarredList',
  'renderSrsReviewStep',
  'renderStarredReviewStep',
  'renderQuestion',
  'renderQuiz',
  'renderExercise',
  'renderMasteredList',
  'attachReviewControls',
  'reviewControlRowHtml',
  'hideReviewControls',
  'isReviewFlowState',
  'allSkippedMessageHtml',
  'reviewTotalQ',
  'modeLabel',
  // Rendering / feedback / UI helpers called by the session functions.
  'starGlyph',
  'safeArticle',
  'genderTag',
  'miniSpeak',
  'speakText',
  'noteLine',
  'sentenceLine',
  'renderVerbPanel',
  'pluralDistractors',
  'buildMcqDistractors',
  'buildListenDistractors',
  'exerciseTopBar',
  'optionDeHtml',
  'optionItemHtml',
  'markAnswerOptions',
  'resultSummaryHtml',
  'buildFeedbackHtml',
  'headerHtml',
  'exerciseProgressForHeader',
  'renderUmlautBar',
  'showToast',
  'showToastWithAction',
  'dismissActionToast',
  'refreshGoalDisplay'
];

let cachedSource = null;
function productionSessionSource() {
  if (cachedSource === null) {
    const html = readIndexHtml();
    const lines = html.split('\n');
    const simpleConsts = ['MINI_SPEAK_SVG', 'KANZ_MARK_SVG', 'VERB_PRONOUNS', 'ALL_PRONOUNS', 'NO_PLURAL_LABEL'];
    const constLines = [];
    for (const name of simpleConsts) {
      const line = lines.find((l) => l.startsWith(`const ${name} = `) && l.trimEnd().endsWith(';'));
      if (!line) throw new Error('session-harness: const line not found: ' + name);
      constLines.push(line);
    }
    const verbForms = loadBlock(
      'const VERB_FORMS = {',
      "if(typeof window !== 'undefined'){ window.VERB_FORMS = VERB_FORMS; }"
    );
    // Production document-level click delegation (flashcard flip, flashcard /
    // word-list star toggles, starred-list removal, empty-state route). Loading
    // the real block lets fake-DOM clicks drive those handlers unchanged.
    const globalClickDelegation = loadBlock(
      '// Global event delegation handler for all interactive UI elements',
      '});'
    );
    cachedSource = [
      constLines.join('\n'),
      verbForms,
      loadFunctions(SESSION_FUNCTIONS),
      globalClickDelegation
    ].join('\n');
  }
  return cachedSource;
}

function sessionConstsSource() {
  // small accessor so createSessionEnv can compile just the constants first
  // (kept separate from function loading only for clearer error messages).
  return productionSessionSource();
}

function extractBlockConst(name) {
  const html = readIndexHtml();
  const lines = html.split('\n');
  const line = lines.find((l) => l.startsWith(`const ${name} = `) && l.trimEnd().endsWith(';'));
  if (!line) throw new Error('session-harness: const line not found: ' + name);
  return line;
}

/** Deterministic DOM/UI signature hash (current rendered app + toast + UI calls). */
export function uiSignature(env) {
  const doc = env.sandbox.document;
  const app = doc.getElementById('app');
  const toast = doc.getElementById('appToast');
  const actionToast = doc.getElementById('appActionToast');
  const actionToastBtn = actionToast ? actionToast.querySelector('.app-action-toast__btn') : null;
  const calls = env.callLog ? env.callLog.slice() : [];
  return shortHash(stableStringify({
    app: domSignature(app),
    toast: toast ? {
      text: toast.textContent,
      cls: toast.getAttribute('class') || ''
    } : null,
    actionToast: actionToast ? {
      text: actionToast.textContent,
      btn: actionToastBtn ? actionToastBtn.textContent : null,
      cls: actionToast.getAttribute('class') || ''
    } : null,
    calls
  }));
}

function compactQueue(queue) {
  if (!Array.isArray(queue)) return null;
  return queue.map((item) => {
    if (item && typeof item === 'object' && 'catId' in item && 'idx' in item) {
      const out = [item.catId, item.idx];
      if (item.box !== undefined) out.push(item.box);
      if (Array.isArray(item.sources) && item.sources.length) out.push(item.sources.slice());
      return out;
    }
    if (item && typeof item === 'object' && 'idx' in item && 'word' in item) {
      return [item.catId || null, item.idx];
    }
    return item;
  });
}

/** Compact, deterministic exState / conjState snapshot recorded per step. */
export function sessionSnapshot(env) {
  const s = env.sandbox;
  const ex = s.exState;
  const conj = s.conjState;
  let exOut = null;
  if (ex && typeof ex === 'object') {
    exOut = {};
    const keys = [
      'kind', 'catId', 'mode', 'actualMode', 'idx', 'stage', 'pos', 'totalQ',
      'correct', 'wrongCount', 'answered', 'skipped', 'masteredCount',
      'known', 'repeated', 'lastOk'
    ];
    for (const key of keys) {
      if (ex[key] !== undefined) exOut[key] = ex[key];
    }
    if (ex.queue !== undefined) exOut.queue = compactQueue(ex.queue);
  }
  let conjOut = null;
  if (conj && typeof conj === 'object') {
    conjOut = {};
    const keys = [
      'sessionIndices', 'currentIndex', 'currentStage', 'presPronounIdx',
      'pretPronounIdx', 'stageResults', 'score', 'answered', 'runRecorded',
      'done', 'missed', 'lastResult'
    ];
    for (const key of keys) {
      if (conj[key] !== undefined) {
        if (Array.isArray(conj[key])) conjOut[key] = JSON.parse(JSON.stringify(conj[key]));
        else if (conj[key] && typeof conj[key] === 'object') {
          const r = conj[key];
          conjOut[key] = {
            ok: !!r.ok,
            expected: r.expected === undefined ? '' : r.expected,
            altExpected: r.altExpected === undefined ? null : r.altExpected,
            missingPrefix: !!r.missingPrefix,
            hint: r.hint === undefined ? null : r.hint,
            isSynonym: !!r.isSynonym,
            matchedSynonym: r.matchedSynonym && r.matchedSynonym.id ? r.matchedSynonym.id : null
          };
        } else conjOut[key] = conj[key];
      }
    }
  }
  return { exState: exOut, conjState: conjOut };
}

export function hashSessionState(env) {
  return shortHash(stableStringify({
    engine: stateSnapshot(env),
    session: sessionSnapshot(env)
  }));
}

export const SESSION_ACTIONS_DOC =
  'R|review, R|globalModes, R|diffModes, R|starredList, R|masteredList, ' +
  'R|flashcards|cat, R|cat|cat|mode, R|free|mode, R|fn|name; ' +
  'CLICK|selector; OPT|ok|bad|idx; TYPE|ok|bad|lit:<text>; ENTER; NEXT; ' +
  'SKIP; MASTER; WORDSKIP; UNDO; KNOW; REPEAT; DAY|n; CALL|fn|args...';

function closeTransientUI(env) {
  const doc = env.sandbox.document;
  for (const id of ['appToast', 'appActionToast']) {
    const el = doc.getElementById(id);
    if (el && typeof el.remove === 'function') el.remove();
  }
}

function applySetupOp(env, op, sessionState) {
  if (typeof op !== 'string' || !op) return;
  const parts = op.split('|');
  if (parts[0] === 'SRS') {
    const catId = parts[1];
    const idx = Number(parts[2]);
    const box = Number(parts[3]);
    const nextDate = parts[4] || '2026-01-15';
    const cat = env.categories.find((c) => c.id === catId);
    if (!cat) throw new Error('setup SRS: unknown category ' + catId);
    const w = cat.words[idx];
    if (!w || !w.id) throw new Error('setup SRS: bad word ' + catId + '|' + idx);
    const rec = { box, lastDate: '2026-01-15', nextDate };
    env.run(
      `(function(){ legacyEngine.state.srs[${JSON.stringify(w.id)}] = ${JSON.stringify(rec)}; mirrorGlobals(); })();`,
      'session:setup-srs'
    );
    return;
  }
  if (parts[0] === 'SRSDATE') {
    // SRSDATE|cat|idx|box|lastDate|nextDate
    const catId = parts[1];
    const idx = Number(parts[2]);
    const box = Number(parts[3]);
    const lastDate = parts[4] || '2026-01-15';
    const nextDate = parts[5] || '2026-01-15';
    const cat = env.categories.find((c) => c.id === catId);
    if (!cat) throw new Error('setup SRSDATE: unknown category ' + catId);
    const w = cat.words[idx];
    if (!w || !w.id) throw new Error('setup SRSDATE: bad word ' + catId + '|' + idx);
    const rec = { box, lastDate, nextDate };
    env.run(
      `(function(){ legacyEngine.state.srs[${JSON.stringify(w.id)}] = ${JSON.stringify(rec)}; mirrorGlobals(); })();`,
      'session:setup-srsdate'
    );
    return;
  }
  if (parts[0] === 'PROG') {
    // PROG|cat|mode|idx|count -> direct progress count (setup only)
    const catId = parts[1];
    const mode = parts[2];
    const idx = Number(parts[3]);
    const count = Number(parts[4]);
    env.call('ensureProgress', catId, mode);
    env.call('setWordCount', catId, mode, idx, count);
    return;
  }
  if (parts[0] === 'UNLOCKED') {
    // UNLOCKED|cat|mode|n -> direct unlocked-window setup (setup only)
    const catId = parts[1];
    const mode = parts[2];
    const n = Number(parts[3]);
    env.call('ensureProgress', catId, mode);
    env.run(
      `(function(){ legacyEngine.state.progress[${JSON.stringify(catId)}][${JSON.stringify(mode)}].unlocked = ${n}; mirrorGlobals(); })();`,
      'session:setup-unlocked'
    );
    return;
  }
  if (parts[0] === 'UNLOCK') {
    const catId = parts[1];
    const mode = parts[2];
    const n = Number(parts[3]);
    for (let i = 0; i < n; i++) {
      env.call('ensureProgress', catId, mode);
      env.call('setWordCount', catId, mode, i, 1);
    }
    env.call('maybeUnlockMore', catId, mode);
    return;
  }
  applyOp(env, op, sessionState);
}

function createSessionEnv(options = {}) {
  // Only engine-harness mutation keys are forwarded to createEnv; session
  // patches target the separate production session-source copy below.
  const engineMutation = options.mutation
    ? Object.fromEntries(Object.entries(options.mutation).filter(([key]) => key !== 'sessionPatches'))
    : null;
  const env = createEnv({
    ...options,
    mutation: engineMutation && Object.keys(engineMutation).length ? engineMutation : null
  });
  const sandbox = env.sandbox;
  const doc = createFakeDocument();

  sandbox.document = doc;
  sandbox.window = sandbox;
  sandbox.app = doc.getElementById('app');
  sandbox.view = { screen: 'home', catId: null, mode: null, highlightIdx: null, fromSearch: false, progressSub: null };
  sandbox.conjState = null;
  sandbox.historyDepth = 0;
  sandbox.Event = FakeEvent;
  sandbox.__callLog = [];
  sandbox.__rngLog = [];
  sandbox.showToast = () => {};
  sandbox.showToastWithAction = () => () => {};
  sandbox.render = () => {
    if (typeof sandbox.dismissActionToast === 'function') sandbox.dismissActionToast();
  };
  sandbox.refreshGoalDisplay = () => {};
  sandbox.speak = () => {};

  // Replace createEnv's private timer queue with one that can selectively flush
  // short debounced-save timers while leaving 2.5s/6s UI toast timers pending.
  const timers = new Map();
  let timerSeq = 0;
  sandbox.setTimeout = (fn, ms) => {
    const id = ++timerSeq;
    timers.set(id, { fn, ms: Number(ms) || 0 });
    return id;
  };
  sandbox.clearTimeout = (id) => { timers.delete(id); };
  sandbox.setInterval = sandbox.setTimeout;
  env.timers = timers;
  env.flushShortTimers = (limitMs = 1000) => {
    let ran = 0;
    let guard = 0;
    while (guard++ < 10000) {
      const ids = Array.from(timers.keys())
        .filter((id) => (timers.get(id) || {}).ms <= limitMs)
        .sort((a, b) => a - b);
      if (!ids.length) break;
      for (const id of ids) {
        const t = timers.get(id);
        if (!t) continue;
        timers.delete(id);
        t.fn();
        ran++;
      }
    }
    return ran;
  };

  // Load production constants and function bodies into this context.
  let source = productionSessionSource();
  if (options.mutation && Array.isArray(options.mutation.sessionPatches)) {
    for (const patch of options.mutation.sessionPatches) {
      if (!source.includes(patch.from)) {
        throw new Error('session mutation: patch source not found: ' + patch.from);
      }
      source = source.replace(patch.from, patch.to);
    }
  }
  env.run(source, 'session:production-functions');

  // Record RNG draws made through Math.random inside the sandbox.
  const originalRng = sandbox.__rng;
  if (typeof originalRng !== 'function') throw new Error('session-harness: missing sandbox RNG');
  sandbox.__rng = function () {
    const v = originalRng();
    sandbox.__rngLog.push(v);
    return v;
  };
  env.run('Math.random = __rng;', 'session:rng-spy');

  // Navigation UI is not part of the 4g session logic; record calls instead of
  // driving unrelated home/sections screens.
  sandbox.go = function (v, opts) {
    if (typeof sandbox.dismissActionToast === 'function') sandbox.dismissActionToast();
    sandbox.__callLog.push('go:' + JSON.stringify(v || null) + (opts ? ':' + JSON.stringify(opts) : ''));
  };
  sandbox.goBack = function (fallback) {
    if (typeof sandbox.dismissActionToast === 'function') sandbox.dismissActionToast();
    sandbox.__callLog.push('goBack:' + JSON.stringify(fallback || null));
  };
  sandbox.speak = function (text) {
    sandbox.__callLog.push('speak:' + String(text));
  };

  // Wrap real toast helpers so their copy/order is visible in the UI signature.
  env.run(`(function(){
    const realToast = showToast;
    const realAction = showToastWithAction;
    showToast = function(msg){ __callLog.push('toast:' + String(msg)); return realToast.apply(this, arguments); };
    showToastWithAction = function(msg, label, fn){
      __callLog.push('actionToast:' + String(msg) + '|' + String(label));
      return realAction.apply(this, arguments);
    };
    const realRefresh = refreshGoalDisplay;
    refreshGoalDisplay = function(){
      __callLog.push('refreshGoalDisplay');
      return realRefresh.apply(this, arguments);
    };
    legacyEngine.subscribe(function(event){
      if(event && event.type === 'goalProgress') refreshGoalDisplay();
    });
  })();`, 'session:ui-hooks');

  // Record the order of the side-effecting session/engine helper calls in the
  // same deterministic capture log (hashed into the per-step UI signature), so
  // e.g. flashcard recordActivity-before-updateSrs ordering is observable.
  env.run(`(function(){
    const names = ['recordActivity','updateSrs','applyResult','reinforceWord','reinforcePlural','setWordCount','setMastered','restoreMastered','maybeUnlockMore'];
    for (const name of names) {
      const original = globalThis[name];
      if (typeof original !== 'function') throw new Error('session-harness: missing hook target ' + name);
      globalThis[name] = function(){
        __callLog.push('fn:' + name);
        return original.apply(this, arguments);
      };
    }
  })();`, 'session:fn-hooks');

  env.callLog = sandbox.__callLog;
  env.rngLog = sandbox.__rngLog;

  env.setView = function (v) {
    sandbox.view = {
      screen: 'home', catId: null, mode: null, highlightIdx: null,
      fromSearch: false, progressSub: null,
      ...(v || {})
    };
  };
  env.resetStepLogs = function () {
    sandbox.__callLog.length = 0;
    sandbox.__rngLog.length = 0;
  };
  env.closeTransientUI = function () { closeTransientUI(env); };

  return env;
}

/** Exposed for tests that need to load a single production helper/const. */
export function loadSessionConst(name) {
  return extractBlockConst(name);
}

function categoryWord(env, catId, idx) {
  const cat = env.categories.find((c) => c.id === catId);
  if (!cat) throw new Error('session-harness: unknown category ' + catId);
  const w = cat.words[idx];
  if (!w) throw new Error('session-harness: unknown word ' + catId + '|' + idx);
  return { cat, w };
}

function expectedWrittenText(env) {
  const ex = env.sandbox.exState;
  if (!ex) throw new Error('expectedWrittenText: no exState');
  if (ex.kind === 'srsStep' || ex.kind === 'globalStep' || ex.kind === 'diffStep' || ex.kind === 'starStep') {
    const item = ex.queue[ex.pos];
    const { cat, w } = categoryWord(env, item.catId, item.idx);
    return (cat.hasArticles && w.a ? w.a + ' ' : '') + w.n;
  }
  if (ex.queue && ex.kind === 'catReview') {
    const item = ex.queue[ex.pos];
    const { cat, w } = categoryWord(env, item.catId, item.idx);
    return (cat.hasArticles && w.a ? w.a + ' ' : '') + w.n;
  }
  const { cat, w } = categoryWord(env, ex.catId, ex.idx);
  return (cat.hasArticles && w.a ? w.a + ' ' : '') + w.n;
}

function expectedOptionValue(env) {
  const ex = env.sandbox.exState;
  if (!ex) throw new Error('expectedOptionValue: no exState');
  if (ex.kind === 'catReview') {
    const item = ex.queue[ex.pos];
    const { cat, w } = categoryWord(env, item.catId, item.idx);
    if (ex.stage === 0) return cat.hasArticles ? `${w.a} ${w.n}` : w.n;
    return w.pl || 'لا يوجد جمع لهذه الكلمة';
  }
  if (ex.kind === 'srsStep') {
    const item = ex.queue[ex.pos];
    const { cat, w } = categoryWord(env, item.catId, item.idx);
    if (item.box >= 2) throw new Error('expectedOptionValue: SRS written item');
    return cat.hasArticles ? `${w.a} ${w.n}` : w.n;
  }
  if (ex.kind === 'globalStep' || ex.kind === 'diffStep' || ex.kind === 'starStep') {
    const item = ex.queue[ex.pos];
    const { cat, w } = categoryWord(env, item.catId, item.idx);
    return cat.hasArticles ? `${w.a} ${w.n}` : w.n;
  }
  if (ex.mode === 'quiz') {
    const idx = ex.queue[ex.pos];
    const { cat, w } = categoryWord(env, ex.catId, idx);
    return cat.hasArticles ? `${w.a} ${w.n}` : w.n;
  }
  const { cat, w } = categoryWord(env, ex.catId, ex.idx);
  if (ex.mode === 'listen') return w.ar;
  if (ex.mode === 'article') return w.a;
  if (ex.mode === 'plural') return w.pl;
  if (ex.mode === 'mcq') return cat.hasArticles ? `${w.a} ${w.n}` : w.n;
  throw new Error('expectedOptionValue: unsupported mode ' + ex.mode);
}

function expectedConjText(env) {
  const cs = env.sandbox.conjState;
  if (!cs) throw new Error('expectedConjText: no conjState');
  const { w } = categoryWord(env, 'verben', cs.sessionIndices[cs.currentIndex]);
  const vf = env.sandbox.VERB_FORMS[w.id];
  if (!vf) throw new Error('expectedConjText: missing VERB_FORMS for ' + w.id);
  if (cs.currentStage === 1) return w.n;
  if (cs.currentStage === 2) return vf.pres[cs.presPronounIdx];
  if (cs.currentStage === 3) return vf.pret[cs.pretPronounIdx];
  if (cs.currentStage === 4) return vf.perfekt;
  throw new Error('expectedConjText: bad stage ' + cs.currentStage);
}

function findOption(env, want) {
  const doc = env.sandbox.document;
  const zone = doc.getElementById('qzone') || doc.getElementById('app');
  const opts = zone.querySelectorAll('.opt');
  if (!opts.length) throw new Error('no .opt elements to click');
  if (want === 'idx') return opts[Number(arguments[2]) || 0];
  const correct = String(expectedOptionValue(env));
  if (want === 'ok') {
    const el = opts.find((o) => o.getAttribute('data-val') === correct);
    if (!el) throw new Error('correct option not found: ' + correct + ' among ' + opts.map((o) => o.getAttribute('data-val')).join(' | '));
    return el;
  }
  if (want === 'bad') {
    const el = opts.find((o) => o.getAttribute('data-val') !== correct);
    if (!el) throw new Error('wrong option not found');
    return el;
  }
  throw new Error('findOption: unknown want ' + want);
}

function currentInput(env) {
  const doc = env.sandbox.document;
  const active = doc.activeElement;
  if (active && active.tagName === 'INPUT') return active;
  return doc.getElementById('wIn') || doc.getElementById('conjIn') || active;
}

function executeStep(env, action, sessionState) {
  const parts = String(action).split('|');
  const tag = parts[0];
  const s = env.sandbox;
  const doc = s.document;

  const clickSelector = (selector) => {
    const el = doc.querySelector(selector);
    if (!el) throw new Error('executeStep ' + action + ': element not found ' + selector);
    el.click();
    return el;
  };

  if (tag === 'R') {
    const kind = parts[1];
    // Entering/rendering a screen goes through production render()/go(), which
    // dismisses any pending action toast before drawing the new screen.
    if (typeof s.dismissActionToast === 'function') s.dismissActionToast();
    if (kind === 'review') {
      env.call('renderReview');
    } else if (kind === 'globalModes') {
      env.call('renderGlobalReviewModes');
    } else if (kind === 'diffModes') {
      env.call('renderDifficultModes');
    } else if (kind === 'starredList') {
      env.call('renderStarredList');
    } else if (kind === 'masteredList') {
      env.call('renderMasteredList');
    } else if (kind === 'flashcards') {
      env.setView({ screen: 'flashcards', catId: parts[2] });
      env.call('renderFlashcards');
    } else if (kind === 'cat') {
      env.setView({ screen: 'exercise', catId: parts[2], mode: parts[3] });
      env.call('renderExercise');
    } else if (kind === 'free') {
      env.setView({ screen: 'exercise', catId: null, mode: parts[2] });
      env.call('renderExercise');
    } else if (kind === 'fn') {
      const fn = s[parts[2]];
      if (typeof fn !== 'function') throw new Error('R|fn missing ' + parts[2]);
      fn.apply(s, parts.slice(3));
    } else {
      throw new Error('unknown R action ' + action);
    }
    return;
  }
  if (tag === 'CALL') {
    const fn = s[parts[1]];
    if (typeof fn !== 'function') throw new Error('CALL missing ' + parts[1]);
    const args = parts.slice(2).map((a) => {
      if (a === 'true') return true;
      if (a === 'false') return false;
      if (/^-?\d+(\.\d+)?$/.test(a)) return Number(a);
      return a;
    });
    const result = fn.apply(s, args);
    s.__callLog.push('call:' + parts[1] + ':' + (result === undefined ? 'undefined' : stableStringify(result)));
    return;
  }
  if (tag === 'CLICK') {
    clickSelector(parts.slice(1).join('|'));
    return;
  }
  if (tag === 'OPT') {
    let want = parts[1];
    let idx = 0;
    if (want === 'idx') idx = Number(parts[2]);
    const doc2 = env.sandbox.document;
    const zone = doc2.getElementById('qzone') || doc2.getElementById('app');
    const opts = zone.querySelectorAll('.opt');
    if (!opts.length) throw new Error('OPT: no options');
    let el;
    if (want === 'idx') {
      el = opts[idx];
    } else {
      const correct = String(expectedOptionValue(env));
      if (want === 'ok') {
        el = opts.find((o) => o.getAttribute('data-val') === correct);
        if (!el) throw new Error('correct option not found: ' + correct);
      } else if (want === 'bad') {
        el = opts.find((o) => o.getAttribute('data-val') !== correct);
        if (!el) throw new Error('wrong option not found');
      } else {
        throw new Error('OPT: unknown want ' + want);
      }
    }
    if (!el) throw new Error('OPT: element missing');
    el.click();
    return;
  }
  if (tag === 'TYPE') {
    const input = currentInput(env);
    if (!input) throw new Error('TYPE: no input');
    let val;
    if (parts[1] === 'ok') {
      const cs = s.conjState;
      if (cs && doc.getElementById('conjIn')) val = expectedConjText(env);
      else val = expectedWrittenText(env);
    } else if (parts[1] === 'noart') {
      const full = expectedWrittenText(env);
      val = full.replace(/^(der|die|das)\s+/i, '');
    } else if (parts[1] === 'bad') {
      val = 'zzz falsch';
    } else if (parts[1] === 'lit') {
      val = parts.slice(2).join('|');
    } else if (parts[1].startsWith('lit:')) {
      val = parts[1].slice(4) + (parts.length > 2 ? '|' + parts.slice(2).join('|') : '');
    } else {
      throw new Error('TYPE: unknown kind ' + parts[1]);
    }
    input.value = val;
    input.focus();
    return;
  }
  if (tag === 'ENTER') {
    const input = currentInput(env);
    if (!input) throw new Error('ENTER: no input');
    input.dispatchEvent({
      type: 'keydown',
      key: 'Enter',
      repeat: false,
      target: input,
      preventDefault() { this.defaultPrevented = true; }
    });
    return;
  }
  if (tag === 'NEXT') { clickSelector('#nextBtn'); return; }
  if (tag === 'SKIP') { clickSelector('#reviewSkipBtn'); return; }
  if (tag === 'MASTER') { clickSelector('#reviewMasteredBtn'); return; }
  if (tag === 'WORDSKIP') { clickSelector('#skipWordBtn'); return; }
  if (tag === 'KNOW') { clickSelector('#fcKnowBtn'); return; }
  if (tag === 'REPEAT') { clickSelector('#fcRepeatBtn'); return; }
  if (tag === 'UNDO') {
    const toast = doc.getElementById('appActionToast');
    if (!toast) throw new Error('UNDO: no action toast');
    const btn = toast.querySelector('.app-action-toast__btn') || toast.querySelector('button');
    if (!btn) throw new Error('UNDO: no action toast button');
    btn.click();
    return;
  }
  if (tag === 'DAY') {
    env.advanceDays(Number(parts[1]));
    return;
  }
  throw new Error('executeStep: unknown action ' + action);
}

function ensureSessionSetup(env) {
  // sanity: the loaded production functions must be callable
  for (const name of ['renderReview', 'renderQuiz', 'renderExercise', 'checkConjAnswer']) {
    if (typeof env.sandbox[name] !== 'function') {
      throw new Error('session-harness: production function not loaded: ' + name);
    }
  }
}

/**
 * Replay one session scenario in a fresh sandbox.
 * trace = { seed, setup: [setupOps...], actions: [step strings...] }
 */
export function replayScenario(trace, options = {}) {
  const env = createSessionEnv({
    seed: trace.seed,
    nowMs: options.startNowMs === undefined ? DEFAULT_NOW_MS : options.startNowMs,
    mutation: options.mutation || null
  });
  ensureSessionSetup(env);

  const setupSession = { lastPick: new Map(), mastered: new Map() };
  const setupEffects = emptyStepEffects();
  env.setEffects(setupEffects);
  for (const op of (trace.setup || [])) {
    applySetupOp(env, op, setupSession);
  }
  env.flushShortTimers(1000);
  env.closeTransientUI();
  env.resetStepLogs();
  const setupHash = hashSessionState(env);

  const actions = trace.actions || trace.steps || [];
  const results = {
    setupHash,
    steps: [],
    session: [],
    state: [],
    ui: [],
    notify: [],
    storage: [],
    seeds: [],
    rng: []
  };

  for (let i = 0; i < actions.length; i++) {
    const action = actions[i];
    const effects = emptyStepEffects();
    env.setEffects(effects);
    env.resetStepLogs();
    const beforeSession = sessionSnapshot(env);
    let error = null;
    try {
      executeStep(env, action, { lastPick: new Map(), mastered: new Map() });
      env.flushShortTimers(1000);
    } catch (e) {
      error = e;
      throw new Error('scenario ' + (trace.id || '?') + ' step ' + i + ' (' + action + '): ' + e.message);
    }
    const session = sessionSnapshot(env);
    const state = hashSessionState(env);
    const ui = uiSignature(env);
    results.steps.push({
      action,
      session,
      state,
      ui,
      notify: encodeNotifyEvents(effects.notify),
      storage: effects.storage.join(','),
      seeds: effects.seeds.join(','),
      rng: env.rngLog.slice(),
      error
    });
    results.session.push(session);
    results.state.push(state);
    results.ui.push(ui);
    results.notify.push(encodeNotifyEvents(effects.notify));
    results.storage.push(effects.storage.join(','));
    results.seeds.push(effects.seeds.join(','));
    results.rng.push(env.rngLog.slice());
  }
  return results;
}

export {
  createSessionEnv,
  executeStep,
  applySetupOp,
  sessionConstsSource,
  decodeNotifyLog,
  decodeStorageLog,
  decodeSeedLog,
  stateSnapshot,
  stableStringify,
  shortHash,
  diffStateObjects,
  DEFAULT_NOW_MS,
  HASH_CHARS,
  VALUE_HASH_CHARS,
  SYNC_HOOK_TOKENS,
  STORAGE_EVENT_CODES,
  STORAGE_KEY_TOKENS,
  SEED_MODE_TOKENS
};
