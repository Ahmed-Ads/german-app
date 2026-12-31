// @ts-check
/**
 * tests/engine_index.test.js
 * Focused tests for the Stage 4c createEngine skeleton (src/engine/index.js)
 * running together with the real pure state module in a VM context.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function loadEngine() {
  const source = [
    fs.readFileSync(path.join(ROOT, 'src', 'engine', 'state.js'), 'utf8'),
    fs.readFileSync(path.join(ROOT, 'src', 'engine', 'index.js'), 'utf8'),
    ';globalThis.__createEngine = createEngine;'
  ].join('\n');
  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: 'engine-runtime.js' });
  return sandbox.__createEngine;
}

const CATEGORIES = [
  { id: 'obst', words: [{ id: 'obst.apfel' }, { id: 'obst.banane' }] }
];

describe('createEngine Stage 4c skeleton', () => {
  const createEngine = loadEngine();

  it('creates the initial engine.state shape with injected dependencies', () => {
    const store = { tag: 'store' };
    const clock = { nowMs: () => 1, today: () => '2026-12-31' };
    const rng = () => 0.5;
    const config = { progressModes: ['mcq'] };
    const engine = createEngine({ store, categories: CATEGORIES, clock, rng, config });
    expect({
      ...engine.state,
      starred: Array.from(engine.state.starred)
    }).toEqual({
      progress: {},
      stats: { lastDate: null, current: 0, longest: 0, totalAnswered: 0, totalCorrect: 0, todayCount: 0 },
      starred: [],
      srs: {},
      goal: { target: 20, updatedAt: '' }
    });
    expect(engine.store).toBe(store);
    expect(engine.categories).toBe(CATEGORIES);
    expect(engine.clock).toBe(clock);
    expect(engine.rng).toBe(rng);
    expect(engine.config).toBe(config);
  });

  it('hydrates progress/stats/starred/SRS into engine.state using injected config and clock.today', () => {
    let todayCalls = 0;
    const engine = createEngine({
      categories: CATEGORIES,
      clock: { nowMs: () => 0, today: () => { todayCalls++; return '2026-12-31'; } },
      config: { progressModes: ['mcq'] }
    });
    const progress = engine.hydrateProgress({
      obst: { mcq: { unlocked: 9, counts: { 'obst.apfel': 2 } }, written: { unlocked: 1, counts: {} } }
    });
    expect(progress).toBe(engine.state.progress);
    expect(progress).toEqual({ obst: { mcq: { unlocked: 2, counts: { 'obst.apfel': 2 } } } });

    expect(engine.hydrateStats({ totalAnswered: 2, totalCorrect: 9 })).toBe(engine.state.stats);
    expect(engine.state.stats.totalCorrect).toBe(2);

    expect(engine.hydrateStarred(['obst_1', 'obst.apfel'])).toBe(engine.state.starred);
    expect(Array.from(engine.state.starred)).toEqual(['obst.banane', 'obst.apfel']);

    expect(engine.hydrateSrs({ obst_0: { box: 3 } })).toBe(engine.state.srs);
    expect(engine.state.srs).toEqual({
      'obst.apfel': { box: 3, lastDate: '2026-12-31', nextDate: '2026-12-31' }
    });
    expect(todayCalls).toBe(1);
  });

  it('reset() replaces state sub-objects while keeping engine.state identity', () => {
    const engine = createEngine({ categories: CATEGORIES, config: { progressModes: ['mcq'] } });
    engine.hydrateProgress({ obst: { mcq: { unlocked: 1, counts: {} } } });
    engine.hydrateStats({ current: 3 });
    engine.hydrateStarred(['obst.apfel']);
    engine.hydrateSrs({ 'obst.apfel': { box: 1 } });
    engine.state.goal = { target: 50, updatedAt: '2026-01-01T00:00:00.000Z' };
    const stateRef = engine.state;
    const oldProgress = engine.state.progress;
    const oldStats = engine.state.stats;
    const oldStarred = engine.state.starred;
    const oldSrs = engine.state.srs;
    const oldGoal = engine.state.goal;
    expect(engine.reset()).toBe(stateRef);
    expect(engine.state).toBe(stateRef);
    expect(engine.state.progress).not.toBe(oldProgress);
    expect(engine.state.stats).not.toBe(oldStats);
    expect(engine.state.starred).not.toBe(oldStarred);
    expect(engine.state.srs).not.toBe(oldSrs);
    expect(engine.state.goal).not.toBe(oldGoal);
    expect({
      ...engine.state,
      starred: Array.from(engine.state.starred)
    }).toEqual({
      progress: {},
      stats: { lastDate: null, current: 0, longest: 0, totalAnswered: 0, totalCorrect: 0, todayCount: 0 },
      starred: [],
      srs: {},
      goal: { target: 20, updatedAt: '' }
    });
  });

  it('snapshot() returns a deep copy with sorted starred ids and does not mutate state', () => {
    const engine = createEngine({ categories: CATEGORIES, config: { progressModes: ['mcq'] } });
    engine.hydrateProgress({ obst: { mcq: { unlocked: 1, counts: { 'obst.apfel': 1 } } } });
    engine.hydrateStats({ current: 2 });
    engine.hydrateStarred(['obst.banane', 'obst.apfel']);
    engine.hydrateSrs({ 'obst.apfel': { box: 2, lastDate: 'a', nextDate: 'b' } });
    engine.state.goal = { target: 50, updatedAt: '2026-01-01T00:00:00.000Z' };
    const snap = engine.snapshot();
    expect(snap).toEqual({
      progress: { obst: { mcq: { unlocked: 1, counts: { 'obst.apfel': 1 } } } },
      stats: { lastDate: null, current: 2, longest: 0, totalAnswered: 0, totalCorrect: 0, todayCount: 0 },
      starred: ['obst.apfel', 'obst.banane'],
      srs: { 'obst.apfel': { box: 2, lastDate: 'a', nextDate: 'b' } },
      goal: { target: 50, updatedAt: '2026-01-01T00:00:00.000Z' }
    });
    snap.progress.obst.mcq.unlocked = 99;
    snap.stats.current = 99;
    snap.srs['obst.apfel'].box = 4;
    snap.goal.target = 99;
    snap.starred.push('x.y');
    expect(engine.state.progress.obst.mcq.unlocked).toBe(1);
    expect(engine.state.stats.current).toBe(2);
    expect(engine.state.srs['obst.apfel'].box).toBe(2);
    expect(engine.state.goal.target).toBe(50);
    expect(Array.from(engine.state.starred)).toEqual(['obst.banane', 'obst.apfel']);
  });

  it('subscribe() accepts listeners and returns an idempotent unsubscribe function', () => {
    const engine = createEngine({ categories: CATEGORIES, config: { progressModes: ['mcq'] } });
    const seen = [];
    const unsubscribe = engine.subscribe((event) => seen.push(event));
    expect(typeof unsubscribe).toBe('function');
    expect(() => unsubscribe()).not.toThrow();
    expect(() => unsubscribe()).not.toThrow();
    const noop = engine.subscribe(null);
    expect(typeof noop).toBe('function');
  });
});
