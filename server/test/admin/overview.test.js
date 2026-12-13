import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from '../helpers.js';
import { issueSetupToken } from '../../src/core/setup.js';
import { recordHealth, recordSuccess, recordError } from '../../src/connectors/status.js';
import { Store } from '../../src/engine/store.js';
import { recordUsage } from '../../src/judges/usage.js';

const path = '/api/admin/overview';
async function setup(t) {
  const app = await startApp({ env: { RANKED_DEV_LOGIN: '1' } });
  t.after(() => app.close());
  const admin = app.client();
  assert.equal((await admin.post('/api/auth/dev', { email: 'ada@northwind.example', name: 'Ada', setup: await issueSetupToken(app.db) })).status, 200);
  return { app, admin, db: app.db };
}

test('overview on a fresh install shows the owner but no activity', async (t) => {
  const { app, admin } = await setup(t);
  assert.equal((await app.client().get(path)).status, 401);
  const { status, data } = await admin.get(path);
  assert.equal(status, 200);
  assert.deepEqual(data.setup, {
    companyName: '', authProviders: [], companyDescription: '', allowedDomains: [], members: 1, invites: 0,
    aiKeyConfigured: false, activePlayers: 0, seasons: 0, enabledConnectors: 0,
  });
  assert.deepEqual(data.connectors, []);
  assert.deepEqual(data.recentEvents, []);
  assert.deepEqual(data.aiUsage, { month: new Date().toISOString().slice(0, 7), calls: 0, errors: 0, inputTokens: 0, outputTokens: 0, costUsd: null });
});

test('overview summarizes live settings, enabled connector status, current UTC usage and latest scores', async (t) => {
  const { admin, db } = await setup(t);
  assert.equal((await admin.patch('/api/admin/settings', { values: {
    'company.name': 'Northwind Labs', 'company.description': 'A demo team', 'auth.providers': ['github'],
    'access.allowedDomains': ['northwind.example'], 'connectors.github.enabled': true,
  } })).status, 200);
  assert.equal((await admin.put('/api/admin/secrets/ai.anthropic.apiKey', { value: 'test-key' })).status, 200);
  assert.equal((await admin.post('/api/admin/invites', { email: 'ben@northwind.example', role: 'member' })).status, 200);
  assert.equal((await admin.post('/api/admin/players', { name: 'Ada' })).status, 200);
  await db.query("INSERT INTO seasons (name, starts_on, ends_on) VALUES ('Spring', '2026-03-01', '2026-05-31')");
  const at = '2026-03-03T09:00:00.000Z';
  await recordSuccess(db, 'github', at);
  await recordError(db, 'github', 'sync', 'Sync failed');
  await recordHealth(db, 'github', { ok: false });
  const usage = { provider: 'anthropic', model: 'fixture', role: 'score', inputTokens: 30, outputTokens: 12, ok: true };
  await recordUsage(db, usage);
  await db.query("UPDATE ai_usage SET at = date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' - interval '1 day'");
  await recordUsage(db, usage);
  const store = new Store(db);
  for (let i = 0; i < 11; i++) {
    await store.award({ player: 'ada', kind: 'social', ref: `post:${i}`, points: i + 1, eventAt: new Date(Date.parse(at) + i * 1000), note: JSON.stringify({ title: `Post ${i}` }) });
  }

  const { status, data } = await admin.get(path);
  assert.equal(status, 200);
  assert.deepEqual(data.setup, {
    companyName: 'Northwind Labs', companyDescription: 'A demo team', authProviders: ['github'], allowedDomains: ['northwind.example'],
    members: 1, invites: 1, activePlayers: 1, seasons: 1, enabledConnectors: 1, aiKeyConfigured: true,
  });
  assert.deepEqual(data.connectors, [{ id: 'github', label: 'GitHub', enabled: true, lastSyncAt: at, health: { ok: false }, lastError: 'Sync failed' }]);
  assert.deepEqual(data.aiUsage, { month: new Date().toISOString().slice(0, 7), calls: 1, errors: 0, inputTokens: 30, outputTokens: 12, costUsd: null });
  assert.equal(data.recentEvents.length, 10);
  assert.deepEqual(data.recentEvents.map((e) => e.points), [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]);
  const [latest] = data.recentEvents;
  assert.deepEqual([latest.player, latest.playerName, latest.kind, latest.title, latest.at], ['ada', 'Ada', 'social', 'Post 10', '2026-03-03T09:00:10.000Z']);
  assert.ok(!JSON.stringify(data).includes('test-key'));
});

test('only the affected player and admins see the Google reconnect warning until recovery', async (t) => {
  const { app, admin, db } = await setup(t);
  assert.equal((await admin.patch('/api/admin/connectors/google', { enabled: true })).status, 200);
  await admin.post('/api/admin/invites', { email: 'ben@northwind.example', role: 'member' });
  const ben = app.client();
  assert.equal((await ben.post('/api/auth/dev', { email: 'ben@northwind.example', name: 'Ben' })).status, 200);
  await db.query("INSERT INTO players (id, name, user_id) SELECT 'ben', 'Ben', id FROM users WHERE email='ben@northwind.example'");
  await db.query("INSERT INTO connections (user_id, connector, status, last_error) SELECT user_id, 'google', 'error', 'invalid_grant' FROM players WHERE id='ben'");
  assert.equal((await ben.get('/play/api/me')).data.googleWarning, true);
  assert.equal((await ben.get('/api/me')).data.googleWarning, true);
  assert.equal((await admin.get('/play/api/me')).data.googleWarning, false);
  assert.equal((await ben.get(path)).status, 403);
  assert.deepEqual((await admin.get(path)).data.googleWarnings, [{ id: 'ben', name: 'Ben' }]);
  await db.query("UPDATE connections SET status='connected', last_error=NULL WHERE connector='google'");
  assert.equal((await ben.get('/play/api/me')).data.googleWarning, false);
  assert.deepEqual((await admin.get(path)).data.googleWarnings, []);
});
