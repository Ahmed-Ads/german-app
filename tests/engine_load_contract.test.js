// @ts-check
/**
 * Stage 4c-1 characterization tests for the current load functions.
 *
 * Every case pins the FULL resulting in-memory state and the exact ordered
 * storage writes during load (which must be none). Expected values are literal
 * fixtures; production functions are loaded by name through app-source.js.
 */
import { describe, it, expect } from 'vitest';
import {
  createEngineSandbox,
  FIXED_TODAY
} from './helpers/load-save-sandbox.js';

const PROGRESS_KEY = 'german-arabic-progress-v1';
const STATS_KEY = 'german-arabic-stats-v1';
const STARRED_KEY = 'deutsch_starred_v1';
const SRS_KEY = 'deutsch_srs_v1';

const EMPTY_STATS = {
  lastDate: null,
  current: 0,
  longest: 0,
  totalAnswered: 0,
  totalCorrect: 0,
  todayCount: 0
};

describe('loadProgress contract', () => {
  const cases = [
    {
      name: 'missing key -> {} and no writes',
      store: {},
      expected: {}
    },
    {
      name: 'empty stored string (falsy res.value) -> {} and no writes',
      store: { [PROGRESS_KEY]: '' },
      expected: {}
    },
    {
      name: 'res without value -> {} and no writes',
      options: { windowStorageGet: () => ({}) },
      expected: {}
    },
    {
      name: 'invalid JSON -> {} and no writes',
      store: { [PROGRESS_KEY]: '{not-json' },
      expected: {}
    },
    {
      name: 'parsed null -> {} and no writes',
      store: { [PROGRESS_KEY]: 'null' },
      expected: {}
    },
    {
      name: 'parsed array -> {} and no writes',
      store: { [PROGRESS_KEY]: '[{"obst":{"mcq":{"unlocked":1,"counts":{}}}}]' },
      expected: {}
    },
    {
      name: 'parsed string -> {} and no writes',
      store: { [PROGRESS_KEY]: '"obst"' },
      expected: {}
    },
    {
      name: 'parsed number -> {} and no writes',
      store: { [PROGRESS_KEY]: '42' },
      expected: {}
    },
    {
      name: 'parsed boolean -> {} and no writes',
      store: { [PROGRESS_KEY]: 'true' },
      expected: {}
    },
    {
      name: 'empty object -> {} and no writes',
      store: { [PROGRESS_KEY]: '{}' },
      expected: {}
    },
    {
      name: 'known empty category object is kept',
      store: { [PROGRESS_KEY]: JSON.stringify({ obst: {} }) },
      expected: { obst: {} }
    },
    {
      name: 'unknown categories, unknown modes and non-object categories are dropped; category coreAcked is copied raw',
      store: {
        [PROGRESS_KEY]: JSON.stringify({
          obst: {
            mcq: { unlocked: 2, counts: { 'obst.apfel': 3, '0': 1 } },
            bogus: { unlocked: 1, counts: { 'obst.apfel': 9 } },
            coreAcked: 'yes'
          },
          geister: { mcq: { unlocked: 1, counts: {} } },
          zahlen: null
        })
      },
      expected: {
        obst: {
          mcq: { unlocked: 2, counts: { 'obst.apfel': 3, '0': 1 } },
          coreAcked: 'yes'
        }
      }
    },
    {
      name: 'known category with array or string value is dropped',
      store: { [PROGRESS_KEY]: JSON.stringify({ obst: [], zahlen: 'x' }) },
      expected: {}
    },
    {
      name: 'non-object mode entries are dropped while valid modes survive',
      store: {
        [PROGRESS_KEY]: JSON.stringify({
          obst: {
            mcq: [],
            written: null,
            article: 'x',
            plural: 3,
            listen: { unlocked: 1, counts: {} },
            conj: { unlocked: 0, counts: {} }
          }
        })
      },
      expected: {
        obst: {
          listen: { unlocked: 1, counts: {} },
          conj: { unlocked: 0, counts: {} }
        }
      }
    },
    {
      name: 'unlocked keeps only non-negative integers and clamps to category word count',
      store: {
        [PROGRESS_KEY]: JSON.stringify({
          obst: {
            mcq: { unlocked: 99, counts: {} },
            written: { unlocked: -4, counts: {} },
            article: { unlocked: 1.5, counts: {} },
            plural: { unlocked: '2', counts: {} },
            listen: { unlocked: null, counts: {} },
            conj: { unlocked: 3, counts: {} }
          },
          zahlen: {
            mcq: { unlocked: 7, counts: {} },
            written: { counts: {} }
          }
        })
      },
      expected: {
        obst: {
          mcq: { unlocked: 3, counts: {} },
          written: { unlocked: 0, counts: {} },
          article: { unlocked: 0, counts: {} },
          plural: { unlocked: 0, counts: {} },
          listen: { unlocked: 0, counts: {} },
          conj: { unlocked: 3, counts: {} }
        },
        zahlen: {
          mcq: { unlocked: 2, counts: {} },
          written: { unlocked: 0, counts: {} }
        }
      }
    },
    {
      name: 'counts keep only non-negative integers under numeric-string or active word-id keys',
      store: {
        [PROGRESS_KEY]: JSON.stringify({
          obst: {
            mcq: {
              unlocked: 1,
              counts: {
                'obst.apfel': 4,
                'obst.banane': 0,
                'zahlen.eins': 4,
                '0': 2,
                '007': 5,
                '999': 6,
                '-1': 7,
                'obst.unknown': 8,
                'foo': 9,
                'obst.kiwi': '3',
                'zahlen.zwei': 1.5,
                'x': true
              }
            }
          }
        })
      },
      expected: {
        obst: {
          mcq: {
            unlocked: 1,
            counts: {
              'obst.apfel': 4,
              'obst.banane': 0,
              'zahlen.eins': 4,
              '0': 2,
              '007': 5,
              '999': 6
            }
          }
        }
      }
    },
    {
      name: 'non-object counts containers become empty counts',
      store: {
        [PROGRESS_KEY]: JSON.stringify({
          obst: {
            mcq: { unlocked: 1, counts: [] },
            written: { unlocked: 1, counts: null },
            article: { unlocked: 1, counts: 'x' },
            plural: { unlocked: 1 }
          }
        })
      },
      expected: {
        obst: {
          mcq: { unlocked: 1, counts: {} },
          written: { unlocked: 1, counts: {} },
          article: { unlocked: 1, counts: {} },
          plural: { unlocked: 1, counts: {} }
        }
      }
    },
    {
      name: 'mode-level coreAcked is copied raw when present and omitted when absent',
      store: {
        [PROGRESS_KEY]: JSON.stringify({
          obst: {
            coreAcked: 7,
            mcq: { unlocked: 1, counts: {}, coreAcked: 'yes' },
            written: { unlocked: 1, counts: {}, coreAcked: false },
            article: { unlocked: 1, counts: {} }
          },
          zahlen: { coreAcked: null }
        })
      },
      expected: {
        obst: {
          coreAcked: 7,
          mcq: { unlocked: 1, counts: {}, coreAcked: 'yes' },
          written: { unlocked: 1, counts: {}, coreAcked: false },
          article: { unlocked: 1, counts: {} }
        },
        zahlen: { coreAcked: null }
      }
    },
    {
      name: 'legacy numeric count keys are preserved as-is, not migrated',
      store: {
        [PROGRESS_KEY]: JSON.stringify({
          obst: { mcq: { unlocked: 1, counts: { '0': 2, '1': 0 } } }
        })
      },
      expected: {
        obst: { mcq: { unlocked: 1, counts: { '0': 2, '1': 0 } } }
      }
    },
    {
      name: 'synchronous throwing read -> {} and no writes',
      options: { windowStorageGetThrows: true },
      expected: {}
    },
    {
      name: 'rejected read -> {} and no writes',
      options: { windowStorageGetRejects: true },
      expected: {}
    },
    {
      name: 'previous in-memory progress is replaced on invalid JSON',
      initialProgress: { obst: { mcq: { unlocked: 1, counts: { 'obst.apfel': 9 } } } },
      store: { [PROGRESS_KEY]: '{bad' },
      expected: {}
    }
  ];

  for (const c of cases) {
    it(c.name, async () => {
      const sb = createEngineSandbox({
        ...(c.options || {}),
        store: c.store || {},
        ...(c.initialProgress !== undefined ? { progress: c.initialProgress } : {})
      });

      await sb.loadProgress();

      expect(sb.getProgress()).toEqual(c.expected);
      expect(sb.writes()).toEqual([]);
      expect(sb.getProgressReady()).toBe(true);
    });
  }

  it('progressReady starts false, stays false while the read is pending, then becomes true with the loaded state', async () => {
    let resolveRead;
    const pending = new Promise((resolve) => { resolveRead = resolve; });
    const sb = createEngineSandbox({
      progress: { obst: { mcq: { unlocked: 1, counts: { 'obst.apfel': 1 } } } },
      windowStorageGet: () => pending
    });

    expect(sb.getProgressReady()).toBe(false);
    const loading = sb.loadProgress();

    expect(sb.getProgressReady()).toBe(false);
    expect(sb.getProgress()).toEqual({
      obst: { mcq: { unlocked: 1, counts: { 'obst.apfel': 1 } } }
    });
    expect(sb.writes()).toEqual([]);

    resolveRead({
      value: JSON.stringify({
        zahlen: { written: { unlocked: 2, counts: { 'zahlen.zwei': 4 } } }
      })
    });
    await loading;

    expect(sb.getProgressReady()).toBe(true);
    expect(sb.getProgress()).toEqual({
      zahlen: { written: { unlocked: 2, counts: { 'zahlen.zwei': 4 } } }
    });
    expect(sb.writes()).toEqual([]);
  });

  it('progressReady becomes true on a rejected read as well', async () => {
    const sb = createEngineSandbox({
      progress: { obst: { mcq: { unlocked: 1, counts: {} } } },
      windowStorageGetRejects: true
    });

    expect(sb.getProgressReady()).toBe(false);
    await sb.loadProgress();

    expect(sb.getProgressReady()).toBe(true);
    expect(sb.getProgress()).toEqual({});
    expect(sb.writes()).toEqual([]);
  });
});

describe('loadStats contract', () => {
  const cases = [
    {
      name: 'missing key -> literal defaults and no writes',
      store: {},
      expected: EMPTY_STATS
    },
    {
      name: 'empty stored string (falsy res.value) -> literal defaults and no writes',
      store: { [STATS_KEY]: '' },
      expected: EMPTY_STATS
    },
    {
      name: 'invalid JSON -> literal defaults and no writes',
      store: { [STATS_KEY]: '{not-json' },
      expected: EMPTY_STATS
    },
    {
      name: 'parsed null -> literal defaults and no writes',
      store: { [STATS_KEY]: 'null' },
      expected: EMPTY_STATS
    },
    {
      name: 'parsed array -> literal defaults and no writes',
      store: { [STATS_KEY]: '[{"current":5}]' },
      expected: EMPTY_STATS
    },
    {
      name: 'parsed string -> literal defaults and no writes',
      store: { [STATS_KEY]: '"stats"' },
      expected: EMPTY_STATS
    },
    {
      name: 'parsed number -> literal defaults and no writes',
      store: { [STATS_KEY]: '42' },
      expected: EMPTY_STATS
    },
    {
      name: 'parsed boolean -> literal defaults and no writes',
      store: { [STATS_KEY]: 'true' },
      expected: EMPTY_STATS
    },
    {
      name: 'empty object -> literal defaults and no writes',
      store: { [STATS_KEY]: '{}' },
      expected: EMPTY_STATS
    },
    {
      name: 'valid fields are kept and unknown fields are dropped',
      store: {
        [STATS_KEY]: JSON.stringify({
          lastDate: '2026-02-03',
          current: 5,
          longest: 9,
          totalAnswered: 40,
          totalCorrect: 32,
          todayCount: 7,
          extra: 'drop',
          schema: 2
        })
      },
      expected: {
        lastDate: '2026-02-03',
        current: 5,
        longest: 9,
        totalAnswered: 40,
        totalCorrect: 32,
        todayCount: 7
      }
    },
    {
      name: 'invalid field types and negative values become defaults',
      store: {
        [STATS_KEY]: JSON.stringify({
          lastDate: 123,
          current: -1,
          longest: 1.5,
          totalAnswered: '10',
          totalCorrect: null,
          todayCount: true
        })
      },
      expected: EMPTY_STATS
    },
    {
      name: 'empty-string lastDate is preserved because typeof is string',
      store: {
        [STATS_KEY]: JSON.stringify({
          lastDate: '',
          current: 0,
          longest: 0,
          totalAnswered: 0,
          totalCorrect: 0,
          todayCount: 0
        })
      },
      expected: {
        lastDate: '',
        current: 0,
        longest: 0,
        totalAnswered: 0,
        totalCorrect: 0,
        todayCount: 0
      }
    },
    {
      name: 'totalCorrect greater than totalAnswered is clamped down to totalAnswered',
      store: {
        [STATS_KEY]: JSON.stringify({
          lastDate: '2026-02-03',
          current: 2,
          longest: 4,
          totalAnswered: 3,
          totalCorrect: 9,
          todayCount: 1
        })
      },
      expected: {
        lastDate: '2026-02-03',
        current: 2,
        longest: 4,
        totalAnswered: 3,
        totalCorrect: 3,
        todayCount: 1
      }
    },
    {
      name: 'invalid totalAnswered zeros totalCorrect during clamping',
      store: {
        [STATS_KEY]: JSON.stringify({
          lastDate: '2026-02-03',
          current: 1,
          longest: 1,
          totalAnswered: -1,
          totalCorrect: 5,
          todayCount: 1
        })
      },
      expected: {
        lastDate: '2026-02-03',
        current: 1,
        longest: 1,
        totalAnswered: 0,
        totalCorrect: 0,
        todayCount: 1
      }
    },
    {
      name: 'synchronous throwing read -> literal defaults and no writes',
      options: { windowStorageGetThrows: true },
      expected: EMPTY_STATS
    },
    {
      name: 'rejected read -> literal defaults and no writes',
      options: { windowStorageGetRejects: true },
      expected: EMPTY_STATS
    },
    {
      name: 'previous in-memory stats are replaced on missing key',
      initialStats: {
        lastDate: '2026-01-01',
        current: 9,
        longest: 9,
        totalAnswered: 99,
        totalCorrect: 99,
        todayCount: 9
      },
      store: {},
      expected: EMPTY_STATS
    }
  ];

  for (const c of cases) {
    it(c.name, async () => {
      const sb = createEngineSandbox({
        ...(c.options || {}),
        store: c.store || {},
        ...(c.initialStats !== undefined ? { stats: c.initialStats } : {})
      });

      await sb.loadStats();

      expect(sb.getStats()).toEqual(c.expected);
      expect(sb.writes()).toEqual([]);
      expect(sb.getProgressReady()).toBe(false);
    });
  }
});

describe('loadStarred contract', () => {
  const cases = [
    {
      name: 'missing key -> empty Set and no writes',
      store: {},
      expected: []
    },
    {
      name: 'empty stored string (falsy) -> empty Set and no writes',
      store: { [STARRED_KEY]: '' },
      expected: []
    },
    {
      name: 'invalid JSON -> empty Set and no writes',
      store: { [STARRED_KEY]: '{not-json' },
      expected: []
    },
    {
      name: 'JSON object -> empty Set and no writes',
      store: { [STARRED_KEY]: '{}' },
      expected: []
    },
    {
      name: 'JSON null -> empty Set and no writes',
      store: { [STARRED_KEY]: 'null' },
      expected: []
    },
    {
      name: 'JSON string -> empty Set and no writes',
      store: { [STARRED_KEY]: '"obst.apfel"' },
      expected: []
    },
    {
      name: 'JSON number -> empty Set and no writes',
      store: { [STARRED_KEY]: '42' },
      expected: []
    },
    {
      name: 'JSON boolean -> empty Set and no writes',
      store: { [STARRED_KEY]: 'true' },
      expected: []
    },
    {
      name: 'empty array -> empty Set and no writes',
      store: { [STARRED_KEY]: '[]' },
      expected: []
    },
    {
      name: 'active dotted ids are kept; unknown, duplicate and non-string items are dropped in first-seen order',
      store: {
        [STARRED_KEY]: JSON.stringify([
          'obst.apfel',
          'obst.unknown',
          'zahlen.zwei',
          '',
          'obst.apfel',
          42,
          null,
          {},
          ['obst.banane'],
          true
        ])
      },
      expected: ['obst.apfel', 'zahlen.zwei']
    },
    {
      name: 'legacy cat_idx ids migrate to active word ids',
      store: { [STARRED_KEY]: JSON.stringify(['obst_0', 'zahlen_1', 'obst_2']) },
      expected: ['obst.apfel', 'zahlen.zwei', 'obst.kiwi']
    },
    {
      name: 'legacy edge cases follow parseInt rules and drop invalid ids',
      store: {
        [STARRED_KEY]: JSON.stringify([
          'obst_0',
          'zahlen_1',
          'obst_2',
          'obst_3',
          'zahlen_0',
          'geister_0',
          'obst_-1',
          'obst_x',
          'obst_1_2',
          'obst_1.5',
          'obst_0x',
          'obst_01'
        ])
      },
      expected: ['obst.apfel', 'zahlen.zwei', 'obst.kiwi', 'zahlen.eins', 'obst.banane']
    },
    {
      name: 'mixed dotted and legacy ids deduplicate in Set insertion order',
      store: {
        [STARRED_KEY]: JSON.stringify(['zahlen.eins', 'obst_1', 'obst.banane', 'obst_0'])
      },
      expected: ['zahlen.eins', 'obst.banane', 'obst.apfel']
    },
    {
      name: 'synchronous throwing appStorage.get -> empty Set and no writes',
      options: { appStorageGetThrows: true },
      store: { [STARRED_KEY]: JSON.stringify(['obst.apfel']) },
      expected: []
    },
    {
      name: 'previous in-memory starredSet is replaced on missing key',
      initialStarred: ['obst.apfel'],
      store: {},
      expected: []
    }
  ];

  for (const c of cases) {
    it(c.name, async () => {
      const sb = createEngineSandbox({
        ...(c.options || {}),
        store: c.store || {},
        ...(c.initialStarred !== undefined ? { starred: c.initialStarred } : {})
      });

      await sb.loadStarred();

      expect(sb.getStarredSet()).toBeInstanceOf(Set);
      expect(sb.getStarred()).toEqual(c.expected);
      expect(sb.writes()).toEqual([]);
    });
  }
});

describe('loadSrs contract', () => {
  const cases = [
    {
      name: 'missing key -> empty object and no writes',
      store: {},
      expected: {}
    },
    {
      name: 'empty stored string (falsy) -> empty object and no writes',
      store: { [SRS_KEY]: '' },
      expected: {}
    },
    {
      name: 'invalid JSON -> empty object and no writes',
      store: { [SRS_KEY]: '{not-json' },
      expected: {}
    },
    {
      name: 'JSON array -> empty object and no writes',
      store: { [SRS_KEY]: '[]' },
      expected: {}
    },
    {
      name: 'JSON null -> empty object and no writes',
      store: { [SRS_KEY]: 'null' },
      expected: {}
    },
    {
      name: 'JSON string -> empty object and no writes',
      store: { [SRS_KEY]: '"obst.apfel"' },
      expected: {}
    },
    {
      name: 'JSON number -> empty object and no writes',
      store: { [SRS_KEY]: '42' },
      expected: {}
    },
    {
      name: 'JSON boolean -> empty object and no writes',
      store: { [SRS_KEY]: 'true' },
      expected: {}
    },
    {
      name: 'empty object -> empty object and no writes',
      store: { [SRS_KEY]: '{}' },
      expected: {}
    },
    {
      name: 'valid records are normalized, extra fields dropped, and missing dates default to today',
      store: {
        [SRS_KEY]: JSON.stringify({
          'obst.apfel': { box: 2, lastDate: '2026-01-10', nextDate: '2026-01-13', extra: 'drop' },
          'obst.banane': { box: 0, lastDate: '', nextDate: '9999-12-31' },
          'zahlen.eins': { box: 4, lastDate: '2026-01-01' },
          'zahlen.zwei': { box: 3, nextDate: '2026-02-01' }
        })
      },
      expected: {
        'obst.apfel': { box: 2, lastDate: '2026-01-10', nextDate: '2026-01-13' },
        'obst.banane': { box: 0, lastDate: '', nextDate: '9999-12-31' },
        'zahlen.eins': { box: 4, lastDate: '2026-01-01', nextDate: FIXED_TODAY },
        'zahlen.zwei': { box: 3, lastDate: FIXED_TODAY, nextDate: '2026-02-01' }
      }
    },
    {
      name: 'box keeps only integers 0..4; anything else becomes 0',
      store: {
        [SRS_KEY]: JSON.stringify({
          'obst.apfel': { box: -1, lastDate: 'a', nextDate: 'b' },
          'obst.banane': { box: 5, lastDate: 'a', nextDate: 'b' },
          'obst.kiwi': { box: 1.5, lastDate: 'a', nextDate: 'b' },
          'zahlen.eins': { box: '2', lastDate: 'a', nextDate: 'b' },
          'zahlen.zwei': { box: 0 }
        })
      },
      expected: {
        'obst.apfel': { box: 0, lastDate: 'a', nextDate: 'b' },
        'obst.banane': { box: 0, lastDate: 'a', nextDate: 'b' },
        'obst.kiwi': { box: 0, lastDate: 'a', nextDate: 'b' },
        'zahlen.eins': { box: 0, lastDate: 'a', nextDate: 'b' },
        'zahlen.zwei': { box: 0, lastDate: FIXED_TODAY, nextDate: FIXED_TODAY }
      }
    },
    {
      name: 'box boundary values 0 and 4 are kept',
      store: {
        [SRS_KEY]: JSON.stringify({
          'obst.apfel': { box: 0, lastDate: 'a', nextDate: 'b' },
          'zahlen.zwei': { box: 4, lastDate: 'a', nextDate: 'b' }
        })
      },
      expected: {
        'obst.apfel': { box: 0, lastDate: 'a', nextDate: 'b' },
        'zahlen.zwei': { box: 4, lastDate: 'a', nextDate: 'b' }
      }
    },
    {
      name: 'non-object record values are dropped while valid records survive',
      store: {
        [SRS_KEY]: JSON.stringify({
          'obst.apfel': null,
          'obst.banane': [],
          'obst.kiwi': 'x',
          'zahlen.eins': { box: 1, lastDate: '2026-01-01', nextDate: '2026-01-02' },
          'zahlen.zwei': true
        })
      },
      expected: {
        'zahlen.eins': { box: 1, lastDate: '2026-01-01', nextDate: '2026-01-02' }
      }
    },
    {
      name: 'unknown dotted keys and keys without a separator are dropped',
      store: {
        [SRS_KEY]: JSON.stringify({
          'obst.apfel': { box: 1, lastDate: 'a', nextDate: 'b' },
          'obst.unknown': { box: 1, lastDate: 'a', nextDate: 'b' },
          'foo.bar': { box: 2, lastDate: 'a', nextDate: 'b' },
          'obst': { box: 1, lastDate: 'a', nextDate: 'b' },
          'obst_': { box: 1, lastDate: 'a', nextDate: 'b' }
        })
      },
      expected: {
        'obst.apfel': { box: 1, lastDate: 'a', nextDate: 'b' }
      }
    },
    {
      name: 'legacy cat_idx keys migrate to active word ids with normalized records',
      store: {
        [SRS_KEY]: JSON.stringify({
          'obst_0': { box: 1, lastDate: '2026-01-01', nextDate: '2026-01-02' },
          'zahlen_1': { box: 4, lastDate: '2026-01-03', nextDate: '9999-12-31' },
          'obst_2': { box: 0, lastDate: '2026-01-04', nextDate: '2026-01-05' }
        })
      },
      expected: {
        'obst.apfel': { box: 1, lastDate: '2026-01-01', nextDate: '2026-01-02' },
        'zahlen.zwei': { box: 4, lastDate: '2026-01-03', nextDate: '9999-12-31' },
        'obst.kiwi': { box: 0, lastDate: '2026-01-04', nextDate: '2026-01-05' }
      }
    },
    {
      name: 'legacy invalid ids are dropped while parseInt-style ids still map',
      store: {
        [SRS_KEY]: JSON.stringify({
          'obst_3': { box: 1, lastDate: 'a', nextDate: 'b' },
          'geister_0': { box: 1, lastDate: 'a', nextDate: 'b' },
          'obst_-1': { box: 1, lastDate: 'a', nextDate: 'b' },
          'obst_x': { box: 1, lastDate: 'a', nextDate: 'b' },
          'obst_1_2': { box: 1, lastDate: 'a', nextDate: 'b' },
          'obst_0': { box: 2, lastDate: '2026-01-06', nextDate: '2026-01-07' },
          'obst_1.5': { box: 3, lastDate: '2026-01-08', nextDate: '2026-01-09' },
          'obst_01': { box: 4, lastDate: '2026-01-10', nextDate: '2026-01-11' }
        })
      },
      expected: {
        'obst.apfel': { box: 2, lastDate: '2026-01-06', nextDate: '2026-01-07' },
        'obst.banane': { box: 4, lastDate: '2026-01-10', nextDate: '2026-01-11' }
      }
    },
    {
      name: 'synchronous throwing appStorage.get -> empty object and no writes',
      options: { appStorageGetThrows: true },
      store: { [SRS_KEY]: JSON.stringify({ 'obst.apfel': { box: 2, lastDate: 'a', nextDate: 'b' } }) },
      expected: {}
    },
    {
      name: 'previous in-memory srsStore is replaced on missing key',
      initialSrs: { 'obst.apfel': { box: 2, lastDate: 'a', nextDate: 'b' } },
      store: {},
      expected: {}
    }
  ];

  for (const c of cases) {
    it(c.name, async () => {
      const sb = createEngineSandbox({
        ...(c.options || {}),
        store: c.store || {},
        ...(c.initialSrs !== undefined ? { srs: c.initialSrs } : {})
      });

      await sb.loadSrs();

      expect(sb.getSrs()).toEqual(c.expected);
      expect(sb.writes()).toEqual([]);
    });
  }
});

describe('async-vs-sync ordering of the four loaders', () => {
  it('loadStarred/loadSrs finish synchronously while loadProgress/loadStats wait for their storage promises', async () => {
    let resolveProgress;
    let resolveStats;
    const progressPromise = new Promise((resolve) => { resolveProgress = resolve; });
    const statsPromise = new Promise((resolve) => { resolveStats = resolve; });
    const initialProgress = { obst: { mcq: { unlocked: 1, counts: { 'obst.apfel': 1 } } } };
    const initialStats = {
      lastDate: '2026-01-01',
      current: 1,
      longest: 1,
      totalAnswered: 1,
      totalCorrect: 1,
      todayCount: 1
    };
    const sb = createEngineSandbox({
      store: {
        [PROGRESS_KEY]: JSON.stringify({
          zahlen: { written: { unlocked: 2, counts: { 'zahlen.zwei': 4 } } }
        }),
        [STATS_KEY]: JSON.stringify({
          lastDate: '2026-02-03',
          current: 5,
          longest: 9,
          totalAnswered: 40,
          totalCorrect: 32,
          todayCount: 7
        }),
        [STARRED_KEY]: JSON.stringify(['obst_0', 'zahlen.zwei']),
        [SRS_KEY]: JSON.stringify({
          'obst.apfel': { box: 2, lastDate: '2026-01-10', nextDate: '2026-01-13' }
        })
      },
      progress: initialProgress,
      stats: initialStats,
      windowStorageGet: ({ key }) => (key === PROGRESS_KEY ? progressPromise : statsPromise)
    });

    const progressLoad = sb.loadProgress();
    const statsLoad = sb.loadStats();
    const starredLoad = sb.loadStarred();
    const srsLoad = sb.loadSrs();

    // Starred/SRS are async functions with no await: their bodies already ran.
    expect(sb.getStarred()).toEqual(['obst.apfel', 'zahlen.zwei']);
    expect(sb.getSrs()).toEqual({
      'obst.apfel': { box: 2, lastDate: '2026-01-10', nextDate: '2026-01-13' }
    });
    // Progress/Stats are suspended at await window.storage.get.
    expect(sb.getProgress()).toEqual(initialProgress);
    expect(sb.getStats()).toEqual(initialStats);
    expect(sb.getProgressReady()).toBe(false);
    expect(sb.writes()).toEqual([]);

    resolveProgress({
      value: JSON.stringify({
        zahlen: { written: { unlocked: 2, counts: { 'zahlen.zwei': 4 } } }
      })
    });
    resolveStats({
      value: JSON.stringify({
        lastDate: '2026-02-03',
        current: 5,
        longest: 9,
        totalAnswered: 40,
        totalCorrect: 32,
        todayCount: 7
      })
    });
    await Promise.all([progressLoad, statsLoad, starredLoad, srsLoad]);

    expect(sb.getProgress()).toEqual({
      zahlen: { written: { unlocked: 2, counts: { 'zahlen.zwei': 4 } } }
    });
    expect(sb.getStats()).toEqual({
      lastDate: '2026-02-03',
      current: 5,
      longest: 9,
      totalAnswered: 40,
      totalCorrect: 32,
      todayCount: 7
    });
    expect(sb.getProgressReady()).toBe(true);
    expect(sb.getStarred()).toEqual(['obst.apfel', 'zahlen.zwei']);
    expect(sb.getSrs()).toEqual({
      'obst.apfel': { box: 2, lastDate: '2026-01-10', nextDate: '2026-01-13' }
    });
    expect(sb.writes()).toEqual([]);
  });
});
