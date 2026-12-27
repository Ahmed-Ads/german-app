// @ts-check
const { test, expect } = require('@playwright/test');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { buildSite } = require('../scripts/build_site.js');

/**
 * Security hardening 3: ENFORCED CSP zero-violation walk.
 *
 * The suite builds the real Cloudflare Pages output, serves it with the real
 * generated site/_headers (including the enforced Content-Security-Policy),
 * listens for securitypolicyviolation plus console/page/HTTP errors, and walks
 * every baseline screen and flow. Any CSP violation fails the suite.
 *
 * The policy is enforced: a violation would also be blocked, but the listener
 * (securitypolicyviolation) stays the source of truth because it reports the
 * exact directive and blocked URI.
 */

const ROOT = path.resolve(__dirname, '..');
const TODAY = (() => {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
})();

const PROGRESS = {
  obst: {
    mcq: { unlocked: 31, counts: { 'obst.apfel': 3, 'obst.banane': 2 } },
    written: { unlocked: 31, counts: { 'obst.apfel': 3, 'obst.banane': 1 } },
    article: { unlocked: 31, counts: { 'obst.apfel': 2 } }
  },
  tiere: {
    mcq: { unlocked: 50, counts: { 'tiere.hund': 10 } },
    written: { unlocked: 50, counts: { 'tiere.hund': 10 } },
    article: { unlocked: 50, counts: { 'tiere.hund': 8 } }
  },
  verben: {
    mcq: { unlocked: 20, counts: { 'verben.sein': 1, 'verben.haben': 1, 'verben.koennen': 1 } },
    written: { unlocked: 20, counts: { 'verben.sein': 1, 'verben.haben': 1, 'verben.koennen': 1 } },
    listen: { unlocked: 20, counts: { 'verben.sein': 1, 'verben.haben': 1, 'verben.koennen': 1 } }
  }
};
const STATS = { lastDate: TODAY, current: 4, longest: 9, totalAnswered: 42, totalCorrect: 35, todayCount: 6 };
const SRS = {
  'obst.banane': { box: 1, lastDate: TODAY, nextDate: TODAY },
  'tiere.hund': { box: 4, lastDate: '2026-12-01', nextDate: '9999-12-31' }
};
const STARRED = ['obst.orange'];

function parseHeaderRules(text) {
  const rules = [];
  let current = null;
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim() || raw.trimStart().startsWith('#')) continue;
    if (!/^\s/.test(raw)) {
      current = { pattern: raw.trim(), headers: [] };
      rules.push(current);
      continue;
    }
    if (!current) continue;
    const idx = raw.indexOf(':');
    if (idx === -1) continue;
    current.headers.push({
      name: raw.slice(0, idx).trim(),
      value: raw.slice(idx + 1).trim()
    });
  }
  return rules;
}

function applies(pattern, pathname) {
  if (pattern === '/*') return true;
  return pattern === pathname;
}

function headersForPath(rules, pathname) {
  const out = {};
  for (const rule of rules) {
    if (!applies(rule.pattern, pathname)) continue;
    for (const header of rule.headers) out[header.name] = header.value;
  }
  return out;
}

function createHeaderAwareServer(siteDir, rules) {
  const mime = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.webmanifest': 'application/manifest+json; charset=utf-8',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
    '.woff2': 'font/woff2'
  };
  return http.createServer((req, res) => {
    const reqUrl = new URL(req.url, 'http://127.0.0.1');
    const pathname = decodeURIComponent(reqUrl.pathname);
    if (pathname === '/index.html') {
      res.writeHead(308, { Location: '/', 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Permanent Redirect to /');
      return;
    }
    const fileRel = pathname === '/' ? 'index.html' : pathname.replace(/^\//, '');
    const filePath = path.join(siteDir, fileRel);
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found: ' + pathname);
      return;
    }
    const content = fs.readFileSync(filePath);
    const headers = {
      'Content-Type': mime[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Content-Length': String(content.length),
      ...headersForPath(rules, pathname)
    };
    res.writeHead(200, headers);
    res.end(content);
  });
}

function watch(page) {
  const problems = [];
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') problems.push('console: ' + m.text()); });
  page.on('response', (r) => { if (r.status() >= 400) problems.push('http ' + r.status() + ': ' + r.url()); });
  return problems;
}

async function boot(page, url) {
  const response = await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => typeof window.go === 'function');
  return response;
}

async function go(page, view) {
  await page.evaluate((v) => window.go(v), view);
  await page.waitForTimeout(120);
}

async function runQuiz(page) {
  for (let i = 0; i < 20; i += 1) {
    if (await page.$('.done-card')) return;
    await page.locator('#qzone .opt').first().click();
    await page.waitForSelector('#nextBtn.show');
    await page.click('#nextBtn');
    await page.waitForTimeout(80);
  }
  throw new Error('quiz did not finish');
}

test.describe('enforced CSP zero-violation walk', () => {
  let server = null;
  let port = 0;
  let siteDir = '';
  let backupFile = '';

  test.beforeAll(async () => {
    siteDir = fs.mkdtempSync(path.join(os.tmpdir(), 'german-app-csp-site-'));
    buildSite(siteDir);
    const rules = parseHeaderRules(fs.readFileSync(path.join(siteDir, '_headers'), 'utf8'));
    backupFile = path.join(siteDir, 'valid-backup.json');
    fs.writeFileSync(backupFile, JSON.stringify({
      version: 2,
      dataFormat: 2,
      exportDate: '2026-12-12T00:00:00.000Z',
      progress: {},
      stats: { lastDate: null, current: 0, longest: 0, totalAnswered: 0, totalCorrect: 0, todayCount: 0 },
      starred: [],
      srs: {},
      dailyGoal: 30
    }, null, 2), 'utf8');
    server = createHeaderAwareServer(siteDir, rules);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = server.address().port;
  });

  test.afterAll(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (siteDir && fs.existsSync(siteDir)) {
      try { fs.rmSync(siteDir, { recursive: true, force: true }); } catch (_) {}
    }
  });

  test('all screens and flows emit ZERO CSP violations', async ({ browser }) => {
    test.setTimeout(180000);
    const base = 'http://127.0.0.1:' + port + '/';
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
    await context.addInitScript(({ progress, stats, srs, starred }) => {
      try {
        localStorage.setItem('kanz_ui_onboarded', '1');
        localStorage.setItem('kanz_ui_save_prompt', '1');
        localStorage.setItem('deutsch_data_format_v1', '2');
        localStorage.setItem('german-arabic-progress-v1', JSON.stringify(progress));
        localStorage.setItem('german-arabic-stats-v1', JSON.stringify(stats));
        localStorage.setItem('deutsch_srs_v1', JSON.stringify(srs));
        localStorage.setItem('deutsch_starred_v1', JSON.stringify(starred));
        localStorage.setItem('deutsch_daily_goal_v1', '20');
      } catch (e) {}
      window.__cspViolations = [];
      document.addEventListener('securitypolicyviolation', (event) => {
        window.__cspViolations.push({
          directive: event.violatedDirective,
          effective: event.effectiveDirective,
          blockedURI: event.blockedURI,
          sourceFile: event.sourceFile,
          lineNumber: event.lineNumber,
          columnNumber: event.columnNumber,
          sample: event.sample
        });
      });
    }, { progress: PROGRESS, stats: STATS, srs: SRS, starred: STARRED });

    const page = await context.newPage();
    const problems = watch(page);
    const violations = [];

    async function checkpoint(label) {
      await page.waitForTimeout(120);
      const found = await page.evaluate(() => window.__cspViolations.slice());
      console.log('[CSP] ' + label + ': ' + found.length + ' violation(s) total');
      if (found.length) violations.push({ label, found });
    }

    try {
      const response = await boot(page, base);
      const headers = await response.allHeaders();
      expect(headers['content-security-policy'], 'served enforced CSP').toBeTruthy();
      expect(headers['content-security-policy-report-only'], 'no leftover report-only CSP').toBeUndefined();
      expect(headers['x-content-type-options']).toBe('nosniff');
      expect(headers['x-frame-options']).toBe('DENY');
      expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
      await expect(page.locator('.brand-band')).toBeVisible();
      await checkpoint('home');

      await go(page, { screen: 'sections' });
      await expect(page.locator('.cat-card[data-cat]')).toHaveCount(40);
      await checkpoint('sections');

      await page.fill('#vocabSearchInput', 'Apfel');
      await page.waitForSelector('.search-res-item', { timeout: 10000 });
      await checkpoint('search');
      await page.fill('#vocabSearchInput', '');

      await go(page, { screen: 'modes', catId: 'obst' });
      await expect(page.locator('.mode-btn').first()).toBeVisible();
      await checkpoint('modes');

      await go(page, { screen: 'exercise', catId: 'obst', mode: 'mcq' });
      await expect(page.locator('#qzone .opt')).toHaveCount(4);
      await page.locator('#qzone .opt').first().click();
      await expect(page.locator('#nextBtn')).toHaveClass(/show/);
      await checkpoint('exercise mcq');

      await go(page, { screen: 'exercise', catId: 'obst', mode: 'written' });
      await expect(page.locator('#wIn')).toBeVisible();
      await page.fill('#wIn', 'der Apfel');
      await page.locator('#wSub').click();
      await checkpoint('exercise written');

      await go(page, { screen: 'exercise', catId: 'obst', mode: 'article' });
      await expect(page.locator('#qzone .opt').first()).toBeVisible();
      await checkpoint('exercise article');

      await go(page, { screen: 'exercise', catId: 'obst', mode: 'plural' });
      await expect(page.locator('#qzone .opt').first()).toBeVisible();
      await checkpoint('exercise plural');

      await go(page, { screen: 'exercise', catId: 'obst', mode: 'listen' });
      await expect(page.locator('.listen-hero-btn')).toBeVisible();
      await page.locator('.listen-hero-btn').click();
      await checkpoint('exercise listen');

      await go(page, { screen: 'exercise', mode: 'conj' });
      await expect(page.locator('#conjIn')).toBeVisible();
      await checkpoint('exercise conj');

      await go(page, { screen: 'flashcards', catId: 'obst' });
      await expect(page.locator('#flashcard')).toBeVisible();
      await page.keyboard.press('Space');
      await expect(page.locator('#flashcard')).toHaveClass(/flipped/);
      await checkpoint('flashcards');

      await go(page, { screen: 'exercise', catId: 'milch', mode: 'quiz' });
      await runQuiz(page);
      await expect(page.locator('.res-card')).toBeVisible();
      await checkpoint('quiz');

      await go(page, { screen: 'exercise', catId: 'obst', mode: 'review' });
      await expect(page.locator('#reviewSecondaryRow')).toBeVisible();
      await checkpoint('review category');

      await go(page, { screen: 'exercise', mode: 'globalMcq' });
      await expect(page.locator('#reviewSecondaryRow')).toBeVisible();
      await checkpoint('review global');

      await go(page, { screen: 'exercise', mode: 'diffMcq' });
      await expect(page.locator('#reviewSecondaryRow')).toBeVisible();
      await checkpoint('review difficult');

      await go(page, { screen: 'exercise', mode: 'srsReview' });
      await expect(page.locator('#reviewSecondaryRow')).toBeVisible();
      await checkpoint('review srs');

      await go(page, { screen: 'exercise', mode: 'starredReview' });
      await expect(page.locator('#reviewSecondaryRow')).toBeVisible();
      await checkpoint('review starred');

      await go(page, { screen: 'progress' });
      await expect(page.locator('.b5-mastered-num')).toHaveCount(1);
      await expect(page.locator('.stat-cat-row')).toHaveCount(40);
      await checkpoint('progress');

      await go(page, { screen: 'progress', progressSub: 'mastered' });
      await expect(page.locator('.mastered-row')).toHaveCount(1);
      await checkpoint('progress mastered list');

      await go(page, { screen: 'account' });
      await expect(page.locator('.b5-account-row')).toHaveCount(5);
      await page.evaluate(() => {
        window.loadFirebaseSyncBundle = () => Promise.reject(new Error('csp walk: bundle not needed'));
        window.syncManager = {
          getStatus: () => ({
            state: 'SIGNED_OUT',
            user: null,
            lastSyncTime: null,
            lastError: null,
            pendingChanges: 0,
            isConfigured: true
          }),
          signIn: async () => {},
          syncNow: async () => {},
          signOut: async () => {},
          deleteCloudData: async () => {},
          notifyChange: () => {},
          flushSave: () => Promise.resolve()
        };
        window.go({ screen: 'account' });
      });
      await expect(page.locator('#syncSignInBtn')).toBeVisible();
      await checkpoint('account sync signed out');

      await go(page, { screen: 'account', accountSub: 'goal' });
      await expect(page.locator('.goal-sel-btn')).toHaveCount(4);
      await checkpoint('account goal');

      await go(page, { screen: 'account', accountSub: 'voice' });
      await expect(page.locator('#voiceSelect')).toBeVisible();
      await checkpoint('account voice');

      await go(page, { screen: 'account', accountSub: 'backup' });
      await expect(page.locator('#exportBtnStats')).toBeVisible();
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.locator('#exportBtnStats').click()
      ]);
      expect(download.suggestedFilename()).toMatch(/\.json$/);
      await checkpoint('backup export');

      page.on('dialog', async (dialog) => { await dialog.accept(); });
      const [chooser] = await Promise.all([
        page.waitForEvent('filechooser'),
        page.locator('#importBtnStats').click()
      ]);
      await chooser.setFiles(backupFile);
      await expect.poll(
        () => page.evaluate(() => (typeof getDailyGoal === 'function' ? getDailyGoal() : -1)),
        { timeout: 15000 }
      ).toBe(30);
      await checkpoint('backup import');

      await go(page, { screen: 'account', accountSub: 'sync' });
      await expect(page.locator('#syncBox')).toBeVisible();
      await checkpoint('account sync screen');

      await go(page, { screen: 'account', accountSub: 'about' });
      await expect(page.locator('.b5-about-name')).toHaveText('Kanz');
      await checkpoint('account about');

      await page.waitForTimeout(500);
      const all = await page.evaluate(() => window.__cspViolations.slice());
      if (all.length) violations.push({ label: 'final sweep', found: all });
      expect(violations, 'CSP violations: ' + JSON.stringify(violations, null, 2)).toEqual([]);
      expect(problems, 'console/page/HTTP problems: ' + JSON.stringify(problems, null, 2)).toEqual([]);
    } finally {
      await context.close();
    }
  });

  test('onboarding walk emits ZERO CSP violations', async ({ browser }) => {
    test.setTimeout(120000);
    const base = 'http://127.0.0.1:' + port + '/';
    const context = await browser.newContext({ viewport: { width: 360, height: 740 }, serviceWorkers: 'block' });
    await context.addInitScript(() => {
      window.__cspViolations = [];
      document.addEventListener('securitypolicyviolation', (event) => {
        window.__cspViolations.push({
          directive: event.violatedDirective,
          effective: event.effectiveDirective,
          blockedURI: event.blockedURI,
          sourceFile: event.sourceFile,
          lineNumber: event.lineNumber,
          columnNumber: event.columnNumber,
          sample: event.sample
        });
      });
    });
    const page = await context.newPage();
    const problems = watch(page);
    try {
      await boot(page, base);
      await expect(page.locator('.onboarding-welcome')).toBeVisible();
      await page.locator('#onboardingGuestBtn').click();
      await expect(page.locator('.onboarding-goal')).toBeVisible();
      await page.locator('.goal-option[data-goal="30"]').click();
      await page.locator('#onboardingGoalBtn').click();
      await expect(page.locator('.brand-band')).toBeVisible();
      await page.waitForTimeout(500);
      const violations = await page.evaluate(() => window.__cspViolations.slice());
      expect(violations, 'onboarding CSP violations: ' + JSON.stringify(violations, null, 2)).toEqual([]);
      expect(problems, 'onboarding console/page/HTTP problems: ' + JSON.stringify(problems, null, 2)).toEqual([]);
    } finally {
      await context.close();
    }
  });
});
