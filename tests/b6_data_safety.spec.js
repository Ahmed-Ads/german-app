// @ts-check
const { test, expect } = require('@playwright/test');

/**
 * Phase B6 - data-safety proof.
 *
 * Runs a full section quiz, a full flashcard session and a full written session
 * on a seeded state, then checks:
 *  - the localStorage key set did not change (no new persisted data);
 *  - stats keys, daily goal and value shapes did not change;
 *  - the sync payload top-level keys and types are the same before and after
 *    and equal the HEAD payload keys (sync/merge_policy.js is unchanged).
 */
const APP_URL = process.env.APP_URL || 'http://localhost:8000/';
const TODAY = (() => {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
})();
const PROGRESS = {
  obst: {
    mcq: { unlocked: 31, counts: { 'obst.apfel': 10 }, coreAcked: true },
    written: { unlocked: 31, counts: { 'obst.apfel': 10 }, coreAcked: true },
    article: { unlocked: 31, counts: { 'obst.apfel': 8 }, coreAcked: true }
  },
  milch: {}
};
const STATS = { lastDate: TODAY, current: 4, longest: 9, totalAnswered: 120, totalCorrect: 102, todayCount: 7 };
const SRS = { 'obst.apfel': { box: 2, lastDate: '2026-11-29', nextDate: TODAY } };
const STARRED = ['obst.apfel'];
const EXPECTED_LOCAL_KEYS = ['dailyGoal', 'progress', 'srs', 'starred', 'stats'];
const EXPECTED_PAYLOAD_KEYS = ['dailyGoal', 'dataVersion', 'progress', 'schemaVersion', 'srs', 'starred', 'stats', 'updatedAt'];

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
      // Pre-existing voice-warning flags (not B6 data): mark them as already
      // shown so speech in a headless browser cannot add a key mid-test.
      localStorage.setItem('deutsch_no_male_warned_v1', '1');
      localStorage.setItem('deutsch_offline_voice_warned_v1', '1');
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

async function snapshot(page) {
  return page.evaluate(() => {
    const raw = {};
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      raw[k] = localStorage.getItem(k);
    }
    const parse = (k) => { try { return JSON.parse(raw[k]); } catch (e) { return null; } };
    const progress = parse('german-arabic-progress-v1');
    const stats = parse('german-arabic-stats-v1');
    const srs = parse('deutsch_srs_v1');
    const starred = parse('deutsch_starred_v1');
    const local = (window.syncManager && window.syncManager.localStateProvider)
      ? window.syncManager.localStateProvider.getLocalData() : null;
    const payload = (local && window.SyncMergePolicy)
      ? window.SyncMergePolicy.createCloudPayload(local) : null;
    return {
      keys: Object.keys(raw).sort(),
      statsKeys: stats ? Object.keys(stats).sort() : [],
      progressTop: progress ? Object.keys(progress).sort() : [],
      progressTypes: progress ? Object.keys(progress).sort().map(k => [k, typeof progress[k]]) : [],
      srsIsObject: !!srs && typeof srs === 'object' && !Array.isArray(srs),
      starredIsArray: Array.isArray(starred),
      goal: raw['deutsch_daily_goal_v1'],
      localKeys: local ? Object.keys(local).sort() : [],
      payloadKeys: payload ? Object.keys(payload).sort() : [],
      payloadTypes: payload ? Object.keys(payload).sort().map(k => [k, Array.isArray(payload[k]) ? 'array' : typeof payload[k]]) : []
    };
  });
}

async function go(page, view) {
  await page.evaluate(v => window.go(v), view);
  await page.waitForTimeout(140);
}

async function runQuiz(page) {
  for (let i = 0; i < 20; i++) {
    if (await page.$('.done-card')) return;
    await page.locator('#qzone .opt').first().click();
    await page.waitForSelector('#nextBtn.show');
    await page.click('#nextBtn');
    await page.waitForTimeout(80);
  }
  throw new Error('quiz did not finish');
}

async function runFlashcards(page) {
  for (let i = 0; i < 20; i++) {
    if (await page.$('.done-card')) return;
    await page.click('#fcKnowBtn');
    await page.waitForTimeout(80);
  }
  throw new Error('flashcards did not finish');
}

async function answerWrittenCorrectly(page) {
  const answer = await page.evaluate(() => {
    const q = document.querySelector('#qzone .qmain');
    const text = q ? q.textContent.trim() : '';
    const cat = CATEGORIES.find(c => c.id === 'milch');
    const w = cat ? cat.words.find(x => x.ar === text) : null;
    if (!w) return null;
    return (w.a ? w.a + ' ' : '') + w.n;
  });
  expect(answer).not.toBeNull();
  await page.fill('#wIn', answer);
  await page.click('#wSub');
  await page.waitForSelector('#nextBtn.show');
}

test('data safety: keys, shapes and sync payload keys unchanged after quiz, flashcards and written', async ({ page }) => {
  const problems = watch(page);
  await seed(page.context());
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto(APP_URL, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.go === 'function');
  await page.waitForTimeout(200);

  const before = await snapshot(page);
  expect(before.localKeys).toEqual(EXPECTED_LOCAL_KEYS);
  expect(before.payloadKeys).toEqual(EXPECTED_PAYLOAD_KEYS);

  await go(page, { screen: 'exercise', catId: 'milch', mode: 'quiz' });
  await runQuiz(page);
  await go(page, { screen: 'flashcards', catId: 'milch' });
  await runFlashcards(page);
  await go(page, { screen: 'exercise', catId: 'milch', mode: 'written' });
  await answerWrittenCorrectly(page);
  await page.waitForTimeout(900);

  const after = await snapshot(page);
  expect(after.keys).toEqual(before.keys);
  expect(after.statsKeys).toEqual(before.statsKeys);
  expect(after.progressTop).toEqual(before.progressTop);
  expect(after.progressTypes).toEqual(before.progressTypes);
  expect(after.srsIsObject).toBe(true);
  expect(after.starredIsArray).toBe(true);
  expect(after.goal).toBe(before.goal);
  expect(after.localKeys).toEqual(EXPECTED_LOCAL_KEYS);
  expect(after.payloadKeys).toEqual(before.payloadKeys);
  expect(after.payloadKeys).toEqual(EXPECTED_PAYLOAD_KEYS);
  expect(after.payloadTypes).toEqual(before.payloadTypes);
  expect(problems).toEqual([]);
});
