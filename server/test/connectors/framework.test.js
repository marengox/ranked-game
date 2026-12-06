// The connector framework over HTTP with the GitHub connector and a fake GitHub: an admin configures and enables
// GitHub, players link their logins, a signed webhook queues the merged PR, and the engine (fake judge runner)
// ingests, judges and scores it onto the board. Also: admin-only routes, secrets never returned, OAuth connections.
import test from 'node:test';
import assert from 'node:assert/strict';
import { issueSetupToken } from '../../src/core/setup.js';
import { engineFor } from '../../src/engine/service.js';
import { addConnector } from '../../src/connectors/registry.js';
import { signBody } from '../../src/connectors/github/webhook.js';
import { field } from '../../src/connectors/fields.js';
import { startApp } from '../helpers.js';
import { configure, legacyJudge, legacyEvaluator } from '../engine/helpers.js';
import { fakeApi } from './helpers.js';

const MERGED_AT = '2026-11-17T12:00:00Z';

// A recorded-style fake of the GitHub REST API for one organization and one merged PR by cleo.
function fakeGitHub() {
  const pr = { number: 12, title: 'Faster search for customers', body: 'Fixes #3', user: { login: 'Cleo-N', type: 'User' }, merged_at: MERGED_AT, created_at: '2026-11-16T09:00:00Z',
    state: 'closed', base: { ref: 'main' }, head: { ref: 'search' }, html_url: 'https://github.com/northwind-labs/app/pull/12', changed_files: 2, additions: 40, deletions: 3 };
  return fakeApi({
    'GET /orgs/northwind-labs/repos': () => [{ full_name: 'northwind-labs/app', default_branch: 'main', archived: false, fork: false }],
    'GET /repos/northwind-labs/app/pulls/12': () => pr,
    'GET /repos/northwind-labs/app/pulls/12/files': () => [{ filename: 'src/search.js', status: 'modified', additions: 40, deletions: 3, changes: 43, patch: '+fast' }],
    'GET /repos/northwind-labs/app/pulls/12/commits': () => [{ sha: 'abc', commit: { message: 'Faster search' } }],
    'GET /repos/northwind-labs/app/issues/3': () => ({ number: 3, title: 'Search is slow', body: 'Customers wait' }),
    'GET /user/4242': () => ({ id: 4242, login: 'benb' }),
  });
}

function fakeJudge() {
  const calls = [];
  const client = async (path, body) => {
    calls.push(path);
    return { answers: body.questions.map((q) => (q.type === 'predicate' ? { name: q.name, type: q.type, probability: 0.95 } : { name: q.name, type: q.type, choice: 'customer', probabilities: [], confidence: 0.9 })) };
  };
  const run = async ({ schema }) => {
    calls.push('judge');
    return schema.properties.tier ? { tier: 'small', rationale: 'Customers feel it' } : { size: 'M', summary: 'Search', reason: 'Work' };
  };
  return { calls, judge: legacyJudge({ run, evaluator: legacyEvaluator({ client, run }) }) };
}

async function until(check, ms = 15_000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 100));
  }
}

test('GitHub end to end: admin setup, player links, signed webhook, judged and on the board', async (t) => {
  const github = fakeGitHub();
  const app = await startApp({ env: { RANKED_DEV_LOGIN: '1' }, fetch: github.fetch });
  t.after(async () => { engineFor({ db: app.db }).close(); await app.close(); });
  await configure(app.db, { settings: { 'engine.backfillUntil': '' } });
  const admin = app.client(), cleo = app.client(), ben = app.client(), anon = app.client();
  assert.equal((await admin.post('/api/auth/dev', { email: 'ada@northwind.example', setup: await issueSetupToken(app.db) })).status, 200);
  assert.equal((await cleo.post('/api/auth/dev', { email: 'cleo@northwind.example' })).status, 200);
  assert.equal((await ben.post('/api/auth/dev', { email: 'ben@northwind.example' })).status, 200);

  // Admin only.
  assert.equal((await cleo.get('/api/admin/connectors')).status, 403);
  assert.equal((await anon.get('/api/admin/connectors')).status, 401);
  assert.equal((await cleo.request('PATCH', '/api/admin/connectors/github', { body: { enabled: true } })).status, 403);

  let r = await admin.get('/api/admin/connectors');
  assert.equal(r.status, 200);
  const gh = r.data.connectors.find((c) => c.id === 'github');
  assert.equal(gh.enabled, false);
  assert.ok(gh.fields.some((f) => f.name === 'org' && f.input === 'text'));
  assert.ok(gh.fields.some((f) => f.name === 'auth' && f.input === 'select'));
  assert.equal(gh.setup.hookUrl, `${app.base}/hooks/github`);
  assert.equal(gh.setup.flow.label, 'Create a GitHub App');

  // Players see nothing while GitHub is off, and its webhook is not there.
  assert.deepEqual((await cleo.get('/api/me/connections')).data.connections, []);
  assert.equal((await anon.request('POST', '/hooks/github', { body: {} })).status, 404);

  // Validation, unknown names, then a real configuration.
  r = await admin.patch('/api/admin/connectors/github', { settings: { org: 'not a valid org!' } });
  assert.equal(r.status, 400);
  r = await admin.patch('/api/admin/connectors/github', { settings: { nope: 1 } });
  assert.equal(r.status, 400);
  r = await admin.patch('/api/admin/connectors/github', { enabled: true, settings: { auth: 'token', org: 'northwind-labs' }, secrets: { token: 'ghp_fake_token', webhookSecret: 'hook-secret' } });
  assert.equal(r.status, 200);
  const configured = r.data.connectors.find((c) => c.id === 'github');
  assert.equal(configured.enabled, true);
  assert.deepEqual(configured.secrets.filter((s) => s.set).map((s) => s.name).sort(), ['token', 'webhookSecret']);
  assert.doesNotMatch(JSON.stringify(r.data), /ghp_fake_token|hook-secret/);
  const audit = (await app.db.query("SELECT action, details FROM audit_log WHERE target = 'github' OR action LIKE 'secret.%'")).rows;
  assert.ok(audit.some((a) => a.action === 'connector.update'));
  assert.doesNotMatch(JSON.stringify(audit), /ghp_fake_token|hook-secret/);

  // The test button reads the organization with the token.
  r = await admin.post('/api/admin/connectors/github/test');
  assert.deepEqual([r.data.ok, /1 repository of northwind-labs/.test(r.data.detail)], [true, true]);
  assert.equal(github.calls.find((c) => c.path === '/orgs/northwind-labs/repos').headers.Authorization, 'Bearer ghp_fake_token');

  // The manifest POST used by startFlow is permitted by the web document's actual CSP.
  const flow = (await admin.get('/api/admin/connectors/github/setup')).data;
  assert.equal(flow.method, 'POST');
  assert.equal(new URL(flow.url).origin, 'https://github.com');
  const policy = async (path) => (await fetch(app.base + path)).headers.get('content-security-policy');
  const policyBase = await policy('/api/health');
  for (const path of ['/', '/admin/connectors']) {
    const csp = await policy(path);
    assert.equal(csp, policyBase.replace("form-action 'self'", `form-action 'self' ${new URL(flow.url).origin}`));
    assert.match(csp, /default-src 'self';/);
    assert.match(csp, /frame-ancestors 'none';/);
    assert.match(csp, /form-action 'self' https:\/\/github\.com$/);
  }

  r = await cleo.get('/api/me/connections');
  assert.deepEqual(r.data.connections.map((c) => [c.id, c.manualLink, c.fromSignIn]), [['github', true, null]]);
  // A member types their own handle; it is checked like an admin's and can be changed back.
  assert.equal((await cleo.post('/api/me/connections/github', { value: 'not/valid' })).status, 400);
  assert.equal((await cleo.post('/api/me/connections/github', { value: '@cleo-self' })).data.connections[0].connection.label, 'cleo-self');
  assert.equal((await app.db.query("SELECT identities->>'github' AS h FROM players WHERE id = 'cleo'")).rows[0].h, 'cleo-self');
  assert.equal((await cleo.del('/api/me/connections/github')).status, 200);
  assert.equal((await cleo.post('/api/admin/connectors/github/players/cleo', { value: 'cleo-n' })).status, 403);
  assert.equal((await admin.get('/api/me/connections')).data.connections[0].manualLink, true);
  assert.equal((await admin.post('/api/me/connections/github', { value: 'not/valid' })).status, 400);
  assert.equal((await admin.post('/api/me/connections/github', { value: 'ada-l' })).status, 200);
  assert.equal((await admin.post('/api/admin/connectors/github/players/cleo', { value: 'cleo-n' })).status, 200);
  assert.equal((await cleo.get('/api/me/connections')).data.connections[0].connection.label, 'cleo-n');
  assert.equal((await admin.post('/api/me/connections/github', { value: 'CLEO-N' })).status, 409);
  assert.equal((await ben.post('/api/me/connections/github', { fromSignIn: true })).status, 400);
  const benId = (await app.db.query("SELECT user_id FROM players WHERE id = 'ben'")).rows[0].user_id;
  await app.db.query("INSERT INTO identities (provider, subject, user_id, email) VALUES ('github', '4242', $1, 'ben@northwind.example')", [benId]);
  assert.equal((await ben.get('/api/me/connections')).data.connections[0].fromSignIn, 'github');
  r = await ben.post('/api/me/connections/github', { fromSignIn: true, value: 'arbitrary' });
  assert.equal(r.status, 200);
  assert.equal(r.data.connections[0].connection.externalId, 'benb');
  r = await ben.del('/api/me/connections/github');
  assert.equal(r.data.connections[0].connection, null);
  assert.equal((await app.db.query("SELECT identities ? 'github' AS has FROM players WHERE id = 'ben'")).rows[0].has, false);

  await admin.patch('/api/admin/connectors/x', { enabled: true });
  assert.equal((await ben.post('/api/me/connections/x', { value: 'benb_x' })).status, 200);
  assert.equal((await ben.del('/api/me/connections/x')).status, 200);
  assert.equal((await ben.post('/api/me/connections/x', { fromSignIn: true })).status, 400);
  await admin.patch('/api/admin/connectors/x', { enabled: false });

  // The engine runs with a fake judge runner.
  const engine = engineFor({ db: app.db });
  const { calls, judge } = fakeJudge();
  engine.useJudge(judge);
  await engine.start({ intervalMs: 3_600_000 });

  // A webhook: unsigned and badly signed deliveries are refused; a signed merged PR is queued once per delivery.
  const event = { action: 'closed', number: 12, repository: { full_name: 'northwind-labs/app' }, pull_request: { number: 12, merged: true, base: { ref: 'main' }, head: { ref: 'search' } } };
  const raw = JSON.stringify(event);
  const hook = (headers) => fetch(`${app.base}/hooks/github`, { method: 'POST', body: raw, headers: { 'Content-Type': 'application/json', 'X-GitHub-Event': 'pull_request', 'X-GitHub-Delivery': 'delivery-1', ...headers } });
  assert.equal((await hook({})).status, 401);
  assert.equal((await hook({ 'X-Hub-Signature-256': signBody(raw, 'wrong') })).status, 401);
  const accepted = await hook({ 'X-Hub-Signature-256': signBody(raw, 'hook-secret') });
  assert.equal(accepted.status, 202);
  assert.deepEqual(await accepted.json(), { ok: true, queued: 'github:northwind-labs/app#12' });
  assert.equal((await hook({ 'X-Hub-Signature-256': signBody(raw, 'hook-secret') })).status, 202); // a redelivery coalesces

  // Intake, judging and scoring: cleo's PR is a small win on the board.
  const row = await until(async () => { const pr = await engine.store.getPr('northwind-labs/app', 12); return pr?.size ? pr : null; });
  assert.equal(row.player, 'cleo');
  assert.ok(calls.includes('decisions') && calls.includes('judge'));
  const score = await until(async () => (await engine.store.weeklyScores()).find((s) => s.player === 'cleo' && s.score > 0));
  assert.equal(score.score, 3);
  const status = (await admin.get('/api/admin/connectors')).data.connectors.find((c) => c.id === 'github').status;
  assert.ok(status.lastSyncAt);
  assert.ok(status.health.ok);

  // Turning GitHub off removes its webhook and sources.
  await admin.patch('/api/admin/connectors/github', { enabled: false });
  assert.equal((await hook({ 'X-Hub-Signature-256': signBody(raw, 'hook-secret') })).status, 404);
  assert.equal(engine.handlers.github, undefined);
});

// A test-only OAuth connector exercises the generic per-user OAuth flow: state + PKCE cookie, code exchange, profile,
// encrypted tokens, refresh through ctx.connection(), disconnect.
const oauthConnector = {
  id: 'oauthdemo', label: 'OAuth demo',
  company: { settings: { clientId: field.text({ label: 'Client ID' }) }, secrets: { clientSecret: { label: 'Client secret' } } },
  user: {
    kind: 'oauth', provider: 'Demo', authorizeUrl: 'https://auth.demo.example/authorize', tokenUrl: 'https://auth.demo.example/token',
    scopesFor: () => ['read:posts'], extraParams: { access_type: 'offline' },
    async profile(ctx, tokens) {
      const res = await ctx.fetch('https://api.demo.example/me', { headers: { Authorization: `Bearer ${tokens.access_token}` } });
      const me = await res.json();
      return { externalId: me.id, label: me.handle, email: me.email };
    },
  },
  actions: { ping: { label: 'Ping', async run(ctx) { return { detail: `client ${ctx.settings.clientId}` }; } } },
  async health() { return { ok: true, detail: 'fine' }; },
};

test('per-user OAuth: connect, encrypted tokens, refresh, actions, disconnect', async (t) => {
  addConnector(oauthConnector);
  let issued = 0;
  const api = fakeApi({
    'POST auth.demo.example/token': ({ init }) => {
      const form = new URLSearchParams(String(init.body));
      issued += 1;
      if (form.get('grant_type') === 'authorization_code') {
        assert.equal(form.get('code'), 'good-code');
        assert.ok(form.get('code_verifier'));
        assert.equal(form.get('client_secret'), 'demo-secret');
        return { access_token: 'access-1', refresh_token: 'refresh-1', expires_in: 1, scope: 'read:posts', token_type: 'bearer' };
      }
      assert.equal(form.get('refresh_token'), 'refresh-1');
      return { access_token: 'access-2', expires_in: 3600 };
    },
    'GET api.demo.example/me': () => ({ id: 'u-77', handle: '@cleo', email: 'cleo@northwind.example' }),
  });
  const app = await startApp({ env: { RANKED_DEV_LOGIN: '1' }, fetch: api.fetch });
  t.after(async () => { engineFor({ db: app.db }).close(); await app.close(); });
  await configure(app.db);
  const admin = app.client(), cleo = app.client();
  await admin.post('/api/auth/dev', { email: 'ada@northwind.example', setup: await issueSetupToken(app.db) });
  await cleo.post('/api/auth/dev', { email: 'cleo@northwind.example' });

  assert.equal((await admin.patch('/api/admin/connectors/oauthdemo', { enabled: true })).status, 200);
  let r = await cleo.get('/api/me/connections');
  const demo = r.data.connections.find((c) => c.id === 'oauthdemo');
  assert.deepEqual([demo.kind, demo.ready, demo.scopes], ['oauth', false, ['read:posts']]);
  assert.match((await cleo.get('/connect/oauthdemo')).location, /error=connector_not_configured/);
  assert.match((await app.client().get('/connect/oauthdemo')).location, /^\/login\?next=/);

  await admin.patch('/api/admin/connectors/oauthdemo', { settings: { clientId: 'demo-client' }, secrets: { clientSecret: 'demo-secret' } });
  assert.deepEqual((await admin.post('/api/admin/connectors/oauthdemo/actions/ping', {})).data, { ok: true, detail: 'client demo-client' });
  assert.equal((await admin.post('/api/admin/connectors/oauthdemo/actions/nope', {})).status, 404);

  const start = await cleo.get('/connect/oauthdemo');
  assert.equal(start.status, 302);
  const to = new URL(start.location);
  assert.equal(to.origin + to.pathname, 'https://auth.demo.example/authorize');
  assert.equal(to.searchParams.get('redirect_uri'), `${app.base}/connect/oauthdemo/callback`);
  assert.equal(to.searchParams.get('scope'), 'read:posts');
  assert.equal(to.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(to.searchParams.get('access_type'), 'offline');
  const state = to.searchParams.get('state');

  assert.match((await cleo.get(`/connect/oauthdemo/callback?code=good-code&state=wrong`)).location, /error=state_mismatch/);
  const again = new URL((await cleo.get('/connect/oauthdemo')).location).searchParams.get('state');
  r = await cleo.get(`/connect/oauthdemo/callback?code=good-code&state=${again}`);
  assert.equal(r.location, '/me/connections?connected=oauthdemo');
  assert.notEqual(state, again);

  const stored = (await app.db.query("SELECT tokens, external_id, email, scopes FROM connections WHERE connector = 'oauthdemo'")).rows[0];
  assert.equal(stored.external_id, 'u-77');
  assert.deepEqual(stored.scopes, ['read:posts']);
  assert.doesNotMatch(stored.tokens, /access-1|refresh-1/);
  r = await cleo.get('/api/me/connections');
  const conn = r.data.connections.find((c) => c.id === 'oauthdemo').connection;
  assert.deepEqual([conn.label, conn.status], ['@cleo', 'connected']);
  assert.doesNotMatch(JSON.stringify(r.data), /access-1|refresh-1/);

  // ctx.connection refreshes the expired token and stores the new one.
  const engine = engineFor({ db: app.db });
  await engine.reloadConnectors();
  const ctx = engine.connectors.context('oauthdemo');
  const userId = (await app.db.query("SELECT user_id FROM players WHERE id = 'cleo'")).rows[0].user_id;
  await new Promise((r) => setTimeout(r, 10));
  const fresh = await ctx.connection(userId);
  assert.equal(fresh.accessToken, 'access-2');
  assert.equal(fresh.tokens.refresh_token, 'refresh-1');
  assert.equal(issued, 2);
  assert.deepEqual((await ctx.connections()).map((c) => [c.playerId, c.externalId]), [['cleo', 'u-77']]);
  await ctx.markConnection(userId, { error: 'Mailbox unreadable' });
  assert.equal((await cleo.get('/api/me/connections')).data.connections.find((c) => c.id === 'oauthdemo').connection.lastError, 'Mailbox unreadable');

  r = await cleo.del('/api/me/connections/oauthdemo');
  assert.equal(r.data.connections.find((c) => c.id === 'oauthdemo').connection, null);
  assert.equal((await app.db.query("SELECT count(*)::int AS n FROM connections WHERE connector = 'oauthdemo'")).rows[0].n, 0);
});

// The hosted connection type with the Unipile connector and a fake Unipile: the admin stores the company API key
// (encrypted) and tests it; a player opens Unipile's hosted login, Unipile notifies the signed notify URL, account
// status webhooks surface errors on the dashboard, a reconnect reuses the account, and disconnect releases it.
test('hosted connection: Unipile key, hosted login, status errors, reconnect, disconnect', async (t) => {
  const HOST = 'api8.unipile.example:13851';
  const links = [];
  const deleted = [];
  const account = { object: 'Account', type: 'LINKEDIN', id: 'acc-cleo', name: 'Cleo Nakamura', created_at: '2026-12-01T10:00:00.000Z',
    connection_params: { im: { id: 'ACoAAB-cleo', publicIdentifier: 'cleo-n', username: 'Cleo Nakamura' } }, sources: [{ id: 'acc-cleo_MESSAGING', status: 'OK' }] };
  const keyed = (handler) => ({ init }) => (init.headers['X-API-KEY'] === 'unipile-key' ? handler({ init }) : [401, { status: 401, type: 'errors/invalid_credentials', title: 'Invalid credentials' }]);
  const api = fakeApi({
    [`GET ${HOST}/api/v1/accounts`]: keyed(() => ({ object: 'AccountList', items: [account], cursor: null })),
    [`GET ${HOST}/api/v1/accounts/acc-cleo`]: keyed(() => account),
    [`DELETE ${HOST}/api/v1/accounts/acc-cleo`]: keyed(() => { deleted.push('acc-cleo'); return { object: 'AccountDeleted' }; }),
    [`POST ${HOST}/api/v1/hosted/accounts/link`]: keyed(({ init }) => { links.push(JSON.parse(init.body)); return { object: 'HostedAuthURL', url: 'https://account.unipile.example/link-1' }; }),
  });
  const app = await startApp({ env: { RANKED_DEV_LOGIN: '1' }, fetch: api.fetch });
  t.after(async () => { engineFor({ db: app.db }).close(); await app.close(); });
  await configure(app.db);
  const admin = app.client(), cleo = app.client(), anon = app.client();
  await admin.post('/api/auth/dev', { email: 'ada@northwind.example', setup: await issueSetupToken(app.db) });
  await cleo.post('/api/auth/dev', { email: 'cleo@northwind.example' });
  const mine = async () => (await cleo.get('/api/me/connections')).data.connections.find((c) => c.id === 'unipile');

  // Enabled without a key: the player sees it but cannot connect yet, and the Test button says what is missing.
  assert.equal((await admin.patch('/api/admin/connectors/unipile', { enabled: true })).status, 200);
  let linkedin = await mine();
  assert.deepEqual([linkedin.kind, linkedin.ready, linkedin.connection], ['hosted', false, null]);
  assert.match(linkedin.privacy, /Unipile/);
  assert.match((await cleo.get('/connect/unipile')).location, /error=connector_not_configured/);
  let r = await admin.post('/api/admin/connectors/unipile/test');
  assert.equal(r.data.ok, false);

  // One company key, encrypted at rest and never returned; Test checks it against Unipile.
  assert.equal((await admin.patch('/api/admin/connectors/unipile', { settings: { apiUrl: 'not a url' } })).status, 400);
  r = await admin.patch('/api/admin/connectors/unipile', { settings: { apiUrl: `https://${HOST}/` }, secrets: { apiKey: 'wrong-key', webhookSecret: 'hook-secret' } });
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.connectors.find((c) => c.id === 'unipile').secrets.filter((s) => s.set).map((s) => s.name).sort(), ['apiKey', 'webhookSecret']);
  r = await admin.post('/api/admin/connectors/unipile/test');
  assert.deepEqual([r.data.ok, /API key/.test(r.data.detail)], [false, true]);
  await admin.patch('/api/admin/connectors/unipile', { secrets: { apiKey: 'unipile-key' } });
  r = await admin.post('/api/admin/connectors/unipile/test');
  assert.equal(r.data.ok, true, r.data.detail);
  assert.match(r.data.detail, /1 LinkedIn account/);
  assert.doesNotMatch(JSON.stringify((await admin.get('/api/admin/connectors')).data), /unipile-key|hook-secret/);
  assert.doesNotMatch(JSON.stringify((await app.db.query('SELECT * FROM secrets')).rows), /unipile-key|hook-secret/);

  // Connect: the player is sent to Unipile's hosted login for LinkedIn only, with a signed notify URL.
  assert.equal((await mine()).ready, true);
  assert.match((await anon.get('/connect/unipile')).location, /^\/login\?next=/);
  r = await cleo.get('/connect/unipile');
  assert.equal(r.status, 302);
  assert.equal(r.location, 'https://account.unipile.example/link-1');
  const [first] = links;
  assert.deepEqual([first.type, first.providers, first.api_url], ['create', ['LINKEDIN'], `https://${HOST}`]);
  assert.ok(Date.parse(first.expiresOn) > Date.now());
  assert.equal(first.success_redirect_url, `${app.base}/me/connections?connected=unipile`);
  assert.equal(first.failure_redirect_url, `${app.base}/me/connections?error=hosted_failed&connector=unipile`);
  const notify = new URL(first.notify_url);
  assert.equal(notify.origin + notify.pathname, `${app.base}/connect/unipile/notify`);

  // Unipile's notification: a forged state is refused, the signed one links the account (name is not trusted).
  const post = (url, body, headers = {}) => fetch(url, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', ...headers } });
  assert.equal((await post(`${app.base}/connect/unipile/notify?state=forged`, { status: 'CREATION_SUCCESS', account_id: 'acc-cleo', name: first.name })).status, 401);
  assert.equal((await mine()).connection, null);
  assert.equal((await post(first.notify_url, { status: 'CREATION_SUCCESS', account_id: 'acc-cleo', name: 'someone-else' })).status, 200);
  linkedin = await mine();
  assert.deepEqual([linkedin.connection.status, linkedin.connection.label, linkedin.connection.externalId], ['connected', 'Cleo Nakamura', 'acc-cleo']);
  const engine = engineFor({ db: app.db });
  const ctx = engine.connectors.context('unipile') ?? (await engine.reloadConnectors(), engine.connectors.context('unipile'));
  assert.deepEqual((await ctx.connections()).map((c) => [c.playerId, c.externalId, c.profile.linkedinId]), [['cleo', 'acc-cleo', 'ACoAAB-cleo']]);

  // Account status webhooks: unauthenticated ones are refused; a credentials problem shows on the dashboard.
  const status = (message, headers) => post(`${app.base}/hooks/unipile/accounts`, { AccountStatus: { account_id: 'acc-cleo', account_type: 'LINKEDIN', message } }, headers);
  assert.equal((await status('CREDENTIALS', {})).status, 401);
  assert.equal((await status('CREDENTIALS', { 'Unipile-Auth': 'wrong' })).status, 401);
  assert.equal((await status('CREDENTIALS', { 'Unipile-Auth': 'hook-secret' })).status, 200);
  linkedin = await mine();
  assert.equal(linkedin.connection.status, 'error');
  assert.match(linkedin.connection.lastError, /reconnect/i);

  // Reconnect reuses the same Unipile account; RECONNECTED clears the error.
  r = await cleo.get('/connect/unipile');
  assert.equal(r.status, 302);
  assert.deepEqual([links[1].type, links[1].reconnect_account], ['reconnect', 'acc-cleo']);
  assert.equal((await post(links[1].notify_url, { status: 'RECONNECTED', account_id: 'acc-cleo', name: links[1].name })).status, 200);
  linkedin = await mine();
  assert.deepEqual([linkedin.connection.status, linkedin.connection.lastError], ['connected', null]);

  // Disconnect drops the connection and removes the account (and its LinkedIn session) from Unipile.
  r = await cleo.del('/api/me/connections/unipile');
  assert.equal(r.data.connections.find((c) => c.id === 'unipile').connection, null);
  assert.deepEqual(deleted, ['acc-cleo']);
});
