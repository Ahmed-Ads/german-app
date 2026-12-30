#!/usr/bin/env node
/**
 * tools/gen_engine_traces.js
 * ==========================
 * Golden-trace generator for the learning engine characterization suite.
 *
 * WHAT IT DOES
 *   Replays 2,000 seeded random learner sessions against the CURRENT production
 *   engine functions (loaded from index.html via tests/helpers/app-source.js into
 *   fresh vm sandboxes by tests/helpers/engine-harness.js) and writes compact
 *   golden hashes to tests/fixtures/engine_traces.json. Re-running the generator
 *   must produce a byte-identical file (no timestamps, no unseeded randomness).
 *
 * FIXTURE FORMAT (tests/fixtures/engine_traces.json) - version 2
 *   {
 *     "version": 2,
 *     "sessions": 2000,
 *     "hashAlgo": "sha256",          // hex, truncated to "hashChars"
 *     "hashChars": 16,
 *     "startDate": "2026-01-15",     // fixed UTC clock 2026-01-15T10:00:00.000Z, advanced by D|n
 *     "checkpointNote": "...",       // where pool hashes are taken
 *     "effectNote": "...",           // per-step effect-log grammar
 *     "valueHashChars": 12,          // truncated sha256 of the exact stored String(value)
 *     "notifyHookTokens": { "notifyChange": "n" },
 *     "storageEventCodes": { ... },  // code -> target.operation
 *     "storageKeyTokens": { ... },   // full storage key -> single-char token
 *     "seedCategoryOrder": [ ... ],  // categories in CATEGORIES order (seed index base36)
 *     "seedModeTokens": { ... },     // progress mode -> single-char token
 *     "traces": [
 *       {
 *         "seed": <uint32>,          // seeds the sandbox Math.random (mulberry32)
 *         "ops": ["L", "A|...", ...],// operation list, one string per step
 *         "state": ["<16 hex>", ...],// state hash AFTER each step (same length as ops)
 *         "pools": { "<stepIndex>": "<16 hex>" }, // pool/queue hashes at checkpoints
 *         "notify": ["...", ...],    // per-step sync hook tokens in call order
 *         "storage": ["...", ...],   // per-step ordered storage write/remove events
 *         "seeds": ["...", ...]      // per-step ensureProgress read-with-write entries
 *       }, ...
 *     ]
 *   }
 *
 *   Checkpoints are the middle step (floor(totalSteps / 2)) and the last step of
 *   each session. At a checkpoint the pool hash is computed first, then the state
 *   hash; some pool builders call ensureProgress(), which is production behaviour
 *   and can seed progress entries, so the state hash includes that side effect.
 *
 * EFFECT LOGS (additive v2 fields; the v1 seed/ops/state/pools fields are unchanged)
 *   Each of notify/storage/seeds is an array with one compact string per op step.
 *   - notify: one token per window.syncManager hook call, in call order. Currently
 *     the only hook is notifyChange ('n'); per-hook counts are token frequencies.
 *   - storage: comma-separated ordered events. Event = code + key token + value hash
 *     (for set/setItem). Codes (see STORAGE_EVENT_CODES in the harness):
 *       A appStorage.set, R appStorage.remove, C appStorage.clear,
 *       W window.storage.set, L localStorage.setItem, D localStorage.removeItem,
 *       X localStorage.clear.
 *     Known keys use single-char tokens (storageKeyTokens); unknown keys use
 *     '?' + encodeURIComponent(key) + ':'. Value hashes are sha256(String(value))
 *     truncated to valueHashChars, so JSON serialization and exact values matter.
 *     The spies are installed before production code runs; debounced saves are
 *     logged when the harness flushes the fake timers.
 *   - seeds: comma-separated progress entries newly created by ensureProgress()
 *     during the step, in call order, encoded as base36 category index +
 *     progress-mode token (or '?catId:modeToken' outside the category list).
 *
 * STATE HASH (canonical JSON, sorted keys, sha256 hex[:16])
 *   progress (cat -> mode -> {unlocked, counts, coreAcked?}),
 *   stats (lastDate,current,longest,totalAnswered,totalCorrect,todayCount),
 *   starred (sorted stable word ids), srs (wordId -> {box,lastDate,nextDate}),
 *   goal (getDailyGoal, getDailyGoalUpdatedAt, getTodayCount, displayStreak,
 *         raw stored goal keys),
 *   exState ({kind,lastOk} or null),
 *   stored (canonical parsed copies of the persisted progress/stats/starred/srs
 *           values in the in-memory storage backend).
 *
 * POOL HASH (canonical JSON, sha256 hex[:16])
 *   learnedPool(), difficultPool() for every progress mode, starredPool(),
 *   srsDuePool(), computeMasteredCount(), getVerbConjPool(), and for the first
 *   two touched categories (sorted) and every mode already present in their
 *   progress: unlockedIndices, activeIndices, masteredUnlockedIndices,
 *   categoryProgressPct, coreDone.
 *
 * OPERATION GRAMMAR (fields separated by "|")
 *   A|mode|cat|okFlag        pick idx via pickQuestionIndex(cat, mode, lastIdx);
 *                            okFlag 0 = wrong, 1 = correct (written: exact/with
 *                            article; others: ok=true), 2 = written noun only
 *                            (evaluated by evaluateWrittenAnswer); applied with
 *                            applyResult(cat, mode, idx, ok).
 *   Q|mode|cat|idx|okFlag    answer a SPECIFIC word (same okFlag rules) via
 *                            applyResult; used by targeted mastery scenarios
 *                            (threshold crossing, mastered demotion, double-count guard).
 *   F|cat|idx|ok             flashcard review path: recordActivity(ok) then
 *                            updateSrs(cat, idx, ok, 'flashcard') (no applyResult,
 *                            no word-count change), mirroring renderFlashcards.
 *   V|okFlag                 SRS due review: choose from srsDuePool() with
 *                            Math.random; box>=2 -> written else mcq; applyResult.
 *   K|mode|cat|idx|undo      UI skip: setWordCount(th), maybeUnlockMore, then
 *                            undo=1 restores the previous count.
 *   W|mode|cat|idx|val|unlock setWordCount(val); unlock=1 runs maybeUnlockMore.
 *   C|mode|cat              ensureProgress(cat,mode).coreAcked = true + save.
 *   R|w|cat|idx              reinforceWord(cat, idx).
 *   R|p|cat|idx              reinforcePlural(cat, idx).
 *   S|cat|idx                toggleStar(cat, idx) (star or unstar).
 *   U|cat|idx|slot           setMastered(cat, idx); previous record kept in slot.
 *   r|slot|kind              restoreMastered: 0 = with previous record,
 *                            1 = null + {fromList:true}, 2 = null (default).
 *   D|days                   advance the fixed clock by whole days.
 *   G|goal|mode              setDailyGoal: 0 = default, 1 = preserve timestamp,
 *                            2 = custom timestamp 2026-01-01T00:00:00.000Z.
 *   E|kind                   exState = {kind}; E|n sets exState = null.
 *   L                        reload: flush timers, build a fresh sandbox over the
 *                            same in-memory storage backend, await the real
 *                            loadProgress/loadStats/loadStarred/loadSrs, reseed
 *                            Math.random from (seed + 0x9e3779b9 * reloadCount).
 *
 * HERMETIC CLOCK
 *   The sandbox clock is pinned to the absolute UTC instant 2026-01-15T10:00:00.000Z
 *   (the instant the v1 fixture was originally generated with). The sandbox Date
 *   is timezone-independent: its local getters/setters and timezone-less string
 *   parsing behave as UTC. The trace therefore does not depend on the host TZ or
 *   on the Node version.
 *
 * TARGETED SCENARIOS (appended after the random steps)
 *   Session index modulo rules add short deterministic sequences so rare
 *   branches are covered well beyond chance:
 *     s % 6  == 0 : threshold crossing  W(count = th-1) + Q(correct)
 *                   -> applyResult crossing + creditMasteryIfNew credit.
 *     s % 6  == 1 : mastered demotion   W(count = th) + Q(wrong)
 *                   -> applyResult wrong branch cur >= th -> th-3.
 *     s % 12 == 2 : double-count guard  W(mcq = 10) + W(written = 9) + Q(written correct)
 *                   -> creditMasteryIfNew returns early (already mastered in mcq).
 *     s % 20 == 3 : mastered-only pick  W(jahreszeiten 0..n-1 = th) + A
 *                   -> pickQuestionIndex active empty -> review:true.
 *   Q answers for the written mode run through evaluateWrittenAnswer.
 *
 * USAGE
 *   node tools/gen_engine_traces.js [outputPath]
 *   node tools/gen_engine_traces.js --explain <session> <step> [--now <ISO>]
 *
 *   --explain decodes the replayed state at one step to readable JSON and shows
 *   the golden hash, the replayed hash and (when they differ) a field-level diff
 *   against the legacy host-local-noon clock, which is what leaked the host
 *   timezone into the old harness. --now overrides the pinned clock instant.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { pathToFileURL } = require('url');

const ROOT = path.resolve(__dirname, '..');
const DEFAULT_OUT = path.join(ROOT, 'tests', 'fixtures', 'engine_traces.json');
const SESSIONS = 2000;
const MIN_STEPS = 9;
const MAX_STEPS = 13;

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickInt(rng, n) {
  return Math.floor(rng() * n);
}

function pickFrom(rng, arr) {
  return arr[pickInt(rng, arr.length)];
}

function parseArgs(argv) {
  const opts = { outPath: DEFAULT_OUT, explain: null, nowMs: null };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--explain') {
      opts.explain = { session: Number(argv[++i]), step: Number(argv[++i]) };
    } else if (arg === '--now') {
      const value = argv[++i];
      const ms = Date.parse(value);
      if (!Number.isFinite(ms)) {
        throw new Error('--now needs an ISO-8601 timestamp with a zone (for example 2026-01-15T10:00:00.000Z), got ' + value);
      }
      opts.nowMs = ms;
    } else {
      rest.push(arg);
    }
  }
  if (rest.length > 0) opts.outPath = path.resolve(rest[0]);
  return opts;
}

async function explain(H, opts) {
  const fixture = JSON.parse(fs.readFileSync(opts.outPath, 'utf8'));
  const { session, step } = opts.explain;
  if (!Number.isInteger(session) || session < 0 || session >= fixture.traces.length) {
    throw new Error('--explain session must be an integer in [0, ' + (fixture.traces.length - 1) + ']');
  }
  const trace = fixture.traces[session];
  if (!Number.isInteger(step) || step < 0 || step >= trace.ops.length) {
    throw new Error('--explain step must be an integer in [0, ' + (trace.ops.length - 1) + ']');
  }
  const startNowMs = opts.nowMs === null ? H.DEFAULT_NOW_MS : opts.nowMs;
  const replayed = await H.replaySession({
    seed: trace.seed,
    ops: trace.ops,
    startNowMs,
    captureStates: true
  });
  const actual = replayed.stateHashes[step];
  const golden = trace.state[step];
  const out = {
    session,
    seed: trace.seed,
    step,
    op: trace.ops[step],
    startNowMs,
    startIso: new Date(startNowMs).toISOString(),
    golden,
    actual,
    match: golden === actual,
    state: replayed.states[step]
  };
  if (!out.match) {
    const legacyMs = new Date(2026, 0, 15, 12, 0, 0).getTime();
    if (legacyMs !== startNowMs) {
      const legacy = await H.replaySession({
        seed: trace.seed,
        ops: trace.ops,
        startNowMs: legacyMs,
        captureStates: true
      });
      out.legacyStartIso = new Date(legacyMs).toISOString();
      out.legacyActual = legacy.stateHashes[step];
      out.diffHermeticVsLegacy = H.diffStateObjects(replayed.states[step], legacy.states[step]);
    }
  }
  process.stdout.write(JSON.stringify(out, null, 2) + '\n');
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  return Promise.resolve().then(async () => {
    const H = await import(pathToFileURL(path.join(ROOT, 'tests', 'helpers', 'engine-harness.js')).href);
    if (opts.explain) return explain(H, opts);
    const outPath = opts.outPath;

    // Read real category metadata once (ids, word counts, article/plural modes).
    const metaEnv = H.createEnv({ seed: 1 });
    const categoryOrder = metaEnv.categories.map((c) => c.id);
    const metaById = {};
    const allMeta = metaEnv.categories.map((c) => {
      const m = {
        id: c.id,
        hasArticles: !!c.hasArticles,
        n: c.words.length,
        hasPl: c.words.some((w) => w && w.pl)
      };
      metaById[m.id] = m;
      return m;
    });
    const modes = metaEnv.modes.slice();
    const allIds = allMeta.map((m) => m.id);
    const articleCats = allMeta.filter((m) => m.hasArticles);
    const pluralCats = allMeta.filter((m) => m.hasPl);
    const conjCat = metaById['verben'] ? 'verben' : allIds[0];
    const THRESH_MAP = metaEnv.sandbox.THRESH;
    if (!metaById['jahreszeiten']) throw new Error('generator: jahreszeiten category missing');

    const traces = [];
    let totalSteps = 0;

    for (let s = 0; s < SESSIONS; s++) {
      const seed = (0x5eed0000 + s * 7919) >>> 0;
      const rng = mulberry32((seed ^ 0xa5a5a5a5) >>> 0);
      const focusCount = 1 + pickInt(rng, 3);
      const focus = [];
      while (focus.length < focusCount) {
        const id = pickFrom(rng, allIds);
        if (!focus.includes(id)) focus.push(id);
      }
      const pickCat = (rngLocal) => (rngLocal() < 0.7 ? pickFrom(rngLocal, focus) : pickFrom(rngLocal, allIds));

      const stepCount = MIN_STEPS + pickInt(rng, MAX_STEPS - MIN_STEPS + 1);
      const ops = [];
      const usedSlots = [];
      let lastStar = null;

      const makeAnswerOp = () => {
        let mode = pickFrom(rng, modes);
        let catId;
        if (mode === 'conj') {
          catId = conjCat;
        } else if (mode === 'article') {
          catId = pickFrom(rng, articleCats).id;
        } else if (mode === 'plural') {
          catId = pickFrom(rng, pluralCats).id;
        } else {
          catId = pickCat(rng);
        }
        const ok = rng() < 0.68;
        let okFlag = ok ? 1 : 0;
        if (mode === 'written' && ok && rng() < 0.2) okFlag = 2;
        return 'A|' + mode + '|' + catId + '|' + okFlag;
      };

      while (ops.length < stepCount) {
        const r = rng() * 100;
        if (r < 38) {
          ops.push(makeAnswerOp());
        } else if (r < 43) {
          const catId = pickCat(rng);
          const idx = pickInt(rng, metaById[catId].n);
          ops.push('F|' + catId + '|' + idx + '|' + (rng() < 0.65 ? 1 : 0));
        } else if (r < 47) {
          ops.push('V|' + (rng() < 0.65 ? 1 : 0));
        } else if (r < 52) {
          let mode = pickFrom(rng, modes);
          let catId;
          if (mode === 'conj') catId = conjCat;
          else if (mode === 'article') catId = pickFrom(rng, articleCats).id;
          else if (mode === 'plural') catId = pickFrom(rng, pluralCats).id;
          else catId = pickCat(rng);
          const idx = pickInt(rng, metaById[catId].n);
          ops.push('K|' + mode + '|' + catId + '|' + idx + '|' + (rng() < 0.5 ? 1 : 0));
        } else if (r < 58) {
          const catId = pickCat(rng);
          const idx = pickInt(rng, metaById[catId].n);
          const mode = pickFrom(rng, modes);
          ops.push('W|' + mode + '|' + catId + '|' + idx + '|' + pickInt(rng, 13) + '|' + (rng() < 0.5 ? 1 : 0));
        } else if (r < 60) {
          const catId = pickCat(rng);
          ops.push('C|' + pickFrom(rng, modes) + '|' + catId);
        } else if (r < 65) {
          const catId = pickCat(rng);
          const idx = pickInt(rng, metaById[catId].n);
          ops.push('R|' + (rng() < 0.7 ? 'w' : 'p') + '|' + catId + '|' + idx);
        } else if (r < 74) {
          let catId, idx;
          if (lastStar && rng() < 0.45) {
            catId = lastStar.catId; idx = lastStar.idx;
          } else {
            catId = pickCat(rng); idx = pickInt(rng, metaById[catId].n);
          }
          lastStar = { catId, idx };
          ops.push('S|' + catId + '|' + idx);
        } else if (r < 79) {
          const catId = pickCat(rng);
          const idx = pickInt(rng, metaById[catId].n);
          const slot = pickInt(rng, 4);
          if (!usedSlots.includes(slot)) usedSlots.push(slot);
          ops.push('U|' + catId + '|' + idx + '|' + slot);
        } else if (r < 83) {
          const slot = usedSlots.length ? pickFrom(rng, usedSlots) : 0;
          ops.push('r|' + slot + '|' + pickInt(rng, 3));
        } else if (r < 91) {
          ops.push('D|' + pickFrom(rng, [1, 1, 1, 2, 3, 7]));
        } else if (r < 94) {
          ops.push('G|' + pickFrom(rng, [10, 20, 30, 50]) + '|' + pickInt(rng, 3));
        } else if (r < 96) {
          ops.push('E|' + pickFrom(rng, ['globalStep', 'srsStep', 'diffStep', 'starStep', 'n']));
        } else if (r < 97) {
          ops.push(makeAnswerOp());
        } else {
          ops.push('L');
        }
      }
      // Targeted scenarios (see header) so rare engine branches are covered.
      if (s % 6 === 0) {
        const mode = pickFrom(rng, ['mcq', 'written', 'listen']);
        const catId = pickFrom(rng, allIds);
        const idx = pickInt(rng, metaById[catId].n);
        const th = THRESH_MAP[mode];
        const okFlag = (mode === 'written' && !metaById[catId].hasArticles && rng() < 0.15) ? 2 : 1;
        ops.push('W|' + mode + '|' + catId + '|' + idx + '|' + (th - 1) + '|1');
        ops.push('Q|' + mode + '|' + catId + '|' + idx + '|' + okFlag);
      } else if (s % 6 === 1) {
        const mode = pickFrom(rng, ['mcq', 'written', 'listen']);
        const catId = pickFrom(rng, allIds);
        const idx = pickInt(rng, metaById[catId].n);
        const th = THRESH_MAP[mode];
        ops.push('W|' + mode + '|' + catId + '|' + idx + '|' + th + '|1');
        ops.push('Q|' + mode + '|' + catId + '|' + idx + '|0');
      } else if (s % 12 === 2) {
        const catId = pickFrom(rng, allIds);
        const idx = pickInt(rng, metaById[catId].n);
        const okFlag = (!metaById[catId].hasArticles && rng() < 0.15) ? 2 : 1;
        ops.push('W|mcq|' + catId + '|' + idx + '|' + THRESH_MAP.mcq + '|1');
        ops.push('W|written|' + catId + '|' + idx + '|' + (THRESH_MAP.written - 1) + '|1');
        ops.push('Q|written|' + catId + '|' + idx + '|' + okFlag);
      } else if (s % 20 === 3) {
        const catId = 'jahreszeiten';
        const mode = pickFrom(rng, ['mcq', 'written']);
        const n = metaById[catId].n;
        for (let i = 0; i < n; i++) ops.push('W|' + mode + '|' + catId + '|' + i + '|' + THRESH_MAP[mode] + '|1');
        ops.push('A|' + mode + '|' + catId + '|1');
      }

      // Every fifth session ends with a reload so the persisted state is loaded
      // into a fresh sandbox right before the final checkpoint hash.
      if (s % 5 === 0) ops[ops.length - 1] = 'L';

      const result = await H.replaySession({ seed, ops });
      if (result.stateHashes.length !== ops.length) {
        throw new Error('generator: state hash count mismatch in session ' + s);
      }
      traces.push({
        seed,
        ops,
        state: result.stateHashes,
        pools: result.poolHashes,
        notify: result.notify,
        storage: result.storage,
        seeds: result.seeds
      });
      totalSteps += ops.length;
    }

    const fixture = {
      version: 2,
      sessions: SESSIONS,
      hashAlgo: 'sha256',
      hashChars: H.HASH_CHARS,
      startDate: '2026-01-15',
      checkpointNote: 'pool hash at floor(steps/2) and at the last step; state hash after pool hash',
      effectNote: 'per-step effect logs: notify = sync hook tokens in call order; storage = comma-separated storage events (code + key token + value hash for sets); seeds = comma-separated ensureProgress read-with-write entries',
      valueHashChars: H.VALUE_HASH_CHARS,
      notifyHookTokens: H.SYNC_HOOK_TOKENS,
      storageEventCodes: Object.fromEntries(Object.entries(H.STORAGE_EVENT_CODES).map(([code, meta]) => [code, meta.target + '.' + meta.op])),
      storageKeyTokens: H.STORAGE_KEY_TOKENS,
      seedCategoryOrder: categoryOrder,
      seedModeTokens: H.SEED_MODE_TOKENS,
      traces
    };
    const text = JSON.stringify(fixture) + '\n';
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, text, 'utf8');
    const digest = crypto.createHash('sha256').update(text, 'utf8').digest('hex');
    let notifyCalls = 0;
    let storageEvents = 0;
    let seedEvents = 0;
    for (const trace of traces) {
      for (const entry of trace.notify) notifyCalls += entry.length;
      for (const entry of trace.storage) if (entry) storageEvents += entry.split(',').length;
      for (const entry of trace.seeds) if (entry) seedEvents += entry.split(',').length;
    }
    process.stdout.write(JSON.stringify({
      output: outPath,
      version: 2,
      sessions: SESSIONS,
      totalSteps,
      notifyCalls,
      storageEvents,
      seedEvents,
      bytes: Buffer.byteLength(text, 'utf8'),
      sha256: digest
    }) + '\n');
  });
}

main().catch((err) => {
  process.stderr.write((err && err.stack) ? err.stack + '\n' : String(err) + '\n');
  process.exit(1);
});
