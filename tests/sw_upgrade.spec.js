// @ts-check
const { test, expect } = require('@playwright/test');
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { buildSite } = require('../scripts/build_site.js');

/**
 * Real End-to-End Service Worker Upgrade Test (old build (v3) -> current build)
 * Validates:
 * 1. Serves legacy build (sw.js v3 + broken fonts.css containing ./fonts/font_ URLs)
 * 2. Playwright loads app, waits for SW v3 controller, asserts cache deutsch-lernen-v3 exists
 * 3. Swaps files in-place with new build (current sw.js + fixed fonts.css)
 * 4. Calls reg.update(), asserts 'update available' persistent bar appears on updatefound
 * 5. Waits for current build cache to activate, asserts legacy v3 cache deleted and current cache active
 * 6. Asserts fonts.css content updated to correct URLs and /fonts/font_1.woff2 returns 200 with 0 404s
 */

function copyRecursiveSync(src, dest) {
  const exists = fs.existsSync(src);
  const stats = exists && fs.statSync(src);
  const isDirectory = exists && stats.isDirectory();
  if (isDirectory) {
    if (!fs.existsSync(dest)) fs.mkdirSync(dest, { recursive: true });
    fs.readdirSync(src).forEach(childItemName => {
      copyRecursiveSync(path.join(src, childItemName), path.join(dest, childItemName));
    });
  } else {
    fs.copyFileSync(src, dest);
  }
}

function createStaticServer(servedDir) {
  const mimeTypes = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
    '.woff2': 'font/woff2'
  };

  const subPath = (process.env.SUB_PATH || '').replace(/\/$/, '');
  const prefix = subPath ? subPath + '/' : '/';

  return http.createServer((req, res) => {
    let reqPath = req.url.split('?')[0];

    if (subPath && reqPath === subPath) {
      res.writeHead(301, { Location: subPath + '/' });
      res.end();
      return;
    }

    // Emulate Cloudflare Pages clean URL redirect (/index.html -> / with 308)
    if (!subPath && (reqPath === '/index.html' || reqPath === 'index.html')) {
      res.writeHead(308, { Location: '/', 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Permanent Redirect to /');
      return;
    }

    if (subPath && !reqPath.startsWith(prefix)) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not Found (outside sub-path ' + prefix + '): ' + reqPath);
      return;
    }

    const relativePath = subPath ? reqPath.slice(prefix.length) : reqPath.replace(/^\//, '');
    let fileRel = relativePath === '' ? 'index.html' : relativePath;
    const filePath = path.join(servedDir, fileRel);

    if (!fs.existsSync(filePath)) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not Found: ' + reqPath);
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = mimeTypes[ext] || 'application/octet-stream';
    const content = fs.readFileSync(filePath);

    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': content.length,
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      'Pragma': 'no-cache',
      'Expires': '0'
    });
    res.end(content);
  });
}

async function waitForActivatedServiceWorker(page, timeout = 20000) {
  await page.waitForFunction(
    () => {
      const controller = navigator.serviceWorker && navigator.serviceWorker.controller;
      return !!(controller && controller.state === 'activated');
    },
    null,
    { timeout }
  );
}

async function armControllerChange(page, flagName) {
  await page.evaluate((flag) => {
    window[flag] = false;
    if (!navigator.serviceWorker) return;
    navigator.serviceWorker.addEventListener(
      'controllerchange',
      () => {
        window[flag] = true;
      },
      { once: true }
    );
  }, flagName);
}

async function triggerServiceWorkerUpdate(page, timeout = 20000) {
  const outcome = await page.evaluate(async (timeoutMs) => {
    if (!('serviceWorker' in navigator)) return 'serviceWorker is not supported';
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) return 'no service worker registration';
    let timer = null;
    try {
      const result = await Promise.race([
        reg.update().then(
          () => ({ ok: true }),
          (err) => ({ ok: false, reason: 'update() rejected: ' + (err && err.message ? err.message : String(err)) })
        ),
        new Promise((resolve) => {
          timer = setTimeout(
            () => resolve({ ok: false, reason: 'update() did not settle within ' + timeoutMs + 'ms' }),
            timeoutMs
          );
        })
      ]);
      return result.ok ? 'ok' : result.reason;
    } finally {
      if (timer !== null) clearTimeout(timer);
    }
  }, timeout);
  if (outcome !== 'ok') {
    throw new Error('Service worker update check failed: ' + outcome);
  }
}

async function waitForSwUpgradeComplete(page, { active, previous, flag, timeout = 30000 }) {
  await expect.poll(
    async () =>
      page.evaluate(
        async ({ activeName, previousName, flagName }) => {
          const reg = await navigator.serviceWorker.getRegistration();
          const controller = navigator.serviceWorker ? navigator.serviceWorker.controller : null;
          const keys = await caches.keys();
          return {
            controllerChanged: window[flagName] === true,
            controllerState: controller ? controller.state : null,
            activeState: reg && reg.active ? reg.active.state : null,
            hasActiveCache: keys.includes(activeName),
            hasPreviousCache: keys.includes(previousName)
          };
        },
        { activeName: active, previousName: previous, flagName: flag }
      ),
    {
      timeout,
      intervals: [50, 100, 250, 500],
      message: `waiting for ${active} to activate, claim clients and purge ${previous}`
    }
  ).toEqual({
    controllerChanged: true,
    controllerState: 'activated',
    activeState: 'activated',
    hasActiveCache: true,
    hasPreviousCache: false
  });
}

test.describe('Real Service Worker Upgrade Lifecycle (old build (v3) -> current build)', () => {
  let server = null;
  let port = 0;
  let fixtureDir = '';

  test.beforeAll(async () => {
    // 1. Create temporary fixture directory for the served site
    fixtureDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dl-sw-upgrade-'));

    // 2. Build the current production distribution directly into the private fixture directory.
    // Never rebuild the shared site/ directory: other Playwright workers read it concurrently.
    buildSite(fixtureDir);

    // 3. Load committed OLD sw.js with CACHE_NAME v3 from fixtures
    const oldSwPath = path.join(__dirname, 'fixtures', 'sw_upgrade', 'old_sw.js');
    const oldSw = fs.readFileSync(oldSwPath, 'utf8');
    if (!oldSw.includes("'deutsch-lernen-v3'")) {
      throw new Error("Old sw.js fixture must declare CACHE_NAME 'deutsch-lernen-v3'");
    }
    fs.writeFileSync(path.join(fixtureDir, 'sw.js'), oldSw, 'utf8');

    // 4. Load committed OLD broken fonts.css from fixtures and verify ./fonts/font_ URLs
    const oldFontsCssPath = path.join(__dirname, 'fixtures', 'sw_upgrade', 'old_fonts.css');
    const oldFontsCss = fs.readFileSync(oldFontsCssPath, 'utf8');
    if (!oldFontsCss.includes('./fonts/font_')) {
      throw new Error('Expected old fonts.css fixture to contain broken ./fonts/font_ URLs');
    }
    fs.writeFileSync(path.join(fixtureDir, 'fonts', 'fonts.css'), oldFontsCss, 'utf8');

    // 5. Start static server
    server = createStaticServer(fixtureDir);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    port = server.address().port;
    console.log(`[SW-Upgrade-Test] Temporary fixture server listening on http://127.0.0.1:${port}`);
  });

  test.afterAll(async () => {
    if (server) {
      await new Promise(resolve => server.close(resolve));
    }
    if (fixtureDir && fs.existsSync(fixtureDir)) {
      try {
        fs.rmSync(fixtureDir, { recursive: true, force: true });
      } catch (_) {}
    }
  });

  test('executes live build upgrade: v3 cache purged, current build activated, CSS corrected, 0 404s', async ({ browser }) => {
    const context = await browser.newContext({ serviceWorkers: 'allow' });
    const page = await context.newPage();

    const notFoundUrls = [];
    page.on('response', resp => {
      if (resp.status() === 404) {
        notFoundUrls.push(resp.url());
      }
    });

    const subPath = (process.env.SUB_PATH || '').replace(/\/$/, '');
    const appUrl = subPath ? `http://127.0.0.1:${port}${subPath}/` : `http://127.0.0.1:${port}/`;
    console.log(`[Phase 1] Loading legacy v3 build from ${appUrl}...`);
    await page.goto(appUrl, { waitUntil: 'networkidle', timeout: 30000 });

    // Wait for the initial SW (v3) to activate and take control
    await waitForActivatedServiceWorker(page, 15000);

    const rootDir = path.resolve(__dirname, '..');
    const swCode = fs.readFileSync(path.join(rootDir, 'sw.js'), 'utf8');
    const mCache = swCode.match(/const\s+CACHE_NAME\s*=\s*['"]([^'"]+)['"]/);
    if (!mCache) {
      throw new Error('Could not parse CACHE_NAME from current sw.js');
    }
    const activeCacheName = mCache[1];

    // Assert legacy cache 'deutsch-lernen-v3' exists
    const initialCaches = await page.evaluate(async () => await caches.keys());
    console.log('[Phase 1] Active caches under v3 build:', initialCaches);
    expect(initialCaches).toContain('deutsch-lernen-v3');
    expect(initialCaches).not.toContain(activeCacheName);

    // Phase 2: In-place fixture swap with a fresh build in a private staging directory.
    console.log(`[Phase 2] Building site and swapping fixture directory recursively with current build (${activeCacheName})...`);
    const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dl-sw-upgrade-current-'));
    try {
      buildSite(stageDir);
      copyRecursiveSync(stageDir, fixtureDir);
    } finally {
      fs.rmSync(stageDir, { recursive: true, force: true });
    }

    // Track responses across update, activation, and post-upgrade page reload
    const postUpgradeResponses = [];
    page.on('response', resp => {
      const u = resp.url();
      if (u.startsWith('http://') || u.startsWith('https://')) {
        postUpgradeResponses.push({
          url: u,
          status: resp.status(),
          fromSW: resp.fromServiceWorker()
        });
      }
    });

    // Trigger Service Worker update check (arm controllerchange before updating)
    const controllerFlag = '__swUpgradeV3ControllerChanged';
    await armControllerChange(page, controllerFlag);
    console.log('[Phase 3] Triggering reg.update() in client page...');
    await triggerServiceWorkerUpdate(page);

    // Assert update available persistent bar appears
    console.log('[Phase 4] Waiting for update-available persistent bar notification...');
    const updateBar = page.locator('#swUpdateBar');
    await expect(updateBar).toBeVisible({ timeout: 12000 });
    const barText = await updateBar.textContent();
    console.log(`[Phase 4] Update bar appeared: "${barText}"`);
    expect(barText).toContain('تحديث الآن');
    expect(barText).toContain('إصدار جديد');

    // Dismiss the update bar without clicking reload (spec explicitly reloads in Phase 6)
    const dismissBtn = page.locator('#swUpdateDismissBtn');
    await dismissBtn.click();
    await expect(updateBar).not.toBeVisible();

    // Wait for active worker to activate and purge legacy caches
    console.log(`[Phase 5] Waiting for ${activeCacheName} activation and v3 cache purge...`);
    await waitForSwUpgradeComplete(page, {
      active: activeCacheName,
      previous: 'deutsch-lernen-v3',
      flag: controllerFlag,
      timeout: 30000
    });

    // Reload page under new controller
    console.log(`[Phase 6] Reloading page under active ${activeCacheName} controller...`);
    await page.reload({ waitUntil: 'networkidle', timeout: 30000 });

    // Assert every URL requested by the page returns 200 (no 404/5xx)
    console.log(`[Phase 6] Auditing post-upgrade network responses (Total recorded: ${postUpgradeResponses.length})...`);
    expect(postUpgradeResponses.length).toBeGreaterThan(0);

    const errorResponses = postUpgradeResponses.filter(r => r.status >= 400);
    if (errorResponses.length > 0) {
      console.error('[SW-Upgrade-Test] Unexpected 4xx/5xx responses during upgrade:', errorResponses);
    }
    expect(errorResponses).toHaveLength(0);

    const non200Responses = postUpgradeResponses.filter(r => r.status !== 200);
    if (non200Responses.length > 0) {
      console.error('[SW-Upgrade-Test] Non-200 responses observed after upgrade:', non200Responses);
    }
    expect(non200Responses).toHaveLength(0);

    // Assert cache migration: old cache deleted, new cache exists
    const updatedCaches = await page.evaluate(async () => await caches.keys());
    console.log('[Phase 6] Updated caches after reload:', updatedCaches);
    expect(updatedCaches).not.toContain('deutsch-lernen-v3');
    expect(updatedCaches).toContain(activeCacheName);

    // Phase 7: Assert CRITICAL assets in cache and report optional sync assets
    const mCrit = swCode.match(/const\s+CRITICAL_ASSETS\s*=\s*\[([\s\S]*?)\];/);
    if (!mCrit) throw new Error('Could not parse CRITICAL_ASSETS from current sw.js');
    const criticalAssets = mCrit[1]
      .split(',')
      .map(s => s.trim().replace(/^['"]|['"]$/g, ''))
      .filter(Boolean);

    const mOpt = swCode.match(/const\s+OPTIONAL_ASSETS\s*=\s*\[([\s\S]*?)\];/);
    const optionalAssets = mOpt
      ? mOpt[1].split(',').map(s => s.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean)
      : [];
    const syncAssets = optionalAssets.filter(a => a.includes('sync') || a.includes('firebase'));

    const cacheAudit = await page.evaluate(async ({ activeCacheName, criticalAssets, syncAssets }) => {
      const cache = await caches.open(activeCacheName);
      const requests = await cache.keys();
      const cachedUrls = requests.map(r => r.url);

      const criticalResults = criticalAssets.map(asset => {
        const fullUrl = new URL(asset, window.location.href).href;
        const isCached = cachedUrls.includes(fullUrl) ||
          (asset === './' && cachedUrls.some(u => u.endsWith('/') || u.endsWith('/index.html')));
        return { asset, fullUrl, cached: isCached };
      });

      const syncResults = syncAssets.map(asset => {
        const fullUrl = new URL(asset, window.location.href).href;
        const isCached = cachedUrls.includes(fullUrl);
        return { asset, fullUrl, cached: isCached };
      });

      return {
        totalCached: cachedUrls.length,
        cachedUrls,
        criticalResults,
        syncResults
      };
    }, { activeCacheName, criticalAssets, syncAssets });

    console.log('[Phase 7] Cached URLs:', cacheAudit.cachedUrls);

    console.log(`[Phase 7] Auditing Cache Storage for ${activeCacheName} (Total cached entries: ${cacheAudit.totalCached}):`);
    console.log('  --- CRITICAL ASSETS (Must all be cached) ---');
    for (const item of cacheAudit.criticalResults) {
      console.log(`  ${item.cached ? '✓ [CACHED]' : '✗ [MISSING]'}: ${item.asset} (${item.fullUrl})`);
    }
    const missingCritical = cacheAudit.criticalResults.filter(r => !r.cached);
    expect(missingCritical, `Critical assets missing from ${activeCacheName}: ${JSON.stringify(missingCritical)}`).toHaveLength(0);

    console.log('  --- OPTIONAL SYNC ASSETS (Report status) ---');
    for (const item of cacheAudit.syncResults) {
      console.log(`  ${item.cached ? '✓ [CACHED]' : '- [NOT CACHED (Optional)]'}: ${item.asset} (${item.fullUrl})`);
    }

    // Phase 8: Assert /fonts/fonts.css content now has correct relative URLs
    const fontsCssText = await page.evaluate(async () => {
      const res = await fetch('fonts/fonts.css');
      return await res.text();
    });
    expect(fontsCssText).toContain('./plex-arabic-400.woff2');
    expect(fontsCssText).not.toContain('./fonts/plex-arabic-400.woff2');
    console.log('[Phase 8] Verified fonts.css served with corrected font URLs.');

    // Phase 9: Assert /fonts/plex-arabic-400.woff2 returns 200
    const fontResponseStatus = await page.evaluate(async () => {
      const res = await fetch('fonts/plex-arabic-400.woff2');
      return res.status;
    });
    expect(fontResponseStatus).toBe(200);
    console.log(`[Phase 9] Verified fonts/plex-arabic-400.woff2 returned status ${fontResponseStatus}`);

    console.log('🎉 REAL SERVICE WORKER UPGRADE VERIFICATION (old build (v3) -> current build) PASSED!');
    await context.close();
  });
});


/**
 * Hardened upgrade scenario helper: genuine previous SW snapshot -> current build.
 *
 * Installs the committed previous SW snapshot in a private fixture directory,
 * seeds a realistic learner profile, swaps in the current build (built in its
 * own private staging directory), and proves that the current cache takes over
 * after one reload with 0 console errors, the storage port and engine modules
 * intact, learner data preserved, and offline start still working.
 *
 * Uses only event-based / polled waits (no fixed sleeps).
 */
function registerSwUpgradeSuite({ suiteTitle, testTitle, fixtureFileName, expectedPrevCache, requireSingleStep }) {
  test.describe(suiteTitle, () => {
    let server = null;
    let port = 0;
    let fixtureDir = '';
    let activeCacheName = '';
    let prevCacheName = '';
    let prevV = '';
    let activeV = '';

    test.beforeAll(async () => {
      const rootDir = path.resolve(__dirname, '..');
      fixtureDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dl-sw-upgrade-' + expectedPrevCache + '-'));
      buildSite(fixtureDir);

      // 1. Install the genuine previous worker snapshot, not a reconstruction.
      const oldSwPath = path.join(__dirname, 'fixtures', 'sw_upgrade', fixtureFileName);
      const oldSw = fs.readFileSync(oldSwPath, 'utf8');
      const mPrev = oldSw.match(/const\s+CACHE_NAME\s*=\s*['"]([^'"]+)['"]/);
      if (!mPrev) throw new Error('Could not parse CACHE_NAME from ' + fixtureFileName);
      prevCacheName = mPrev[1];
      if (prevCacheName !== expectedPrevCache) {
        throw new Error(fixtureFileName + ' must declare ' + expectedPrevCache + ', got ' + prevCacheName);
      }
      fs.writeFileSync(path.join(fixtureDir, 'sw.js'), oldSw, 'utf8');

      // 2. Current worker version.
      const swCode = fs.readFileSync(path.join(rootDir, 'sw.js'), 'utf8');
      const mActive = swCode.match(/const\s+CACHE_NAME\s*=\s*['"]([^'"]+)['"]/);
      if (!mActive) throw new Error('Could not parse CACHE_NAME from current sw.js');
      activeCacheName = mActive[1];
      prevV = prevCacheName.replace(/^.*-v/, '');
      activeV = activeCacheName.replace(/^.*-v/, '');
      const prevNum = Number(prevV);
      const activeNum = Number(activeV);
      if (!Number.isInteger(prevNum) || !Number.isInteger(activeNum)) {
        throw new Error('cache versions must be numeric: ' + prevCacheName + ', ' + activeCacheName);
      }
      if (requireSingleStep) {
        if (activeNum !== prevNum + 1) {
          throw new Error('expected the current cache to be one version after ' + prevCacheName + ', got ' + activeCacheName);
        }
      } else if (activeNum <= prevNum) {
        throw new Error('expected the current cache to be newer than ' + prevCacheName + ', got ' + activeCacheName);
      }

      // 3. Make the old build coherent: every src/ script tag in the built
      //    HTML must carry the previous version query, not the current one.
      const htmlPath = path.join(fixtureDir, 'index.html');
      const html = fs.readFileSync(htmlPath, 'utf8');
      const currentQuery = '?v=' + activeV;
      const srcTags = html.match(/<script\s+src="src\/[^"]+"\s*><\/script>/g) || [];
      if (srcTags.length === 0) {
        throw new Error('expected src/ script tags in the current build');
      }
      const currentQueryCount = (html.match(new RegExp('\\?v=' + activeV + '\\b', 'g')) || []).length;
      if (currentQueryCount !== srcTags.length || srcTags.some((tag) => !tag.includes(currentQuery))) {
        throw new Error('expected every src/ script tag in the current build to use ' + currentQuery);
      }
      fs.writeFileSync(htmlPath, html.split(currentQuery).join('?v=' + prevV), 'utf8');

      server = createStaticServer(fixtureDir);
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
      port = server.address().port;
      console.log('[' + prevCacheName + '->' + activeCacheName + '] Previous build on http://127.0.0.1:' + port);
    });

    test.afterAll(async () => {
      if (server) await new Promise((resolve) => server.close(resolve));
      if (fixtureDir && fs.existsSync(fixtureDir)) {
        try {
          fs.rmSync(fixtureDir, { recursive: true, force: true });
        } catch (_) {}
      }
    });

    test(testTitle, async ({ browser }) => {
      test.setTimeout(120000);
      const context = await browser.newContext({ serviceWorkers: 'allow' });
      const page = await context.newPage();
      page.setDefaultTimeout(20000);
      page.setDefaultNavigationTimeout(30000);

      const consoleErrors = [];
      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });
      page.on('pageerror', (err) => consoleErrors.push('pageerror: ' + err.message));

      try {
        await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'networkidle', timeout: 30000 });
        await waitForActivatedServiceWorker(page, 20000);

        // Previous cache carries the old src modules at the previous URL version.
        const prevKeys = await page.evaluate(async (cacheName) => {
          const cache = await caches.open(cacheName);
          return (await cache.keys()).map((r) => new URL(r.url).pathname + new URL(r.url).search);
        }, prevCacheName);
        expect(prevKeys.length, prevCacheName + ' cache must be populated').toBeGreaterThan(0);
        expect(prevKeys).toContain('/src/core/dates.js?v=' + prevV);
        expect(prevKeys).toContain('/src/data/keys.js?v=' + prevV);
        expect(prevKeys).toContain('/src/data/storage-port.js?v=' + prevV);
        expect(await page.evaluate(() => typeof window.appStorage)).toBe('object');

        // A realistic learner profile exists before the upgrade.
        await page.evaluate(() => {
          localStorage.setItem('german-arabic-progress-v1', JSON.stringify({
            obst: { mcq: { unlocked: 3, counts: { 'obst.apfel': 2, 'obst.banane': 1 } } }
          }));
          localStorage.setItem('deutsch_starred_v1', JSON.stringify(['obst.apfel']));
          localStorage.setItem('deutsch_daily_goal_v1', '25');
          localStorage.setItem('deutsch_schema_version', '2');
        });

        // Swap in the current build (built in a private staging directory) and trigger the real update check.
        const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dl-sw-upgrade-' + prevCacheName + '-to-' + activeCacheName + '-'));
        try {
          buildSite(stageDir);
          copyRecursiveSync(stageDir, fixtureDir);
        } finally {
          fs.rmSync(stageDir, { recursive: true, force: true });
        }
        const controllerFlag = '__swUpgrade' + prevV + 'To' + activeV + 'ControllerChanged';
        await armControllerChange(page, controllerFlag);
        await triggerServiceWorkerUpdate(page);
        await waitForSwUpgradeComplete(page, {
          active: activeCacheName,
          previous: prevCacheName,
          flag: controllerFlag,
          timeout: 30000
        });

        // Exactly one reload under the activated current controller.
        await page.reload({ waitUntil: 'networkidle', timeout: 30000 });

        const types = await page.evaluate(() => ({
          registry: window.STORAGE_KEY_REGISTRY ? window.STORAGE_KEY_REGISTRY.length : -1,
          appStorageGet: typeof window.appStorage.get,
          appStorageSet: typeof window.appStorage.set,
          appStorageRemove: typeof window.appStorage.remove,
          backupDate: typeof window.getLastBackupDate,
          backupReminder: typeof window.shouldShowBackupReminder
        }));
        expect(types).toEqual({
          registry: 22,
          appStorageGet: 'function',
          appStorageSet: 'function',
          appStorageRemove: 'function',
          backupDate: 'function',
          backupReminder: 'function'
        });

        const activeKeys = await page.evaluate(async (cacheName) => {
          const cache = await caches.open(cacheName);
          return (await cache.keys()).map((r) => new URL(r.url).pathname + new URL(r.url).search);
        }, activeCacheName);
        for (const file of [
          'core/dates.js',
          'core/text.js',
          'core/srs-pure.js',
          'data/keys.js',
          'data/storage-port.js',
          'engine/config.js',
          'engine/ids.js',
          'engine/answer.js',
          'engine/state.js',
          'engine/srs.js',
          'engine/starred.js',
          'engine/progress.js',
          'engine/unlocks.js',
          'engine/stats.js',
          'engine/goal.js',
          'engine/pools.js',
          'engine/scheduler.js',
          'engine/transactions.js',
          'engine/session.js',
          'data/engine-store.js',
          'engine/index.js'
        ]) {
          expect(
            activeKeys,
            activeCacheName + ' cache must precache src/' + file + ' at v' + activeV
          ).toContain('/src/' + file + '?v=' + activeV);
        }
        // L-3: the HTML entry is the normalized origin + pathname key, only once.
        const htmlKeys = activeKeys.filter((u) => u === '/' || u.startsWith('/?'));
        expect(htmlKeys).toEqual(['/']);

        // Learner data survived the upgrade and still loads.
        const data = await page.evaluate(() => ({
          progress: JSON.parse(localStorage.getItem('german-arabic-progress-v1')),
          starred: JSON.parse(localStorage.getItem('deutsch_starred_v1')),
          goal: localStorage.getItem('deutsch_daily_goal_v1'),
          schema: localStorage.getItem('deutsch_schema_version')
        }));
        expect(data.progress.obst.mcq.counts['obst.apfel']).toBe(2);
        expect(data.starred).toEqual(['obst.apfel']);
        expect(data.goal).toBe('25');
        expect(data.schema).toBe('2');
        expect(consoleErrors, 'no console errors during upgrade/reload').toEqual([]);

        // Offline start from the current cache: shell, data, storage and engine modules.
        await context.setOffline(true);
        await page.reload({ waitUntil: 'networkidle', timeout: 30000 });
        await expect(page.locator('#app')).toBeVisible();
        await page.evaluate(() => { if (typeof window.go === 'function') window.go({ screen: 'sections' }); });
        await page.waitForSelector('.cat-card[data-cat]', { timeout: 15000 });
        expect(await page.locator('.cat-card[data-cat]').count()).toBe(40);
        const offline = await page.evaluate(() => ({
          appStorageGet: typeof window.appStorage.get,
          registryLength: Array.isArray(window.STORAGE_KEY_REGISTRY) ? window.STORAGE_KEY_REGISTRY.length : -1,
          progressModes: Array.isArray(window.PROGRESS_MODES) ? window.PROGRESS_MODES.slice() : null,
          threshMcq: window.THRESH && window.THRESH.mcq,
          resolveWordId: typeof window.resolveWordId,
          threshFor: typeof window.threshFor,
          coreCountFor: typeof window.coreCountFor,
          verbSynonyms: typeof window.verbSynonyms,
          evaluateWrittenAnswer: typeof window.evaluateWrittenAnswer
        }));
        expect(offline).toEqual({
          appStorageGet: 'function',
          registryLength: 22,
          progressModes: ['mcq', 'written', 'article', 'plural', 'listen', 'conj'],
          threshMcq: 10,
          resolveWordId: 'function',
          threshFor: 'function',
          coreCountFor: 'function',
          verbSynonyms: 'function',
          evaluateWrittenAnswer: 'function'
        });
      } finally {
        await context.setOffline(false).catch(() => {});
        await context.close();
      }
    });
  });
}

registerSwUpgradeSuite({
  suiteTitle: 'Security hardening 2 upgrade (v39 -> current build)',
  testTitle: 'upgrades v39 -> current build in one reload with 0 console errors and offline start',
  fixtureFileName: 'old_sw_v39.js',
  expectedPrevCache: 'deutsch-lernen-v39',
  requireSingleStep: false
});

registerSwUpgradeSuite({
  suiteTitle: 'Stage 4b upgrade (v40 -> current build)',
  testTitle: 'upgrades v40 -> current build in one reload with 0 console errors and offline start',
  fixtureFileName: 'old_sw_v40.js',
  expectedPrevCache: 'deutsch-lernen-v40',
  requireSingleStep: false
});

registerSwUpgradeSuite({
  suiteTitle: 'Stage 4c upgrade (v41 -> current build)',
  testTitle: 'upgrades v41 -> current build in one reload with 0 console errors and offline start',
  fixtureFileName: 'old_sw_v41.js',
  expectedPrevCache: 'deutsch-lernen-v41',
  requireSingleStep: false
});

registerSwUpgradeSuite({
  suiteTitle: 'Stage 4d upgrade (v42 -> v43)',
  testTitle: 'upgrades v42 -> v43 in one reload with 0 console errors and offline start',
  fixtureFileName: 'old_sw_v42.js',
  expectedPrevCache: 'deutsch-lernen-v42',
  requireSingleStep: false
});

registerSwUpgradeSuite({
  suiteTitle: 'Stage 4e-1 upgrade (v43 -> current build)',
  testTitle: 'upgrades v43 -> current build in one reload with 0 console errors and offline start',
  fixtureFileName: 'old_sw_v43.js',
  expectedPrevCache: 'deutsch-lernen-v43',
  requireSingleStep: false
});

registerSwUpgradeSuite({
  suiteTitle: 'Stage 4e-2 upgrade (v44 -> current build)',
  testTitle: 'upgrades v44 -> current build in one reload with 0 console errors and offline start',
  fixtureFileName: 'old_sw_v44.js',
  expectedPrevCache: 'deutsch-lernen-v44',
  requireSingleStep: false
});

registerSwUpgradeSuite({
  suiteTitle: 'Stage 4f upgrade (v45 -> current build)',
  testTitle: 'upgrades v45 -> current build in one reload with 0 console errors and offline start',
  fixtureFileName: 'old_sw_v45.js',
  expectedPrevCache: 'deutsch-lernen-v45',
  requireSingleStep: false
});

registerSwUpgradeSuite({
  suiteTitle: 'Stage 4g-2 upgrade (v46 -> current build)',
  testTitle: 'upgrades v46 -> current build in one reload with 0 console errors and offline start',
  fixtureFileName: 'old_sw_v46.js',
  expectedPrevCache: 'deutsch-lernen-v46',
  requireSingleStep: false
});

registerSwUpgradeSuite({
  suiteTitle: 'Stage 4g-3 upgrade (v47 -> v48)',
  testTitle: 'upgrades v47 -> v48 in one reload with 0 console errors and offline start',
  fixtureFileName: 'old_sw_v47.js',
  expectedPrevCache: 'deutsch-lernen-v47',
  requireSingleStep: true
});


/**
 * Security hardening 2 / L-3: navigation query strings must not multiply HTML
 * cache entries. Fifty navigations with different query strings may store only
 * the single normalized origin + pathname key.
 */
test.describe('HTML navigation cache-key normalization (L-3)', () => {
  let server = null;
  let port = 0;
  let cacheName = '';
  let tempSiteDir = '';

  test.beforeAll(async () => {
    const rootDir = path.resolve(__dirname, '..');
    const swCode = fs.readFileSync(path.join(rootDir, 'sw.js'), 'utf8');
    const mCache = swCode.match(/const\s+CACHE_NAME\s*=\s*['"]([^'"]+)['"]/);
    if (!mCache) throw new Error('Could not parse CACHE_NAME from sw.js');
    cacheName = mCache[1];
    tempSiteDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dl-sw-upgrade-50nav-'));
    buildSite(tempSiteDir);
    server = createStaticServer(tempSiteDir);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = server.address().port;
  });

  test.afterAll(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (tempSiteDir && fs.existsSync(tempSiteDir)) {
      fs.rmSync(tempSiteDir, { recursive: true, force: true });
    }
  });

  test('50 navigations with different query strings create ONE HTML cache entry', async ({ browser }) => {
    test.setTimeout(300000);
    const context = await browser.newContext({ serviceWorkers: 'allow' });
    const page = await context.newPage();
    const consoleErrors = [];
    page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
    page.on('pageerror', (err) => consoleErrors.push('pageerror: ' + err.message));

    try {
      const base = 'http://127.0.0.1:' + port + '/';
      await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await waitForActivatedServiceWorker(page, 20000);

      for (let i = 0; i < 50; i += 1) {
        await page.goto(base + '?nav=' + i + '&utm_source=csp-test', { waitUntil: 'domcontentloaded', timeout: 30000 });
      }
      // Poll Cache Storage until in-flight navigation cache writes settle instead of sleeping.
      await expect.poll(
        async () =>
          page.evaluate(async (name) => {
            const cache = await caches.open(name);
            const keys = await cache.keys();
            const entries = keys.map((r) => ({
              href: r.url,
              pathname: new URL(r.url).pathname,
              search: new URL(r.url).search
            }));
            return {
              rootEntries: entries.filter((k) => k.pathname === '/').length,
              queryHtmlEntries: entries.filter((k) => k.pathname === '/' && k.search).length,
              navLeftovers: entries.filter((k) => k.href.includes('nav=')).length
            };
          }, cacheName),
        { timeout: 15000, intervals: [100, 200, 500], message: 'waiting for normalized HTML cache entries to settle' }
      ).toEqual({ rootEntries: 1, queryHtmlEntries: 0, navLeftovers: 0 });

      const summary = await page.evaluate(async (name) => {
        const cache = await caches.open(name);
        const keys = (await cache.keys()).map((r) => ({
          href: r.url,
          pathname: new URL(r.url).pathname,
          search: new URL(r.url).search
        }));
        return {
          total: keys.length,
          rootEntries: keys.filter((k) => k.pathname === '/'),
          queryHtmlEntries: keys.filter((k) => k.pathname === '/' && k.search),
          navLeftovers: keys.filter((k) => k.href.includes('nav='))
        };
      }, cacheName);

      expect(summary.rootEntries, 'one normalized HTML entry only: ' + JSON.stringify(summary.rootEntries)).toHaveLength(1);
      expect(summary.rootEntries[0].href).toBe(base);
      expect(summary.queryHtmlEntries).toHaveLength(0);
      expect(summary.navLeftovers).toHaveLength(0);
      expect(consoleErrors, 'no console errors during 50 navigations').toEqual([]);
    } finally {
      await context.close();
    }
  });
});


/**
 * Stage 3 follow-up: read-through fallback after a QuotaExceededError.
 *
 * Boots with an onboarded profile, then makes every Storage.prototype.setItem
 * throw. Previously persisted keys must stay visible through the port, the
 * onboarding screen must not reappear, and the goal/starred/SRS data must stay
 * usable for the rest of the session.
 */
test.describe('Storage read-through fallback after a quota error', () => {
  let server = null;
  let port = 0;
  let tempSiteDir = '';

  test.beforeAll(async () => {
    tempSiteDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dl-sw-upgrade-quota-'));
    buildSite(tempSiteDir);
    server = createStaticServer(tempSiteDir);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = server.address().port;
  });

  test.afterAll(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (tempSiteDir && fs.existsSync(tempSiteDir)) {
      fs.rmSync(tempSiteDir, { recursive: true, force: true });
    }
  });

  test('keeps onboarded goal/starred/SRS data readable after setItem starts throwing', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
    await context.addInitScript(() => {
      const progress = { obst: { mcq: { unlocked: 3, counts: { 'obst.apfel': 2 } } } };
      const stats = { lastDate: '2026-01-14', current: 2, longest: 2, totalAnswered: 5, totalCorrect: 4, todayCount: 1 };
      localStorage.setItem('kanz_ui_onboarded', '1');
      localStorage.setItem('kanz_ui_save_prompt', '1');
      localStorage.setItem('deutsch_daily_goal_v1', '30');
      localStorage.setItem('deutsch_daily_goal_updated_at_v1', '2026-01-10T08:00:00.000Z');
      localStorage.setItem('deutsch_starred_v1', JSON.stringify(['obst.apfel', 'obst.banane']));
      localStorage.setItem('deutsch_srs_v1', JSON.stringify({
        'obst.apfel': { box: 2, lastDate: '2026-01-10', nextDate: '2026-01-13' },
        'tiere.hund': { box: 4, lastDate: '2026-01-10', nextDate: '9999-12-31' }
      }));
      localStorage.setItem('german-arabic-progress-v1', JSON.stringify(progress));
      localStorage.setItem('deutsch_lern_v1', JSON.stringify(progress));
      localStorage.setItem('german-arabic-stats-v1', JSON.stringify(stats));
      localStorage.setItem('deutsch_stats_v1', JSON.stringify(stats));
      localStorage.setItem('deutsch_data_format_v1', '2');
    });

    const page = await context.newPage();
    const consoleErrors = [];
    page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
    page.on('pageerror', (err) => consoleErrors.push('pageerror: ' + err.message));

    try {
      await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'networkidle', timeout: 30000 });
      await page.waitForFunction(() => typeof window.go === 'function', null, { timeout: 20000 });

      await expect(page.locator('.onboarding')).toHaveCount(0);
      await expect(page.locator('.brand-band')).toBeVisible();
      expect(await page.evaluate(() => getDailyGoal())).toBe(30);

      // Healthy boot is over: every write now fails with QuotaExceededError.
      await page.evaluate(() => {
        Storage.prototype.setItem = function () {
          throw new DOMException('quota exceeded', 'QuotaExceededError');
        };
      });
      await page.evaluate(() => {
        window.saveSrsSoon();
        window.saveStarredSoon();
        window.saveProgressSoon();
      });
      await page.waitForTimeout(600);

      const state = await page.evaluate(() => ({
        fallback: window.appStorage.isFallback,
        onboarded: window.appStorage.get('kanz_ui_onboarded'),
        goal: window.appStorage.get('deutsch_daily_goal_v1'),
        starred: JSON.parse(window.appStorage.get('deutsch_starred_v1') || '[]'),
        srs: JSON.parse(window.appStorage.get('deutsch_srs_v1') || '{}'),
        goalApi: getDailyGoal(),
        starredApi: Array.from(window.starredSet || []),
        srsApi: window.srsStore || {}
      }));

      expect(state.fallback).toBe(true);
      expect(state.onboarded).toBe('1'); // read-through, not lost behind memory
      expect(state.goal).toBe('30');
      expect(state.goalApi).toBe(30);
      expect(state.starred).toEqual(['obst.apfel', 'obst.banane']);
      expect(state.starredApi).toEqual(expect.arrayContaining(['obst.apfel', 'obst.banane']));
      expect(state.srs['obst.apfel'].box).toBe(2);
      expect(state.srsApi['obst.apfel'].nextDate).toBe('2026-01-13');

      // The onboarding screen must not reappear, and the UI must keep working.
      await expect(page.locator('.onboarding')).toHaveCount(0);
      await expect(page.locator('.brand-band')).toBeVisible();
      await page.evaluate(() => window.go({ screen: 'account', accountSub: 'goal' }));
      await page.waitForSelector('.goal-sel-btn[data-goal="30"]', { timeout: 15000 });
      await expect(page.locator('.goal-sel-btn[data-goal="30"]')).toHaveAttribute('aria-pressed', 'true');
      await page.evaluate(() => window.go({ screen: 'sections' }));
      await page.waitForSelector('.cat-card[data-cat]', { timeout: 15000 });
      expect(await page.locator('.cat-card[data-cat]').count()).toBe(40);

      expect(consoleErrors, '0 console errors').toEqual([]);
    } finally {
      await context.close();
    }
  });
});
