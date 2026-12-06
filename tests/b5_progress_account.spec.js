// @ts-check
const fs = require('fs');
const { test, expect } = require('@playwright/test');

/**
 * Phase B5 ? Progress and Account (approved brief).
 *
 * Covers:
 *  - Word list: plural, note and Arabic example translation restored; article
 *    colour stays text-only; desktop plural column.
 *  - Progress: mastered hero, accuracy/today, streak + best, article mastery,
 *    40 category rows, daily goal; empty state has no invented history.
 *  - Account: five rows + reset, guest card only when configured and signed
 *    out, signed-in card, sub-screens and hash deep links, back.
 *  - Unchanged behaviour: backup JSON payload, sync now/sign in/out/delete,
 *    voice select/test, daily goal, reset.
 *  - No page/console/HTTP errors and no horizontal overflow.
 */
const APP_URL = process.env.APP_URL || 'http://localhost:8000/';
const TODAY = (() => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); })();

const PROGRESS = {
  obst: {
    mcq: { unlocked: 31, counts: { 'obst.apfel': 10, 'obst.banane': 10, 'obst.orange': 6, 'obst.traube': 2 }, coreAcked: true },
    written: { unlocked: 31, counts: { 'obst.apfel': 10, 'obst.banane': 10, 'obst.orange': 3 }, coreAcked: true },
    article: { unlocked: 31, counts: { 'obst.apfel': 8, 'obst.banane': 8, 'obst.orange': 4 }, coreAcked: true }
  },
  tiere: {
    mcq: { unlocked: 50, counts: { 'tiere.hund': 10, 'tiere.katze': 10, 'tiere.pferd': 10, 'tiere.schaf': 10, 'tiere.vogel': 4 }, coreAcked: true },
    written: { unlocked: 50, counts: { 'tiere.hund': 10, 'tiere.katze': 10, 'tiere.pferd': 10, 'tiere.schaf': 10 }, coreAcked: true },
    article: { unlocked: 50, counts: { 'tiere.hund': 8, 'tiere.katze': 8, 'tiere.pferd': 8, 'tiere.schaf': 8 }, coreAcked: true }
  }
};
const STATS = {
  lastDate: TODAY, current: 4, longest: 9,
  totalAnswered: 120, totalCorrect: 102, todayCount: 7
};
const SRS = {
  'obst.apfel': { box: 2, lastDate: '2026-11-29', nextDate: TODAY },
  'obst.banane': { box: 1, lastDate: '2026-12-01', nextDate: TODAY }
};

async function seed(context, opts = {}) {
  await context.addInitScript(({ progress, stats, srs, goal }) => {
    try {
      localStorage.setItem('kanz_ui_onboarded', '1');
      localStorage.setItem('kanz_ui_save_prompt', '1');
      if (progress) localStorage.setItem('german-arabic-progress-v1', JSON.stringify(progress));
      if (stats) localStorage.setItem('german-arabic-stats-v1', JSON.stringify(stats));
      if (srs) localStorage.setItem('deutsch_srs_v1', JSON.stringify(srs));
      if (goal) localStorage.setItem('deutsch_daily_goal_v1', String(goal));
    } catch (e) {}
  }, {
    progress: opts.progress === undefined ? PROGRESS : opts.progress,
    stats: opts.stats === undefined ? STATS : opts.stats,
    srs: opts.srs === undefined ? SRS : opts.srs,
    goal: opts.goal
  });
}

function watch(page) {
  const problems = [];
  page.on('pageerror', e => problems.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') problems.push('console: ' + m.text()); });
  page.on('response', r => { if (r.status() >= 400) problems.push('http ' + r.status() + ': ' + r.url()); });
  return problems;
}

async function boot(page, hash) {
  await page.goto(hash ? APP_URL + hash : APP_URL, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.go === 'function');
}

async function fakeSync(page, mode) {
  await page.evaluate((m) => {
    window.loadFirebaseSyncBundle = () => Promise.reject(new Error('offline test'));
    let signedIn = m === 'in';
    window.__syncCalls = { signIn: 0, syncNow: 0, signOut: 0, deleteCloudData: 0 };
    window.syncManager = {
      getStatus: () => ({
        state: signedIn ? 'SYNCED' : 'SIGNED_OUT',
        user: signedIn ? { displayName: 'سارة أحمد', email: 'sara@example.com', uid: 'test-uid' } : null,
        lastSyncTime: signedIn ? Date.now() - 60000 : null,
        lastError: null, pendingChanges: 0, isConfigured: true
      }),
      signIn: async () => { window.__syncCalls.signIn++; signedIn = true; },
      syncNow: async () => { window.__syncCalls.syncNow++; },
      signOut: async () => { window.__syncCalls.signOut++; signedIn = false; },
      deleteCloudData: async () => { window.__syncCalls.deleteCloudData++; },
      notifyChange: () => {},
      flushSave: () => Promise.resolve()
    };
  }, mode);
}

async function noOverflow(page, width) {
  return page.evaluate(w => document.documentElement.scrollWidth <= w + 1, width);
}

test.describe('Phase B5 ? Progress and Account', () => {
  test('word list: plural, note and Arabic example translation restored; article stays text-only', async ({ page }) => {
    const problems = watch(page);
    await seed(page.context());
    await page.setViewportSize({ width: 360, height: 740 });
    await boot(page, '#/sections/obst/words');

    await expect(page.locator('.wl-row')).toHaveCount(31);
    const first = page.locator('.wl-row').first();
    await expect(first.locator('.wl-art')).toHaveText('der');
    await expect(first.locator('.wl-plural')).toContainText('die Äpfel');
    await expect(first.locator('.wl-sentence-ar')).toContainText('آكل تفاحة كل يوم.');

    const art = await first.locator('.wl-art').evaluate(el => {
      const cs = getComputedStyle(el);
      return { color: cs.color, background: cs.backgroundColor, weight: cs.fontWeight };
    });
    expect(art.color).toBe('rgb(29, 85, 184)');
    expect(art.background).toBe('rgba(0, 0, 0, 0)');
    expect(art.weight).toBe('600');

    const noteRow = page.locator('.wl-row').filter({ hasText: 'Ananas' }).first();
    await expect(noteRow.locator('.wl-note')).toBeVisible();
    await expect(noteRow.locator('.wl-note')).toContainText('ملاحظة');
    await expect(page.locator('.wl-num')).toHaveCount(0);
    expect(await noOverflow(page, 360)).toBe(true);

    await page.setViewportSize({ width: 1280, height: 900 });
    const areas = await page.locator('.wl-row').first().evaluate(el => getComputedStyle(el).gridTemplateAreas);
    expect(areas).toContain('word meaning plural example actions');
    expect(await noOverflow(page, 1280)).toBe(true);
    expect(problems).toEqual([]);
  });

  test('progress: seeded metrics, article mastery, 40 categories and goal', async ({ page }) => {
    const problems = watch(page);
    await seed(page.context());
    await page.setViewportSize({ width: 360, height: 740 });
    await boot(page, '#/progress');

    await expect(page.locator('.b5-mastered-num')).toHaveText('6');
    await expect(page.locator('.b5-mastered-sub')).toContainText('1601');
    const fill = await page.locator('.b5-bar-fill').first().evaluate(el => el.style.width);
    expect(fill).toMatch(/^\d+%$/);

    const stats = page.locator('.b5-stats2 .b5-stat');
    await expect(stats.nth(0).locator('.b5-stat-num')).toHaveText('85%');
    await expect(stats.nth(0).locator('.b5-stat-sub')).toContainText('120');
    await expect(stats.nth(1).locator('.b5-stat-num')).toHaveText('7');
    await expect(page.locator('.b5-streak-chip')).toContainText('4');
    await expect(page.locator('.b5-best')).toContainText('9');

    const articles = page.locator('.b5-article-row');
    await expect(articles).toHaveCount(3);
    await expect(articles.nth(0).locator('.b5-article-label')).toHaveText('der');
    await expect(articles.nth(1).locator('.b5-article-label')).toHaveText('die');
    await expect(articles.nth(2).locator('.b5-article-label')).toHaveText('das');
    for (let i = 0; i < 3; i++) {
      await expect(articles.nth(i).locator('.b5-article-pct')).toHaveText(/^\d+%$/);
    }
    await expect(page.locator('.stat-cat-row')).toHaveCount(40);
    await expect(page.locator('.goal-sel-btn')).toHaveCount(4);
    await expect(page.locator('.goal-sel-btn.active')).toHaveText('20 كلمة');

    await expect(page.locator('.backup-box')).toHaveCount(0);
    await expect(page.locator('.sync-box')).toHaveCount(0);
    await expect(page.locator('#voiceSelect')).toHaveCount(0);

    // Legacy screen name used by the older chrome runners still renders progress.
    await page.evaluate(() => go({ screen: 'stats' }));
    await expect(page.locator('.b5-mastered-num')).toBeVisible();

    await page.setViewportSize({ width: 1280, height: 900 });
    await expect(page.locator('.b5-stat-card')).toHaveCount(4);
    const layout = await page.evaluate(() => {
      const grid = document.querySelector('.b5-progress-grid');
      const art = document.querySelector('.b5-article-card');
      return {
        display: getComputedStyle(grid).display,
        columns: getComputedStyle(grid).gridTemplateColumns,
        artHeight: Math.round(art.getBoundingClientRect().height)
      };
    });
    expect(layout.display).toBe('grid');
    expect(layout.columns.split(' ').length).toBe(2);
    expect(layout.artHeight).toBeLessThan(400);
    expect(await noOverflow(page, 1280)).toBe(true);
    expect(problems).toEqual([]);
  });

  test('progress empty: zero values and no invented weekly history', async ({ page }) => {
    const problems = watch(page);
    await seed(page.context(), { progress: null, stats: null, srs: null });
    await page.setViewportSize({ width: 360, height: 740 });
    await boot(page, '#/progress');

    await expect(page.locator('.b5-mastered-num')).toHaveText('0');
    const stats = page.locator('.b5-stats2 .b5-stat');
    await expect(stats.nth(0).locator('.b5-stat-num')).toHaveText('0%');
    await expect(stats.nth(1).locator('.b5-stat-num')).toHaveText('0');
    for (let i = 0; i < 3; i++) {
      await expect(page.locator('.b5-article-row').nth(i).locator('.b5-article-pct')).toHaveText('0%');
    }
    await expect(page.locator('.stat-cat-row')).toHaveCount(40);
    await expect(page.locator('.b5-weekly, .stats-weekly, .week-bars, .day-bars')).toHaveCount(0);
    expect(await noOverflow(page, 360)).toBe(true);
    expect(problems).toEqual([]);
  });

  test('account overview: five rows, reset, guest card and no progress hero', async ({ page }) => {
    const problems = watch(page);
    await seed(page.context());
    await page.setViewportSize({ width: 360, height: 740 });
    await boot(page, '#/account');
    await fakeSync(page, 'out');
    await page.evaluate(() => go({ screen: 'account' }));

    await expect(page.locator('.b5-account-row')).toHaveCount(5);
    await expect(page.locator('.b5-account-row[data-account-sub="goal"]')).toContainText('20 كلمة');
    await expect(page.locator('.b5-account-row[data-account-sub="backup"]')).toBeVisible();
    await expect(page.locator('#resetBtn')).toBeVisible();
    await expect(page.locator('.b5-sync-card')).toContainText('ضيف');
    await expect(page.locator('#syncSignInBtn')).toBeVisible();
    await expect(page.locator('.b5-account-row[data-account-sub="sync"]')).toContainText('غير متصلة');
    await page.locator('#syncSignInBtn').click();
    await page.waitForFunction(() => window.__syncCalls.signIn === 1);
    await expect(page.locator('.stats-hero-grid')).toHaveCount(0);
    await expect(page.locator('#voiceSelect')).toHaveCount(0);
    await expect(page.locator('#exportBtnStats')).toHaveCount(0);
    expect(await noOverflow(page, 360)).toBe(true);

    await page.setViewportSize({ width: 1280, height: 900 });
    const cols = await page.locator('.b5-account-grid').evaluate(el => getComputedStyle(el).gridTemplateColumns);
    expect(cols.split(' ').length).toBe(2);
    expect(await noOverflow(page, 1280)).toBe(true);
    expect(problems).toEqual([]);
  });

  test('account signed in: identity, last sync, sync now and sign out', async ({ page }) => {
    const problems = watch(page);
    await seed(page.context());
    await page.setViewportSize({ width: 360, height: 740 });
    await boot(page, '#/account');
    await fakeSync(page, 'in');
    await page.evaluate(() => go({ screen: 'account' }));

    await expect(page.locator('.b5-sync-user')).toContainText('سارة أحمد');
    await expect(page.locator('.b5-sync-email')).toHaveText('sara@example.com');
    await expect(page.locator('.b5-sync-time')).toContainText('آخر مزامنة');
    await expect(page.locator('#syncNowBtn')).toBeVisible();
    await expect(page.locator('#syncSignOutBtn')).toBeVisible();
    await expect(page.locator('.b5-account-row[data-account-sub="sync"]')).toContainText('مفعّلة');

    await page.locator('#syncNowBtn').click();
    await page.waitForFunction(() => window.__syncCalls.syncNow === 1);
    await expect(page.locator('#appToast')).toContainText('تمت المزامنة');
    await page.locator('#syncSignOutBtn').click();
    await page.waitForFunction(() => window.__syncCalls.signOut === 1);
    await expect(page.locator('#appToast')).toContainText('تم تسجيل الخروج بنجاح');
    await expect(page.locator('.b5-sync-title')).toBeVisible();
    expect(problems).toEqual([]);
  });

  test('account sub-screens: deep links, controls, backup JSON and back', async ({ page }) => {
    const problems = watch(page);
    await seed(page.context());
    await page.setViewportSize({ width: 360, height: 740 });
    await boot(page, '#/account/goal');
    await fakeSync(page, 'in');

    await expect(page).toHaveURL(/#\/account\/goal$/);
    await expect(page.locator('.goal-sel-btn')).toHaveCount(4);
    await page.locator('.goal-sel-btn', { hasText: '30' }).click();
    await page.waitForFunction(() => localStorage.getItem('deutsch_daily_goal_v1') === '30');

    await page.evaluate(() => go({ screen: 'account', accountSub: 'voice' }));
    await expect(page).toHaveURL(/#\/account\/voice$/);
    await expect(page.locator('#voiceSelect')).toBeVisible();
    await expect(page.locator('#voiceTestBtn')).toBeVisible();
    await expect(page.locator('#voiceStatusMsg')).not.toBeEmpty();
    await page.evaluate(() => { window.__spoke = null; window.speak = (t) => { window.__spoke = t; }; });
    await page.locator('#voiceTestBtn').click();
    await page.waitForFunction(() => window.__spoke === 'Hallo! Ich lerne Deutsch mit dieser App.');

    await page.evaluate(() => go({ screen: 'account', accountSub: 'backup' }));
    await expect(page).toHaveURL(/#\/account\/backup$/);
    await expect(page.locator('.backup-box')).toBeVisible();
    await expect(page.locator('#exportBtnStats')).toBeVisible();
    await expect(page.locator('#importBtnStats')).toBeVisible();
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#exportBtnStats').click()
    ]);
    await expect(page.locator('#appToast')).toContainText('تم تصدير النسخة الاحتياطية بنجاح');
    const file = await download.path();
    const payload = JSON.parse(fs.readFileSync(file, 'utf8'));
    expect(Object.keys(payload).sort()).toEqual(
      ['dailyGoal', 'dataFormat', 'exportDate', 'progress', 'srs', 'starred', 'stats', 'version'].sort()
    );
    expect(payload.progress).toEqual(PROGRESS);
    expect(payload.stats).toEqual(STATS);
    expect(payload.dailyGoal).toBe(30);
    expect(payload.version).toBe(2);
    expect(payload.dataFormat).toBe(2);

    await page.evaluate(() => go({ screen: 'account', accountSub: 'sync' }));
    await expect(page).toHaveURL(/#\/account\/sync$/);
    await expect(page.locator('#syncBox')).toBeVisible();
    await expect(page.locator('#syncDeleteBtn')).toBeVisible();
    await expect(page.locator('.sync-privacy-note')).toBeVisible();
    let deleteMessage = '';
    page.once('dialog', d => { deleteMessage = d.message(); return d.accept(); });
    await page.locator('#syncDeleteBtn').click();
    expect(deleteMessage).toContain('هل أنت متأكد');
    expect(deleteMessage).toContain('حذف بيانات تقدمك من السحابة');
    await page.waitForFunction(() => window.__syncCalls.deleteCloudData === 1);

    await page.evaluate(() => go({ screen: 'account', accountSub: 'about' }));
    await expect(page).toHaveURL(/#\/account\/about$/);
    await expect(page.locator('.b5-about-name')).toHaveText('Kanz');

    await page.locator('#backBtn').click();
    await expect(page).toHaveURL(/#\/account$/);
    await expect(page.locator('.b5-account-row')).toHaveCount(5);

    // A fresh load with an unknown sub-route falls back to the overview.
    await page.goto(APP_URL + '#/account/nope', { waitUntil: 'load' });
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => typeof window.go === 'function');
    await expect(page.locator('.b5-account-row')).toHaveCount(5);
    await expect(page).toHaveURL(/#\/account$/);
    expect(problems).toEqual([]);
  });

  test('account without sync configured shows no card', async ({ page }) => {
    const problems = watch(page);
    await seed(page.context());
    await page.setViewportSize({ width: 360, height: 740 });
    await boot(page);
    await page.evaluate(() => {
      window.isFirebaseConfigured = () => false;
      window.syncManager = null;
      window.go({ screen: 'account' });
    });

    await expect(page.locator('.b5-account-row')).toHaveCount(5);
    await expect(page.locator('.b5-account-row[data-account-sub="sync"]')).toContainText('غير مفعّلة');
    await expect(page.locator('.b5-sync-card')).toHaveCount(0);
    await expect(page.locator('.b5-account-grid.no-sync')).toHaveCount(1);
    expect(await noOverflow(page, 360)).toBe(true);
    expect(problems).toEqual([]);
  });

  test('reset: confirm clears progress, stats, stars, SRS and goal', async ({ page }) => {
    const problems = watch(page);
    await seed(page.context());
    await page.setViewportSize({ width: 360, height: 740 });
    await boot(page, '#/account');
    await fakeSync(page, 'out');
    await page.evaluate(() => go({ screen: 'account' }));

    let resetMessage = '';
    page.once('dialog', d => { resetMessage = d.message(); return d.accept(); });
    await page.locator('#resetBtn').click();
    expect(resetMessage).toContain('هل أنت متأكد');
    expect(resetMessage).toContain('من تصفير كافة بياناتك');
    await expect(page.locator('#appToast')).toContainText('تم تصفير جميع بيانات التقدم بنجاح');
    await expect.poll(() => page.evaluate(() => {
      const read = (k) => localStorage.getItem(k);
      const progressRaw = read('german-arabic-progress-v1');
      const statsRaw = read('german-arabic-stats-v1');
      const srsRaw = read('deutsch_srs_v1');
      const goalRaw = read('deutsch_daily_goal_v1');
      const progressEmpty = !progressRaw || Object.keys(JSON.parse(progressRaw)).length === 0;
      const statsEmpty = !statsRaw || (
        (JSON.parse(statsRaw).totalAnswered || 0) === 0 &&
        (JSON.parse(statsRaw).current || 0) === 0
      );
      const srsEmpty = !srsRaw || Object.keys(JSON.parse(srsRaw)).length === 0;
      // Reset restores the default goal; the app may persist that default again.
      const goalDefault = goalRaw === null || goalRaw === '20';
      return { progressEmpty, statsEmpty, srsEmpty, goalDefault };
    })).toEqual({ progressEmpty: true, statsEmpty: true, srsEmpty: true, goalDefault: true });
    await page.evaluate(() => go({ screen: 'progress' }));
    await expect(page.locator('.b5-mastered-num')).toHaveText('0');
    await expect(page.locator('.b5-stats2 .b5-stat').nth(0).locator('.b5-stat-num')).toHaveText('0%');
    expect(problems).toEqual([]);
  });

  test('no errors or overflow on every B5 screen at 360, 768 and 1280', async ({ page }) => {
    const problems = watch(page);
    await seed(page.context());
    await boot(page, '#/account');
    await fakeSync(page, 'in');

    const views = [
      { screen: 'progress' },
      { screen: 'account' },
      { screen: 'account', accountSub: 'goal' },
      { screen: 'account', accountSub: 'voice' },
      { screen: 'account', accountSub: 'backup' },
      { screen: 'account', accountSub: 'sync' },
      { screen: 'account', accountSub: 'about' },
      { screen: 'wordlist', catId: 'obst' },
      { screen: 'wordlist', catId: 'verben' }
    ];
    for (const width of [360, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      for (const v of views) {
        await page.evaluate(view => go(view), v);
        await page.waitForTimeout(60);
        expect(await noOverflow(page, width), JSON.stringify({ width, v })).toBe(true);
      }
    }
    expect(problems).toEqual([]);
  });
});
