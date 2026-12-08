// @ts-check
const { test, expect } = require('@playwright/test');

/**
 * Tablet layout (600-1023px) + shared empty states.
 *
 * - The bottom navigation must stay on tablet; the desktop sidebar starts at 1024px.
 * - No screen may overflow horizontally at 600, 768, 820, 1000 or 900x600.
 * - Every zero screen uses the shared .empty-state helper with a title, one line
 *   of guidance and at most one primary action that navigates correctly.
 */

const APP_URL = process.env.APP_URL || 'http://localhost:8000/';

const BASE_SEED = () => {
  try {
    localStorage.setItem('kanz_ui_onboarded', '1');
    localStorage.setItem('kanz_ui_save_prompt', '1');
  } catch (e) {}
};

const RICH_SEED = () => {
  try {
    localStorage.setItem('kanz_ui_onboarded', '1');
    localStorage.setItem('kanz_ui_save_prompt', '1');
    localStorage.setItem('german-arabic-progress-v1', JSON.stringify({
      obst: {
        mcq: { unlocked: 31, counts: { 'obst.apfel': 8, 'obst.banane': 2, 'obst.orange': 0 }, coreAcked: true },
        written: { unlocked: 31, counts: { 'obst.apfel': 3, 'obst.banane': 1 }, coreAcked: true },
        article: { unlocked: 31, counts: { 'obst.apfel': 6 }, coreAcked: true }
      },
      tiere: {
        mcq: { unlocked: 50, counts: { 'tiere.hund': 6, 'tiere.katze': 2 }, coreAcked: true },
        written: { unlocked: 50, counts: { 'tiere.hund': 2 }, coreAcked: true }
      }
    }));
    localStorage.setItem('german-arabic-stats-v1', JSON.stringify({
      current: 4, longest: 9, lastDate: '2026-12-07', totalAnswered: 40, totalCorrect: 32
    }));
    localStorage.setItem('deutsch_starred_v1', JSON.stringify(['obst.apfel', 'obst.banane']));
    localStorage.setItem('deutsch_srs_v1', JSON.stringify({
      'obst.apfel': { box: 2, lastDate: '2026-01-01', nextDate: '2026-01-01' },
      'obst.banane': { box: 1, lastDate: '2026-01-01', nextDate: '2026-01-01' },
      'tiere.pferd': { box: 1, lastDate: '2026-01-01', nextDate: '2026-01-01' }
    }));
  } catch (e) {}
};

async function seed(context, fn) {
  await context.addInitScript(fn);
}

async function boot(page, hash = '') {
  await page.goto(APP_URL + hash, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.go === 'function');
}

async function goView(page, view) {
  await page.evaluate((v) => window.go(v), view);
  await page.waitForTimeout(250);
}

async function expectNoHorizontalOverflow(page, width) {
  const metrics = await page.evaluate(() => ({
    docScroll: document.documentElement.scrollWidth,
    bodyScroll: document.body.scrollWidth,
    client: document.documentElement.clientWidth
  }));
  expect(metrics.docScroll, `document scrollWidth at ${width}px`).toBeLessThanOrEqual(metrics.client + 1);
  expect(metrics.bodyScroll, `body scrollWidth at ${width}px`).toBeLessThanOrEqual(metrics.client + 1);
}

async function expectCardCentred(page, label) {
  const metrics = await page.evaluate(() => {
    const card = document.querySelector('.empty-state');
    const wrap = document.querySelector('#app');
    if (!card || !wrap) return null;
    const c = card.getBoundingClientRect();
    const w = wrap.getBoundingClientRect();
    return { cardCentre: c.left + c.width / 2, wrapCentre: w.left + w.width / 2 };
  });
  expect(metrics, `${label}: empty-state present`).not.toBeNull();
  expect(Math.abs(metrics.cardCentre - metrics.wrapCentre), `${label}: card centred in content column`).toBeLessThanOrEqual(1);
}

async function expectEmptyState(page, expected) {
  const box = page.locator('.empty-state');
  await expect(box).toHaveCount(1);
  await expect(box.locator('.empty-state-icon[aria-hidden="true"]')).toHaveCount(1);
  await expect(box.locator('.empty-state-title')).toHaveText(expected.title);
  if (expected.textIncludes) {
    await expect(box.locator('.empty-state-text')).toContainText(expected.textIncludes);
  } else {
    await expect(box.locator('.empty-state-text')).toHaveText(expected.text);
  }
  const actions = box.locator('.empty-state-action');
  if (expected.action) {
    await expect(actions).toHaveCount(1);
    await expect(actions).toHaveText(expected.action);
    const height = await actions.evaluate(el => el.getBoundingClientRect().height);
    expect(height, 'empty-state action touch target').toBeGreaterThanOrEqual(44);
  } else {
    await expect(actions).toHaveCount(0);
  }
}

test.describe('Tablet layout 600-1023px: no horizontal overflow', () => {
  const SCREENS = [
    ['home', { screen: 'home' }],
    ['sections', { screen: 'sections' }],
    ['modes', { screen: 'modes', catId: 'obst' }],
    ['wordlist', { screen: 'wordlist', catId: 'obst' }],
    ['review', { screen: 'review' }],
    ['progress', { screen: 'progress' }],
    ['account', { screen: 'account' }],
    ['stats', { screen: 'stats' }],
    ['exercise-mcq', { screen: 'exercise', catId: 'obst', mode: 'mcq' }],
    ['exercise-written', { screen: 'exercise', catId: 'obst', mode: 'written' }],
    ['flashcards', { screen: 'flashcards', catId: 'obst' }],
    ['starred-list', { screen: 'starredList' }]
  ];

  test('keeps every main screen inside 600, 768, 820, 1000 and 900x600', async ({ page, context }) => {
    await seed(context, RICH_SEED);

    for (const [key, view] of SCREENS) {
      for (const [width, height] of [[600, 900], [768, 900], [820, 900], [1000, 900], [900, 600]]) {
        await page.setViewportSize({ width, height });
        await boot(page);
        await goView(page, view);
        await expectNoHorizontalOverflow(page, width);
        const focusScreen = ['exercise-mcq', 'exercise-written', 'flashcards'].includes(key);
        if (focusScreen) {
          await expect(page.locator('#appNav')).toBeHidden();
        } else {
          await expect(page.locator('#appNav'), `bottom nav on tablet (${key} @ ${width})`).toBeVisible();
        }
      }
    }
  });

  test('keeps the tablet content column centred and multi-column', async ({ page, context }) => {
    await seed(context, RICH_SEED);

    await page.setViewportSize({ width: 1000, height: 900 });
    await boot(page);

    const homeCards = await page.locator('.home-grid').evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').filter(Boolean).length);
    expect(homeCards).toBe(2);
    const previewCols = await page.locator('.preview-list').evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').filter(Boolean).length);
    expect(previewCols).toBeGreaterThanOrEqual(2);

    await goView(page, { screen: 'sections' });
    const sectionsCols = await page.locator('.grid').evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').filter(Boolean).length);
    expect(sectionsCols).toBeGreaterThanOrEqual(2);

    await goView(page, { screen: 'modes', catId: 'obst' });
    const modesCols = await page.locator('.modes').evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').filter(Boolean).length);
    expect(modesCols).toBeGreaterThanOrEqual(2);

    await goView(page, { screen: 'wordlist', catId: 'obst' });
    const wordCols = await page.locator('.wl-list').evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').filter(Boolean).length);
    expect(wordCols).toBeGreaterThanOrEqual(2);

    await goView(page, { screen: 'progress' });
    const catCols = await page.locator('.b5-cat-list').evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').filter(Boolean).length);
    expect(catCols).toBeGreaterThanOrEqual(2);

    await goView(page, { screen: 'exercise', catId: 'obst', mode: 'mcq' });
    const optionCols = await page.locator('.options').evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').filter(Boolean).length);
    expect(optionCols).toBe(2);
    const optHeight = await page.locator('.opt').first().evaluate(el => el.getBoundingClientRect().height);
    expect(optHeight).toBeGreaterThanOrEqual(44);
  });

  test('does not move the desktop breakpoint (sidebar stays hidden < 1024)', async ({ page, context }) => {
    await seed(context, RICH_SEED);
    await page.setViewportSize({ width: 1023, height: 900 });
    await boot(page);
    await goView(page, { screen: 'home' });
    await expect(page.locator('#appNav')).toBeVisible();
    const navPosition = await page.locator('#appNav').evaluate(el => getComputedStyle(el).position);
    expect(navPosition).toBe('fixed');
    const bodyPadStart = await page.evaluate(() => getComputedStyle(document.body).paddingInlineStart);
    expect(bodyPadStart).not.toContain('248');
  });

  test('centres every empty-state card in the tablet content column', async ({ page, context }) => {
    await seed(context, BASE_SEED);
    await page.setViewportSize({ width: 768, height: 900 });
    await boot(page);

    await goView(page, { screen: 'starredList' });
    await expectCardCentred(page, 'starred list');

    await goView(page, { screen: 'exercise', mode: 'starredReview' });
    await expectCardCentred(page, 'starred review');

    await goView(page, { screen: 'difficultBank' });
    await expectCardCentred(page, 'difficult bank');

    await goView(page, { screen: 'exercise', mode: 'srsReview' });
    await expectCardCentred(page, 'smart review, no records');

    await goView(page, { screen: 'globalReview' });
    await expectCardCentred(page, 'global review');

    await goView(page, { screen: 'progress' });
    await expectCardCentred(page, 'progress zero');

    await goView(page, { screen: 'progress', progressSub: 'mastered' });
    await expectCardCentred(page, 'mastered list');

    await goView(page, { screen: 'sections' });
    await page.locator('#vocabSearchInput').fill('zzzz');
    await expectCardCentred(page, 'search no results');

    // Smart review with history but nothing due.
    await page.evaluate(() => {
      localStorage.setItem('deutsch_srs_v1', JSON.stringify({
        'obst.apfel': { box: 4, lastDate: '2026-12-08', nextDate: '9999-12-31' }
      }));
    });
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => typeof window.go === 'function');
    await goView(page, { screen: 'exercise', mode: 'srsReview' });
    await expectCardCentred(page, 'smart review, nothing due');

    // Category review with every word mastered.
    const ids = await page.evaluate(() => CATEGORIES.find(c => c.id === 'obst').words.map(w => w.id));
    await page.evaluate((wordIds) => {
      const srs = {};
      wordIds.forEach((id) => { srs[id] = { box: 4, lastDate: '2026-12-08', nextDate: '9999-12-31' }; });
      localStorage.setItem('deutsch_srs_v1', JSON.stringify(srs));
    }, ids);
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => typeof window.go === 'function');
    await goView(page, { screen: 'exercise', mode: 'review', catId: 'obst' });
    await expectCardCentred(page, 'category review all mastered');
  });
});

for (const width of [360, 768]) {
  test.describe(`Shared empty states at ${width}px`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize({ width, height: 740 });
    });

    test('starred list empty: title, guidance and one browse action', async ({ page, context }) => {
      await seed(context, BASE_SEED);
      await boot(page);
      await goView(page, { screen: 'starredList' });
      await expectEmptyState(page, {
        title: 'لم تقم بتمييز أي كلمات بعد',
        textIncludes: 'اضغط على النجمة',
        action: 'تصفّح الأقسام'
      });
      const starredIconPath = await page.locator('.empty-state-icon svg path').first().getAttribute('d');
      expect(starredIconPath).toContain('M12 3.6');
      await page.locator('.empty-state-action').click();
      await expect(page.locator('.screen-head-sections')).toBeVisible();
    });

    test('starred review empty: title, guidance and one browse action', async ({ page, context }) => {
      await seed(context, BASE_SEED);
      await boot(page);
      await goView(page, { screen: 'exercise', mode: 'starredReview' });
      await expectEmptyState(page, {
        title: 'لا توجد كلمات مفضّلة للتدريب',
        textIncludes: 'أضف كلمات إلى المفضلة',
        action: 'تصفّح الأقسام'
      });
      await page.locator('.empty-state-action').click();
      await expect(page.locator('.screen-head-sections')).toBeVisible();
    });

    test('difficult bank empty: title, guidance and one action', async ({ page, context }) => {
      await seed(context, BASE_SEED);
      await boot(page);
      await goView(page, { screen: 'difficultBank' });
      await expectEmptyState(page, {
        title: 'لا توجد كلمات صعبة بعد',
        text: 'ستظهر هنا الكلمات التي تخطئ فيها أثناء التدريب العادي.',
        action: 'ابدأ التدريب'
      });
      await page.locator('.empty-state-action').click();
      await expect(page.locator('.screen-head-sections')).toBeVisible();
    });

    test('smart review before any reviews: hub row and training prompt', async ({ page, context }) => {
      await seed(context, BASE_SEED);
      await boot(page);
      await goView(page, { screen: 'review' });
      await expect(page.locator('#srsReviewCard .review-row-desc')).toHaveText('لا توجد مراجعات بعد');
      await expect(page.locator('.review-empty')).toHaveText('لا شيء مستحق اليوم');
      await page.locator('#srsReviewCard').click();
      await expectEmptyState(page, {
        title: 'لا توجد مراجعات بعد',
        text: 'تدرّب على بعض الكلمات وستظهر هنا في موعد مراجعتها.',
        action: 'ابدأ التدريب'
      });
      await page.locator('.empty-state-action').click();
      await expect(page.locator('.screen-head-sections')).toBeVisible();
    });

    test('smart review with history but nothing due: hub row and home action', async ({ page, context }) => {
      await seed(context, BASE_SEED);
      await boot(page);
      await page.evaluate(() => {
        localStorage.setItem('deutsch_srs_v1', JSON.stringify({
          'obst.apfel': { box: 4, lastDate: '2026-12-01', nextDate: '9999-12-31' }
        }));
      });
      await page.reload({ waitUntil: 'load' });
      await page.waitForFunction(() => typeof window.go === 'function');
      await goView(page, { screen: 'review' });
      await expect(page.locator('#srsReviewCard .review-row-desc')).toHaveText('لا شيء مستحق اليوم');
      await expect(page.locator('.review-empty')).toHaveText('لا شيء مستحق اليوم');
      await page.locator('#srsReviewCard').click();
      await expectEmptyState(page, {
        title: 'لا توجد كلمات مستحقة اليوم',
        text: 'راجعت كل كلماتك في موعدها. عُد غدًا لمراجعات جديدة.',
        action: 'العودة إلى الرئيسية'
      });
      await page.locator('.empty-state-action').click();
      await page.waitForFunction(() => location.hash === '#/home');
    });

    test('global review with nothing learned yet: title, guidance and one action', async ({ page, context }) => {
      await seed(context, BASE_SEED);
      await boot(page);
      await goView(page, { screen: 'review' });
      await expect(page.locator('#globalReviewCard .review-row-count')).toHaveText('0');
      await page.locator('#globalReviewCard').click();
      await expectEmptyState(page, {
        title: 'لا توجد كلمات للمراجعة بعد',
        text: 'تدرّب على أي قسم وأجب إجابة صحيحة، ثم عُد إلى هنا.',
        action: 'ابدأ التدريب'
      });
      await page.locator('.empty-state-action').click();
      await expect(page.locator('.screen-head-sections')).toBeVisible();
    });

    test('progress zero state for a brand-new user: title, guidance and one action', async ({ page, context }) => {
      await seed(context, BASE_SEED);
      await boot(page);
      await goView(page, { screen: 'progress' });
      await expectEmptyState(page, {
        title: 'ابدأ بتسجيل تقدّمك',
        text: 'تدرّب على أول كلمة وسيظهر تقدّمك هنا.',
        action: 'ابدأ التدريب'
      });
      await page.locator('.empty-state-action').click();
      await expect(page.locator('.screen-head-sections')).toBeVisible();
    });

    test('sections word search with no results: title, query and clear action', async ({ page, context }) => {
      await seed(context, BASE_SEED);
      await boot(page);
      await goView(page, { screen: 'sections' });
      await page.locator('#vocabSearchInput').fill('zzzz');
      await expectEmptyState(page, {
        title: 'لا توجد نتائج',
        textIncludes: 'zzzz',
        action: 'مسح البحث'
      });
      await expect(page.locator('.grid')).toBeHidden();
      await page.locator('#vocabSearchInput').fill('Apfel');
      await expect(page.locator('.grid')).toBeVisible();
      await expect(page.locator('.empty-state')).toHaveCount(0);
      await page.locator('#vocabSearchInput').fill('zzzz');
      await expect(page.locator('.grid')).toBeHidden();
      await page.locator('.empty-state-action').click();
      await expect(page.locator('#vocabSearchInput')).toHaveValue('');
      await expect(page.locator('.empty-state')).toHaveCount(0);
      await expect(page.locator('.grid')).toBeVisible();
    });

    test('category review with every word mastered: title, guidance and back action', async ({ page, context }) => {
      await seed(context, BASE_SEED);
      await boot(page);
      const ids = await page.evaluate(() => CATEGORIES.find(c => c.id === 'obst').words.map(w => w.id));
      await page.evaluate((wordIds) => {
        const srs = {};
        wordIds.forEach((id) => { srs[id] = { box: 4, lastDate: '2026-12-08', nextDate: '9999-12-31' }; });
        localStorage.setItem('deutsch_srs_v1', JSON.stringify(srs));
      }, ids);
      await page.reload({ waitUntil: 'load' });
      await page.waitForFunction(() => typeof window.go === 'function');
      await goView(page, { screen: 'exercise', mode: 'review', catId: 'obst' });
      await expectEmptyState(page, {
        title: 'أتقنت كل كلمات هذا القسم',
        textIncludes: 'لا توجد كلمات متبقية للمراجعة',
        action: 'العودة لأوضاع القسم'
      });
      await page.locator('.empty-state-action').click();
      await expect(page.locator('.screen-head-modes')).toBeVisible();
      await expect(page.locator('.screen-head-modes h2')).toHaveText('الفواكه');
    });

    test('mastered list empty: shared empty state and review action', async ({ page, context }) => {
      await seed(context, BASE_SEED);
      await boot(page);
      await goView(page, { screen: 'progress', progressSub: 'mastered' });
      await expectEmptyState(page, {
        title: 'لم تُعلِّم أي كلمة كمتقنة بعد',
        textIncludes: 'اضغط «أتقنتها»',
        action: 'اذهب إلى المراجعة'
      });
      const masteredIconPath = await page.locator('.empty-state-icon svg path').first().getAttribute('d');
      expect(masteredIconPath).toContain('M20 6');
      await page.locator('.empty-state-action').click();
      await expect(page.locator('.review-layout')).toBeVisible();
    });
  });
}
