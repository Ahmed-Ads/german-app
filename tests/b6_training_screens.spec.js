// @ts-check
const { test, expect } = require('@playwright/test');

/**
 * Phase B6 - training/exercise screens, Account sub-screens, Home plural.
 *
 * Covers the approved brief:
 *  - answer boxes: caption above, token border, message below, white fill, no icons;
 *  - written feedback: caption above, 2px input border, message below;
 *  - flashcards: front/back, Space flip, 1/2 keys, phone/desktop hints;
 *  - listening: 96/104 px navy speaker, caption, R replay;
 *  - result: ring, chips, daily goal, existing retry button;
 *  - top bar: 48 px close, 6 px bar, tabular counter that advances;
 *  - keyboard: 1-4 options, Enter advance, Space/1/2 flashcards;
 *  - Account sub-screens: one plain card, no emoji headings, ids kept;
 *  - Home: plural line for a word that has one;
 *  - no console/page/HTTP errors and no horizontal overflow.
 */
const APP_URL = process.env.APP_URL || 'http://localhost:8000/';
const TODAY = (() => {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
})();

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
  },
  verben: {
    mcq: { unlocked: 20, counts: { 'verben.sein': 2, 'verben.haben': 2, 'verben.koennen': 2, 'verben.muessen': 2 }, coreAcked: true },
    written: { unlocked: 20, counts: { 'verben.sein': 1, 'verben.haben': 1, 'verben.koennen': 1, 'verben.muessen': 1 }, coreAcked: true },
    listen: { unlocked: 20, counts: { 'verben.sein': 1, 'verben.haben': 1, 'verben.koennen': 1, 'verben.muessen': 1 }, coreAcked: true }
  },
  milch: {}
};
const STATS = { lastDate: TODAY, current: 4, longest: 9, totalAnswered: 120, totalCorrect: 102, todayCount: 7 };
const SRS = {
  'obst.apfel': { box: 2, lastDate: '2026-11-29', nextDate: TODAY },
  'obst.banane': { box: 1, lastDate: '2026-12-01', nextDate: TODAY },
  'tiere.hund': { box: 0, lastDate: '2026-12-02', nextDate: TODAY }
};
const STARRED = ['obst.apfel', 'tiere.katze'];

async function seed(context) {
  await context.addInitScript(({ progress, stats, srs, starred }) => {
    try {
      localStorage.setItem('kanz_ui_onboarded', '1');
      localStorage.setItem('kanz_ui_save_prompt', '1');
      localStorage.setItem('german-arabic-progress-v1', JSON.stringify(progress));
      localStorage.setItem('german-arabic-stats-v1', JSON.stringify(stats));
      localStorage.setItem('deutsch_srs_v1', JSON.stringify(srs));
      localStorage.setItem('deutsch_starred_v1', JSON.stringify(starred));
      localStorage.setItem('deutsch_daily_goal_v1', '20');
    } catch (e) {}
  }, { progress: PROGRESS, stats: STATS, srs: SRS, starred: STARRED });
}

function watch(page) {
  const problems = [];
  page.on('pageerror', e => problems.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') problems.push('console: ' + m.text()); });
  page.on('response', r => { if (r.status() >= 400) problems.push('http ' + r.status() + ': ' + r.url()); });
  return problems;
}

async function boot(page) {
  await page.goto(APP_URL, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.go === 'function');
}

async function go(page, view) {
  await page.evaluate(v => window.go(v), view);
  await page.waitForTimeout(140);
}

async function currentWord(page, catId) {
  return page.evaluate((id) => {
    const q = document.querySelector('#qzone .qmain');
    const text = q ? q.textContent.trim() : '';
    const cat = CATEGORIES.find(c => c.id === id);
    if (!cat) return null;
    const w = cat.words.find(x => x.ar === text) || cat.words.find(x => text.includes(x.n));
    if (!w) return null;
    return { a: w.a || '', n: w.n, ar: w.ar, pl: w.pl || '', full: (cat.hasArticles && w.a) ? w.a + ' ' + w.n : w.n };
  }, catId);
}

async function clickOption(page, value) {
  const ok = await page.evaluate((v) => {
    const el = Array.from(document.querySelectorAll('#qzone .opt')).find(o => o.getAttribute('data-val') === v);
    if (!el) return false;
    el.click();
    return true;
  }, value);
  expect(ok).toBe(true);
  await page.waitForTimeout(120);
}

async function fakeSync(page, mode) {
  await page.evaluate((m) => {
    window.loadFirebaseSyncBundle = () => Promise.reject(new Error('offline test'));
    let signedIn = m === 'in';
    window.syncManager = {
      getStatus: () => ({
        state: signedIn ? 'SYNCED' : 'SIGNED_OUT',
        user: signedIn ? { displayName: 'سارة أحمد', email: 'sara@example.com', uid: 'test-uid' } : null,
        lastSyncTime: signedIn ? Date.now() - 60000 : null,
        lastError: null, pendingChanges: 0, isConfigured: true
      }),
      signIn: async () => { signedIn = true; },
      syncNow: async () => {},
      signOut: async () => { signedIn = false; },
      deleteCloudData: async () => {},
      notifyChange: () => {},
      flushSave: () => Promise.resolve()
    };
  }, mode);
}

async function noOverflow(page, width) {
  return page.evaluate(w => document.documentElement.scrollWidth <= w + 1, width);
}

async function runQuiz(page) {
  for (let i = 0; i < 20; i++) {
    if (await page.$('.done-card')) return;
    await page.locator('#qzone .opt').first().click();
    await page.waitForSelector('#nextBtn.show');
    await page.click('#nextBtn');
    await page.waitForTimeout(90);
  }
  throw new Error('quiz did not finish');
}

test.describe('Phase B6 - training screens', () => {
  test('answer boxes: caption above, token border, message below, white fill, no icons', async ({ page }) => {
    const problems = watch(page);
    await seed(page.context());
    await page.setViewportSize({ width: 360, height: 740 });
    await boot(page);
    await go(page, { screen: 'exercise', catId: 'obst', mode: 'mcq' });
    await expect(page.locator('#qzone .opt')).toHaveCount(4);

    const w = await currentWord(page, 'obst');
    expect(w).not.toBeNull();
    await clickOption(page, w.full);

    const correct = page.locator('#qzone .opt.correct');
    await expect(correct).toHaveCount(1);
    const correctWrap = correct.locator('xpath=..');
    await expect(correctWrap.locator('.opt-caption')).toHaveText('صحيحة');
    await expect(correctWrap.locator('.opt-msg')).toHaveText('أحسنت! الكلمة: ' + w.full);
    const cs = await correct.evaluate(el => {
      const s = getComputedStyle(el);
      return { bw: s.borderTopWidth, bc: s.borderTopColor, bg: s.backgroundColor };
    });
    expect(cs.bw).toBe('2px');
    expect(cs.bc).toBe('rgb(27, 107, 51)');
    expect(cs.bg).toBe('rgb(255, 255, 255)');
    await expect(page.locator('#qzone .opt.wrong')).toHaveCount(0);
    await expect(page.locator('#qzone .opt svg')).toHaveCount(0);
    const words = (await page.locator('#qzone .opt-caption, #qzone .opt-msg').allTextContents()).join(' ');
    expect(words).not.toMatch(/[✓✔✕✖]/);

    // Old specs still select this status line; it must stay in the DOM.
    await expect(page.locator('#qzone .fb-status-line')).toHaveCount(1);
    const hidden = await page.locator('#qzone .fb-status-line').evaluate(el => {
      const s = getComputedStyle(el);
      return s.position === 'absolute' && s.width === '1px' && s.height === '1px';
    });
    expect(hidden).toBe(true);

    // Enter advances; the next question is answered with a number key (1-4).
    await page.keyboard.press('Enter');
    await expect(page.locator('#qzone .opt.correct')).toHaveCount(0);
    const w2 = await currentWord(page, 'obst');
    expect(w2).not.toBeNull();
    const wrong = await page.evaluate((v) => {
      const opts = Array.from(document.querySelectorAll('#qzone .opt'));
      const el = opts.find(o => o.getAttribute('data-val') !== v);
      return el ? { val: el.getAttribute('data-val'), idx: opts.indexOf(el) } : null;
    }, w2.full);
    expect(wrong).not.toBeNull();
    await page.keyboard.press(String(wrong.idx + 1));

    const wrongEl = page.locator('#qzone .opt.wrong');
    await expect(wrongEl).toHaveCount(1);
    const wrongWrap = wrongEl.locator('xpath=..');
    await expect(wrongWrap.locator('.opt-caption')).toHaveText('خطأ');
    await expect(wrongWrap.locator('.opt-msg')).toHaveText('الإجابة الصحيحة: ' + w2.full);
    const ws = await wrongEl.evaluate(el => {
      const s = getComputedStyle(el);
      return { bw: s.borderTopWidth, bc: s.borderTopColor, bg: s.backgroundColor };
    });
    expect(ws.bw).toBe('2px');
    expect(ws.bc).toBe('rgb(163, 42, 32)');
    expect(ws.bg).toBe('rgb(255, 255, 255)');
    const correctWrap2 = page.locator('#qzone .opt.correct').locator('xpath=..');
    await expect(correctWrap2.locator('.opt-caption')).toHaveText('الصحيحة');
    await expect(correctWrap2.locator('.opt-msg')).toHaveText('');
    const neutral = page.locator('#qzone .opt:not(.correct):not(.wrong)');
    await expect(neutral).toHaveCount(2);
    const ns = await neutral.first().evaluate(el => {
      const s = getComputedStyle(el);
      return { bw: s.borderTopWidth, bc: s.borderTopColor };
    });
    expect(parseFloat(ns.bw)).toBeGreaterThanOrEqual(1);
    expect(parseFloat(ns.bw)).toBeLessThan(2);
    expect(ns.bc).toBe('rgb(122, 132, 148)');
    expect(await noOverflow(page, 360)).toBe(true);
    expect(problems).toEqual([]);
  });

  test('written feedback: caption above, 2px input border, message below', async ({ page }) => {
    const problems = watch(page);
    await seed(page.context());
    await page.setViewportSize({ width: 360, height: 740 });
    await boot(page);
    await go(page, { screen: 'exercise', catId: 'obst', mode: 'written' });

    const w = await currentWord(page, 'obst');
    expect(w).not.toBeNull();
    await page.fill('#wIn', w.full);
    await page.click('#wSub');
    await expect(page.locator('#wCap')).toHaveText('صحيحة');
    await expect(page.locator('#wMsg')).toHaveText('أحسنت! الكلمة: ' + w.full);
    const ok = await page.locator('#wIn').evaluate(el => {
      const s = getComputedStyle(el);
      return { bw: s.borderTopWidth, bc: s.borderTopColor, cls: el.className };
    });
    expect(ok.bw).toBe('2px');
    expect(ok.bc).toBe('rgb(27, 107, 51)');
    expect(ok.cls).toContain('input-correct');
    const capBox = await page.locator('#wCap').boundingBox();
    const inBox = await page.locator('#wIn').boundingBox();
    const msgBox = await page.locator('#wMsg').boundingBox();
    expect(capBox.y).toBeLessThan(inBox.y);
    expect(msgBox.y).toBeGreaterThan(inBox.y + inBox.height - 1);
    await expect(page.locator('#fb .fb-box')).toHaveCount(1);

    await page.click('#nextBtn');
    await page.waitForTimeout(120);
    await page.fill('#wIn', 'zzz');
    await page.click('#wSub');
    await expect(page.locator('#wCap')).toHaveText('خطأ');
    const w2 = await currentWord(page, 'obst');
    await expect(page.locator('#wMsg')).toHaveText('الإجابة الصحيحة: ' + w2.full);
    const bad = await page.locator('#wIn').evaluate(el => {
      const s = getComputedStyle(el);
      return { bw: s.borderTopWidth, bc: s.borderTopColor, cls: el.className };
    });
    expect(bad.bw).toBe('2px');
    expect(bad.bc).toBe('rgb(163, 42, 32)');
    expect(bad.cls).toContain('input-wrong');
    expect(await noOverflow(page, 360)).toBe(true);
    expect(problems).toEqual([]);
  });

  test('flashcards: card frame, Space flip, 1/2 keys, desktop hints', async ({ page }) => {
    const problems = watch(page);
    await seed(page.context());
    await page.setViewportSize({ width: 360, height: 740 });
    await boot(page);
    await go(page, { screen: 'flashcards', catId: 'obst' });
    await expect(page.locator('#flashcard')).toBeVisible();
    await expect(page.locator('.fc-word')).toBeVisible();

    const frame = await page.locator('#flashcard').evaluate(el => {
      const s = getComputedStyle(el);
      return { minH: s.minHeight, bw: s.borderTopWidth, radius: s.borderTopLeftRadius, bg: s.backgroundColor };
    });
    expect(frame.minH).toBe('360px');
    expect(parseFloat(frame.bw)).toBeGreaterThanOrEqual(1);
    expect(parseFloat(frame.bw)).toBeLessThan(2);
    expect(frame.radius).toBe('12px');
    expect(frame.bg).toBe('rgb(255, 255, 255)');

    const kbdHidden = await page.locator('.fc-controls .kbd-key').first().evaluate(el => getComputedStyle(el).display);
    expect(kbdHidden).toBe('none');

    await page.keyboard.press('Space');
    await expect(page.locator('#flashcard')).toHaveClass(/flipped/);
    await page.keyboard.press('Space');
    await expect(page.locator('#flashcard')).not.toHaveClass(/flipped/);

    const pos = page.locator('.cat-title .cat-sub');
    const before = await pos.textContent();
    await page.keyboard.press('1');
    await page.waitForTimeout(120);
    const afterKnow = await pos.textContent();
    expect(afterKnow).not.toBe(before);
    await page.keyboard.press('2');
    await page.waitForTimeout(120);
    const afterRepeat = await pos.textContent();
    expect(afterRepeat).not.toBe(afterKnow);

    await page.setViewportSize({ width: 1280, height: 900 });
    const kbdShown = await page.locator('.fc-controls .kbd-key').first().evaluate(el => getComputedStyle(el).display);
    expect(kbdShown).not.toBe('none');
    expect(await noOverflow(page, 1280)).toBe(true);
    expect(problems).toEqual([]);
  });

  test('listening: navy speaker, caption and R replay', async ({ page }) => {
    const problems = watch(page);
    await seed(page.context());
    await page.setViewportSize({ width: 360, height: 740 });
    await boot(page);
    await page.evaluate(() => {
      window.__spoken = [];
      if (window.speechSynthesis) {
        window.speechSynthesis.speak = (u) => { try { window.__spoken.push(u.text); } catch (e) {} };
      }
    });
    await go(page, { screen: 'exercise', catId: 'obst', mode: 'listen' });
    await page.waitForTimeout(400);
    await page.evaluate(() => { window.__spoken = []; });
    const btn = page.locator('.listen-hero-btn');
    await expect(btn).toBeVisible();
    const box = await btn.boundingBox();
    expect(Math.round(box.width)).toBe(96);
    expect(Math.round(box.height)).toBe(96);
    const style = await btn.evaluate(el => {
      const s = getComputedStyle(el);
      return { radius: s.borderTopLeftRadius, bg: s.backgroundColor };
    });
    expect(style.radius).toBe('50%');
    expect(style.bg).toBe('rgb(16, 36, 47)');
    await expect(page.locator('.listen-caption')).toContainText('اضغط للإعادة');
    const hintHidden = await page.locator('.listen-r-hint').evaluate(el => getComputedStyle(el).display);
    expect(hintHidden).toBe('none');

    await btn.click();
    await page.waitForTimeout(120);
    expect(await page.evaluate(() => window.__spoken.length)).toBe(1);
    await page.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });
    await page.keyboard.press('r');
    await page.waitForTimeout(120);
    expect(await page.evaluate(() => window.__spoken.length)).toBe(2);

    await page.setViewportSize({ width: 1280, height: 900 });
    const box2 = await btn.evaluate(el => {
      const s = getComputedStyle(el);
      return { w: s.width, h: s.height };
    });
    expect(box2.w).toBe('104px');
    expect(box2.h).toBe('104px');
    const hintShown = await page.locator('.listen-r-hint').evaluate(el => getComputedStyle(el).display);
    expect(hintShown).not.toBe('none');
    expect(await noOverflow(page, 1280)).toBe(true);
    expect(problems).toEqual([]);
  });

  test('result: ring, chips, goal bar and existing retry button', async ({ page }) => {
    const problems = watch(page);
    await seed(page.context());
    await page.setViewportSize({ width: 360, height: 740 });
    await boot(page);
    await go(page, { screen: 'exercise', catId: 'milch', mode: 'quiz' });
    await runQuiz(page);
    await expect(page.locator('.res-card')).toBeVisible();
    await expect(page.locator('.ex-count')).toHaveText('11 / 11');

    const ring = await page.locator('.res-ring').boundingBox();
    expect(Math.round(ring.width)).toBe(168);
    expect(Math.round(ring.height)).toBe(168);
    const sizes = await page.evaluate(() => {
      const s = (sel) => getComputedStyle(document.querySelector(sel));
      return {
        score: s('.res-ring-score').fontSize,
        total: s('.res-ring-total').fontSize,
        pct: s('.res-ring-pct').fontSize,
        dir: s('.res-ring-line').direction,
        goalH: s('.res-goal-bar').height
      };
    });
    expect(sizes.score).toBe('52px');
    expect(sizes.total).toBe('26px');
    expect(sizes.pct).toBe('13px');
    expect(sizes.dir).toBe('ltr');
    expect(sizes.goalH).toBe('8px');

    const score = parseInt(await page.locator('.res-ring-score').textContent(), 10);
    const totalText = await page.locator('.res-ring-total').textContent();
    expect(totalText).toBe('/11');
    const pct = parseInt(await page.locator('.res-ring-pct').textContent(), 10);
    expect(pct).toBe(Math.round((score / 11) * 100));
    const okChip = (await page.locator('.res-chip-ok').textContent()).trim();
    const badChip = (await page.locator('.res-chip-bad').textContent()).trim();
    expect(okChip).toBe(score + ' صحيحة');
    expect(badChip).toBe((11 - score) + ' تحتاج مراجعة');
    await expect(page.locator('#retryQuiz')).toBeVisible();
    await expect(page.locator('.res-goal-head')).toContainText('هدف اليوم');
    expect(await noOverflow(page, 360)).toBe(true);
    expect(problems).toEqual([]);
  });

  test('top bar: 48px close, 6px bar, tabular counter advances; 640px desktop column', async ({ page }) => {
    const problems = watch(page);
    await seed(page.context());
    await page.setViewportSize({ width: 360, height: 740 });
    await boot(page);
    await go(page, { screen: 'exercise', catId: 'milch', mode: 'quiz' });

    const close = await page.locator('.ex-close').boundingBox();
    expect(Math.round(close.width)).toBe(48);
    expect(Math.round(close.height)).toBe(48);
    await expect(page.locator('.ex-close')).toHaveAttribute('aria-label', /.+/);
    const barH = await page.locator('.ex-progress').evaluate(el => getComputedStyle(el).height);
    expect(barH).toBe('6px');
    const countStyle = await page.locator('.ex-count').evaluate(el => {
      const s = getComputedStyle(el);
      return { size: s.fontSize, numeric: s.fontVariantNumeric };
    });
    expect(countStyle.size).toBe('13px');
    expect(countStyle.numeric).toContain('tabular-nums');
    await expect(page.locator('.ex-count')).toHaveText(/^\d+ \/ \d+$/);
    const first = await page.locator('.ex-count').textContent();
    const width1 = await page.locator('.ex-progress span').evaluate(el => parseFloat(el.style.width));
    const pad = await page.evaluate(() => getComputedStyle(document.body).paddingLeft);
    expect(pad).toBe('24px');

    await page.locator('#qzone .opt').first().click();
    await page.waitForSelector('#nextBtn.show');
    await page.click('#nextBtn');
    await page.waitForTimeout(120);
    const second = await page.locator('.ex-count').textContent();
    const width2 = await page.locator('.ex-progress span').evaluate(el => parseFloat(el.style.width));
    expect(first).toBe('1 / 11');
    expect(width1).toBe(9);
    expect(second).toBe('2 / 11');
    expect(width2).toBe(18);

    await page.setViewportSize({ width: 1280, height: 900 });
    const maxW = await page.evaluate(() => getComputedStyle(document.querySelector('.wrap')).maxWidth);
    expect(maxW).toBe('640px');
    expect(await noOverflow(page, 1280)).toBe(true);
    expect(problems).toEqual([]);
  });

  test('account sub-screens: one plain card, no emoji headings, ids kept', async ({ page }) => {
    const problems = watch(page);
    await seed(page.context());
    await page.setViewportSize({ width: 360, height: 740 });
    await boot(page);
    await fakeSync(page, 'out');

    const subs = ['goal', 'voice', 'backup', 'sync', 'about'];
    for (const sub of subs) {
      await go(page, { screen: 'account', accountSub: sub });
      await expect(page.locator('.b5-sub')).toHaveCount(1);
      const card = await page.locator('.b5-sub').evaluate(el => {
        const s = getComputedStyle(el);
        return { bg: s.backgroundColor, bw: s.borderTopWidth, radius: s.borderTopLeftRadius };
      });
      expect(card.bg).toBe('rgb(255, 255, 255)');
      expect(card.bw).toBe('1px');
      expect(card.radius).toBe('12px');
      const titles = await page.locator('.b5-sub .b5-box-title').allTextContents();
      for (const t of titles) expect(t).not.toMatch(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}]/u);
      const text = await page.locator('.b5-sub').innerText();
      expect(text).not.toMatch(/[☁⚠✅🔒📅ℹ🌐]/);
      expect(await noOverflow(page, 360)).toBe(true);
    }

    await go(page, { screen: 'account', accountSub: 'goal' });
    await expect(page.locator('.b5-goal-list [data-action="set-daily-goal"]')).toHaveCount(4);
    await go(page, { screen: 'account', accountSub: 'voice' });
    await expect(page.locator('#voiceSelect')).toBeVisible();
    await expect(page.locator('#voiceTestBtn')).toBeVisible();
    await expect(page.locator('#voiceStatusMsg')).toBeVisible();
    await go(page, { screen: 'account', accountSub: 'backup' });
    await expect(page.locator('#exportBtnStats')).toBeVisible();
    await expect(page.locator('#importBtnStats')).toBeVisible();
    await go(page, { screen: 'account', accountSub: 'sync' });
    await expect(page.locator('#syncSignInBtn')).toBeVisible();
    await expect(page.locator('#syncBox')).toHaveCount(1);
    await go(page, { screen: 'account', accountSub: 'about' });
    await expect(page.locator('.b5-about-name')).toHaveText('Kanz');

    await fakeSync(page, 'in');
    await go(page, { screen: 'account', accountSub: 'sync' });
    await expect(page.locator('#syncNowBtn')).toBeVisible();
    await expect(page.locator('#syncNowBtn')).toHaveClass(/sync-btn-primary/);
    await expect(page.locator('#syncSignOutBtn')).toBeVisible();
    await expect(page.locator('#syncDeleteBtn')).toBeVisible();
    expect(await noOverflow(page, 360)).toBe(true);
    expect(problems).toEqual([]);
  });

  test('home: plural line under the German word when the word has one', async ({ page }) => {
    const problems = watch(page);
    await page.context().addInitScript(() => {
      const RealDate = Date;
      const fixed = new RealDate('2026-12-05T12:00:00Z').getTime();
      class FakeDate extends RealDate {
        constructor(...args) { if (args.length) super(...args); else super(fixed); }
        static now() { return fixed; }
      }
      window.Date = FakeDate;
    });
    await seed(page.context());
    await page.setViewportSize({ width: 360, height: 740 });
    await boot(page);
    await expect(page.locator('.word-de')).toContainText('Ellbogen');
    const plural = page.locator('.word-plural');
    await expect(plural).toBeVisible();
    await expect(plural).toContainText('الجمع:');
    await expect(plural.locator('.de')).toHaveText('die Ellbogen');
    const styles = await page.evaluate(() => {
      const label = getComputedStyle(document.querySelector('.word-plural-label'));
      const de = getComputedStyle(document.querySelector('.word-plural .de'));
      return {
        labelFont: label.fontFamily,
        labelSize: label.fontSize,
        deFont: de.fontFamily,
        deSize: de.fontSize,
        deWeight: de.fontWeight,
        deDir: de.direction
      };
    });
    expect(styles.labelFont).toContain('IBM Plex Sans Arabic');
    expect(styles.deFont).toContain('IBM Plex Sans');
    expect(styles.labelSize).toBe('14px');
    expect(styles.deSize).toBe('14px');
    expect(styles.deWeight).toBe('500');
    expect(styles.deDir).toBe('ltr');
    await expect(page.locator('.word-ar')).toBeVisible();
    await expect(page.locator('.word-sentence')).toBeVisible();
    expect(await noOverflow(page, 360)).toBe(true);
    expect(problems).toEqual([]);
  });

  test('no console/page/HTTP errors and no horizontal overflow across the screens', async ({ page }) => {
    const problems = watch(page);
    await seed(page.context());
    await page.setViewportSize({ width: 360, height: 740 });
    await boot(page);
    const screens = [
      { screen: 'home' },
      { screen: 'flashcards', catId: 'obst' },
      { screen: 'exercise', catId: 'obst', mode: 'mcq' },
      { screen: 'exercise', catId: 'obst', mode: 'written' },
      { screen: 'exercise', catId: 'obst', mode: 'listen' },
      { screen: 'exercise', catId: 'obst', mode: 'article' },
      { screen: 'exercise', catId: 'obst', mode: 'plural' },
      { screen: 'exercise', catId: 'milch', mode: 'quiz' },
      { screen: 'exercise', mode: 'srsReview' },
      { screen: 'exercise', mode: 'globalMcq' },
      { screen: 'exercise', mode: 'diffMcq' },
      { screen: 'exercise', mode: 'starredReview' },
      { screen: 'exercise', mode: 'conj' },
      { screen: 'account', accountSub: 'goal' },
      { screen: 'account', accountSub: 'voice' },
      { screen: 'account', accountSub: 'backup' },
      { screen: 'account', accountSub: 'sync' },
      { screen: 'account', accountSub: 'about' }
    ];
    for (const width of [360, 1280]) {
      await page.setViewportSize({ width, height: width === 360 ? 740 : 900 });
      for (const view of screens) {
        await go(page, view);
        expect(await noOverflow(page, width), width + ' ' + JSON.stringify(view)).toBe(true);
      }
    }
    expect(problems).toEqual([]);
  });
});
