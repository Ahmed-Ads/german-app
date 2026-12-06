// @ts-check
const { test, expect } = require('@playwright/test');
const path = require('path');

/**
 * Phase B3 start flow:
 *  - fresh install -> Welcome -> Goal -> Home, goal key in the existing format
 *  - reload after finishing goes straight to Home
 *  - an install with existing app data skips the flow
 *  - the save-progress prompt appears once and never again after dismissal
 *  - guest start works offline
 *  - no page errors, console errors or 4xx/5xx responses
 */
const fileUrl = 'file:///' + path.resolve(__dirname, '..', 'index.html').replace(/\\/g, '/');

function watch(page) {
  const problems = [];
  page.on('pageerror', e => problems.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') problems.push('console: ' + m.text()); });
  page.on('response', r => { if (r.status() >= 400) problems.push('http ' + r.status() + ': ' + r.url()); });
  return problems;
}

test.describe('Kanz start flow', () => {
  test('fresh install: welcome -> goal -> home, then reload goes home', async ({ page }) => {
    const problems = watch(page);
    await page.goto(fileUrl);
    await page.waitForFunction(() => typeof window.go === 'function');

    await expect(page.locator('.onboarding-welcome')).toBeVisible();
    await expect(page.locator('#appNav')).toBeHidden();
    await expect(page.locator('.onboarding-title')).toContainText('تعلّم الألمانية بالعربية، كلمة بعد كلمة.');
    await expect(page.locator('#onboardingGuestBtn')).toBeVisible();

    await page.locator('#onboardingGuestBtn').click();
    await expect(page.locator('.onboarding-goal')).toBeVisible();
    await expect(page.locator('.goal-option')).toHaveCount(4);
    await expect(page.locator('.goal-option.selected')).toHaveAttribute('data-goal', '20');
    await expect(page.locator('.onboarding-progress')).toHaveAttribute('aria-valuenow', '66');

    await page.locator('.goal-option[data-goal="30"]').click();
    await expect(page.locator('.goal-option.selected')).toHaveAttribute('data-goal', '30');
    await page.locator('#onboardingGoalBtn').click();

    await expect(page.locator('.brand-band')).toBeVisible();
    await expect(page.locator('.onboarding')).toHaveCount(0);
    await expect(page.locator('#appNav')).toBeVisible();
    await expect(page.locator('.treasure-card')).toBeVisible();
    await expect(page.locator('.word-card')).toBeVisible();
    await expect(page.locator('.preview-row')).toHaveCount(3);

    const stored = await page.evaluate(() => ({
      goal: localStorage.getItem('deutsch_daily_goal_v1'),
      flag: localStorage.getItem('kanz_ui_onboarded')
    }));
    expect(stored.goal).toBe('30');
    expect(stored.flag).toBe('1');

    await page.reload();
    await page.waitForFunction(() => typeof window.go === 'function');
    await expect(page.locator('.brand-band')).toBeVisible();
    await expect(page.locator('.onboarding')).toHaveCount(0);
    expect(problems).toEqual([]);
  });

  test('empty home: no due words shows the "اختر قسمًا" path to sections', async ({ page }) => {
    const problems = watch(page);
    await page.addInitScript(() => localStorage.setItem('kanz_ui_onboarded', '1'));
    await page.goto(fileUrl);
    await page.waitForFunction(() => typeof window.go === 'function');

    await expect(page.locator('.brand-band')).toBeVisible();
    await expect(page.locator('.hero-empty')).toHaveText('لا شيء مستحق اليوم');
    await expect(page.locator('#heroStartBtn')).toHaveText('اختر قسمًا');
    await page.locator('#heroStartBtn').click();
    await expect(page.locator('.cat-card[data-cat]')).toHaveCount(40);
    expect(problems).toEqual([]);
  });

  test('install with existing app data skips the start flow', async ({ page }) => {
    const problems = watch(page);
    await page.addInitScript(() => {
      localStorage.setItem('german-arabic-stats-v1', JSON.stringify({
        lastDate: null, current: 1, longest: 2, totalAnswered: 7, totalCorrect: 6, todayCount: 0
      }));
    });
    await page.goto(fileUrl);
    await page.waitForFunction(() => typeof window.go === 'function');

    await expect(page.locator('.brand-band')).toBeVisible();
    await expect(page.locator('.onboarding')).toHaveCount(0);
    expect(problems).toEqual([]);
  });

  test('save-progress prompt appears once and never again after dismissal', async ({ page }) => {
    const problems = watch(page);
    // The repo ships a placeholder key; emulate a production build configured at runtime.
    await page.addInitScript(() => {
      const fakeConfig = {
        apiKey: 'AI' + 'za' + 'F'.repeat(35),
        authDomain: 'german-app-ads.firebaseapp.com',
        projectId: 'german-app-ads',
        appId: '1:79286358420:web:846d1f8e613ef5c597ff81'
      };
      Object.defineProperty(window, 'FIREBASE_CONFIG', {
        configurable: true,
        get: () => fakeConfig,
        set: () => {}
      });
      localStorage.setItem('kanz_ui_onboarded', '1');
      localStorage.setItem('german-arabic-stats-v1', JSON.stringify({
        lastDate: null, current: 1, longest: 1, totalAnswered: 1, totalCorrect: 1, todayCount: 0
      }));
    });
    await page.goto(fileUrl);
    await page.waitForFunction(() => typeof window.go === 'function');

    await expect(page.locator('#savePromptOverlay')).toBeVisible();
    await expect(page.locator('#savePromptTitle')).toHaveText('احفظ تقدمك');
    await expect(page.locator('#savePromptSignIn')).toBeVisible();
    await expect(page.locator('#savePromptLater')).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(page.locator('#savePromptOverlay')).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem('kanz_ui_save_prompt'))).toBe('1');

    await page.reload();
    await page.waitForFunction(() => typeof window.go === 'function');
    await expect(page.locator('.brand-band')).toBeVisible();
    await expect(page.locator('#savePromptOverlay')).toHaveCount(0);
    expect(problems).toEqual([]);
  });

  test('guest start works offline', async ({ page, context }) => {
    const problems = watch(page);
    await context.setOffline(true);
    await page.goto(fileUrl);
    await page.waitForFunction(() => typeof window.go === 'function');
    await expect(page.locator('.onboarding-welcome')).toBeVisible();
    await page.locator('#onboardingGuestBtn').click();
    await expect(page.locator('.onboarding-goal')).toBeVisible();
    await page.locator('#onboardingGoalBtn').click();
    await expect(page.locator('.brand-band')).toBeVisible();
    expect(problems).toEqual([]);
  });
});
