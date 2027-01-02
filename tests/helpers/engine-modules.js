/**
 * tests/helpers/engine-modules.js
 *
 * Stage 4c test loader helper: executes the real new src modules (state,
 * engine-store, engine composition root) in isolated Function/vm sandboxes so
 * index.html wrappers can delegate to them without changing any assertion.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { loadFunction } from './app-source.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export const ENGINE_RUNTIME_FILES = [
  'src/engine/ids.js',
  'src/engine/state.js',
  'src/engine/srs.js',
  'src/engine/starred.js',
  'src/engine/progress.js',
  'src/engine/unlocks.js',
  'src/engine/stats.js',
  'src/engine/goal.js',
  'src/engine/pools.js',
  'src/engine/scheduler.js',
  'src/engine/transactions.js',
  'src/engine/session.js',
  'src/data/engine-store.js',
  'src/engine/index.js'
];

export function readEngineRuntimeSource() {
  return ENGINE_RUNTIME_FILES
    .map((rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8'))
    .join('\n');
}

/**
 * Source text that defines the real Stage 4c modules and creates the legacy
 * store + engine. options:
 *   categories / modes / today: JS expressions for the injected dependencies
 *   adoptState: copy existing globals into engine.state, then mirrorGlobals()
 *   mirror: call mirrorGlobals() after creation (default false)
 */
export function engineRuntimeSource(options = {}) {
  const categories = options.categories || '[]';
  const modes = options.modes || '[]';
  const today = options.today || "''";
  const lines = [];
  if (options.coreDeps !== false) {
    const srsPure = fs.readFileSync(path.join(ROOT, 'src', 'core', 'srs-pure.js'), 'utf8');
    const intervals = srsPure.match(/const SRS_INTERVALS = [^\n]+;/);
    if (!intervals) throw new Error('Could not find SRS_INTERVALS in src/core/srs-pure.js');
    lines.push(
      intervals[0],
      loadFunction('isMasteredRecord'),
      loadFunction('addDaysToStr')
    );
  }
  lines.push(
    readEngineRuntimeSource(),
    `const legacyEngineStore = createLegacyEngineStore();`,
    `const legacyEngine = createEngine({`,
    `  store: legacyEngineStore,`,
    `  categories: ${categories},`,
    `  clock: { nowMs: () => Date.now(), today: () => ${today} },`,
    `  config: { progressModes: ${modes} }`,
    `});`,
    loadFunction('mirrorGlobals')
  );
  if (options.adoptState) {
    lines.push(
      `legacyEngine.state.progress = (typeof progress !== 'undefined' ? progress : {});`,
      `legacyEngine.state.stats = (typeof stats !== 'undefined' ? stats : legacyEngine.state.stats);`,
      `legacyEngine.state.starred = (typeof starredSet !== 'undefined' ? starredSet : new Set());`,
      `legacyEngine.state.srs = (typeof srsStore !== 'undefined' ? srsStore : {});`,
      `legacyEngine.state.goal = legacyEngine.hydrateGoal(${options.goal || '{ target: 20, updatedAt: "" }'});`
    );
  }
  if (options.adoptState || options.mirror) lines.push(`mirrorGlobals();`);
  return lines.join('\n');
}
