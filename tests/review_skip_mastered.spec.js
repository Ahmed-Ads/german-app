// @ts-check
const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');

/**
 * Review «تخطي» / «أتقنتها» controls + Progress > «كلمات أتقنتها».
 *
 * Covers all five review flows:
 *   - category review
 *   - global review
 *   - difficult-words bank
 *   - SRS review
 *   - starred review
 *
 * The skip path must not write any app storage. The mastered path writes only
 * the existing SRS sentinel, removes the word from review pools, and exposes a
 * restore button on the Progress sub-screen.
 */

const APP_URL = process.env.APP_URL || 'http://localhost:8000/';
const TODAY = (() => {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
})();

const SHOT_DIR = path.resolve(__dirname, '../audit/review-skip-mastered');
fs.mkdirSync(SHOT_DIR, { recursive: true });

const PROGRESS_ONE = {
  obst: {
    mcq: { unlocked: 5, counts: { 'obst.apfel': 10 } },
    written: { unlocked: 5, counts: { 'obst.apfel': 10 } },
    article: { unlocked: 5, counts: { 'obst.apfel': 8 } }
  }
};

const PROGRESS_DIFFICULT = {
  obst: {
    mcq: { unlocked: 5, counts: { 'obst.apfel': 1 } },
    written: { unlocked: 5, counts: {} },
    article: { unlocked: 5, counts: {} }
  }
};

const SRS_DUE = {
  'obst.apfel': { box: 1, lastDate: TODAY, nextDate: TODAY }
};

const PROGRESS_DIFFICULT_WRITTEN = {
  obst: {
    mcq: { unlocked: 5, counts: {} },
    written: { unlocked: 5, counts: { 'obst.apfel': 1 } },
    article: { unlocked: 5, counts: {} }
  }
};

const SRS_PRIOR = {
  'obst.apfel': { box: 2, lastDate: '2026-12-01', nextDate: TODAY }
};

const STARRED = ['obst.apfel'];
const APP_STORAGE_KEYS = [
  'german-arabic-progress-v1',
  'german-arabic-stats-v1',
  'deutsch_srs_v1',
  'deutsch_daily_goal_v1',
  'deutsch_starred_v1'
];

async function seed(context, opts = {}) {
  await context.addInitScript(({ progress, stats, srs, starred, goal }) => {
    try {
      // Seed once per tab; reloads must observe what the app actually stored.
      if (sessionStorage.getItem('__review_skip_mastered_seeded') === '1') return;
      sessionStorage.setItem('__review_skip_mastered_seeded', '1');
      localStorage.setItem('kanz_ui_onboarded', '1');
      localStorage.setItem('kanz_ui_save_prompt', '1');
      localStorage.setItem('deutsch_data_format_v1', '2');
      if (progress) localStorage.setItem('german-arabic-progress-v1', JSON.stringify(progress));
      if (stats) localStorage.setItem('german-arabic-stats-v1', JSON.stringify(stats));
      if (srs) localStorage.setItem('deutsch_srs_v1', JSON.stringify(srs));
      if (starred) localStorage.setItem('deutsch_starred_v1', JSON.stringify(starred));
      if (goal) localStorage.setItem('deutsch_daily_goal_v1', String(goal));
    } catch (e) {}
  }, {
    progress: opts.progress ?? null,
    stats: opts.stats ?? null,
    srs: opts.srs ?? null,
    starred: opts.starred ?? null,
    goal: opts.goal ?? null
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

async function readAppStorage(page) {
  return page.evaluate((keys) => {
    const out = {};
    for (const key of keys) out[key] = localStorage.getItem(key);
    return out;
  }, APP_STORAGE_KEYS);
}

const FLOWS = [
  { key: 'catReview', hash: '#/train/obst/review', seed: {} },
  { key: 'globalReview', hash: '#/train/globalMcq', seed: { progress: PROGRESS_ONE } },
  { key: 'difficultBank', hash: '#/train/diffMcq', seed: { progress: PROGRESS_DIFFICULT } },
  { key: 'srsReview', hash: '#/train/srsReview', seed: { srs: SRS_DUE } },
  { key: 'starredReview', hash: '#/train/starredReview', seed: { starred: STARRED } }
];

test.describe('review skip / mastered controls', () => {
  for (const flow of FLOWS) {
    test(`${flow.key}: controls before answer, hidden after, skip is storage-neutral`, async ({ browser }) => {
      const context = await browser.newContext({ viewport: { width: 360, height: 740 }, serviceWorkers: 'block' });
      await seed(context, flow.seed);
      const page = await context.newPage();
      const problems = watch(page);

      await boot(page, flow.hash);
      await expect(page.locator('#reviewSecondaryRow')).toBeVisible();
      await expect(page.locator('#reviewSkipBtn')).toHaveText('تخطي');
      await expect(page.locator('#reviewMasteredBtn')).toHaveText('أتقنتها');

      const skipBox = await page.locator('#reviewSkipBtn').boundingBox();
      const masteredBox = await page.locator('#reviewMasteredBtn').boundingBox();
      expect(skipBox.height).toBeGreaterThanOrEqual(44);
      expect(masteredBox.height).toBeGreaterThanOrEqual(44);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= 360)).toBe(true);

      await page.screenshot({ path: path.join(SHOT_DIR, `${flow.key}-360.png`), fullPage: true });
      await page.setViewportSize({ width: 1280, height: 900 });
      await expect(page.locator('#reviewSecondaryRow')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= 1280)).toBe(true);
      await page.screenshot({ path: path.join(SHOT_DIR, `${flow.key}-1280.png`), fullPage: true });
      await page.setViewportSize({ width: 360, height: 740 });

      const before = await readAppStorage(page);
      await page.locator('#reviewSkipBtn').click();
      const after = await readAppStorage(page);
      expect(after).toEqual(before);

      if (flow.key === 'catReview') {
        // Category review advances to the next word; answer it to prove the
        // controls disappear before the next question is rendered.
        await expect(page.locator('#reviewSecondaryRow')).toBeVisible();
        await page.locator('.opt').first().click();
        await expect(page.locator('#reviewSecondaryRow')).toBeHidden();
      } else {
        await expect(page.locator('.done-card')).toContainText('تخطّيت كل كلمات هذه الجلسة');
      }

      expect(problems).toEqual([]);
      await context.close();
    });
  }

  const WRITTEN_FLOWS = [
    { key: 'globalWritten', hash: '#/train/globalWritten', seed: { progress: PROGRESS_ONE } },
    { key: 'diffWritten', hash: '#/train/diffWritten', seed: { progress: PROGRESS_DIFFICULT_WRITTEN } },
    { key: 'srsWritten', hash: '#/train/srsReview', seed: { srs: SRS_PRIOR } }
  ];

  for (const flow of WRITTEN_FLOWS) {
    test(`${flow.key}: written question type has the controls and hides them after answering`, async ({ page }) => {
      const problems = watch(page);
      await page.setViewportSize({ width: 360, height: 740 });
      await seed(page.context(), flow.seed);
      await boot(page, flow.hash);

      await expect(page.locator('#wIn')).toBeVisible();
      await expect(page.locator('#reviewSecondaryRow')).toBeVisible();
      await expect(page.locator('#reviewSkipBtn')).toHaveText('تخطي');
      await expect(page.locator('#reviewMasteredBtn')).toHaveText('أتقنتها');
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= 360)).toBe(true);
      await page.screenshot({ path: path.join(SHOT_DIR, `${flow.key}-360.png`), fullPage: true });

      await page.setViewportSize({ width: 1280, height: 900 });
      await expect(page.locator('#reviewSecondaryRow')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= 1280)).toBe(true);
      await page.screenshot({ path: path.join(SHOT_DIR, `${flow.key}-1280.png`), fullPage: true });
      await page.setViewportSize({ width: 360, height: 740 });

      await page.locator('#wIn').fill('der Apfel');
      await page.locator('#wSub').click();
      await expect(page.locator('#reviewSecondaryRow')).toBeHidden();
      expect(problems).toEqual([]);
    });
  }

  test('answering hides the controls in the shared question renderer', async ({ page }) => {
    const problems = watch(page);
    await page.setViewportSize({ width: 360, height: 740 });
    await seed(page.context(), { progress: PROGRESS_ONE });
    await boot(page, '#/train/globalMcq');

    await expect(page.locator('#reviewSecondaryRow')).toBeVisible();
    await page.locator('.opt').first().click();
    await expect(page.locator('#reviewSecondaryRow')).toBeHidden();
    expect(problems).toEqual([]);
  });

  test('all-skipped card explains mastered words and where to restore them', async ({ page }) => {
    const problems = watch(page);
    await page.setViewportSize({ width: 360, height: 740 });
    await seed(page.context(), { progress: PROGRESS_ONE });
    await boot(page, '#/train/globalMcq');

    await expect(page.locator('#reviewMasteredBtn')).toBeVisible();
    await page.locator('#reviewMasteredBtn').click();

    const card = page.locator('.done-card');
    await expect(card).toContainText('في المتقنة');
    await expect(card).toContainText('كلمات أتقنتها');
    await expect(card).not.toContainText('لم يتغيّر تقدّمك');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= 360)).toBe(true);
    await page.screenshot({ path: path.join(SHOT_DIR, 'all-skipped-mastered-360.png'), fullPage: true });

    await page.setViewportSize({ width: 1280, height: 900 });
    await expect(card).toContainText('في المتقنة');
    await page.screenshot({ path: path.join(SHOT_DIR, 'all-skipped-mastered-1280.png'), fullPage: true });
    expect(problems).toEqual([]);
  });

  test('mastered word persists, leaves all review pools and restores from Progress', async ({ page }) => {
    const problems = watch(page);
    await page.setViewportSize({ width: 360, height: 740 });
    await seed(page.context(), {
      progress: PROGRESS_DIFFICULT,
      srs: SRS_DUE,
      starred: STARRED
    });
    await boot(page, '#/train/globalMcq');

    await expect(page.locator('#reviewSecondaryRow')).toBeVisible();
    await page.locator('#reviewMasteredBtn').click();
    await expect(page.locator('#appActionToast')).toBeVisible();
    await expect(page.locator('#appActionToast')).toContainText('تراجع');
    await page.screenshot({ path: path.join(SHOT_DIR, 'mastered-toast-360.png'), fullPage: true });
    await page.setViewportSize({ width: 1280, height: 900 });
    await expect(page.locator('#appActionToast')).toBeVisible();
    await page.screenshot({ path: path.join(SHOT_DIR, 'mastered-toast-1280.png'), fullPage: true });
    await page.setViewportSize({ width: 360, height: 740 });

    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('deutsch_srs_v1') || '{}'));
    expect(stored['obst.apfel']).toEqual({
      box: 4,
      lastDate: expect.any(String),
      nextDate: '9999-12-31'
    });

    // Reload the exercise: the mastered word must not come back from the pool.
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => typeof window.go === 'function');
    await expect(page.locator('.empty-state-title')).toHaveText('لا توجد كلمات للمراجعة بعد');

    await page.evaluate(() => go({ screen: 'review' }));
    await expect(page.locator('#globalReviewCard .review-row-count')).toHaveText('0');
    await expect(page.locator('#difficultBankCard .review-row-count')).toHaveText('0');
    await expect(page.locator('#starredBankCard .review-row-count')).toHaveText('0');
    await expect(page.locator('#srsReviewCard .review-row-count')).toHaveText('0');

    await page.evaluate(() => go({ screen: 'progress' }));
    await expect(page.locator('#masteredWordsRow .b5-row-value')).toContainText('1');
    await page.screenshot({ path: path.join(SHOT_DIR, 'progress-row-360.png'), fullPage: true });
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.screenshot({ path: path.join(SHOT_DIR, 'progress-row-1280.png'), fullPage: true });
    await page.setViewportSize({ width: 360, height: 740 });

    await page.locator('#masteredWordsRow').click();
    await expect(page).toHaveURL(/#\/progress\/mastered/);
    await expect(page.locator('#appNav [aria-current="page"]')).toHaveAttribute('data-nav', 'progress');
    await expect(page.locator('.mastered-row')).toHaveCount(1);
    await expect(page.locator('.mastered-row')).toContainText('der Apfel');
    await expect(page.locator('.mastered-row')).toContainText('تفاحة');
    await expect(page.locator('.mastered-row')).toContainText('الفواكه');
    await page.screenshot({ path: path.join(SHOT_DIR, 'mastered-list-filled-360.png'), fullPage: true });
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.screenshot({ path: path.join(SHOT_DIR, 'mastered-list-filled-1280.png'), fullPage: true });
    await page.setViewportSize({ width: 360, height: 740 });

    await page.locator('[data-restore-wid="obst.apfel"]').click();
    await expect(page.locator('.mastered-row')).toHaveCount(0);
    await expect(page.locator('.empty-line')).toBeVisible();
    await page.screenshot({ path: path.join(SHOT_DIR, 'mastered-list-empty-360.png'), fullPage: true });
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.screenshot({ path: path.join(SHOT_DIR, 'mastered-list-empty-1280.png'), fullPage: true });

    const restored = await page.evaluate(() => JSON.parse(localStorage.getItem('deutsch_srs_v1') || '{}'));
    expect(restored['obst.apfel']).toEqual({
      box: 4,
      lastDate: TODAY,
      nextDate: TODAY
    });

    await page.goBack();
    await expect(page).toHaveURL(/#\/progress$/);
    await expect(page.locator('#masteredWordsRow')).toBeVisible();
    expect(problems).toEqual([]);
  });

  test('undo toast restores the previous SRS record exactly', async ({ page }) => {
    const problems = watch(page);
    await page.setViewportSize({ width: 360, height: 740 });
    await seed(page.context(), { progress: PROGRESS_ONE, srs: SRS_PRIOR });
    await boot(page, '#/train/globalMcq');

    await page.locator('#reviewMasteredBtn').click();
    await expect(page.locator('#appActionToast')).toBeVisible();
    await page.locator('.app-action-toast__btn').click();

    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('deutsch_srs_v1') || '{}'));
    expect(stored['obst.apfel']).toEqual(SRS_PRIOR['obst.apfel']);
    expect(problems).toEqual([]);
  });

  test('Progress mastered list has an empty state and keeps the Progress nav active', async ({ page }) => {
    const problems = watch(page);
    await page.setViewportSize({ width: 360, height: 740 });
    await seed(page.context(), {});
    await boot(page, '#/progress/mastered');

    await expect(page.locator('.mastered-row')).toHaveCount(0);
    await expect(page.locator('.empty-line')).toContainText('لم تُعلِّم');
    await expect(page.locator('#appNav [aria-current="page"]')).toHaveAttribute('data-nav', 'progress');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= 360)).toBe(true);
    await page.screenshot({ path: path.join(SHOT_DIR, 'mastered-list-empty-state-360.png'), fullPage: true });
    await page.setViewportSize({ width: 1280, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= 1280)).toBe(true);
    await page.screenshot({ path: path.join(SHOT_DIR, 'mastered-list-empty-state-1280.png'), fullPage: true });
    expect(problems).toEqual([]);
  });
});
