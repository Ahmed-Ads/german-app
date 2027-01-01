/**
 * tests/engine_characterization.test.js
 *
 * Behavioural safety net for the learning engine currently in index.html.
 * Replays the 2,000 seeded learner sessions recorded by tools/gen_engine_traces.js
 * (tests/fixtures/engine_traces.json, v2) through the REAL production functions
 * loaded by tests/helpers/engine-harness.js and requires every state hash,
 * pool/queue checkpoint hash, sync notification log, ordered storage write/remove
 * log and ensureProgress read-with-write seed log to match the golden trace.
 *
 * The mutation self-tests at the bottom replay a throw-away copy of the engine
 * with one changed constant / one changed line of logic and prove the golden
 * hashes FAIL, so a silent behaviour change cannot pass this suite.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { describe, it, expect } from 'vitest';
import {
  replaySession,
  diffStateObjects,
  createEnv,
  emptyStepEffects,
  encodeNotifyEvents,
  hashStoredValue,
  decodeNotifyLog,
  decodeStorageLog,
  decodeSeedLog,
  DEFAULT_NOW_MS,
  HASH_CHARS,
  VALUE_HASH_CHARS,
  SYNC_HOOK_TOKENS,
  STORAGE_EVENT_CODES,
  STORAGE_KEY_TOKENS,
  SEED_MODE_TOKENS
} from './helpers/engine-harness.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FIXTURE_PATH = path.join(__dirname, 'fixtures', 'engine_traces.json');
const MAX_FIXTURE_BYTES = 2 * 1024 * 1024;

const rawFixture = fs.readFileSync(FIXTURE_PATH, 'utf8');
const fixture = JSON.parse(rawFixture);

const HASH_RE = new RegExp('^[0-9a-f]{' + HASH_CHARS + '}$');

function compareStepLog(mismatches, label, golden, actual, ops) {
  if (!Array.isArray(golden)) {
    mismatches.push(label + ' golden log missing');
    return;
  }
  if (!Array.isArray(actual) || actual.length !== golden.length) {
    mismatches.push(label + ' step count ' + (Array.isArray(actual) ? actual.length : 'missing') + ' != ' + golden.length);
    return;
  }
  for (let i = 0; i < golden.length; i++) {
    if (actual[i] !== golden[i]) {
      mismatches.push('step ' + i + ' (' + ops[i] + '): ' + label + ' ' + JSON.stringify(actual[i]) + ' != ' + JSON.stringify(golden[i]));
      if (mismatches.length >= 5) break;
    }
  }
}

function compareReplay(trace, replayed) {
  const mismatches = [];
  if (replayed.stateHashes.length !== trace.state.length) {
    mismatches.push('step count ' + replayed.stateHashes.length + ' != ' + trace.state.length);
    return mismatches;
  }
  for (let i = 0; i < trace.state.length; i++) {
    if (replayed.stateHashes[i] !== trace.state[i]) {
      mismatches.push('step ' + i + ' (' + trace.ops[i] + '): ' + replayed.stateHashes[i] + ' != ' + trace.state[i]);
      if (mismatches.length >= 5) break;
    }
  }
  const goldenPoolKeys = Object.keys(trace.pools).map(Number).sort((a, b) => a - b);
  const replayedPoolKeys = Object.keys(replayed.poolHashes).map(Number).sort((a, b) => a - b);
  if (goldenPoolKeys.join(',') !== replayedPoolKeys.join(',')) {
    mismatches.push('checkpoint indices ' + replayedPoolKeys.join(',') + ' != ' + goldenPoolKeys.join(','));
  } else {
    for (const idx of goldenPoolKeys) {
      if (replayed.poolHashes[idx] !== trace.pools[idx]) {
        mismatches.push('pool checkpoint ' + idx + ': ' + replayed.poolHashes[idx] + ' != ' + trace.pools[idx]);
        if (mismatches.length >= 5) break;
      }
    }
  }
  compareStepLog(mismatches, 'notify', trace.notify, replayed.notify, trace.ops);
  compareStepLog(mismatches, 'storage', trace.storage, replayed.storage, trace.ops);
  compareStepLog(mismatches, 'seeds', trace.seeds, replayed.seeds, trace.ops);
  return mismatches;
}

const MAX_REPORTED_SESSIONS = 20;

function diffStepLog(golden, actual) {
  if (!Array.isArray(golden) || !Array.isArray(actual) || golden.length !== actual.length) {
    return { steps: [], lengthMismatch: { actual: Array.isArray(actual) ? actual.length : null, golden: Array.isArray(golden) ? golden.length : null } };
  }
  const steps = [];
  for (let i = 0; i < golden.length; i++) {
    if (golden[i] !== actual[i]) steps.push(i);
  }
  return { steps, lengthMismatch: null };
}

/** Full (uncapped) diff between a golden trace and a replay. */
function diffReplay(trace, replayed) {
  const stateSteps = [];
  const poolSteps = [];
  let lengthMismatch = null;
  if (replayed.stateHashes.length !== trace.state.length) {
    lengthMismatch = { actual: replayed.stateHashes.length, golden: trace.state.length };
  } else {
    for (let i = 0; i < trace.state.length; i++) {
      if (replayed.stateHashes[i] !== trace.state[i]) stateSteps.push(i);
    }
  }
  const goldenPoolKeys = Object.keys(trace.pools).map(Number).sort((a, b) => a - b);
  const replayedPoolKeys = Object.keys(replayed.poolHashes).map(Number).sort((a, b) => a - b);
  if (goldenPoolKeys.join(',') !== replayedPoolKeys.join(',')) {
    poolSteps.push('indices ' + replayedPoolKeys.join(',') + ' != ' + goldenPoolKeys.join(','));
  } else {
    for (const idx of goldenPoolKeys) {
      if (replayed.poolHashes[idx] !== trace.pools[idx]) poolSteps.push(idx);
    }
  }
  const notify = diffStepLog(trace.notify, replayed.notify);
  const storage = diffStepLog(trace.storage, replayed.storage);
  const seeds = diffStepLog(trace.seeds, replayed.seeds);
  return {
    stateSteps,
    poolSteps,
    lengthMismatch,
    notifySteps: notify.steps,
    storageSteps: storage.steps,
    seedSteps: seeds.steps,
    effectLengthMismatch: [notify.lengthMismatch, storage.lengthMismatch, seeds.lengthMismatch].filter(Boolean)
  };
}

/**
 * Decoded diagnostics for the first failing session. The golden fixture stores
 * one-way hashes, so the "old" side is shown as its hash; the "new" side is
 * decoded to readable JSON. When the legacy host-local-noon clock differs from
 * the hermetic pinned clock, a field-level diff against that legacy clock is
 * added because that was the historical source of host-timezone leakage.
 */
async function firstFailureDiagnostics(first) {
  const lines = [];
  const { index, trace, diff, replayed } = first;
  const stateStep = diff.stateSteps.length ? diff.stateSteps[0] : null;
  const allStepIndices = [
    ...diff.stateSteps,
    ...diff.notifySteps,
    ...diff.storageSteps,
    ...diff.seedSteps
  ].filter((v) => Number.isInteger(v));
  const firstStep = allStepIndices.length ? Math.min(...allStepIndices) : null;
  const pool = diff.poolSteps.length ? diff.poolSteps[0] : null;
  lines.push('First failure: session #' + index + ' (seed ' + trace.seed + ')' +
    (firstStep === null ? '' : ', first step ' + firstStep + ' (' + trace.ops[firstStep] + ')') +
    (pool === null ? '' : ', first pool checkpoint ' + pool));
  if (diff.lengthMismatch) {
    lines.push('  state hash count: replayed ' + diff.lengthMismatch.actual + ' != golden ' + diff.lengthMismatch.golden);
  }
  for (const entry of diff.effectLengthMismatch) {
    lines.push('  effect log count: replayed ' + entry.actual + ' != golden ' + entry.golden);
  }
  if (diff.notifySteps.length) {
    const i = diff.notifySteps[0];
    lines.push('  notify mismatch step ' + i + ' (' + trace.ops[i] + '): golden=' + JSON.stringify(trace.notify[i]) + ' replayed=' + JSON.stringify(replayed.notify[i]));
  }
  if (diff.storageSteps.length) {
    const i = diff.storageSteps[0];
    lines.push('  storage mismatch step ' + i + ' (' + trace.ops[i] + '): golden=' + JSON.stringify(trace.storage[i]) + ' replayed=' + JSON.stringify(replayed.storage[i]));
  }
  if (diff.seedSteps.length) {
    const i = diff.seedSteps[0];
    lines.push('  seeds mismatch step ' + i + ' (' + trace.ops[i] + '): golden=' + JSON.stringify(trace.seeds[i]) + ' replayed=' + JSON.stringify(replayed.seeds[i]));
  }
  if (stateStep === null) return lines;
  const captured = await replaySession({ seed: trace.seed, ops: trace.ops, captureStates: true });
  const newState = captured.states[stateStep];
  lines.push('  golden (old) hash: ' + trace.state[stateStep]);
  lines.push('  replayed (new) hash: ' + captured.stateHashes[stateStep]);
  lines.push('  decoded replayed (new) state:');
  lines.push(JSON.stringify(newState, null, 2));
  const legacyNowMs = new Date(2026, 0, 15, 12, 0, 0).getTime();
  if (legacyNowMs !== DEFAULT_NOW_MS) {
    const legacy = await replaySession({ seed: trace.seed, ops: trace.ops, startNowMs: legacyNowMs, captureStates: true });
    const fieldDiff = diffStateObjects(newState, legacy.states[stateStep]);
    if (fieldDiff.length > 0) {
      lines.push('  decoded diff vs legacy host-local-noon clock (' + new Date(legacyNowMs).toISOString() + '):');
      for (const entry of fieldDiff.slice(0, 20)) {
        lines.push('    ' + entry.path + ': new=' + JSON.stringify(entry.a) + ' legacy=' + JSON.stringify(entry.b));
      }
    }
  }
  return lines;
}

async function countMismatchedSessions(traces, mutation) {
  let mismatchedSessions = 0;
  let mismatchedHashes = 0;
  for (const trace of traces) {
    const replayed = await replaySession({ seed: trace.seed, ops: trace.ops, mutation });
    const mismatches = compareReplay(trace, replayed);
    if (mismatches.length > 0) {
      mismatchedSessions++;
      mismatchedHashes += mismatches.length;
    }
  }
  return { mismatchedSessions, mismatchedHashes };
}

describe('engine characterization traces (fixture shape)', () => {
  it('fixture exists, is under 2 MB and contains at least 2,000 seeded sessions', () => {
    const bytes = Buffer.byteLength(rawFixture, 'utf8');
    expect(bytes).toBeLessThanOrEqual(MAX_FIXTURE_BYTES);
    expect(fixture.version).toBe(2);
    expect(fixture.hashAlgo).toBe('sha256');
    expect(fixture.hashChars).toBe(HASH_CHARS);
    expect(fixture.startDate).toBe('2026-01-15');
    expect(fixture.valueHashChars).toBe(VALUE_HASH_CHARS);
    expect(fixture.notifyHookTokens).toEqual(SYNC_HOOK_TOKENS);
    expect(fixture.storageKeyTokens).toEqual(STORAGE_KEY_TOKENS);
    expect(fixture.seedModeTokens).toEqual(SEED_MODE_TOKENS);
    expect(fixture.storageEventCodes).toEqual(Object.fromEntries(
      Object.entries(STORAGE_EVENT_CODES).map(([code, meta]) => [code, meta.target + '.' + meta.op])
    ));
    expect(Array.isArray(fixture.seedCategoryOrder)).toBe(true);
    expect(fixture.seedCategoryOrder.length).toBeGreaterThan(0);
    expect(fixture.sessions).toBeGreaterThanOrEqual(2000);
    expect(Array.isArray(fixture.traces)).toBe(true);
    expect(fixture.traces.length).toBe(fixture.sessions);
    const seeds = new Set();
    for (const trace of fixture.traces) {
      expect(Number.isInteger(trace.seed)).toBe(true);
      seeds.add(trace.seed);
      expect(trace.ops.length).toBeGreaterThan(0);
      expect(trace.state.length).toBe(trace.ops.length);
      expect(Array.isArray(trace.notify)).toBe(true);
      expect(Array.isArray(trace.storage)).toBe(true);
      expect(Array.isArray(trace.seeds)).toBe(true);
      expect(trace.notify.length).toBe(trace.ops.length);
      expect(trace.storage.length).toBe(trace.ops.length);
      expect(trace.seeds.length).toBe(trace.ops.length);
      for (const h of trace.state) expect(HASH_RE.test(h)).toBe(true);
      for (const key of Object.keys(trace.pools)) {
        const idx = Number(key);
        expect(Number.isInteger(idx) && idx >= 0 && idx < trace.ops.length).toBe(true);
        expect(HASH_RE.test(trace.pools[key])).toBe(true);
      }
      for (let i = 0; i < trace.ops.length; i++) {
        decodeNotifyLog(trace.notify[i]);
        decodeStorageLog(trace.storage[i]);
        decodeSeedLog(trace.seeds[i], fixture.seedCategoryOrder);
      }
    }
    expect(seeds.size).toBe(fixture.traces.length);
  });

  it('exercises every required operation family', () => {
    const stats = {
      modes: new Set(),
      answer: 0, targetedAnswer: 0, flashcard: 0, srsReview: 0, skip: 0, wordCount: 0, coreAck: 0,
      reinforce: 0, star: 0, masteredSet: 0, restore: new Set(),
      dayGap: new Set(), goal: 0, exState: 0, reload: 0, poolCheckpoints: 0,
      writtenEval: 0, unfinished: 0,
      notifyCalls: 0, notifySteps: 0, notifyByHook: {}, storageWrites: 0, storageRemoves: 0,
      storageClears: 0, storageTargets: new Set(), storageKeys: new Set(), seedEvents: 0, seedSteps: 0
    };
    for (const trace of fixture.traces) {
      for (let stepIndex = 0; stepIndex < trace.ops.length; stepIndex++) {
        const op = trace.ops[stepIndex];
        const parsedNotify = decodeNotifyLog(trace.notify[stepIndex]);
        for (const hook of Object.keys(parsedNotify.counts)) {
          stats.notifyCalls += parsedNotify.counts[hook];
          stats.notifyByHook[hook] = (stats.notifyByHook[hook] || 0) + parsedNotify.counts[hook];
        }
        if (parsedNotify.order.length) stats.notifySteps++;
        for (const ev of decodeStorageLog(trace.storage[stepIndex])) {
          stats.storageTargets.add(ev.target);
          if (ev.key !== undefined) stats.storageKeys.add(ev.key);
          if (ev.op === 'set' || ev.op === 'setItem') stats.storageWrites++;
          else if (ev.op === 'remove' || ev.op === 'removeItem') stats.storageRemoves++;
          else if (ev.op === 'clear') stats.storageClears++;
        }
        const seeded = decodeSeedLog(trace.seeds[stepIndex], fixture.seedCategoryOrder);
        if (seeded.length) stats.seedSteps++;
        stats.seedEvents += seeded.length;
        const parts = op.split('|');
        switch (parts[0]) {
          case 'A':
            stats.modes.add(parts[1]);
            stats.answer++;
            if (parts[1] === 'written') stats.writtenEval++;
            break;
          case 'Q':
            stats.modes.add(parts[1]);
            stats.answer++;
            stats.targetedAnswer++;
            if (parts[1] === 'written') stats.writtenEval++;
            break;
          case 'F': stats.flashcard++; break;
          case 'V': stats.srsReview++; break;
          case 'K': stats.skip++; break;
          case 'W': stats.wordCount++; break;
          case 'C': stats.coreAck++; break;
          case 'R': stats.reinforce++; break;
          case 'S': stats.star++; break;
          case 'U': stats.masteredSet++; break;
          case 'r': stats.restore.add(parts[2]); break;
          case 'D': stats.dayGap.add(Number(parts[1])); break;
          case 'G': stats.goal++; break;
          case 'E': stats.exState++; break;
          case 'L': stats.reload++; break;
          default: stats.unfinished++;
        }
      }
      stats.poolCheckpoints += Object.keys(trace.pools).length;
    }
    for (const mode of ['mcq', 'written', 'article', 'plural', 'listen', 'conj']) {
      expect(stats.modes.has(mode), 'missing mode ' + mode).toBe(true);
    }
    expect(stats.unfinished).toBe(0);
    expect(stats.answer).toBeGreaterThan(1000);
    expect(stats.targetedAnswer).toBeGreaterThan(500);
    expect(stats.flashcard).toBeGreaterThan(100);
    expect(stats.srsReview).toBeGreaterThan(100);
    expect(stats.skip).toBeGreaterThan(50);
    expect(stats.wordCount).toBeGreaterThan(50);
    expect(stats.coreAck).toBeGreaterThan(10);
    expect(stats.reinforce).toBeGreaterThan(50);
    expect(stats.star).toBeGreaterThan(100);
    expect(stats.masteredSet).toBeGreaterThan(50);
    expect(stats.restore.has('0')).toBe(true);
    expect(stats.restore.has('1')).toBe(true);
    expect(stats.restore.has('2')).toBe(true);
    expect(stats.dayGap.has(1)).toBe(true);
    expect(stats.dayGap.has(7)).toBe(true);
    expect(stats.goal).toBeGreaterThan(20);
    expect(stats.exState).toBeGreaterThan(10);
    expect(stats.reload).toBeGreaterThan(300);
    expect(stats.poolCheckpoints).toBeGreaterThan(3000);
    expect(stats.notifyCalls).toBeGreaterThan(30000);
    expect(stats.notifySteps).toBeGreaterThan(15000);
    expect(stats.notifyByHook.notifyChange).toBe(stats.notifyCalls);
    expect(stats.storageWrites).toBeGreaterThan(30000);
    expect(stats.storageTargets.has('appStorage')).toBe(true);
    expect(stats.storageTargets.has('window.storage')).toBe(true);
    expect(stats.storageKeys.has('german-arabic-progress-v1')).toBe(true);
    expect(stats.storageKeys.has('german-arabic-stats-v1')).toBe(true);
    expect(stats.storageKeys.has('deutsch_starred_v1')).toBe(true);
    expect(stats.storageKeys.has('deutsch_srs_v1')).toBe(true);
    expect(stats.storageKeys.has('deutsch_daily_goal_v1')).toBe(true);
    expect(stats.storageKeys.has('deutsch_daily_goal_updated_at_v1')).toBe(true);
    expect(stats.seedEvents).toBeGreaterThan(10000);
    expect(stats.seedSteps).toBeGreaterThan(10000);
  });
});

describe('engine effect instrumentation (spies and encoding)', () => {
  it('captures notify order, appStorage/localStorage writes and removes, and ensureProgress seeds', () => {
    const env = createEnv({ seed: 7 });
    const effects = emptyStepEffects();
    env.setEffects(effects);
    const catId = env.categories[0].id;
    env.sandbox.syncManager.notifyChange();
    env.sandbox.syncManager.notifyChange();
    env.sandbox.appStorage.set(env.keys.PROGRESS_KEY, '{"x":1}');
    env.sandbox.appStorage.set(env.keys.PROGRESS_KEY, '{"x":2}');
    env.sandbox.appStorage.remove(env.keys.PROGRESS_KEY);
    env.sandbox.localStorage.setItem('deutsch_sync_enabled', '1');
    env.sandbox.localStorage.removeItem('deutsch_sync_enabled');
    env.call('ensureProgress', catId, 'mcq');

    const notify = encodeNotifyEvents(effects.notify);
    expect(notify).toBe('nn');
    expect(decodeNotifyLog(notify)).toEqual({
      order: ['notifyChange', 'notifyChange'],
      counts: { notifyChange: 2 }
    });
    const events = decodeStorageLog(effects.storage.join(','));
    expect(events.map((e) => [e.target, e.op, e.key])).toEqual([
      ['appStorage', 'set', env.keys.PROGRESS_KEY],
      ['appStorage', 'set', env.keys.PROGRESS_KEY],
      ['appStorage', 'remove', env.keys.PROGRESS_KEY],
      ['localStorage', 'setItem', 'deutsch_sync_enabled'],
      ['localStorage', 'removeItem', 'deutsch_sync_enabled']
    ]);
    expect(events[0].valueHash).toBe(hashStoredValue('{"x":1}'));
    expect(events[1].valueHash).toBe(hashStoredValue('{"x":2}'));
    expect(events[1].valueHash).not.toBe(events[0].valueHash);
    expect(decodeSeedLog(effects.seeds.join(','), env.categories.map((c) => c.id))).toEqual([{ catId, mode: 'mcq' }]);
  });
});

describe('engine characterization replay (golden traces)', () => {
  it('replays 2,000 seeded learner sessions and matches every state and pool hash', async () => {
    let stepsChecked = 0;
    let poolsChecked = 0;
    let failingSessions = 0;
    let failingSteps = 0;
    let failingPools = 0;
    let failingNotify = 0;
    let failingStorage = 0;
    let failingSeeds = 0;
    const perSession = [];
    let firstFailure = null;

    for (let t = 0; t < fixture.traces.length; t++) {
      const trace = fixture.traces[t];
      const replayed = await replaySession({ seed: trace.seed, ops: trace.ops });
      stepsChecked += trace.state.length;
      poolsChecked += Object.keys(trace.pools).length;
      const diff = diffReplay(trace, replayed);
      if (diff.lengthMismatch || diff.stateSteps.length > 0 || diff.poolSteps.length > 0 ||
          diff.notifySteps.length > 0 || diff.storageSteps.length > 0 || diff.seedSteps.length > 0 ||
          diff.effectLengthMismatch.length > 0) {
        failingSessions++;
        failingSteps += diff.stateSteps.length;
        failingPools += diff.poolSteps.length;
        failingNotify += diff.notifySteps.length;
        failingStorage += diff.storageSteps.length;
        failingSeeds += diff.seedSteps.length;
        const firstIndices = [
          ...diff.stateSteps,
          ...diff.notifySteps,
          ...diff.storageSteps,
          ...diff.seedSteps
        ].filter((v) => Number.isInteger(v));
        const firstStep = firstIndices.length ? Math.min(...firstIndices) : null;
        if (perSession.length < MAX_REPORTED_SESSIONS) {
          perSession.push({
            index: t,
            seed: trace.seed,
            firstStep,
            op: firstStep === null ? null : trace.ops[firstStep],
            stateDiffs: diff.stateSteps.length,
            poolDiffs: diff.poolSteps.length,
            notifyDiffs: diff.notifySteps.length,
            storageDiffs: diff.storageSteps.length,
            seedDiffs: diff.seedSteps.length
          });
        }
        if (firstFailure === null) firstFailure = { index: t, trace, diff, replayed };
      }
    }

    if (failingSessions > 0) {
      const lines = [
        'Engine replay mismatch: ' + failingSessions + '/' + fixture.traces.length + ' sessions, ' +
          failingSteps + '/' + stepsChecked + ' state steps, ' +
          failingPools + '/' + poolsChecked + ' pool checkpoints, ' +
          failingNotify + ' notify steps, ' + failingStorage + ' storage steps, ' + failingSeeds + ' seed steps.',
        'First differing step per session (showing up to ' + MAX_REPORTED_SESSIONS + ' of ' + failingSessions + '):'
      ];
      for (const item of perSession) {
        lines.push('  #' + item.index + ' seed ' + item.seed + ': ' +
          (item.firstStep === null ? 'no step diff' : 'step ' + item.firstStep + ' (' + item.op + ')') +
          '; ' + item.stateDiffs + ' state, ' + item.poolDiffs + ' pool, ' +
          item.notifyDiffs + ' notify, ' + item.storageDiffs + ' storage, ' + item.seedDiffs + ' seed diffs');
      }
      if (failingSessions > perSession.length) {
        lines.push('  ... ' + (failingSessions - perSession.length) + ' more failing sessions not listed');
      }
      lines.push(...await firstFailureDiagnostics(firstFailure));
      expect(failingSessions, lines.join('\n')).toBe(0);
    }
    expect(stepsChecked).toBeGreaterThan(15000);
    expect(poolsChecked).toBeGreaterThan(3000);
  }, 300000);
});

describe('engine characterization mutation self-test (throw-away logic copies)', () => {
  it('changing an SRS interval makes the golden replay fail', async () => {
    const subset = fixture.traces.slice(0, 25);
    const res = await countMismatchedSessions(subset, { srsIntervals: [1, 2, 7, 14, 30] });
    expect(res.mismatchedSessions).toBeGreaterThan(0);
  }, 120000);

  it('changing the unlock step makes the golden replay fail', async () => {
    const subset = fixture.traces.slice(0, 15);
    const res = await countMismatchedSessions(subset, { unlockStep: 4 });
    expect(res.mismatchedSessions).toBeGreaterThan(0);
  }, 120000);

  it('changing applyResult (cur + 1 -> cur + 2) makes the golden replay fail', async () => {
    const subset = fixture.traces.slice(0, 25);
    const res = await countMismatchedSessions(subset, {
      enginePatches: [{
        from: 'engine.commands.setWordCount(catId, mode, idx, Math.min(th, cur + 1));',
        to: 'engine.commands.setWordCount(catId, mode, idx, Math.min(th, cur + 2));'
      }]
    });
    expect(res.mismatchedSessions).toBeGreaterThan(0);
  }, 120000);
});
