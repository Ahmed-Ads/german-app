/**
 * tests/engine_characterization.test.js
 *
 * Behavioural safety net for the learning engine currently in index.html.
 * Replays the 2,000 seeded learner sessions recorded by tools/gen_engine_traces.js
 * (tests/fixtures/engine_traces.json) through the REAL production functions
 * loaded by tests/helpers/engine-harness.js and requires every state hash and
 * every pool/queue checkpoint hash to match the golden trace.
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
  HASH_CHARS
} from './helpers/engine-harness.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FIXTURE_PATH = path.join(__dirname, 'fixtures', 'engine_traces.json');
const MAX_FIXTURE_BYTES = 2 * 1024 * 1024;

const rawFixture = fs.readFileSync(FIXTURE_PATH, 'utf8');
const fixture = JSON.parse(rawFixture);

const HASH_RE = new RegExp('^[0-9a-f]{' + HASH_CHARS + '}$');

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
  return mismatches;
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
    expect(fixture.version).toBe(1);
    expect(fixture.hashAlgo).toBe('sha256');
    expect(fixture.hashChars).toBe(HASH_CHARS);
    expect(fixture.startDate).toBe('2026-01-15');
    expect(fixture.sessions).toBeGreaterThanOrEqual(2000);
    expect(Array.isArray(fixture.traces)).toBe(true);
    expect(fixture.traces.length).toBe(fixture.sessions);
    const seeds = new Set();
    for (const trace of fixture.traces) {
      expect(Number.isInteger(trace.seed)).toBe(true);
      seeds.add(trace.seed);
      expect(trace.ops.length).toBeGreaterThan(0);
      expect(trace.state.length).toBe(trace.ops.length);
      for (const h of trace.state) expect(HASH_RE.test(h)).toBe(true);
      for (const key of Object.keys(trace.pools)) {
        const idx = Number(key);
        expect(Number.isInteger(idx) && idx >= 0 && idx < trace.ops.length).toBe(true);
        expect(HASH_RE.test(trace.pools[key])).toBe(true);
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
      writtenEval: 0, unfinished: 0
    };
    for (const trace of fixture.traces) {
      for (const op of trace.ops) {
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
  });
});

describe('engine characterization replay (golden traces)', () => {
  it('replays 2,000 seeded learner sessions and matches every state and pool hash', async () => {
    let stepsChecked = 0;
    let poolsChecked = 0;
    const failures = [];
    for (let t = 0; t < fixture.traces.length; t++) {
      const trace = fixture.traces[t];
      const replayed = await replaySession({ seed: trace.seed, ops: trace.ops });
      const mismatches = compareReplay(trace, replayed);
      if (mismatches.length > 0) {
        failures.push('session #' + t + ' (seed ' + trace.seed + '): ' + mismatches.join('; '));
        if (failures.length >= 5) break;
      }
      stepsChecked += trace.state.length;
      poolsChecked += Object.keys(trace.pools).length;
    }
    expect(failures, failures.join('\n')).toEqual([]);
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
      fnPatches: [{
        from: 'setWordCount(catId, mode, idx, Math.min(th, cur + 1));',
        to: 'setWordCount(catId, mode, idx, Math.min(th, cur + 2));'
      }]
    });
    expect(res.mismatchedSessions).toBeGreaterThan(0);
  }, 120000);
});
