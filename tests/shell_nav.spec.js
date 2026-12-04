// @ts-check
const { test, expect } = require('@playwright/test');

/**
 * Phase B2 app shell:
 *  - 360px: bottom bar with 5 destinations, tap switches view, aria-current + hash move,
 *    browser Back returns to the previous destination.
 *  - 1280px: sidebar at the start side (RTL: right), 248px, mobile bar layout replaced.
 *  - Focus mode (training) hides the shell and keeps a visible back control.
 *  - No page errors, console errors or 4xx/5xx responses.
 */
const APP_URL = process.env.APP_URL || 'http://localhost:8000/';

// Phase B3: these tests describe the shell for an EXISTING install. A fresh
// install now opens the start flow (covered by tests/home_onboarding.spec.js).
async function seedExistingUser(context) {
  await context.addInitScript(() => {
    try {
      localStorage.setItem('kanz_ui_onboarded', '1');
      localStorage.setItem('kanz_ui_save_prompt', '1');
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

test.describe('Kanz app shell', () => {
  test('360px bottom bar: 5 destinations, aria-current, hash routing, Back', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 360, height: 740 }, serviceWorkers: 'block' });
    await seedExistingUser(context);
    const page = await context.newPage();
    const problems = watch(page);

    await page.goto(APP_URL, { waitUntil: 'load' });
    await page.waitForFunction(() => typeof window.go === 'function');

    const items = page.locator('#appNav .nav-item');
    await expect(items).toHaveCount(5);
    await expect(page.locator('#appNav [aria-current="page"]')).toHaveAttribute('data-nav', 'home');
    expect(await page.evaluate(() => location.hash)).toBe('#/home');

    const navBox = await page.locator('#appNav').evaluate(el => {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return { position: cs.position, bottom: Math.round(r.bottom), height: Math.round(r.height) };
    });
    expect(navBox.position).toBe('fixed');
    expect(Math.abs(navBox.bottom - 740)).toBeLessThanOrEqual(1);

    await page.locator('#appNav [data-nav="sections"]').click();
    await expect(page.locator('#appNav [aria-current="page"]')).toHaveAttribute('data-nav', 'sections');
    expect(await page.evaluate(() => location.hash)).toBe('#/sections');
    await expect(page.locator('.cat-card[data-cat]')).toHaveCount(40);

    await page.locator('#appNav [data-nav="review"]').click();
    expect(await page.evaluate(() => location.hash)).toBe('#/review');
    await expect(page.locator('#srsReviewCard')).toBeVisible();

    await page.locator('#appNav [data-nav="progress"]').click();
    expect(await page.evaluate(() => location.hash)).toBe('#/progress');
    await expect(page.locator('.stats-hero-grid')).toBeVisible();
    await expect(page.locator('.backup-box')).toHaveCount(0);

    await page.locator('#appNav [data-nav="account"]').click();
    expect(await page.evaluate(() => location.hash)).toBe('#/account');
    await expect(page.locator('.b5-account-row[data-account-sub="backup"]')).toBeVisible();
    await expect(page.locator('.stats-hero-grid')).toHaveCount(0);

    await page.goBack();
    await expect(page.locator('#appNav [aria-current="page"]')).toHaveAttribute('data-nav', 'progress');
    expect(await page.evaluate(() => location.hash)).toBe('#/progress');

    const noOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= 360);
    expect(noOverflow).toBe(true);
    expect(problems).toEqual([]);
    await context.close();
  });

  test('1280px sidebar at the start side, 248px, content beside it', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
    await seedExistingUser(context);
    const page = await context.newPage();
    const problems = watch(page);
    await page.goto(APP_URL, { waitUntil: 'load' });
    await page.waitForFunction(() => typeof window.go === 'function');

    const layout = await page.evaluate(() => {
      const nav = document.getElementById('appNav');
      const cs = getComputedStyle(nav);
      const r = nav.getBoundingClientRect();
      const main = document.getElementById('app').getBoundingClientRect();
      return {
        width: Math.round(r.width),
        right: Math.round(r.right),
        height: Math.round(r.height),
        position: cs.position,
        direction: cs.flexDirection,
        mainRight: Math.round(main.right)
      };
    });
    expect(layout.position).toBe('fixed');
    expect(layout.width).toBe(248);
    expect(Math.abs(layout.right - 1280)).toBeLessThanOrEqual(1);
    expect(layout.height).toBeGreaterThanOrEqual(700);
    expect(layout.direction).toBe('column');
    expect(layout.mainRight).toBeLessThanOrEqual(1280 - 248);
    await expect(page.locator('.kanz-lockup')).toBeVisible();
    expect(problems).toEqual([]);
    await context.close();
  });

  test('focus mode hides the shell and keeps a visible back control', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 360, height: 740 }, serviceWorkers: 'block' });
    await seedExistingUser(context);
    const page = await context.newPage();
    const problems = watch(page);
    await page.goto(APP_URL, { waitUntil: 'load' });
    await page.waitForFunction(() => typeof window.go === 'function');

    await page.evaluate(() => { location.hash = '#/sections/obst'; });
    await expect(page.locator('.mode-btn').first()).toBeVisible();

    await page.evaluate(() => { location.hash = '#/train/obst/mcq'; });
    await expect(page.locator('.opt').first()).toBeVisible();
    expect(await page.evaluate(() => getComputedStyle(document.getElementById('appNav')).display)).toBe('none');
    const back = page.locator('#backBtn');
    await expect(back).toBeVisible();
    const box = await back.boundingBox();
    expect(box && box.height).toBeGreaterThanOrEqual(48);

    await back.click();
    await expect(page.locator('#appNav')).toBeVisible();
    expect(await page.evaluate(() => location.hash)).toBe('#/sections/obst');
    expect(problems).toEqual([]);
    await context.close();
  });
});
