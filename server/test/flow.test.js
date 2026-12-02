// End to end over HTTP: first run, setup wizard, OAuth sign-in, admin and member access, recovery.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { issueSetupToken } from '../src/core/setup.js';
import { startApp, googlePerson, githubPerson } from './helpers.js';

const PEOPLE = {
  ana: googlePerson('Ana@Acme.com', 'Ana'),
  stranger: googlePerson('eve@elsewhere.io', 'Eve'),
  carl: googlePerson('carl@acme.com', 'Carl'),
  unverified: { google: { sub: 'u1', email: 'x@acme.com', email_verified: false } },
  bo: githubPerson('bo@acme.com', 'bo-dev', 4242),
  carlgh: githubPerson('carl@personal.dev', 'carl-gh', 5151),
};

test('first run to a working team', async (t) => {
  const app = await startApp({ people: PEOPLE });
  t.after(() => app.close());
  const admin = app.client();
  const anon = app.client();

  // First run: not set up; the wizard needs the setup link's token.
  let r = await anon.get('/api/setup/status');
  assert.equal(r.data.complete, false);
  assert.equal(r.data.providers.find((p) => p.id === 'google').callbackUrl, `${app.base}/auth/callback/google`);
  const token = await issueSetupToken(app.db);
  assert.equal((await anon.post('/api/setup/check', { token: 'wrong' })).status, 403);
  assert.equal((await admin.post('/api/setup/check', { token })).data.ok, true);

  // Company step: validation errors name the fields.
  r = await admin.post('/api/setup/company', { token, name: 'Acme', timezone: 'Nowhere/Land' });
  assert.equal(r.status, 400);
  assert.ok(r.data.error.fields['company.timezone']);
  assert.equal((await admin.post('/api/setup/company', { token, name: 'Acme', timezone: 'Europe/London', description: 'We make anvils.' })).status, 200);

  // Sign-in step: a secret is required the first time.
  assert.equal((await admin.post('/api/setup/login', { token, provider: 'google', clientId: 'gid' })).status, 400);
  r = await admin.post('/api/setup/login', { token, provider: 'google', clientId: 'gid.apps.googleusercontent.com', clientSecret: 'GOCSPX-supersecret' });
  assert.equal(r.status, 200);

  // The provider redirect carries client id, PKCE and state; a mismatched state is refused.
  const start = await admin.get(r.data.signInUrl);
  assert.equal(start.status, 302);
  const authUrl = new URL(start.location);
  assert.equal(authUrl.host, 'accounts.google.com');
  assert.equal(authUrl.searchParams.get('client_id'), 'gid.apps.googleusercontent.com');
  assert.equal(authUrl.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(authUrl.searchParams.get('redirect_uri'), `${app.base}/auth/callback/google`);
  assert.equal((await admin.get('/auth/callback/google?code=ana&state=forged')).location, `/setup?token=${token}&error=state_mismatch`);

  // A rejected client secret during setup returns to the wizard with the link and the reason, not to /login (which
  // would send an unfinished install to the landing page); the link still works and the secret can be fixed.
  assert.equal((await admin.post('/api/setup/login', { token, provider: 'google', clientId: 'gid.apps.googleusercontent.com', clientSecret: 'GOCSPX-mistyped' })).status, 200);
  assert.equal((await admin.oauth(`/auth/login/google?setup=${token}`, 'ana')).location, `/setup?token=${token}&error=client_rejected`);
  assert.equal((await admin.post('/api/setup/check', { token })).data.ok, true);
  assert.equal((await admin.post('/api/setup/login', { token, provider: 'google', clientId: 'gid.apps.googleusercontent.com', clientSecret: 'GOCSPX-supersecret' })).status, 200);

  // Signing in through the setup link makes Ana admin and completes setup.
  r = await admin.oauth(`/auth/login/google?setup=${token}`, 'ana');
  assert.equal(r.status, 302);
  assert.equal(r.location, '/admin');
  r = await admin.get('/api/me');
  assert.equal(r.data.user.email, 'ana@acme.com');
  assert.equal(r.data.user.role, 'admin');
  assert.equal((await anon.get('/api/setup/status')).data.complete, true);
  assert.equal((await anon.post('/api/setup/check', { token })).status, 403, 'the setup link is single-use');

  // Secrets never leave the server.
  r = await admin.get('/api/admin/settings');
  assert.equal(r.data.values['company.name'], 'Acme');
  assert.equal(r.data.secrets.find((s) => s.name === 'auth.google.clientSecret').set, true);
  assert.ok(!JSON.stringify(r.data).includes('GOCSPX-supersecret'));

  // Strangers and unverified emails are refused.
  assert.equal((await anon.oauth('/auth/login/google', 'stranger')).location, '/login?error=not_invited');
  assert.equal((await anon.oauth('/auth/login/google', 'unverified')).location, '/login?error=no_verified_email');
  assert.equal((await anon.get('/api/me')).status, 401);

  const providerIds = async () => (await anon.get('/api/auth/options')).data.providers.map((p) => p.id);
  const patch = (values) => admin.patch('/api/admin/settings', { values });
  for (const change of [
    () => patch({ 'auth.providers': ['github'] }),
    () => patch({ 'auth.google.clientId': '' }),
    () => admin.del('/api/admin/secrets/auth.google.clientSecret'),
  ]) {
    assert.equal((await change()).status, 400);
    assert.deepEqual(await providerIds(), ['google']);
  }

  // Admin adds GitHub sign-in and invites Bo; Bo signs in with GitHub as a member.
  assert.equal((await admin.patch('/api/admin/settings', { values: { 'auth.providers': ['google', 'github'], 'auth.github.clientId': 'Iv1.abc' } })).status, 200);
  assert.equal((await admin.put('/api/admin/secrets/auth.github.clientSecret', { value: 'gh-secret' })).status, 200);
  assert.deepEqual((await anon.get('/api/auth/options')).data.providers.map((p) => p.id), ['google', 'github']);
  r = await admin.post('/api/admin/invites', { email: 'Bo@acme.com', role: 'member' });
  assert.deepEqual(r.data.invites.map((i) => i.email), ['bo@acme.com']);
  assert.equal((await admin.post('/api/admin/invites', { email: 'ana@acme.com' })).status, 409);
  const bo = app.client();
  assert.equal((await bo.oauth('/auth/login/github', 'bo')).location, '/me');
  assert.equal((await bo.get('/api/me')).data.user.role, 'member');
  assert.equal((await bo.get('/api/admin/members')).status, 403);

  // Anyone from an allowed domain joins with the default role.
  await admin.patch('/api/admin/settings', { values: { 'access.allowedDomains': ['acme.com'] } });
  const carl = app.client();
  assert.equal((await carl.oauth('/auth/login/google', 'carl')).location, '/me');

  // A member who signed in with Google verifies their GitHub account (to link it to the GitHub connector): it joins
  // their identities without switching sessions. Only when signed in, and never an account someone else holds.
  assert.equal((await anon.get('/auth/login/github?link=1')).location, '/login?next=%2Fme%2Fconnections');
  assert.equal((await carl.oauth('/auth/login/github?link=1', 'carlgh')).location, '/me/connections?verified=github');
  assert.equal((await carl.get('/api/me')).data.user.email, 'carl@acme.com');
  assert.deepEqual((await carl.get('/api/me')).data.signIns.map((s) => s.provider).sort(), ['github', 'google']);
  assert.equal((await carl.oauth('/auth/login/github?link=1', 'bo')).location, '/me/connections?error=already_connected');
  assert.equal((await carl.oauth('/auth/login/github?link=1', 'carlgh')).location, '/me/connections?verified=github', 'verifying again is harmless');

  // There is always an active admin.
  let members = (await admin.get('/api/admin/members')).data;
  const id = (email) => members.users.find((u) => u.email === email).id;
  assert.deepEqual(members.users.find((u) => u.email === 'bo@acme.com').providers, ['github']);
  assert.equal((await admin.patch(`/api/admin/users/${id('ana@acme.com')}`, { role: 'member' })).status, 409);
  members = (await admin.patch(`/api/admin/users/${id('bo@acme.com')}`, { role: 'admin' })).data;
  assert.equal((await bo.get('/api/admin/members')).status, 200);

  // Disabling signs the person out at once and keeps them out.
  await admin.patch(`/api/admin/users/${id('carl@acme.com')}`, { status: 'disabled' });
  assert.equal((await carl.get('/api/me')).status, 401);
  assert.equal((await app.client().oauth('/auth/login/google', 'carl')).location, '/login?error=disabled');

  // Guards: removing every sign-in provider, cross-origin writes, unknown settings.
  assert.equal((await admin.patch('/api/admin/settings', { values: { 'auth.providers': [] } })).status, 400);
  assert.equal((await admin.request('PATCH', '/api/admin/settings', { body: { values: {} }, headers: { Origin: 'https://evil.example' } })).status, 403);
  assert.equal((await admin.patch('/api/admin/settings', { values: { 'admin.backdoor': true } })).status, 400);
  assert.equal((await anon.post('/api/auth/dev', { email: 'x@acme.com' })).status, 404);

  // The audit log records changes and never secret values.
  const audit = (await admin.get('/api/admin/audit')).data.entries;
  const actions = audit.map((e) => e.action);
  for (const a of ['user.joined', 'settings.update', 'secret.set', 'invite.create', 'user.update']) assert.ok(actions.includes(a), a);
  assert.ok(!JSON.stringify(audit).includes('gh-secret') && !JSON.stringify(audit).includes('GOCSPX'));

  assert.equal((await patch({ 'auth.providers': ['github'] })).status, 200);
  assert.deepEqual(await providerIds(), ['github']);
  assert.equal((await patch({ 'auth.providers': ['google', 'github'] })).status, 200);
  const competing = await Promise.all([
    patch({ 'auth.google.clientId': '' }),
    admin.del('/api/admin/secrets/auth.github.clientSecret'),
  ]);
  assert.deepEqual(competing.map((r) => r.status).sort(), [200, 400]);
  assert.equal((await providerIds()).length, 1);

  // Sign-out ends the session.
  await admin.post('/api/auth/logout');
  assert.equal((await admin.get('/api/me')).status, 401);
});

test('recovery: a new setup link promotes whoever signs in through it', async (t) => {
  const app = await startApp({ people: PEOPLE });
  t.after(() => app.close());
  const first = await issueSetupToken(app.db);
  const c = app.client();
  await c.post('/api/setup/company', { token: first, name: 'Acme', timezone: 'UTC' });
  await c.post('/api/setup/login', { token: first, provider: 'google', clientId: 'gid', clientSecret: 's' });
  await c.oauth(`/auth/login/google?setup=${first}`, 'ana');
  await c.post('/api/admin/invites', { email: 'carl@acme.com' });
  const carl = app.client();
  await carl.oauth('/auth/login/google', 'carl');
  assert.equal((await carl.get('/api/me')).data.user.role, 'member');

  const second = await issueSetupToken(app.db);
  const third = await issueSetupToken(app.db);
  assert.equal((await carl.post('/api/setup/check', { token: second })).status, 403, 'issuing a link revokes earlier unused ones');
  assert.equal((await carl.oauth(`/auth/login/google?setup=${third}`, 'carl')).location, '/admin');
  assert.equal((await carl.get('/api/me')).data.user.role, 'admin');
});

test('dev login works only when enabled, and serves the web app with client-side routes', async (t) => {
  const app = await startApp({ env: { RANKED_DEV_LOGIN: '1' } });
  t.after(() => app.close());
  const token = await issueSetupToken(app.db);
  const c = app.client();
  assert.equal((await c.post('/api/auth/dev', { email: 'dev@example.com' })).status, 403);
  const r = await c.post('/api/auth/dev', { email: 'dev@example.com', setup: token });
  assert.equal(r.data.redirect, '/admin');
  assert.equal((await c.get('/api/me')).data.user.role, 'admin');

  assert.equal((await c.patch('/api/admin/settings', { values: { 'auth.providers': [] } })).status, 200);
  assert.equal((await c.del('/api/admin/secrets/auth.google.clientSecret')).status, 200);

  const page = await c.get('/admin/members');
  assert.equal(page.status, 200);
  assert.match(page.data, /<div id="root">/);
  assert.equal(page.headers.get('x-frame-options'), 'DENY');
  assert.equal((await c.get('/missing.js')).status, 404);
  assert.equal((await c.get('/../../etc/passwd')).status, 200, 'path traversal falls back to the app shell, never the file');
  assert.equal((await c.get('/api/health')).data.ok, true);
});

test('an unparseable request target gets one client error without disrupting routing', async () => {
  const handler = createApp({ config: { appUrl: 'http://localhost' }, db: { query: async () => ({ rows: [] }) } });
  async function request(url) {
    const result = { writes: 0, ends: 0 };
    await handler({ url, method: 'GET', headers: {} }, {
      writeHead(status, headers) { Object.assign(result, { status, headers }); result.writes++; },
      end(text) { result.body = JSON.parse(text); result.ends++; },
    });
    assert.equal(result.writes, 1);
    assert.equal(result.ends, 1);
    return result;
  }
  const bad = await request(Symbol('synthetic URL parse failure'));
  assert.equal(bad.status, 400);
  assert.equal(bad.headers['Cache-Control'], 'no-store');
  assert.deepEqual((await request('/api/health')).body, { ok: true });
  assert.equal((await request('/api/unknown')).status, 404);
});
