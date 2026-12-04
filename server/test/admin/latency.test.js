// The admin latency view: p50 and p95 per stage (message to seen, seen to classified, classified to awarded, awarded
// to LP) and end to end, for a chosen window, against the 60-second target.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from '../helpers.js';
import { issueSetupToken } from '../../src/core/setup.js';
import { freshEngineDb } from '../engine/helpers.js';
import { readLatency } from '../../src/admin/latency.js';

const NOW = new Date('2026-11-20T12:00:00Z');
const ago = (seconds) => new Date(+NOW - seconds * 1000).toISOString();
// [source, ref, message, seen, classified, awarded, applied] in seconds before NOW (null: not reached).
async function seed(db, rows) {
  for (const [source, ref, ...times] of rows) {
    const [occurred, seen, classified, awarded, applied] = times.map((s) => (s === null ? null : ago(s)));
    await db.query(`INSERT INTO outreach_timings (source, ref, occurred_at, seen_at, classified_at, awarded_at, applied_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7)`, [source, ref, occurred, seen, classified, awarded, applied]);
  }
}

test('latency: p50 and p95 per stage and end to end, per channel, in the window; catch-up and older rows left out', async (t) => {
  const { db } = await freshEngineDb();
  t.after(() => db.close());
  // End to end 30, 40, 50, 60 and 200 seconds; stages split each.
  await seed(db, [
    ['email', 'a', 1030, 1020, 1010, 1005, 1000],
    ['email', 'b', 1040, 1030, 1020, 1010, 1000],
    ['calendar', 'c', 1050, 1040, 1020, 1010, 1000],
    ['signed', 'd', 1060, 1040, 1030, 1010, 1000],
    ['drive', 'e', 1200, 1100, 1050, 1010, 1000],
    // Rejected: seen and classified, never awarded.
    ['email', 'f', 1000, 990, 980, null, null],
    // History read on connect (seen two days after the message): catch-up, not latency.
    ['email', 'g', 3 * 86400, 1000, 990, 980, 970],
    // Seen before the window.
    ['email', 'h', 2 * 86400 + 60, 2 * 86400, 2 * 86400, 2 * 86400, 2 * 86400],
  ]);
  const view = await readLatency(db, { window: '24h', now: NOW });
  assert.equal(view.window, '24h');
  assert.equal(view.from, ago(86400));
  assert.equal(view.targetSeconds, 60);
  assert.deepEqual({ events: view.events, catchUp: view.catchUp }, { events: 6, catchUp: 1 });
  assert.deepEqual(view.stages.map((s) => [s.stage, s.count, s.p50, s.p95]), [
    ['seen', 6, 10, 80], ['classified', 6, 10, 42.5], ['awarded', 5, 10, 36], ['applied', 5, 10, 10],
  ]);
  assert.deepEqual(view.endToEnd, { count: 5, p50: 50, p95: 172, withinTarget: true });
  assert.deepEqual(view.channels, [
    { channel: 'calendar', count: 1, p50: 50, p95: 50 },
    { channel: 'drive', count: 1, p50: 200, p95: 200 },
    { channel: 'email', count: 2, p50: 35, p95: 39.5 },
    { channel: 'signed', count: 1, p50: 60, p95: 60 },
  ]);
  // A wider window takes in the older row.
  assert.equal((await readLatency(db, { window: '7d', now: NOW })).endToEnd.count, 6);
});

test('latency: nothing recorded yet reads as empty, not as meeting the target', async (t) => {
  const { db } = await freshEngineDb();
  t.after(() => db.close());
  const view = await readLatency(db, { now: NOW });
  assert.equal(view.window, '7d');
  assert.deepEqual(view.endToEnd, { count: 0, p50: null, p95: null, withinTarget: null });
  assert.deepEqual(view.channels, []);
});

test('GET /api/admin/latency is admin-only and takes a window', async (t) => {
  const app = await startApp({ env: { RANKED_DEV_LOGIN: '1' } });
  t.after(() => app.close());
  const admin = app.client();
  assert.equal((await admin.post('/api/auth/dev', { email: 'ada@northwind.example', name: 'Ada', setup: await issueSetupToken(app.db) })).status, 200);
  assert.equal((await app.client().get('/api/admin/latency')).status, 401);
  const { status, data } = await admin.get('/api/admin/latency?window=30d');
  assert.equal(status, 200);
  assert.equal(data.window, '30d');
  assert.deepEqual(data.windows, ['1h', '24h', '7d', '30d']);
  assert.equal((await admin.get('/api/admin/latency?window=1y')).status, 400);
});
