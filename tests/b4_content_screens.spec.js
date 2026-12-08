// @ts-check
const { test, expect } = require('@playwright/test');

/**
 * Phase B4 content screens — approved-brief structure.
 *
 * These assertions describe the plain row/tile language the review asked for:
 *  - Sections: title + count sub, 52px search, 48px umlaut keys, hairline rows
 *  - Modes: one hairline list, no groups/icons/bars, percentage at the end
 *  - Word list: no summary, one row per word, article colour as text only
 *  - Review: due-today hero, article composition bar, one primary action,
 *    four plain rows, plain empty states
 *  - No horizontal overflow at 360 / 768 / 1280, no page or console errors
 */
const APP_URL = process.env.APP_URL || 'http://localhost:8000/';

async function seedExistingUser(context) {
  await context.addInitScript(() => {
    try {
      localStorage.setItem('kanz_ui_onboarded', '1');
      localStorage.setItem('kanz_ui_save_prompt', '1');
    } catch (e) {}
  });
}

async function seedReviewData(context) {
  await context.addInitScript(() => {
    try {
      localStorage.setItem('kanz_ui_onboarded', '1');
      localStorage.setItem('kanz_ui_save_prompt', '1');
      localStorage.setItem('german-arabic-progress-v1', JSON.stringify({
        obst: {
          mcq: { unlocked: 31, counts: { 'obst.apfel': 8, 'obst.banane': 2, 'obst.orange': 0 }, coreAcked: true },
          written: { unlocked: 31, counts: { 'obst.apfel': 3, 'obst.banane': 1 }, coreAcked: true },
          article: { unlocked: 31, counts: { 'obst.apfel': 6 }, coreAcked: true }
        }
      }));
      localStorage.setItem('deutsch_starred_v1', JSON.stringify(['obst.apfel', 'obst.banane']));
      // Four due words with three different articles: der, die, das.
      localStorage.setItem('deutsch_srs_v1', JSON.stringify({
        'obst.apfel': { box: 1, lastDate: '2026-01-01', nextDate: '2026-01-01' },
        'obst.banane': { box: 1, lastDate: '2026-01-01', nextDate: '2026-01-01' },
        'obst.orange': { box: 1, lastDate: '2026-01-01', nextDate: '2026-01-01' },
        'tiere.pferd': { box: 1, lastDate: '2026-01-01', nextDate: '2026-01-01' }
      }));
    } catch (e) {}
  });
}

function watch(page) {
  const problems = [];
  page.on('pageerror', e => problems.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') problems.push('console: ' + m.text()); });
  page.on('response', r => { if (r.status() >= 400) problems.push('http ' + r.status() + ': ' + r.url()); });
  return problems;
}

async function boot(page, view) {
  await page.goto(APP_URL, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.go === 'function');
  if (view) await page.evaluate(v => go(v), view);
}

async function box(locator) {
  return locator.evaluate(el => {
    const r = el.getBoundingClientRect();
    return { width: r.width, height: r.height, top: r.top, left: r.left };
  });
}

test.describe('Phase B4 content screens — approved brief', () => {
  test('sections: plain header, 52px search, 48px umlaut keys, hairline row list', async ({ page }) => {
    const problems = watch(page);
    await seedExistingUser(page.context());
    await page.setViewportSize({ width: 360, height: 740 });
    await boot(page, { screen: 'sections' });

    await expect(page.locator('.screen-head-sections h2')).toHaveText('الأقسام');
    const sub = page.locator('.screen-head-sections .screen-sub');
    await expect(sub).toContainText('قسمًا');
    await expect(sub).toContainText('كلمة');
    await expect(page.locator('.screen-eyebrow')).toHaveCount(0);

    const search = await page.locator('.search-input-box').evaluate(el => {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return {
        height: Math.round(r.height),
        border: cs.borderTopWidth,
        radius: cs.borderTopLeftRadius,
        background: cs.backgroundColor
      };
    });
    expect(search.height).toBe(52);
    expect(parseFloat(search.border)).toBeGreaterThanOrEqual(1);
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--b4-border').trim())).toBe('1.5px');
    expect(search.radius).toBe('10px');
    expect(search.background).toBe('rgb(255, 255, 255)');

    const umlaut = await box(page.locator('.umlaut-btn').first());
    expect(umlaut.height).toBeGreaterThanOrEqual(48);
    expect(umlaut.width).toBeGreaterThanOrEqual(48);

    await expect(page.locator('.cat-card[data-cat]')).toHaveCount(40);
    await expect(page.locator('.cat-count')).toHaveCount(0);
    await expect(page.locator('.cat-progress')).toHaveCount(0);
    await expect(page.locator('.cat-shape')).toHaveCount(0);
    await expect(page.locator('.section-label-row')).toHaveCount(0);

    const row = page.locator('.cat-card[data-cat="obst"]');
    expect(await row.evaluate(el => el.tagName)).toBe('BUTTON');
    const rowBox = await box(row);
    expect(rowBox.height).toBeGreaterThanOrEqual(60);
    const rowStyle = await row.evaluate(el => {
      const cs = getComputedStyle(el);
      return {
        paddingTop: cs.paddingTop,
        paddingRight: cs.paddingRight,
        paddingLeft: cs.paddingLeft,
        borderTop: cs.borderTopWidth,
        borderBottom: cs.borderBottomWidth,
        radius: cs.borderTopLeftRadius
      };
    });
    expect(rowStyle.paddingTop).toBe('10px');
    expect(rowStyle.paddingRight).toBe('24px');
    expect(rowStyle.paddingLeft).toBe('24px');
    expect(rowStyle.borderTop).toBe('0px');
    expect(rowStyle.borderBottom).toBe('1px');
    expect(rowStyle.radius).toBe('0px');

    await expect(row.locator('.cat-row-name')).toHaveText('الفواكه');
    await expect(row.locator('.cat-row-de')).toHaveText('Obst');
    await expect(row.locator('.cat-row-count')).toHaveText('31 كلمة');
    const type = await row.evaluate(el => {
      const name = getComputedStyle(el.querySelector('.cat-row-name'));
      const de = getComputedStyle(el.querySelector('.cat-row-de'));
      const count = getComputedStyle(el.querySelector('.cat-row-count'));
      return {
        nameSize: name.fontSize, nameWeight: name.fontWeight,
        deSize: de.fontSize, countSize: count.fontSize,
        countTabular: count.fontVariantNumeric
      };
    });
    expect(type.nameSize).toBe('17px');
    expect(type.nameWeight).toBe('600');
    expect(type.deSize).toBe('13px');
    expect(type.countSize).toBe('14px');
    expect(type.countTabular).toBe('tabular-nums');

    // The whole row is the focusable control that opens Modes.
    await row.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.screen-head-modes h2')).toHaveText('الفواكه');
    await expect(page.locator('.screen-head-modes .screen-sub')).toContainText('Obst · 31 كلمة');

    // Desktop: same header, 3-column white tiles with the same content.
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.evaluate(() => go({ screen: 'sections' }));
    const grid = await page.locator('.grid').evaluate(el => getComputedStyle(el).gridTemplateColumns);
    expect(grid.split(' ').filter(Boolean)).toHaveLength(3);
    const tile = page.locator('.cat-card[data-cat="obst"]');
    const tileStyle = await tile.evaluate(el => {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return {
        height: r.height, minHeight: cs.minHeight, radius: cs.borderTopLeftRadius,
        background: cs.backgroundColor, border: cs.borderTopWidth,
        paddingTop: cs.paddingTop, paddingRight: cs.paddingRight
      };
    });
    expect(tileStyle.height).toBeGreaterThanOrEqual(64);
    expect(tileStyle.radius).toBe('10px');
    expect(tileStyle.background).toBe('rgb(255, 255, 255)');
    expect(tileStyle.border).toBe('1px');
    expect(tileStyle.paddingTop).toBe('10px');
    expect(tileStyle.paddingRight).toBe('20px');
    await expect(tile.locator('.cat-row-name')).toHaveText('الفواكه');
    await expect(tile.locator('.cat-row-de')).toHaveText('Obst');
    await expect(tile.locator('.cat-row-count')).toHaveText('31 كلمة');

    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    expect(problems).toEqual([]);
  });

  test('modes: one hairline list, no groups/icons/bars, percentages at the end', async ({ page }) => {
    const problems = watch(page);
    await seedExistingUser(page.context());
    await page.setViewportSize({ width: 360, height: 740 });
    await boot(page, { screen: 'modes', catId: 'obst' });

    await expect(page.locator('.screen-head-modes h2')).toHaveText('الفواكه');
    await expect(page.locator('.screen-head-modes .screen-sub')).toContainText('Obst · 31 كلمة');
    await expect(page.locator('.mode-group')).toHaveCount(0);
    await expect(page.locator('.mode-icon')).toHaveCount(0);
    await expect(page.locator('.mode-bar')).toHaveCount(0);
    await expect(page.locator('.mode-meta')).toHaveCount(0);

    const modes = page.locator('.mode-btn');
    await expect(modes).toHaveCount(8);
    await expect(page.locator('.mode-btn[data-mode="mcq"] .mode-name')).toHaveText('اختيار من متعدد');
    await expect(page.locator('.mode-btn[data-mode="mcq"] .mode-label')).toHaveText('Multiple Choice');
    await expect(page.locator('.mode-btn[data-mode="mcq"] .mode-pct')).toHaveText('0%');
    await expect(page.locator('.mode-btn[data-mode="article"] .mode-pct')).toBeVisible();
    await expect(page.locator('.mode-btn[data-mode="plural"] .mode-pct')).toBeVisible();
    await expect(page.locator('.mode-btn[data-mode="review"]')).toBeVisible();

    const first = await page.locator('.mode-btn').first().evaluate(el => {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return { tag: el.tagName, height: r.height, radius: cs.borderTopLeftRadius, borderTop: cs.borderTopWidth, borderBottom: cs.borderBottomWidth };
    });
    expect(first.tag).toBe('BUTTON');
    expect(first.height).toBeGreaterThanOrEqual(60);
    expect(first.radius).toBe('0px');
    expect(first.borderTop).toBe('0px');
    expect(first.borderBottom).toBe('1px');

    const type = await page.locator('.mode-btn[data-mode="mcq"]').evaluate(el => {
      const name = getComputedStyle(el.querySelector('.mode-name'));
      const label = getComputedStyle(el.querySelector('.mode-label'));
      const pct = getComputedStyle(el.querySelector('.mode-pct'));
      return {
        nameSize: name.fontSize, nameWeight: name.fontWeight,
        labelSize: label.fontSize, pctSize: pct.fontSize,
        pctTabular: pct.fontVariantNumeric
      };
    });
    expect(type.nameSize).toBe('17px');
    expect(type.nameWeight).toBe('600');
    expect(type.labelSize).toBe('13px');
    expect(type.pctSize).toBe('13px');
    expect(type.pctTabular).toBe('tabular-nums');

    // Existing modes and handlers are untouched.
    await page.locator('.mode-btn[data-mode="mcq"]').click();
    await expect(page.locator('#qzone')).toBeVisible();

    await page.evaluate(() => go({ screen: 'modes', catId: 'verben' }));
    await expect(page.locator('.mode-btn[data-mode="conj"]')).toBeVisible();
    await expect(page.locator('.mode-btn[data-mode="conj"] .mode-label')).toHaveText('Conjugation');
    await expect(page.locator('.mode-btn[data-mode="article"]')).toHaveCount(0);
    await expect(page.locator('.mode-btn[data-mode="plural"]')).toHaveCount(0);

    // The pre-existing word-list entry point remains available.
    await page.evaluate(() => go({ screen: 'modes', catId: 'obst' }));
    await page.locator('#viewWordsBtn').click();
    await expect(page.locator('.screen-head-wordlist')).toBeVisible();
    await expect(page.locator('.screen-head-wordlist h2')).toHaveText('الفواكه');

    // Desktop: 4-column white tiles, name + label top, percentage bottom.
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.evaluate(() => go({ screen: 'modes', catId: 'obst' }));
    const cols = await page.locator('.modes').evaluate(el => getComputedStyle(el).gridTemplateColumns);
    expect(cols.split(' ').filter(Boolean)).toHaveLength(4);
    const tile = await page.locator('.mode-btn').first().evaluate(el => {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return {
        height: r.height, radius: cs.borderTopLeftRadius, background: cs.backgroundColor,
        border: cs.borderTopWidth, padding: cs.paddingTop
      };
    });
    expect(tile.height).toBeGreaterThanOrEqual(132);
    expect(tile.radius).toBe('12px');
    expect(tile.background).toBe('rgb(255, 255, 255)');
    expect(tile.border).toBe('1px');
    expect(tile.padding).toBe('20px');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    expect(problems).toEqual([]);
  });

  test('word list: no summary, hairline rows, article colour as text only, star persists', async ({ page }) => {
    const problems = watch(page);
    await seedExistingUser(page.context());
    await page.setViewportSize({ width: 360, height: 740 });
    await boot(page, { screen: 'wordlist', catId: 'obst' });

    await expect(page.locator('.screen-head-wordlist h2')).toHaveText('الفواكه');
    await expect(page.locator('.screen-head-wordlist .screen-sub')).toHaveText('31 كلمة');
    await expect(page.locator('.wl-summary')).toHaveCount(0);
    await expect(page.locator('.wl-summary-chip')).toHaveCount(0);
    await expect(page.locator('.wl-num')).toHaveCount(0);
    await expect(page.locator('.wl-row')).toHaveCount(31);
    await expect(page.locator('.wl-divider')).toContainText('إضافية');

    const first = page.locator('.wl-row').first();
    await expect(first.locator('.wl-de')).toContainText('Apfel');
    await expect(first.locator('.wl-art')).toHaveText('der');
    await expect(first.locator('.wl-ar')).toHaveText('تفاحة');
    await expect(first.locator('.wl-example')).toContainText('Ich esse jeden Tag einen Apfel.');

    const style = await first.evaluate(el => {
      const de = getComputedStyle(el.querySelector('.wl-de'));
      const art = getComputedStyle(el.querySelector('.wl-art'));
      const ar = getComputedStyle(el.querySelector('.wl-ar'));
      const ex = getComputedStyle(el.querySelector('.wl-example'));
      const speak = el.querySelector('.wl-speak').getBoundingClientRect();
      const star = el.querySelector('.star-btn').getBoundingClientRect();
      return {
        deSize: de.fontSize, deWeight: de.fontWeight,
        artWeight: art.fontWeight, artColor: art.color, artBackground: art.backgroundColor,
        arSize: ar.fontSize, exSize: ex.fontSize,
        speakW: speak.width, speakH: speak.height, starW: star.width, starH: star.height
      };
    });
    expect(style.deSize).toBe('20px');
    expect(style.deWeight).toBe('500');
    expect(style.artWeight).toBe('600');
    expect(style.artColor).toBe('rgb(29, 85, 184)');
    expect(style.artBackground).toBe('rgba(0, 0, 0, 0)');
    expect(style.arSize).toBe('15px');
    expect(style.exSize).toBe('14px');
    expect(style.speakW).toBeGreaterThanOrEqual(48);
    expect(style.speakH).toBeGreaterThanOrEqual(48);
    expect(style.starW).toBeGreaterThanOrEqual(48);
    expect(style.starH).toBeGreaterThanOrEqual(48);

    const star = page.locator('.wl-row .star-btn').first();
    await expect(star).toHaveAttribute('aria-pressed', 'false');
    await star.focus();
    await page.keyboard.press('Space');
    await expect(star).toHaveAttribute('aria-pressed', 'true');
    await page.waitForFunction(() => {
      const raw = localStorage.getItem('deutsch_starred_v1');
      return raw ? JSON.parse(raw).includes('obst.apfel') : false;
    });

    await page.evaluate(() => go({ screen: 'starredList' }));
    await expect(page.locator('.screen-head-starred')).toBeVisible();
    await expect(page.locator('.wl-row-starred')).toHaveCount(1);

    // Desktop: one white bordered card whose rows carry word / meaning /
    // plural / example / actions (B5 restored plural + note rows).
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.evaluate(() => go({ screen: 'wordlist', catId: 'obst' }));
    const card = await page.locator('.wl-list').evaluate(el => {
      const cs = getComputedStyle(el);
      return { background: cs.backgroundColor, border: cs.borderTopWidth, radius: cs.borderTopLeftRadius };
    });
    expect(card.background).toBe('rgb(255, 255, 255)');
    expect(card.border).toBe('1px');
    expect(card.radius).toBe('10px');
    const areas = await page.locator('.wl-row').first().evaluate(el => getComputedStyle(el).gridTemplateAreas);
    expect(areas).toContain('word meaning plural example actions');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    expect(problems).toEqual([]);
  });

  test('review hub: due-today hero, composition bar, one primary action, four plain rows', async ({ page }) => {
    const problems = watch(page);
    await seedReviewData(page.context());
    await page.setViewportSize({ width: 360, height: 740 });
    await boot(page, { screen: 'review' });

    await expect(page.locator('.screen-head-review h2')).toHaveText('مراجعة');
    await expect(page.locator('.review-hero-label')).toHaveText('مستحقة اليوم');
    await expect(page.locator('.review-hero-num')).toHaveText('4');
    await expect(page.locator('.review-hero-unit')).toHaveText('كلمة');
    await expect(page.locator('#startReviewBtn')).toHaveText('ابدأ المراجعة');
    await expect(page.locator('.review-card')).toHaveCount(0);
    await expect(page.locator('.review-card-icon')).toHaveCount(0);

    const bar = await page.locator('.review-composition').evaluate(el => {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return { height: r.height, gap: cs.gap, background: cs.backgroundColor };
    });
    expect(bar.height).toBe(10);
    expect(bar.gap).toBe('2px');
    await expect(page.locator('.review-comp-seg')).toHaveCount(3);
    const seg = await page.locator('.review-comp-seg').first().evaluate(el => el.getBoundingClientRect().height);
    expect(seg).toBe(10);
    await expect(page.locator('.seg-der')).toHaveCount(1);
    await expect(page.locator('.seg-die')).toHaveCount(1);
    await expect(page.locator('.seg-das')).toHaveCount(1);

    await expect(page.locator('.review-row')).toHaveCount(4);
    await expect(page.locator('#srsReviewCard .review-row-count')).toHaveText('4');
    await expect(page.locator('#starredBankCard .review-row-count')).toHaveText('2');
    await expect(page.locator('#globalReviewCard .review-row-count')).not.toHaveText('0');
    await expect(page.locator('#difficultBankCard .review-row-count')).not.toHaveText('0');
    for (const id of ['#srsReviewCard', '#starredBankCard', '#globalReviewCard', '#difficultBankCard']) {
      await expect(page.locator(id + ' .review-row-name')).not.toBeEmpty();
      await expect(page.locator(id + ' .review-row-desc')).not.toBeEmpty();
    }

    await page.locator('#startReviewBtn').click();
    await expect(page.locator('#qzone')).toBeVisible();

    await page.evaluate(() => go({ screen: 'review' }));
    await page.locator('#starredBankCard').click();
    await expect(page.locator('.screen-head-starred')).toBeVisible();

    // Desktop: two white cards — hero and rows.
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.evaluate(() => go({ screen: 'review' }));
    const cols = await page.locator('.review-layout').evaluate(el => getComputedStyle(el).gridTemplateColumns);
    expect(cols.split(' ').filter(Boolean)).toHaveLength(2);
    const hero = await page.locator('.review-hero').evaluate(el => {
      const cs = getComputedStyle(el);
      return { background: cs.backgroundColor, border: cs.borderTopWidth, radius: cs.borderTopLeftRadius, padding: cs.paddingTop };
    });
    expect(hero.background).toBe('rgb(255, 255, 255)');
    expect(hero.border).toBe('1px');
    expect(hero.radius).toBe('12px');
    expect(hero.padding).toBe('32px');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    expect(problems).toEqual([]);
  });

  test('review empty and starred empty: shared empty state with one action', async ({ page }) => {
    const problems = watch(page);
    await seedExistingUser(page.context());
    await page.setViewportSize({ width: 360, height: 740 });
    await boot(page, { screen: 'review' });

    await expect(page.locator('.review-hero-num')).toHaveText('0');
    await expect(page.locator('.review-comp-seg')).toHaveCount(0);
    await expect(page.locator('.review-empty')).toHaveText('لا شيء مستحق اليوم');
    await expect(page.locator('#startReviewBtn')).toHaveText('اختر قسمًا');
    await page.locator('#startReviewBtn').click();
    await expect(page.locator('.screen-head-sections')).toBeVisible();

    await page.evaluate(() => go({ screen: 'starredList' }));
    await expect(page.locator('.empty-line .empty-state-title')).toHaveText('لم تقم بتمييز أي كلمات بعد');
    await expect(page.locator('.empty-line .empty-state-text')).toContainText('اضغط على النجمة');
    await expect(page.locator('.empty-line #browseSectionsBtn')).toBeVisible();
    await expect(page.locator('.wl-list')).toHaveCount(0);
    await page.locator('#browseSectionsBtn').click();
    await expect(page.locator('.screen-head-sections')).toBeVisible();

    expect(problems).toEqual([]);
  });

  test('keyboard-only: section row, mode row and star are reachable and operable', async ({ page }) => {
    const problems = watch(page);
    await seedExistingUser(page.context());
    await page.setViewportSize({ width: 360, height: 740 });
    await boot(page, { screen: 'sections' });

    const row = page.locator('.cat-card[data-cat="obst"]');
    await row.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.screen-head-modes h2')).toHaveText('الفواكه');

    const mode = page.locator('.mode-btn[data-mode="written"]');
    await mode.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#wIn')).toBeVisible();

    await page.evaluate(() => go({ screen: 'wordlist', catId: 'obst' }));
    const star = page.locator('.wl-row .star-btn').first();
    await star.focus();
    await page.keyboard.press('Space');
    await expect(star).toHaveAttribute('aria-pressed', 'true');
    expect(problems).toEqual([]);
  });

  test('responsive: no horizontal overflow in the four areas at 360/768/1280', async ({ page }) => {
    const problems = watch(page);
    await seedExistingUser(page.context());
    await boot(page);

    const cases = [
      { screen: 'sections' },
      { screen: 'modes', catId: 'obst' },
      { screen: 'wordlist', catId: 'obst' },
      { screen: 'review' }
    ];
    for (const width of [360, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      for (const view of cases) {
        await page.evaluate(v => go(v), view);
        await page.waitForTimeout(120);
        const fits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
        expect(fits).toBe(true);
      }
    }
    expect(problems).toEqual([]);
  });
});
