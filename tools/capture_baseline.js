#!/usr/bin/env node
/**
 * tools/capture_baseline.js
 *
 * Deterministic visual baseline capture for the Kanz PWA (Stage 1 guard).
 *
 * - Starts a local static server (python -m http.server) unless --base-url is given.
 * - Seeds localStorage per state and freezes Date/Math.random before app code runs.
 * - Captures full-page PNGs at 360 / 768 / 1280 px for every route, mode and
 *   key state, into a directory OUTSIDE the git working tree.
 * - Writes manifest.json with git info, canonical vocab hash, vitest/playwright/
 *   Lighthouse summary (when available) and a SHA-256 for every image.
 *
 * Usage:
 *   node tools/capture_baseline.js [--label v1.49.2] [--out DIR]
 *        [--base-url URL] [--port 8000] [--concurrency 4] [--only REGEX]
 *        [--vitest-json FILE] [--skip-vitest] [--headed]
 *
 * Default output: ../German_App_baselines/<label>/
 * The tool refuses to write inside the repository or audit/.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn, spawnSync } = require('child_process');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const BASELINE_ROOT = path.resolve(ROOT, '..', 'German_App_baselines');
const VIEWPORTS = [
  { width: 360, height: 740 },
  { width: 768, height: 1024 },
  { width: 1280, height: 900 }
];
const FIXED_NOW_UTC = Date.UTC(2026, 0, 15, 9, 0, 0); // 2026-01-15 10:00 Europe/Berlin
const RANDOM_SEED = 0x0c0ffee;
const FIXED_TIMEZONE = 'Europe/Berlin';
const FIXED_LOCALE = 'de-DE';
const PRIMARY_CAT = 'obst';

const RICH_PROGRESS = {
  obst: {
    mcq: { unlocked: 31, counts: { 'obst.apfel': 8, 'obst.banane': 2, 'obst.orange': 0 }, coreAcked: true },
    written: { unlocked: 31, counts: { 'obst.apfel': 3, 'obst.banane': 1 }, coreAcked: true },
    article: { unlocked: 31, counts: { 'obst.apfel': 6 }, coreAcked: true },
    plural: { unlocked: 31, counts: { 'obst.apfel': 2 }, coreAcked: true },
    listen: { unlocked: 31, counts: { 'obst.apfel': 4 }, coreAcked: true }
  },
  tiere: {
    mcq: { unlocked: 50, counts: { 'tiere.hund': 6, 'tiere.katze': 2 }, coreAcked: true },
    written: { unlocked: 50, counts: { 'tiere.hund': 2 }, coreAcked: true }
  },
  verben: {
    mcq: {
      unlocked: 20,
      counts: {
        'verben.sein': 2, 'verben.haben': 2, 'verben.koennen': 2,
        'verben.muessen': 2, 'verben.wollen': 2, 'verben.duerfen': 2,
        'verben.sollen': 2, 'verben.moegen': 2, 'verben.wissen': 2,
        'verben.machen': 2
      },
      coreAcked: true
    },
    written: { unlocked: 20, counts: { 'verben.sein': 1, 'verben.haben': 1 }, coreAcked: true }
  }
};

const RICH_STATS = {
  current: 4, longest: 9, lastDate: '2026-01-14', totalAnswered: 40, totalCorrect: 32
};

function storageForVariant(variant) {
  const storage = {};
  if (variant === 'onboarding') return storage;
  storage['kanz_ui_onboarded'] = '1';
  if (variant !== 'saveprompt') storage['kanz_ui_save_prompt'] = '1';
  if (variant === 'rich' || variant === 'mastered' || variant === 'saveprompt') {
    storage['german-arabic-progress-v1'] = JSON.stringify(RICH_PROGRESS);
    storage['german-arabic-stats-v1'] = JSON.stringify(RICH_STATS);
    storage['deutsch_starred_v1'] = JSON.stringify(['obst.apfel', 'obst.banane', 'tiere.hund']);
    storage['deutsch_srs_v1'] = JSON.stringify({
      'obst.apfel': { box: 2, lastDate: '2026-01-10', nextDate: '2026-01-10' },
      'obst.banane': { box: 1, lastDate: '2026-01-10', nextDate: '2026-01-10' },
      'tiere.pferd': { box: 1, lastDate: '2026-01-10', nextDate: '2026-01-10' }
    });
    storage['deutsch_daily_goal_v1'] = '20';
    storage['deutsch_schema_version'] = '2';
  }
  if (variant === 'mastered') {
    storage['deutsch_srs_v1'] = JSON.stringify({
      'obst.apfel': { box: 4, lastDate: '2026-01-10', nextDate: '9999-12-31' },
      'obst.banane': { box: 4, lastDate: '2026-01-10', nextDate: '9999-12-31' },
      'obst.kirsche': { box: 4, lastDate: '2026-01-10', nextDate: '9999-12-31' },
      'tiere.hund': { box: 4, lastDate: '2026-01-10', nextDate: '9999-12-31' }
    });
  }
  return storage;
}

/* ----------------------------- state helpers ----------------------------- */

async function waitForExercise(page) {
  await page.waitForFunction(() => {
    const zone = document.getElementById('qzone');
    return !!(
      (zone && zone.querySelector('.qcard')) ||
      document.getElementById('conjIn') ||
      document.querySelector('#app .qcard')
    );
  }, null, { timeout: 15000 });
}

async function search(page, query) {
  await page.waitForSelector('#vocabSearchInput', { timeout: 15000 });
  await page.fill('#vocabSearchInput', query);
  await page.waitForTimeout(180);
}

async function flipFlashcard(page) {
  await page.waitForSelector('.fc-wrap[data-action="flip-flashcard"]', { timeout: 15000 });
  await page.click('.fc-wrap[data-action="flip-flashcard"]');
  await page.waitForFunction(() => {
    const card = document.getElementById('flashcard');
    return !!(card && card.classList.contains('flipped'));
  }, null, { timeout: 5000 });
}

async function clickOnboarding(page) {
  await page.waitForSelector('#onboardingGuestBtn', { timeout: 15000 });
  await page.click('#onboardingGuestBtn');
  await page.waitForSelector('.onboarding-goal', { timeout: 5000 });
}

async function forceSavePrompt(page) {
  await page.waitForFunction(() => typeof maybeShowSavePrompt === 'function');
  await page.evaluate(() => {
    window.syncManager = {
      getStatus: () => ({ isConfigured: true, user: null })
    };
    maybeShowSavePrompt();
  });
  await page.waitForSelector('#savePromptOverlay', { timeout: 5000 });
}

async function readQuestionInfo(page) {
  return page.evaluate(() => {
    if (typeof exState === 'undefined' || !exState || typeof CATEGORIES === 'undefined') return null;
    let catId = exState.catId;
    let idx = exState.idx;
    let mode = exState.mode;
    let kind = exState.kind || null;
    if (mode === 'quiz' && Array.isArray(exState.queue)) idx = exState.queue[exState.pos];
    if (kind) {
      const item = Array.isArray(exState.queue) ? exState.queue[exState.pos] : null;
      if (!item) return null;
      catId = item.catId;
      idx = item.idx;
      if (kind === 'srsStep') mode = item.box >= 2 ? 'written' : 'mcq';
      else if (kind === 'starStep') mode = 'mcq';
      else mode = exState.actualMode;
    }
    const cat = CATEGORIES.find((c) => c.id === catId);
    if (!cat || idx == null || !cat.words[idx]) return null;
    const w = cat.words[idx];
    let correct;
    if (mode === 'article') correct = w.a;
    else if (mode === 'plural') correct = w.pl;
    else if (mode === 'listen') correct = w.ar;
    else correct = cat.hasArticles && w.a ? `${w.a} ${w.n}` : w.n;
    return { catId, idx, mode, kind, correct };
  });
}

async function answerOption(page, wantCorrect) {
  const info = await readQuestionInfo(page);
  if (!info) throw new Error('Could not read the current exercise state');
  await page.evaluate(({ correct, wantCorrect }) => {
    const options = Array.from(document.querySelectorAll('.opt'));
    if (!options.length) throw new Error('No option buttons found');
    const target = options.find((el) => (el.getAttribute('data-val') === correct) === wantCorrect);
    if (!target) throw new Error('Requested option state is not available');
    target.click();
  }, { correct: info.correct, wantCorrect });
  await page.waitForSelector('#fb .fb-status-line', { timeout: 5000 });
  await settle(page);
}

async function answerTyped(page, wantCorrect) {
  const info = await readQuestionInfo(page);
  if (!info) throw new Error('Could not read the current exercise state');
  await page.fill('#wIn', wantCorrect ? info.correct : 'zzz falsch');
  await page.click('#wSub');
  await page.waitForSelector('#fb .fb-status-line', { timeout: 5000 });
  await settle(page);
}

async function answerConj(page, wantCorrect) {
  const expected = await page.evaluate(() => {
    if (typeof conjState === 'undefined' || !conjState || typeof CATEGORIES === 'undefined') return null;
    const cat = CATEGORIES.find((c) => c.id === 'verben');
    if (!cat) return null;
    const w = cat.words[conjState.sessionIndices[conjState.currentIndex]];
    if (!w) return null;
    const stage = conjState.currentStage;
    const pIdx = stage === 2 ? conjState.presPronounIdx : (stage === 3 ? conjState.pretPronounIdx : 2);
    return checkConjAnswer('', w.id, stage, pIdx).expected;
  });
  if (!expected) throw new Error('Could not resolve the expected conjugation');
  await page.fill('#conjIn', wantCorrect ? expected : 'zzz falsch');
  await page.click('#conjSub');
  await page.waitForSelector('#fb .fb-status-line', { timeout: 5000 });
  await settle(page);
}

async function answerByMode(page, wantCorrect) {
  const info = await readQuestionInfo(page);
  if (!info) throw new Error('Could not read the current exercise state');
  if (info.mode === 'written') return answerTyped(page, wantCorrect);
  if (info.mode === 'conj') return answerConj(page, wantCorrect);
  return answerOption(page, wantCorrect);
}

const STATES = [
  { name: 'home', hash: '#/home', seed: 'rich' },
  { name: 'home-empty', hash: '#/home', seed: 'base' },
  { name: 'sections', hash: '#/sections', seed: 'rich' },
  { name: 'sections-search', hash: '#/sections', seed: 'rich', prepare: (p) => search(p, 'Apfel') },
  { name: 'sections-search-empty', hash: '#/sections', seed: 'rich', prepare: (p) => search(p, 'zzzzzz') },
  { name: 'modes', hash: '#/sections/obst', seed: 'rich' },
  { name: 'wordlist', hash: '#/sections/obst/words', seed: 'rich' },

  { name: 'mcq-question', hash: '#/train/obst/mcq', seed: 'rich' },
  { name: 'mcq-correct', hash: '#/train/obst/mcq', seed: 'rich', prepare: (p) => answerOption(p, true), exercise: true },
  { name: 'mcq-wrong', hash: '#/train/obst/mcq', seed: 'rich', prepare: (p) => answerOption(p, false), exercise: true },
  { name: 'written-question', hash: '#/train/obst/written', seed: 'rich' },
  { name: 'written-correct', hash: '#/train/obst/written', seed: 'rich', prepare: (p) => answerTyped(p, true), exercise: true },
  { name: 'written-wrong', hash: '#/train/obst/written', seed: 'rich', prepare: (p) => answerTyped(p, false), exercise: true },
  { name: 'article-question', hash: '#/train/obst/article', seed: 'rich' },
  { name: 'article-correct', hash: '#/train/obst/article', seed: 'rich', prepare: (p) => answerOption(p, true), exercise: true },
  { name: 'article-wrong', hash: '#/train/obst/article', seed: 'rich', prepare: (p) => answerOption(p, false), exercise: true },
  { name: 'plural-question', hash: '#/train/obst/plural', seed: 'rich' },
  { name: 'plural-correct', hash: '#/train/obst/plural', seed: 'rich', prepare: (p) => answerOption(p, true), exercise: true },
  { name: 'plural-wrong', hash: '#/train/obst/plural', seed: 'rich', prepare: (p) => answerOption(p, false), exercise: true },
  { name: 'listen-question', hash: '#/train/obst/listen', seed: 'rich' },
  { name: 'listen-correct', hash: '#/train/obst/listen', seed: 'rich', prepare: (p) => answerOption(p, true), exercise: true },
  { name: 'listen-wrong', hash: '#/train/obst/listen', seed: 'rich', prepare: (p) => answerOption(p, false), exercise: true },
  { name: 'conj-question', hash: '#/train/conj', seed: 'rich' },
  { name: 'conj-correct', hash: '#/train/conj', seed: 'rich', prepare: (p) => answerConj(p, true), exercise: true },
  { name: 'conj-wrong', hash: '#/train/conj', seed: 'rich', prepare: (p) => answerConj(p, false), exercise: true },

  { name: 'flashcards-front', hash: '#/train/obst/flashcards', seed: 'rich' },
  { name: 'flashcards-back', hash: '#/train/obst/flashcards', seed: 'rich', prepare: flipFlashcard },
  { name: 'quiz-question', hash: '#/train/obst/quiz', seed: 'rich' },
  { name: 'quiz-correct', hash: '#/train/obst/quiz', seed: 'rich', prepare: (p) => answerOption(p, true), exercise: true },
  { name: 'quiz-wrong', hash: '#/train/obst/quiz', seed: 'rich', prepare: (p) => answerOption(p, false), exercise: true },

  { name: 'review-hub', hash: '#/review', seed: 'rich' },
  { name: 'review-global-hub', hash: '#/review/global', seed: 'rich' },
  { name: 'review-global-mcq', hash: '#/train/globalMcq', seed: 'rich', exercise: true },
  { name: 'review-global-written', hash: '#/train/globalWritten', seed: 'rich', exercise: true },
  { name: 'review-difficult-hub', hash: '#/review/difficult', seed: 'rich' },
  { name: 'review-difficult-mcq', hash: '#/train/diffMcq', seed: 'rich', exercise: true },
  { name: 'review-difficult-written', hash: '#/train/diffWritten', seed: 'rich', exercise: true },
  { name: 'review-srs', hash: '#/train/srsReview', seed: 'rich', exercise: true },
  { name: 'review-starred', hash: '#/train/starredReview', seed: 'rich', exercise: true },
  { name: 'review-category', hash: '#/train/obst/review', seed: 'rich', exercise: true },
  { name: 'difficult-bank-empty', hash: '#/review/difficult', seed: 'base' },

  { name: 'starred-filled', hash: '#/review/starred', seed: 'rich' },
  { name: 'starred-empty', hash: '#/review/starred', seed: 'base' },
  { name: 'progress-zero', hash: '#/progress', seed: 'base' },
  { name: 'progress-seeded', hash: '#/progress', seed: 'rich' },
  { name: 'mastered-empty', hash: '#/progress/mastered', seed: 'rich' },
  { name: 'mastered-filled', hash: '#/progress/mastered', seed: 'mastered' },

  { name: 'account', hash: '#/account', seed: 'rich' },
  { name: 'account-goal', hash: '#/account/goal', seed: 'rich' },
  { name: 'account-voice', hash: '#/account/voice', seed: 'rich' },
  { name: 'account-backup', hash: '#/account/backup', seed: 'rich' },
  { name: 'account-sync', hash: '#/account/sync', seed: 'rich' },
  { name: 'account-about', hash: '#/account/about', seed: 'rich' },

  { name: 'onboarding-welcome', hash: '#/home', seed: 'onboarding' },
  { name: 'onboarding-goal', hash: '#/home', seed: 'onboarding', prepare: clickOnboarding },
  { name: 'save-prompt', hash: '#/home', seed: 'saveprompt', prepare: forceSavePrompt }
];

/* ----------------------------- determinism ----------------------------- */

function initScript() {
  // Runs before any page script: fixed clock + seeded PRNG + fixed storage.
  const fixedNow = arguments[0].fixedNow;
  const randomSeed = arguments[0].randomSeed;
  const storage = arguments[0].storage;

  try {
    window.localStorage.clear();
    for (const key of Object.keys(storage)) {
      window.localStorage.setItem(key, storage[key]);
    }
  } catch (e) {
    // localStorage unavailable: the capture will fail visibly later.
  }

  let state = randomSeed >>> 0;
  Math.random = function seededRandom() {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const RealDate = Date;
  function FrozenDate(...args) {
    if (!(this instanceof FrozenDate)) return new RealDate(fixedNow).toString();
    if (args.length === 0) return new RealDate(fixedNow);
    return new RealDate(...args);
  }
  FrozenDate.now = () => fixedNow;
  FrozenDate.parse = RealDate.parse;
  FrozenDate.UTC = RealDate.UTC;
  FrozenDate.prototype = RealDate.prototype;
  window.Date = FrozenDate;
}

const FREEZE_CSS = `
*, *::before, *::after {
  animation: none !important;
  transition: none !important;
  caret-color: transparent !important;
}
html { scroll-behavior: auto !important; }
`;

async function settle(page) {
  try {
    await page.evaluate(async () => {
      if (document.fonts && document.fonts.ready) await document.fonts.ready;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      window.scrollTo(0, 0);
    });
  } catch (e) {
    // Page may be mid-navigation; the caller still takes the screenshot.
  }
  await page.waitForTimeout(150);
}

async function waitForApp(page) {
  await page.waitForFunction(() => typeof window.go === 'function', null, { timeout: 15000 });
  await page.waitForFunction(() => {
    const app = document.getElementById('app');
    return !!(app && app.children.length > 0);
  }, null, { timeout: 15000 });
}

/* ------------------------------ capture one ----------------------------- */

async function captureOne(browser, job, opts) {
  const { state, viewport } = job;
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    deviceScaleFactor: 1,
    isMobile: false,
    hasTouch: false,
    locale: FIXED_LOCALE,
    timezoneId: FIXED_TIMEZONE,
    colorScheme: 'light',
    reducedMotion: 'reduce',
    serviceWorkers: 'block'
  });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  try {
    await context.addInitScript(initScript, {
      fixedNow: FIXED_NOW_UTC,
      randomSeed: RANDOM_SEED,
      storage: storageForVariant(state.seed)
    });
    const url = opts.baseUrl.replace(/\/$/, '') + '/' + state.hash;
    await page.goto(url, { waitUntil: 'load', timeout: 30000 });
    await waitForApp(page);
    if (state.exercise) await waitForExercise(page);
    if (state.prepare) await state.prepare(page);
    await page.addStyleTag({ content: FREEZE_CSS });
    await settle(page);

    const rel = path.posix.join(String(viewport.width), `${state.name}.png`);
    const full = path.join(opts.outDir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    await page.screenshot({
      path: full,
      fullPage: true,
      animations: 'disabled',
      caret: 'hide',
      scale: 'css'
    });
    const bytes = fs.readFileSync(full);
    return {
      state: state.name,
      viewport: viewport.width,
      file: rel.replace(/\\/g, '/'),
      sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
      bytes: bytes.length
    };
  } finally {
    await context.close();
  }
}

/* ------------------------------- metadata ------------------------------- */

function execText(cmd, args) {
  try {
    const result = spawnSync(cmd, args, { cwd: ROOT, encoding: 'utf8', windowsHide: true });
    if (result.status !== 0) return null;
    return String(result.stdout || '').trim();
  } catch (e) {
    return null;
  }
}

function gitInfo() {
  return {
    commit: execText('git', ['rev-parse', 'HEAD']),
    branch: execText('git', ['rev-parse', '--abbrev-ref', 'HEAD']),
    describe: execText('git', ['describe', '--tags', '--always'])
  };
}

function canonicalJson(value) {
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map((key) =>
      JSON.stringify(key) + ':' + canonicalJson(value[key])
    ).join(',') + '}';
  }
  return JSON.stringify(value);
}

function vocabInfo() {
  const file = path.join(ROOT, 'data', 'categories.js');
  const source = fs.readFileSync(file, 'utf8') + '\n;globalThis.__CATEGORIES = CATEGORIES;';
  const vm = require('vm');
  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: file });
  const categories = (sandbox.__CATEGORIES || []).map((cat) => ({ ...cat, hasArticles: Boolean(cat.hasArticles) }));
  const hash = crypto.createHash('sha256').update(canonicalJson(categories), 'utf8').digest('hex');
  return {
    canonicalHash: hash,
    categories: categories.length,
    words: categories.reduce((sum, cat) => sum + (Array.isArray(cat.words) ? cat.words.length : 0), 0)
  };
}

function parseVitestJson(jsonPath) {
  const data = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  return {
    source: jsonPath,
    files: Array.isArray(data.testResults) ? data.testResults.length : data.numTotalTestSuites,
    tests: data.numTotalTests,
    passed: data.numPassedTests,
    failed: data.numFailedTests,
    pending: data.numPendingTests,
    todo: data.numTodoTests,
    success: data.success
  };
}

function runVitest() {
  const tmp = path.join(require('os').tmpdir(), `kanz-vitest-${process.pid}.json`);
  const result = spawnSync('npx', ['vitest', 'run', '--reporter=json', `--outputFile=${tmp}`], {
    cwd: ROOT,
    encoding: 'utf8',
    shell: true,
    windowsHide: true,
    timeout: 15 * 60 * 1000
  });
  try {
    if (fs.existsSync(tmp)) {
      const parsed = parseVitestJson(tmp);
      parsed.exitCode = result.status;
      return parsed;
    }
  } catch (e) {
    return { status: 'unavailable', error: e.message, exitCode: result.status };
  }
  return {
    status: 'unavailable',
    exitCode: result.status,
    stderr: String(result.stderr || '').slice(-2000)
  };
}

function playwrightCounts() {
  const dir = path.join(ROOT, 'audit', 'windows_results');
  if (!fs.existsSync(dir)) return { status: 'unavailable', reason: 'audit/windows_results not found' };
  const files = fs.readdirSync(dir).filter((f) => /^pw_.*\.json$/.test(f));
  if (!files.length) return { status: 'unavailable', reason: 'no pw_*.json reports found' };
  const totals = { expected: 0, unexpected: 0, skipped: 0, flaky: 0 };
  const specs = [];
  for (const file of files) {
    try {
      const data = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
      const stats = data.stats || {};
      totals.expected += stats.expected || 0;
      totals.unexpected += stats.unexpected || 0;
      totals.skipped += stats.skipped || 0;
      totals.flaky += stats.flaky || 0;
      specs.push({ file, stats });
    } catch (e) {
      specs.push({ file, error: e.message });
    }
  }
  return { status: 'ok', totals, reports: specs };
}

function lighthouseScores() {
  const file = path.join(ROOT, 'audit', 'windows_results', 'lighthouse_report.report.json');
  if (!fs.existsSync(file)) return { status: 'unavailable', reason: 'lighthouse json not found' };
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    const categories = {};
    for (const [key, cat] of Object.entries(data.categories || {})) {
      categories[key] = cat && typeof cat.score === 'number' ? Math.round(cat.score * 100) : null;
    }
    return { status: 'ok', url: data.finalUrl || data.requestedUrl || null, categories };
  } catch (e) {
    return { status: 'unavailable', error: e.message };
  }
}

/* --------------------------------- server -------------------------------- */

async function waitForHttp(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { method: 'GET' });
      if (res.ok) return true;
    } catch (e) {
      // not ready yet
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  return false;
}

function assertOutsideRepo(outDir) {
  const rel = path.relative(ROOT, outDir);
  const inside = rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
  if (inside) {
    throw new Error(`Refusing to write inside the repository: ${outDir}\nUse an output directory outside ${ROOT} (default: ${BASELINE_ROOT}).`);
  }
}

/* ---------------------------------- main --------------------------------- */

async function main() {
  const args = process.argv.slice(2);
  const opts = {
    label: null,
    out: null,
    baseUrl: null,
    port: 8000,
    concurrency: 4,
    only: null,
    vitestJson: null,
    skipVitest: false,
    headed: false
  };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--label') opts.label = args[++i];
    else if (a === '--out') opts.out = args[++i];
    else if (a === '--base-url') opts.baseUrl = args[++i];
    else if (a === '--port') opts.port = Number(args[++i]);
    else if (a === '--concurrency') opts.concurrency = Number(args[++i]);
    else if (a === '--only') opts.only = args[++i];
    else if (a === '--vitest-json') opts.vitestJson = args[++i];
    else if (a === '--skip-vitest') opts.skipVitest = true;
    else if (a === '--headed') opts.headed = true;
    else if (a === '--help' || a === '-h') {
      console.log('Usage: node tools/capture_baseline.js [--label NAME] [--out DIR] [--base-url URL] [--port N] [--concurrency N] [--only REGEX] [--vitest-json FILE] [--skip-vitest] [--headed]');
      return;
    } else {
      throw new Error(`Unknown option: ${a}`);
    }
  }

  const label = opts.label || (execText('git', ['describe', '--tags', '--always']) || 'baseline');
  const outDir = opts.out
    ? path.resolve(opts.out)
    : path.join(BASELINE_ROOT, label);
  assertOutsideRepo(outDir);
  fs.mkdirSync(outDir, { recursive: true });
  opts.outDir = outDir;

  let only = null;
  if (opts.only) only = new RegExp(opts.only);
  const states = only ? STATES.filter((s) => only.test(s.name)) : STATES;
  if (!states.length) throw new Error(`--only ${opts.only} matched no states`);

  const jobs = [];
  for (const state of states) {
    for (const viewport of VIEWPORTS) jobs.push({ state, viewport });
  }

  let server = null;
  let baseUrl = opts.baseUrl;
  if (!baseUrl) {
    const probe = `http://127.0.0.1:${opts.port}/`;
    if (await waitForHttp(probe, 400)) {
      throw new Error(`Port ${opts.port} is already in use. Free it or pass --base-url.`);
    }
    server = spawn('python', ['-m', 'http.server', String(opts.port), '--bind', '127.0.0.1'], {
      cwd: ROOT,
      stdio: 'ignore',
      windowsHide: true
    });
    baseUrl = probe;
    if (!(await waitForHttp(baseUrl, 15000))) {
      if (server) server.kill();
      throw new Error(`Static server did not start on ${baseUrl}`);
    }
    console.log(`Serving ${ROOT} at ${baseUrl}`);
  }
  opts.baseUrl = baseUrl;

  console.log(`Capturing ${states.length} state(s) x ${VIEWPORTS.length} viewport(s) = ${jobs.length} image(s)`);
  console.log(`Output: ${outDir}`);

  const browser = await chromium.launch({
    headless: !opts.headed,
    args: [
      '--disable-gpu',
      '--disable-lcd-text',
      '--font-render-hinting=none',
      '--force-color-profile=srgb',
      '--disable-partial-raster',
      '--disable-gpu-rasterization',
      '--disable-oop-rasterization',
      '--num-raster-threads=1',
      '--disable-threaded-animation',
      '--disable-threaded-scrolling'
    ]
  });
  const results = [];
  let index = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(opts.concurrency, jobs.length)) }, async () => {
    while (true) {
      const current = index++;
      if (current >= jobs.length) break;
      const job = jobs[current];
      try {
        const result = await captureOne(browser, job, opts);
        results.push(result);
        console.log(`  ok  ${result.file}`);
      } catch (e) {
        console.error(`  FAIL ${job.state.name} @ ${job.viewport.width}: ${e.message}`);
        results.push({ state: job.state.name, viewport: job.viewport.width, error: e.message });
      }
    }
  });
  await Promise.all(workers);
  await browser.close();
  if (server) server.kill();

  results.sort((a, b) => String(a.file || '').localeCompare(String(b.file || '')));
  const failures = results.filter((r) => r.error);

  let vitest;
  if (opts.skipVitest) vitest = { status: 'skipped' };
  else if (opts.vitestJson) vitest = parseVitestJson(path.resolve(opts.vitestJson));
  else vitest = runVitest();

  const manifest = {
    label,
    generatedAt: new Date().toISOString(),
    app: {
      baseUrl,
      serviceWorkers: 'blocked (visual capture only)',
      fixedNowUtc: new Date(FIXED_NOW_UTC).toISOString(),
      timezone: FIXED_TIMEZONE,
      locale: FIXED_LOCALE,
      randomSeed: RANDOM_SEED
    },
    git: gitInfo(),
    vocab: vocabInfo(),
    states: states.map((s) => ({ name: s.name, hash: s.hash, seed: s.seed })),
    viewports: VIEWPORTS.map((v) => v.width),
    images: results,
    counts: { images: results.length, failures: failures.length },
    gates: {
      vitest,
      playwright: playwrightCounts(),
      lighthouse: lighthouseScores()
    }
  };

  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  console.log(`\nManifest: ${path.join(outDir, 'manifest.json')}`);
  console.log(`Images: ${results.length}, failures: ${failures.length}`);
  if (failures.length) {
    for (const failure of failures) console.error(`  ${failure.state} @ ${failure.viewport}: ${failure.error}`);
    process.exitCode = 1;
  }
}

main().catch((e) => {
  console.error(`capture_baseline: ${e.stack || e.message}`);
  process.exit(1);
});
