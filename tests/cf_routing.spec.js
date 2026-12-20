// @ts-check
const { test, expect } = require('@playwright/test');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { createPagesEmulatorServer } = require('../scripts/serve_pages_emulator.js');
const { buildSite } = require('../scripts/build_site.js');

/**
 * Playwright Test Suite for Cloudflare Pages Routing Compatibility
 * Validates:
 *  (a) Load /, wait for Service Worker to control the page
 *  (b) Iterate ALL entries of the cache and assert none has response.redirected === true
 *  (c) Go offline and navigate to / AND to /index.html AND to a bookmarked /index.html
 *      launched as a fresh navigation (new page in the same context):
 *      asserts 40 category cards rendered in all 3 cases with zero console/page errors
 *  (d) Verify the update bar UI flow continues to function correctly
 */

test.describe('Cloudflare Pages Routing & Offline Resilience', () => {
  let server = null;
  let serverUrl = '';
  let tempSiteDir = '';

  test.beforeAll(async () => {
    if (process.env.APP_URL) {
      serverUrl = process.env.APP_URL;
    } else {
      // Build into a private directory so this spec never rewrites the shared site/
      // that other Playwright workers are reading concurrently.
      tempSiteDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dl-cf-routing-site-'));
      buildSite(tempSiteDir);
      server = createPagesEmulatorServer(0, tempSiteDir);
      await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
      const port = server.address().port;
      serverUrl = `http://127.0.0.1:${port}/`;
    }
    console.log(`[CF-Routing-Test] Target server URL: ${serverUrl}`);
  });

  test.afterAll(async () => {
    if (server) {
      await new Promise(resolve => server.close(resolve));
    }
    if (tempSiteDir && fs.existsSync(tempSiteDir)) {
      fs.rmSync(tempSiteDir, { recursive: true, force: true });
    }
  });

  test('handles Cloudflare clean URLs, prevents redirected cache entries, and serves offline', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 412, height: 915 },
      serviceWorkers: 'allow'
    });
    // Phase B3: exercise routing/offline for an existing install (fresh installs
    // open the start flow; that is covered by tests/home_onboarding.spec.js).
    await context.addInitScript(() => {
      try {
        localStorage.setItem('kanz_ui_onboarded', '1');
        localStorage.setItem('kanz_ui_save_prompt', '1');
      } catch (e) {}
    });

    const page = await context.newPage();

    const consoleErrors = [];
    const pageErrors = [];

    page.on('console', msg => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });

    page.on('pageerror', err => {
      pageErrors.push(err.message);
    });

    // (a) Load / and wait for Service Worker to control the page
    console.log(`[Phase 1] Navigating to ${serverUrl}...`);
    const resp = await page.goto(serverUrl, { waitUntil: 'networkidle' });
    expect(resp.status()).toBe(200);

    console.log('[Phase 1] Waiting for Service Worker to activate and take control...');
    await page.waitForFunction(
      () => {
        const controller = navigator.serviceWorker && navigator.serviceWorker.controller;
        return !!(controller && controller.state === 'activated');
      },
      null,
      { timeout: 15000 }
    );

    // Phase B3: the 40 categories now live on the #/sections destination.
    await page.evaluate(() => { if (typeof window.go === 'function') window.go({ screen: 'sections' }); });
    const initialCards = await page.locator('.cat-card[data-cat]').count();
    console.log(`[Phase 1] Initial category cards rendered: ${initialCards}`);
    expect(initialCards).toBe(40);

    // (b) Iterate ALL entries of ALL caches and assert none has response.redirected === true
    console.log('[Phase 2] Auditing all Cache Storage entries for redirected flag...');
    const cacheAudit = await page.evaluate(async () => {
      const cacheNames = await caches.keys();
      const allEntries = [];
      const badRedirected = [];

      for (const name of cacheNames) {
        const cache = await caches.open(name);
        const reqs = await cache.keys();
        for (const req of reqs) {
          const res = await cache.match(req);
          const isRedirected = res ? res.redirected : false;
          allEntries.push({ cache: name, url: req.url, redirected: isRedirected, status: res ? res.status : null });
          if (isRedirected === true) {
            badRedirected.push({ cache: name, url: req.url, status: res ? res.status : null });
          }
        }
      }
      return { total: allEntries.length, badRedirected, allEntries };
    });

    console.log(`[Phase 2] Total cache entries checked: ${cacheAudit.total}`);
    expect(cacheAudit.badRedirected.length, `Found entries with redirected === true: ${JSON.stringify(cacheAudit.badRedirected)}`).toBe(0);

    // (c) Enable full offline mode
    console.log('\n[Phase 3] Enabling offline mode (context.setOffline(true))...');
    await context.setOffline(true);

    // (c.1) Navigate to / offline in existing page
    console.log(`[Phase 3.1] Navigating to root (/) offline...`);
    await page.goto(serverUrl, { waitUntil: 'networkidle' });
    await expect(page.locator('.brand-band')).toBeVisible();
    await page.evaluate(() => { if (typeof window.go === 'function') window.go({ screen: 'sections' }); });
    const offlineRootCards = await page.locator('.cat-card[data-cat]').count();
    console.log(`[Phase 3.1] Offline root category cards count: ${offlineRootCards}`);
    expect(offlineRootCards).toBe(40);

    // (c.2) Navigate to /index.html offline in existing page
    const indexUrl = new URL('index.html', serverUrl).href;
    console.log(`[Phase 3.2] Navigating to /index.html offline: ${indexUrl}...`);
    await page.goto(indexUrl, { waitUntil: 'networkidle' });
    await page.evaluate(() => { if (typeof window.go === 'function') window.go({ screen: 'sections' }); });
    const offlineIndexCards = await page.locator('.cat-card[data-cat]').count();
    console.log(`[Phase 3.2] Offline /index.html category cards count: ${offlineIndexCards}`);
    expect(offlineIndexCards).toBe(40);

    // (c.3) Bookmarked /index.html launched as a fresh navigation (new page in the same context)
    console.log(`[Phase 3.3] Simulating bookmarked /index.html launch in a fresh page offline...`);
    const freshPage = await context.newPage();
    const freshConsoleErrors = [];
    const freshPageErrors = [];

    freshPage.on('console', msg => {
      if (msg.type() === 'error') freshConsoleErrors.push(msg.text());
    });
    freshPage.on('pageerror', err => freshPageErrors.push(err.message));

    await freshPage.goto(indexUrl, { waitUntil: 'networkidle' });
    await freshPage.evaluate(() => { if (typeof window.go === 'function') window.go({ screen: 'sections' }); });
    const freshCards = await freshPage.locator('.cat-card[data-cat]').count();
    console.log(`[Phase 3.3] Fresh page offline cards count: ${freshCards}`);
    expect(freshCards).toBe(40);
    expect(freshConsoleErrors.length, `Console errors on fresh offline load: ${freshConsoleErrors.join('; ')}`).toBe(0);
    expect(freshPageErrors.length, `Page errors on fresh offline load: ${freshPageErrors.join('; ')}`).toBe(0);
    await freshPage.close();

    // Verify no console/page errors occurred on primary page
    expect(consoleErrors.length, `Console errors on primary page: ${consoleErrors.join('; ')}`).toBe(0);
    expect(pageErrors.length, `Page errors on primary page: ${pageErrors.join('; ')}`).toBe(0);

    // (d) Verify the persistent update bar UI flow
    console.log('\n[Phase 4] Restoring online mode and verifying update bar UI...');
    await context.setOffline(false);

    const barInvoked = await page.evaluate(() => {
      if (typeof window.showUpdateBar === 'function') {
        window.showUpdateBar();
        // Call a second time to verify deduplication (no duplicate bars)
        window.showUpdateBar();
        return true;
      }
      return false;
    });

    expect(barInvoked).toBe(true);
    const updateBar = page.locator('#swUpdateBar');
    await expect(updateBar).toBeVisible({ timeout: 5000 });
    await expect(page.locator('#swUpdateBar')).toHaveCount(1);

    const reloadBtn = page.locator('#swUpdateReloadBtn');
    await expect(reloadBtn).toBeVisible();
    await expect(reloadBtn).toHaveText('تحديث الآن');

    const barText = await updateBar.textContent();
    console.log(`[Phase 4] Update bar verified: "${barText}"`);
    expect(barText).toContain('إصدار جديد');

    // Dismiss update bar
    const dismissBtn = page.locator('#swUpdateDismissBtn');
    await dismissBtn.click();
    await expect(updateBar).not.toBeVisible();

    console.log('🎉 Cloudflare Pages routing, cache cleanliness, and offline navigation verified successfully!');
    await context.close();
  });
});
