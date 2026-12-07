/**
 * tests/firestore_rules.test.js
 * Verification of firestore.rules hardening.
 *
 * Two layers:
 *  1. Static checks (always run): the rules file declares single-owner guard,
 *     whitelisted & required keys (hasAll and hasOnly), schema version, and realistic bounds.
 *  2. Behavioural checks against the Firestore emulator (needs Java 21+ and firebase-tools).
 *     - If emulator / Java is missing, reports NOT MEASURED (never claims pass).
 *     - When emulator runs, tests single-owner isolation, placeholder fail-closed,
 *       bounds on maps, lists, strings, dailyGoal range [5, 200], and subcollection denials.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import net from 'net';

const REQUIRE_EMULATOR = process.env.REQUIRE_EMULATOR === '1' || !!process.env.FIRESTORE_EMULATOR_HOST;
const rulesContent = fs.readFileSync(path.resolve(__dirname, '../firestore.rules'), 'utf8');

// The designated owner UID used for testing configured owner state
const TEST_OWNER_UID = 'test_owner_uid_123';
// Rules with placeholder replaced with a valid test owner UID
const rulesConfiguredOwner = rulesContent.replace(/ALLOWED_UID_PLACEHOLDER/g, TEST_OWNER_UID);

let testEnvPlaceholder = null;
let testEnvOwner = null;
let emulatorRunning = false;
let emulatorError = null;

const validPayload = () => ({
  schemaVersion: 1,
  dataVersion: 1,
  updatedAt: '2026-10-09T00:00:00Z',
  progress: { obst: { mcq: { unlocked: 5, counts: { '0': 2 } } } },
  stats: { current: 3, longest: 5, totalAnswered: 30, totalCorrect: 25 },
  starred: ['obst_0'],
  srs: { obst_0: { box: 1, lastDate: '2026-10-09' } },
  dailyGoal: { target: 20 }
});

describe('Firestore Security Rules: static guards', () => {
  it('declares deny-by-default on all collections', () => {
    expect(rulesContent).toContain('match /{document=**}');
    expect(rulesContent).toContain('allow read, write: if false;');
  });

  it('declares single-owner check isOwner with ALLOWED_UID_PLACEHOLDER', () => {
    expect(rulesContent).toContain('function isOwner(userId)');
    expect(rulesContent).toContain("request.auth.uid == 'ALLOWED_UID_PLACEHOLDER'");
    expect(rulesContent).toContain('request.auth.uid == userId');
    expect(rulesContent).not.toMatch(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
    const isOwnerMatch = rulesContent.match(/function\s+isOwner\s*\([^)]*\)\s*\{[\s\S]*?\}/);
    expect(isOwnerMatch).not.toBeNull();
    const uidLike = isOwnerMatch[0].match(/\b[A-Za-z0-9_-]{28}\b/g) || [];
    expect(uidLike).toEqual([]);
  });

  it('enforces both hasAll and hasOnly on all 8 required top-level keys', () => {
    const requiredKeys = ['schemaVersion', 'dataVersion', 'updatedAt', 'progress', 'stats', 'starred', 'srs', 'dailyGoal'];
    for (const k of requiredKeys) {
      expect(rulesContent).toContain(`'${k}'`);
    }
    expect(rulesContent).toContain('keys().hasAll([');
    expect(rulesContent).toContain('keys().hasOnly([');
  });

  it('enforces schemaVersion == 1 and dataVersion >= 1', () => {
    expect(rulesContent).toContain('request.resource.data.schemaVersion is int');
    expect(rulesContent).toContain('request.resource.data.schemaVersion == 1');
    expect(rulesContent).toContain('request.resource.data.dataVersion is int');
    expect(rulesContent).toContain('request.resource.data.dataVersion >= 1');
  });

  it('enforces structural bounds on progress, stats, starred, srs, and dailyGoal', () => {
    expect(rulesContent).toContain('request.resource.data.progress.size() <= 100');
    expect(rulesContent).toContain('request.resource.data.stats.size() <= 20');
    expect(rulesContent).toContain('request.resource.data.starred.size() <= 5000');
    expect(rulesContent).toContain('request.resource.data.srs.size() <= 5000');
    expect(rulesContent).not.toContain('request.resource.data.progress.size() <= 35');
    expect(rulesContent).not.toContain('request.resource.data.stats.size() <= 10');
    expect(rulesContent).not.toContain('request.resource.data.starred.size() <= 2500');
    expect(rulesContent).not.toContain('request.resource.data.srs.size() <= 2500');
    expect(rulesContent).not.toContain('request.resource.data.starred.size() <= 1200');
    expect(rulesContent).not.toContain('request.resource.data.srs.size() <= 1200');
    expect(rulesContent).toContain('request.resource.data.dailyGoal.target >= 5');
    expect(rulesContent).toContain('request.resource.data.dailyGoal.target <= 200');
    expect(rulesContent).toContain('request.resource.data.updatedAt.size() <= 40');
  });
});

describe('Firestore Security Rules: emulator behaviour', () => {
  beforeAll(async () => {
    try {
      const hostEnv = process.env.FIRESTORE_EMULATOR_HOST;
      const host = hostEnv ? hostEnv.split(':')[0] : '127.0.0.1';
      const port = hostEnv ? parseInt(hostEnv.split(':')[1], 10) : 8080;

      const isOpen = await new Promise((resolve) => {
        const socket = new net.Socket();
        socket.setTimeout(800);
        socket.on('connect', () => { socket.destroy(); resolve(true); });
        socket.on('timeout', () => { socket.destroy(); resolve(false); });
        socket.on('error', () => { socket.destroy(); resolve(false); });
        socket.connect(port, host);
      });
      if (!isOpen) {
        throw new Error(`Firestore emulator is not reachable at ${host}:${port}`);
      }

      const { initializeTestEnvironment } = await import('@firebase/rules-unit-testing');

      // 1. Environment with repo placeholder rules
      testEnvPlaceholder = await initializeTestEnvironment({
        projectId: 'demo-german-app-placeholder',
        firestore: { rules: rulesContent, host, port }
      });

      // 2. Environment with configured owner rules
      testEnvOwner = await initializeTestEnvironment({
        projectId: 'demo-german-app-owner',
        firestore: { rules: rulesConfiguredOwner, host, port }
      });

      emulatorRunning = true;
    } catch (e) {
      emulatorRunning = false;
      emulatorError = e;
      if (REQUIRE_EMULATOR) {
        throw new Error('REQUIRE_EMULATOR=1 but the Firestore emulator is unavailable: ' + (e && e.message));
      }
    }
  });

  afterAll(async () => {
    if (testEnvPlaceholder) await testEnvPlaceholder.cleanup();
    if (testEnvOwner) await testEnvOwner.cleanup();
  });

  beforeEach(async (ctx) => {
    if (!emulatorRunning) {
      console.log('NOT MEASURED: Firestore emulator is not running.');
      ctx.skip();
      return;
    }
    await testEnvPlaceholder.clearFirestore();
    await testEnvOwner.clearFirestore();
  });

  const db = (ctxUser) => ctxUser.firestore();

  it('placeholder rules fail closed: even user accessing their matching userId is DENIED', async () => {
    const { assertFails } = await import('@firebase/rules-unit-testing');
    const alice = testEnvPlaceholder.authenticatedContext('alice');
    // Alice accesses users/alice -> denied because 'alice' !== 'ALLOWED_UID_PLACEHOLDER'
    await assertFails(db(alice).doc('users/alice').set(validPayload()));
    await assertFails(db(alice).doc('users/alice').get());
    await assertFails(db(alice).doc('users/alice').delete());
  });

  it('configured owner can create, read, update, and delete their own document', async () => {
    const { assertSucceeds } = await import('@firebase/rules-unit-testing');
    const owner = testEnvOwner.authenticatedContext(TEST_OWNER_UID);
    const docRef = db(owner).doc(`users/${TEST_OWNER_UID}`);

    // Create
    await assertSucceeds(docRef.set(validPayload()));
    // Read
    await assertSucceeds(docRef.get());
    // Update
    await assertSucceeds(docRef.set({ ...validPayload(), starred: ['obst_1'] }));
    // Delete
    await assertSucceeds(docRef.delete());
  });

  it('other authenticated users cannot read, write, or delete owner or own documents', async () => {
    const { assertFails, assertSucceeds } = await import('@firebase/rules-unit-testing');
    const owner = testEnvOwner.authenticatedContext(TEST_OWNER_UID);
    const bob = testEnvOwner.authenticatedContext('bob');

    await assertSucceeds(db(owner).doc(`users/${TEST_OWNER_UID}`).set(validPayload()));

    // Bob cannot read/write/delete owner's document
    await assertFails(db(bob).doc(`users/${TEST_OWNER_UID}`).get());
    await assertFails(db(bob).doc(`users/${TEST_OWNER_UID}`).set(validPayload()));
    await assertFails(db(bob).doc(`users/${TEST_OWNER_UID}`).delete());

    // Bob cannot create or read his own document users/bob because bob !== TEST_OWNER_UID
    await assertFails(db(bob).doc('users/bob').set(validPayload()));
    await assertFails(db(bob).doc('users/bob').get());
  });

  it('unauthenticated requests are denied everything', async () => {
    const { assertFails } = await import('@firebase/rules-unit-testing');
    const anon = testEnvOwner.unauthenticatedContext();
    await assertFails(db(anon).doc(`users/${TEST_OWNER_UID}`).get());
    await assertFails(db(anon).doc(`users/${TEST_OWNER_UID}`).set(validPayload()));
  });

  it('rejects unknown extra keys (hasOnly whitelist)', async () => {
    const { assertFails } = await import('@firebase/rules-unit-testing');
    const owner = testEnvOwner.authenticatedContext(TEST_OWNER_UID);
    const docRef = db(owner).doc(`users/${TEST_OWNER_UID}`);

    await assertFails(docRef.set({ ...validPayload(), unknownExtraKey: true }));
    await assertFails(docRef.set({ ...validPayload(), isAdmin: true }));
  });

  it('rejects missing required keys (hasAll)', async () => {
    const { assertFails } = await import('@firebase/rules-unit-testing');
    const owner = testEnvOwner.authenticatedContext(TEST_OWNER_UID);
    const docRef = db(owner).doc(`users/${TEST_OWNER_UID}`);

    const { srs, ...withoutSrs } = validPayload();
    await assertFails(docRef.set(withoutSrs));

    const { dailyGoal, ...withoutGoal } = validPayload();
    await assertFails(docRef.set(withoutGoal));
  });

  it('rejects invalid schemaVersion and wrong data types', async () => {
    const { assertFails } = await import('@firebase/rules-unit-testing');
    const owner = testEnvOwner.authenticatedContext(TEST_OWNER_UID);
    const docRef = db(owner).doc(`users/${TEST_OWNER_UID}`);

    await assertFails(docRef.set({ ...validPayload(), schemaVersion: 2 }));
    await assertFails(docRef.set({ ...validPayload(), schemaVersion: '1' }));
    await assertFails(docRef.set({ ...validPayload(), dataVersion: 0 }));
    await assertFails(docRef.set({ ...validPayload(), starred: { obst_0: true } })); // starred must be list
    await assertFails(docRef.set({ ...validPayload(), progress: [] })); // progress must be map
    await assertFails(docRef.set({ ...validPayload(), stats: 'stats' })); // stats must be map
  });

  it('rejects oversize maps, lists, and strings', async () => {
    const { assertFails } = await import('@firebase/rules-unit-testing');
    const owner = testEnvOwner.authenticatedContext(TEST_OWNER_UID);
    const docRef = db(owner).doc(`users/${TEST_OWNER_UID}`);

    // Progress > 100 keys
    const bigProgress = {};
    for (let i = 0; i < 101; i++) {
      bigProgress[`cat_${i}`] = { mcq: { unlocked: 1 } };
    }
    await assertFails(docRef.set({ ...validPayload(), progress: bigProgress }));

    // Starred > 5000 items
    const bigStarred = new Array(5001).fill('obst_0');
    await assertFails(docRef.set({ ...validPayload(), starred: bigStarred }));

    // SRS > 5000 entries
    const bigSrs = {};
    for (let i = 0; i < 5001; i++) {
      bigSrs[`w_${i}`] = { box: 1 };
    }
    await assertFails(docRef.set({ ...validPayload(), srs: bigSrs }));

    // Stats > 20 keys
    const bigStats = {};
    for (let i = 0; i < 21; i++) {
      bigStats[`s_${i}`] = i;
    }
    await assertFails(docRef.set({ ...validPayload(), stats: bigStats }));

    // updatedAt > 40 chars
    const longTimestamp = '2026-10-09T00:00:00.0000000000000000000000Z';
    await assertFails(docRef.set({ ...validPayload(), updatedAt: longTimestamp }));
  });

  it('accepts boundary sizes (100 progress, 20 stats, 5000 starred, 5000 srs) and rejects one over', async () => {
    const { assertSucceeds, assertFails } = await import('@firebase/rules-unit-testing');
    const owner = testEnvOwner.authenticatedContext(TEST_OWNER_UID);
    const docRef = db(owner).doc(`users/${TEST_OWNER_UID}`);

    // Regression: the incident case (40 categories in progress) must be accepted
    const progress40 = {};
    for (let i = 0; i < 40; i++) {
      progress40[`cat_${i}`] = { mcq: { unlocked: 1 } };
    }
    await assertSucceeds(docRef.set({ ...validPayload(), progress: progress40 }));

    // Boundary: 100 progress keys accepted, 101 rejected
    const progress100 = {};
    for (let i = 0; i < 100; i++) {
      progress100[`cat_${i}`] = { mcq: { unlocked: 1 } };
    }
    await assertSucceeds(docRef.set({ ...validPayload(), progress: progress100 }));
    await assertFails(docRef.set({ ...validPayload(), progress: { ...progress100, cat_100: { mcq: { unlocked: 1 } } } }));

    // Boundary: 20 stats keys accepted, 21 rejected
    const stats20 = {};
    for (let i = 0; i < 20; i++) {
      stats20[`s_${i}`] = i;
    }
    await assertSucceeds(docRef.set({ ...validPayload(), stats: stats20 }));
    await assertFails(docRef.set({ ...validPayload(), stats: { ...stats20, s_20: 20 } }));

    // Regression: 2501 starred items (previously rejected) is now accepted
    const starred2501 = new Array(2501).fill('obst_0');
    await assertSucceeds(docRef.set({ ...validPayload(), starred: starred2501 }));

    // Boundary: 5000 starred accepted, 5001 rejected
    const starred5000 = new Array(5000).fill('obst_0');
    await assertSucceeds(docRef.set({ ...validPayload(), starred: starred5000 }));
    const starred5001 = new Array(5001).fill('obst_0');
    await assertFails(docRef.set({ ...validPayload(), starred: starred5001 }));

    // Regression: 2501 srs entries (previously rejected) is now accepted
    const srs2501 = {};
    for (let i = 0; i < 2501; i++) {
      srs2501[`w_${i}`] = { box: 1 };
    }
    await assertSucceeds(docRef.set({ ...validPayload(), srs: srs2501 }));

    // Boundary: 5000 srs accepted, 5001 rejected
    const srs5000 = {};
    for (let i = 0; i < 5000; i++) {
      srs5000[`w_${i}`] = { box: 1 };
    }
    await assertSucceeds(docRef.set({ ...validPayload(), srs: srs5000 }));
    const srs5001 = {};
    for (let i = 0; i < 5001; i++) {
      srs5001[`w_${i}`] = { box: 1 };
    }
    await assertFails(docRef.set({ ...validPayload(), srs: srs5001 }));
  });

  it('rejects dailyGoal outside [5, 200] range', async () => {
    const { assertFails, assertSucceeds } = await import('@firebase/rules-unit-testing');
    const owner = testEnvOwner.authenticatedContext(TEST_OWNER_UID);
    const docRef = db(owner).doc(`users/${TEST_OWNER_UID}`);

    // target < 5
    await assertFails(docRef.set({ ...validPayload(), dailyGoal: { target: 4 } }));
    // target > 200
    await assertFails(docRef.set({ ...validPayload(), dailyGoal: { target: 201 } }));
    // non-integer target
    await assertFails(docRef.set({ ...validPayload(), dailyGoal: { target: '20' } }));

    // Valid dailyGoal boundaries
    await assertSucceeds(docRef.set({ ...validPayload(), dailyGoal: { target: 5 } }));
    await assertSucceeds(docRef.set({ ...validPayload(), dailyGoal: { target: 200 } }));
  });

  it('denies any collection path other than users/{userId}', async () => {
    const { assertFails } = await import('@firebase/rules-unit-testing');
    const owner = testEnvOwner.authenticatedContext(TEST_OWNER_UID);

    await assertFails(db(owner).doc('other_collection/doc1').get());
    await assertFails(db(owner).doc('other_collection/doc1').set({ a: 1 }));
    await assertFails(db(owner).doc(`users/${TEST_OWNER_UID}/subcollection/doc1`).set({ a: 1 }));
  });
});
