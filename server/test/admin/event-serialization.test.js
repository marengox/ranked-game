import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { configure, testStore } from '../engine/helpers.js';
import { fromPool } from '../../src/core/db.js';
import { migrate } from '../../src/core/migrate.js';
import { Store } from '../../src/engine/store.js';
import { applyTier, eventId, getEvent, rescoreEvent } from '../../src/admin/events.js';

const now = new Date('2026-11-18T12:00:00Z');
const verdict = { kind: 'social', gateModel: 'gate', gateVersion: '1', gateAnswers: {}, relevant: true,
  scoreModel: 'score', scoreVersion: '1', tier: 'small', points: 3, rationale: 'Initial score.' };
async function seed(db, ref) {
  const s = new Store(db, { now: () => now });
  await s.saveVerdict({ ...verdict, ref }, { player: 'cleo' });
  await s.award({ player: 'cleo', eventAt: now, points: 3, kind: 'social', ref });
  return eventId('l', 'social', ref);
}
const correct = (db, id, tier, extra = {}) => applyTier(db, id, { tier, reason: 'Reviewed evidence', now, ...extra });
const history = async (db, ref) => (await db.query(`SELECT from_tier, to_tier, from_points::float8 AS before, to_points::float8 AS after
  FROM event_overrides WHERE event_ref = $1 ORDER BY id`, [ref])).rows;

async function checkTransitions(db, id) {
  const { tier, points, ref } = await getEvent(db, id);
  const [first, last] = await history(db, ref);
  assert.deepEqual(new Set([first.to_tier, last.to_tier]), new Set(['significant', 'major']));
  assert.deepEqual([first.from_tier, first.before], ['small', 3]);
  assert.deepEqual([last.from_tier, last.before], [first.to_tier, first.after]);
  assert.deepEqual([tier, points], [last.to_tier, last.to_tier === 'major' ? 20 : 8]);
  assert.equal(last.after, points);
}

test('concurrent corrections at the same timestamp form one chain', async (t) => {
  const { db } = await testStore(t, now);
  const id = await seed(db, 'different');
  await Promise.all(['significant', 'major'].map((tier) => correct(db, id, tier)));
  await checkTransitions(db, id);

  const same = await seed(db, 'same');
  const results = await Promise.allSettled([correct(db, same, 'major'), correct(db, same, 'major')]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(results.find((r) => r.status === 'rejected').reason.status, 409);
  assert.equal((await history(db, 'same')).length, 1);
  assert.equal((await getEvent(db, same)).points, 20);
});

test('a re-score uses the latest tier even when an override lands during evaluation', async (t) => {
  const { db } = await testStore(t, now);
  const id = await seed(db, 'rescore');
  const result = await rescoreEvent(db, id, { now, evaluate: async () => {
    await correct(db, id, 'significant');
    return { ...verdict, tier: 'major', points: 20 };
  } });
  assert.equal(result.from, 'significant');
  assert.equal(result.delta, 12);
  await checkTransitions(db, id);
});

test('failure recording a correction rolls back its award and verdict update', async (t) => {
  const { db, store } = await testStore(t, now);
  const id = await seed(db, 'rollback');
  const ledger = await store.ledgerRows();
  await assert.rejects(correct(db, id, 'major', { actor: { id: -1 } }), { code: '23503' });
  assert.deepEqual(await store.ledgerRows(), ledger);
  assert.deepEqual(await history(db, 'rollback'), []);
  assert.equal((await getEvent(db, id)).tier, 'small');
});

// Set TEST_POSTGRES_URL to run against two independent PostgreSQL sessions.
// Only a unique, test-owned schema is migrated and removed.
test('PostgreSQL: a second connection corrects the balance committed by the first', { skip: !process.env.TEST_POSTGRES_URL }, async (t) => {
  const schema = 'test_events_' + randomUUID().replaceAll('-', '');
  const options = { connectionString: process.env.TEST_POSTGRES_URL, max: 1 };
  const admin = new pg.Pool(options);
  const connect = () => fromPool(new pg.Pool({ ...options, options: '-c search_path=' + schema }));
  const first = connect(), second = connect();
  await admin.query('CREATE SCHEMA ' + schema);
  t.after(async () => {
    await Promise.all([first.close(), second.close()]);
    try { await admin.query('DROP SCHEMA ' + schema + ' CASCADE'); } finally { await admin.end(); }
  });
  await migrate(first);
  await configure(first);
  const id = await seed(first, 'two-sessions');
  const pid = async (db) => (await db.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
  const owner = await pid(first), waiter = await pid(second);
  assert.notEqual(owner, waiter);
  // Don't release the first writer until PostgreSQL confirms the second is
  // waiting on its lock. Without the event lock it blocks much later, after
  // computing a stale delta, which the history assertions below will catch.
  let writing, release;
  const uncommitted = new Promise((r) => { writing = r; });
  const resume = new Promise((r) => { release = r; });
  const writer = { ...first, tx: (fn) => first.tx(async (tx) => {
    const result = await fn(tx); writing(); await resume; return result;
  }) };
  const a = correct(writer, id, 'significant');
  await Promise.race([a, uncommitted]);
  const b = correct(second, id, 'major');
  try {
    const deadline = Date.now() + 10_000;
    while (!(await admin.query('SELECT $1 = ANY(pg_blocking_pids($2)) AS blocked', [owner, waiter])).rows[0].blocked) {
      assert.ok(Date.now() < deadline, 'expected second transaction to wait on the first');
      await Promise.race([b.then(() => assert.fail('second writer committed before the first')), new Promise((r) => setTimeout(r, 10))]);
    }
  } finally { release(); await Promise.all([a, b]); }
  await checkTransitions(first, id);
});
