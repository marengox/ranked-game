// The Google connector as the framework runs it: a ctx over PGlite with Northwind Labs' players, Ada connected with
// per-user OAuth (fake tokens), and a fake Google behind the injected fetch. A customer thread in Ada's mailbox and a
// meeting she attended become scored outreach events; push, health, scopes and the OAuth profile behave.
import test from 'node:test';
import assert from 'node:assert/strict';
import { testStore } from '../../engine/helpers.js';
import { createKeys } from '../../../src/core/crypto.js';
import { buildContext } from '../../../src/connectors/context.js';
import { disconnect, saveConnection } from '../../../src/connectors/connections.js';
import { loadConnectors } from '../../../src/connectors/registry.js';
import google, { scopesFor, publicUrl, isEventId, mailboxesOf, runtime, aliasesOf } from '../../../src/connectors/google/index.js';
import { readBoard } from '../../../src/engine/view.js';
import { GMAIL_SCOPE, CALENDAR_SCOPE, MEET_SCOPE, DRIVE_SCOPE } from '../../../src/connectors/google/client.js';

const AT = '2026-11-18T12:00:00Z';
const keys = createKeys('test-secret-0123456789abcdef0123456789abcdef');
const ADA = 'ada@northwind.example', EXTRA = 'ada@other.example';
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const header = (name, value) => ({ name, value });
const msg = (id, from, to, subject, at, text) => ({ id, internalDate: String(Date.parse(at)), snippet: text,
  payload: { mimeType: 'text/plain', headers: [header('From', from), header('To', to), header('Subject', subject)], body: { data: Buffer.from(text).toString('base64url') } } });

// Ada's mailbox: one customer thread (Contoso replied to her outreach), and her calendar: one ended meeting with Contoso.
function fakeGoogle() {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const u = new URL(url);
    const auth = init.headers?.Authorization ?? '';
    calls.push(`${u.host}${u.pathname}${u.search} ${auth}`);
    if (u.host === 'oauth2.googleapis.com') return json(400, { error: 'invalid_grant' });
    const extra = auth === 'Bearer tok-extra';
    if (!extra && auth !== 'Bearer tok-ada') return json(401, { error: { errors: [{ reason: 'authError' }] } });
    if (u.pathname.endsWith('/users/me/profile')) return json(200, { emailAddress: extra ? EXTRA : ADA, historyId: extra ? '300' : '500' });
    if (u.pathname.endsWith('/users/me/history')) return json(200, { historyId: extra ? '301' : '501' });
    if (extra) {
      if (u.pathname.endsWith('/users/me/messages')) return json(200, { messages: [{ id: 'm3', threadId: 'thread-acme' }] });
      if (u.pathname.endsWith('/users/me/threads/thread-acme')) return json(200, { id: 'thread-acme', messages: [
        msg('m3', EXTRA, 'pat@acme.example', 'Plant design', '2026-11-02T09:00:00Z', 'Can we review the plant design?'),
      ] });
      return json(403, {});
    }
    if (u.pathname.startsWith('/drive/v3/files/')) return json(200, { id: 'folder' });
    if (u.pathname.endsWith('/users/me/messages')) return json(200, { messages: [{ id: 'm1', threadId: 'thread-contoso' }] });
    if (u.pathname.endsWith('/users/me/threads/thread-contoso')) return json(200, { id: 'thread-contoso', messages: [
      msg('m1', ADA, 'jo@contoso.example', 'Northwind pilot', '2026-11-16T09:00:00Z', 'Would a pilot of our sensors help your plant?'),
      msg('m2', 'Jo Park <jo@contoso.example>', ADA, 'Re: Northwind pilot', '2026-11-17T10:00:00Z', 'Yes, let us talk next week.'),
    ] });
    if (u.pathname === '/calendar/v3/calendars/primary/events') return json(200, { items: [{
      id: 'meet-contoso', status: 'confirmed', summary: 'Contoso pilot scoping', end: { dateTime: '2026-11-17T16:00:00Z' },
      attendees: [{ email: ADA, responseStatus: 'accepted' }, { email: 'jo@contoso.example', responseStatus: 'accepted' }],
    }] });
    return json(404, { error: { errors: [{ reason: 'notFound' }] } });
  };
  return { fetch, calls };
}

const evaluator = { evaluate: async (ev) => ({ kind: ev.kind, ref: ev.ref, relevant: true, category: 'customer', points: ev.stage === 'meeting' ? 5 : 1,
  tier: ev.stage === 'meeting' ? 'moderate' : 'minimal', gateAnswers: [], rationale: 'A real prospect.', gateVersion: 'v', gateModel: 'm', scorePending: false }) };

async function setup(t, { settings = {}, appUrl = 'http://localhost:3000', connect = true } = {}) {
  assert.ok((await loadConnectors()).includes(google), 'the registry discovers the google folder');
  const { store, db, users } = await testStore(t, AT);
  const values = { enabled: true, auth: 'oauth', gmail: true, calendar: true, push: false, ...settings };
  for (const [name, value] of Object.entries(values)) {
    await db.query('INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [`connectors.google.${name}`, JSON.stringify(value)]);
  }
  if (connect) {
    await saveConnection(db, keys, { connector: 'google', userId: users.ada, scopes: scopesFor(values),
      tokens: { access_token: 'tok-ada', refresh_token: 'refresh-ada', expires_at: Date.parse('2030-01-01T00:00:00Z') },
      profile: { externalId: '1001', email: ADA, label: ADA } });
  }
  const g = fakeGoogle();
  const requested = [];
  const ctx = await buildContext({ connector: google, db, keys, fetch: g.fetch, now: () => new Date(AT), appUrl, store,
    judge: () => ({ evaluator }), request: async (key, payload, options) => { requested.push([key, payload, options]); } });
  return { ctx, store, db, users, g, requested };
}

test('a connected player\'s customer thread and an attended meeting become scored events', async (t) => {
  const { ctx, store, g } = await setup(t);
  assert.deepEqual((await mailboxesOf(ctx)).map((m) => [m.id, m.email, m.googleId]), [['ada', ADA, '1001']], 'only Ada connected Google');
  const sources = google.sources(ctx);
  assert.deepEqual(Object.keys(sources).sort(), ['calendar', 'claims', 'gmail', 'outreach']);
  assert.deepEqual(await sources.gmail({ player: 'ada' }), {});
  assert.deepEqual(await sources.calendar({ player: 'ada' }), {});
  const rows = (await store.ledgerRows()).filter((r) => r.kind === 'outreach').map((r) => [r.player, r.ref, Number(r.points)]).sort();
  assert.deepEqual(rows, [['ada', 'jo@contoso.example#meet-contoso:meeting', 5], ['ada', 'jo@contoso.example:outreach', 1], ['ada', 'jo@contoso.example:reply', 1]],
    'her outbound mail, the outside reply and the meeting each score once');
  assert.ok(g.calls.every((c) => c.endsWith('Bearer tok-ada')), 'every Google call uses Ada\'s own token');
  const [conn] = await ctx.connections();
  assert.equal(conn.status, 'connected'); assert.ok(conn.lastSyncAt, 'a pass records the last sync on her connection');
});

test('a first read of Gmail and of the calendar counts what it finds on the days it happened, not today', async (t) => {
  const { ctx, store } = await setup(t);
  const sources = google.sources(ctx);
  await sources.gmail({ player: 'ada' });
  await sources.calendar({ player: 'ada' });
  const ada = (await readBoard(store, new Date(AT))).players.find((p) => p.id === 'ada');
  assert.deepEqual(ada.events.map((e) => [e.ref, e.at]).sort(), [
    ['jo@contoso.example#meet-contoso:meeting', '2026-11-17T16:00:00.000Z'],
    ['jo@contoso.example:outreach', '2026-11-16T09:00:00.000Z'],
    ['jo@contoso.example:reply', '2026-11-17T10:00:00.000Z'],
  ]);
  assert.ok((await store.ledgerRows()).every((r) => r.history), 'each is a history row');
});

test('a failed mailbox does not delay another player’s Gmail', async (t) => {
  const { ctx, db, users, store } = await setup(t);
  await saveConnection(db, keys, { connector: 'google', userId: users.ben, scopes: scopesFor(ctx.settings),
    profile: { externalId: '1002', email: 'ben@northwind.example', label: 'Ben' },
    tokens: { access_token: 'rejected' } });
  const sources = google.sources(ctx);
  assert.ok((await sources.gmail({ player: 'ben' })).retryAt);
  assert.deepEqual(await sources.gmail({ player: 'ada' }), {});
  const ada = (await ctx.connections()).find((c) => c.playerId === 'ada');
  assert.ok(await store.getState(`outreach_synced_at:google:${ada.id}`));
});

test('the reconcile pass fans out to one durable job per connected mailbox; nothing reads an unconnected player', async (t) => {
  const { ctx, requested, g } = await setup(t);
  assert.deepEqual(google.reconcile(ctx), [['gmail:scan', {}], ['calendar:scan', {}], ['claims:pending', {}], ['outreach:retry', {}]]);
  await google.sources(ctx).gmail({});
  await google.sources(ctx).calendar({});
  const [ada] = await ctx.connections();
  assert.deepEqual(requested.map((r) => r[0]), [`gmail:account:${ada.id}`, 'calendar:ada']);
  assert.equal(g.calls.length, 0);
  assert.deepEqual(await google.sources(ctx).gmail({ player: 'ben' }), {}, 'a player who has not connected Google is skipped');
  assert.equal(g.calls.length, 0);
});

test('delegation keeps player jobs and ignores any old OAuth account jobs', async () => {
  const requested = [];
  const sources = google.sources({
    settings: { auth: 'serviceAccount', gmail: true, calendar: true },
    secrets: { serviceAccountKey: { client_email: 'sa@project.example', private_key: 'unused' } },
    players: () => [{ id: 'ada', email: ADA }],
    request: async (...args) => { requested.push(args); },
    fetch: async () => assert.fail('dispatch never calls Google'),
  });
  await sources.gmail({});
  await sources.calendar({});
  assert.deepEqual(requested, [['gmail:ada', { player: 'ada' }], ['calendar:ada', { player: 'ada' }]]);
  assert.deepEqual(await sources.gmail({ player: 'ada', connectionId: 17 }), {});
});

async function addMailbox({ ctx, db, users }, token = 'tok-extra') {
  await saveConnection(db, keys, { connector: 'google', userId: users.ada, scopes: [GMAIL_SCOPE], grant: { primary: false, id: null },
    tokens: { access_token: token }, profile: { externalId: '1003', email: EXTRA, label: EXTRA } });
  const rows = await ctx.connections();
  return { primary: rows.find((r) => r.primary), extra: rows.find((r) => !r.primary) };
}

test('two OAuth mailboxes dispatch and consume their own Gmail history, including old mail on a new grant', async (t) => {
  const w = await setup(t);
  const { ctx, store, requested, g } = w;
  const { primary, extra } = await addMailbox(w);
  const sources = google.sources(ctx);
  const job = (box) => ({ player: 'ada', connectionId: box.id });
  const checkpoint = (box) => store.getState(`outreach_synced_at:google:${box.id}`);
  assert.deepEqual((await mailboxesOf(ctx)).map((m) => [m.id, m.googleId, m.connectionId, m.primary]),
    [['ada', '1001', primary.id, true], ['ada', '1003', extra.id, false]]);
  await sources.gmail({});
  await sources.calendar({});
  assert.deepEqual(requested.map(([key, payload]) => [key, payload]), [
    [`gmail:account:${primary.id}`, job(primary)], [`gmail:account:${extra.id}`, job(extra)], ['calendar:ada', { player: 'ada' }],
  ]);
  await store.setState('outreach_synced_at', AT);
  await store.setState('outreach_synced_at:ada', AT);
  assert.deepEqual(await sources.gmail({ player: 'ada' }), {}, 'a legacy job reads the primary only');
  assert.ok(g.calls.every((call) => call.endsWith('Bearer tok-ada')));
  assert.ok(await checkpoint(primary));
  assert.equal(await checkpoint(extra), null);
  assert.deepEqual(await sources.gmail(job(extra)), {});
  assert.ok(await checkpoint(extra));
  assert.ok((await ctx.connections()).every((c) => c.lastSyncAt), 'both grants recorded successful reads');
  assert.ok((await store.ledgerRows()).some((r) => r.player === 'ada' && r.ref === 'pat@acme.example:outreach' && r.history));
  g.calls.length = 0;
  await sources.gmail(job(extra));
  await sources.gmail(job(primary));
  assert.equal(g.calls.length, 2);
  assert.match(g.calls[0], /history\?.*startHistoryId=300&.*Bearer tok-extra$/);
  assert.match(g.calls[1], /history\?.*startHistoryId=500&.*Bearer tok-ada$/);
  await disconnect(w.db, { connector: 'google', userId: w.users.ada, connectionId: extra.id });
  g.calls.length = 0;
  assert.deepEqual(await sources.gmail(job(extra)), {});
  assert.deepEqual(g.calls, [], 'a queued job for the disconnected mailbox never reads its sibling');
});

test('a rejected Gmail-only grant owns its retry and error, not its player’s healthy primary', async (t) => {
  const w = await setup(t);
  const { ctx, store } = w;
  const { primary, extra } = await addMailbox(w, 'rejected');
  const sources = google.sources(ctx);
  assert.ok((await sources.gmail({ player: 'ada', connectionId: extra.id })).retryAt);
  assert.deepEqual(await sources.gmail({ player: 'ada', connectionId: primary.id }), {});
  assert.deepEqual(await sources.calendar({ player: 'ada' }), {});
  const rows = await ctx.connections();
  assert.deepEqual(rows.map((r) => [r.id, r.status, Boolean(r.lastSyncAt)]), [
    [primary.id, 'connected', true], [extra.id, 'error', false],
  ]);
  assert.match(rows[1].lastError, /refused/);
  assert.equal(await store.getState(`outreach_synced_at:google:${extra.id}`), null);
});

test('only a primary reads Calendar, standup and Drive; removing it leaves Gmail but no fallback calendar', async (t) => {
  const w = await setup(t, { settings: { customersFolder: 'folder', standupCalendar: ADA, standupSeries: 'Daily standup' } });
  const { ctx, g, requested } = w;
  const { primary, extra } = await addMailbox(w);
  assert.equal((await google.health(ctx)).ok, true);
  assert.equal(g.calls.filter((c) => c.endsWith('Bearer tok-extra')).length, 1, 'only the Gmail profile');
  const rt = await runtime(ctx);
  assert.ok(rt.attendance);
  g.calls.length = 0;
  const evidence = await rt.createSource().evidence('contoso.example', new Date(AT));
  assert.deepEqual(evidence.conversations.map((c) => c.ref).sort(), ['thread-acme', 'thread-contoso']);
  assert.ok(g.calls.filter((c) => c.endsWith('Bearer tok-extra')).every((c) => c.startsWith('gmail.')));
  const sources = google.sources(ctx);
  await disconnect(w.db, { connector: 'google', userId: w.users.ada, connectionId: primary.id });
  g.calls.length = 0;
  await sources.gmail({ player: 'ada' });
  await sources.gmail({ player: 'ada', connectionId: primary.id });
  await sources.calendar({});
  await sources.calendar({ player: 'ada' });
  await sources.calendar({ player: 'ada', connectionId: extra.id });
  await sources.attendance({});
  await sources.drive({});
  assert.deepEqual(requested, []);
  assert.deepEqual(g.calls, []);
  const onlyExtra = await runtime({ ...ctx, settings: { ...ctx.settings, driveReader: EXTRA, standupCalendar: EXTRA } });
  assert.equal(onlyExtra.drive, null);
  assert.equal(onlyExtra.attendance, null);
  assert.deepEqual(await sources.gmail({ player: 'ada', connectionId: extra.id }), {});
  assert.ok(g.calls.some((call) => call.endsWith('Bearer tok-extra')));
});

test('optional pieces register only when configured: Drive deals, standup attendance', async (t) => {
  const { ctx } = await setup(t, { settings: { customersFolder: 'folder-1', standupCalendar: ADA, standupSeries: 'Daily standup' } });
  assert.deepEqual(Object.keys(google.sources(ctx)).sort(), ['attendance', 'calendar', 'claims', 'drive', 'gmail', 'outreach']);
  assert.deepEqual(google.reconcile(ctx).map((k) => k[0]), ['gmail:scan', 'calendar:scan', 'claims:pending', 'drive:scan', 'outreach:retry', 'attendance:scan']);
  assert.deepEqual(scopesFor(ctx.settings), ['openid', 'email', 'profile', GMAIL_SCOPE, CALENDAR_SCOPE, MEET_SCOPE, DRIVE_SCOPE]);
  assert.deepEqual(scopesFor({}), ['openid', 'email', 'profile', GMAIL_SCOPE, CALENDAR_SCOPE]);
  assert.deepEqual(await google.user.scopes(ctx), scopesFor(ctx.settings));
  assert.equal(isEventId('Daily standup'), false); assert.equal(isEventId('dailystandup'), false);
  assert.equal(isEventId('4kq0t1o2m5v8s9u3c6e7g0h1ij'), true);
});

test('push needs a public https APP_URL; the webhook fails closed otherwise and verifies tokens when on', async (t) => {
  assert.equal(publicUrl('http://localhost:3000'), false); assert.equal(publicUrl('https://127.0.0.1'), false); assert.equal(publicUrl('https://ranked.northwind.example'), true);
  const off = await setup(t, { settings: { push: true, pushTopic: 'projects/northwind-ranked/topics/gmail', pushServiceAccount: 'push@northwind-ranked.iam.gserviceaccount.com' } });
  const req = (headers = {}) => ({ method: 'POST', headers });
  assert.equal((await google.webhook.handle(off.ctx, req(), Buffer.from('{}'), { path: 'gmail' })).status, 503);
  assert.equal((await google.jobs[0].run(off.ctx)).skipped, 'push is off');
  const on = await setup(t, { appUrl: 'https://ranked.northwind.example', settings: { push: true, pushTopic: 'projects/northwind-ranked/topics/gmail', pushServiceAccount: 'push@northwind-ranked.iam.gserviceaccount.com' } });
  assert.equal((await google.webhook.handle(on.ctx, req(), Buffer.from('{}'), { path: 'gmail' })).status, 401, 'no OIDC token');
  assert.equal((await google.webhook.handle(on.ctx, req({ 'x-goog-channel-id': 'x', 'x-goog-channel-token': 'guess', 'x-goog-resource-state': 'exists' }), Buffer.from(''), { path: 'calendar' })).status, 401);
  assert.equal((await google.webhook.handle(on.ctx, req(), Buffer.from(''), { path: '' })).status, 404);
  assert.deepEqual(on.requested, []);
});

test('health reports connected mailboxes and Google failures without their content', async (t) => {
  const none = await setup(t, { connect: false });
  assert.deepEqual(await google.health(none.ctx), { ok: false, detail: 'No player has connected Google yet' });
  const { ctx } = await setup(t);
  assert.deepEqual(await google.health(ctx), { ok: true, detail: '1 mailbox (OAuth)' });
  const sa = await setup(t, { settings: { auth: 'serviceAccount' } });
  assert.deepEqual(await google.health(sa.ctx), { ok: false, detail: 'The service account key is not set' });
});

test('the OAuth profile is the OpenID subject and verified email; the client falls back to the sign-in client', async (t) => {
  const { ctx, db } = await setup(t);
  const fetch = async (url, init) => {
    assert.equal(url, 'https://openidconnect.googleapis.com/v1/userinfo'); assert.equal(init.headers.Authorization, 'Bearer tok');
    return json(200, { sub: '1001', email: 'Ada@Northwind.example', email_verified: true, name: 'Ada' });
  };
  assert.deepEqual(await google.user.profile({ ...ctx, fetch }, { access_token: 'tok' }), { externalId: '1001', label: 'Ada@Northwind.example', email: ADA, name: 'Ada' });
  await assert.rejects(google.user.profile({ ...ctx, fetch: async () => json(200, { sub: '1', email: 'x@y.example', email_verified: false }) }, { access_token: 'tok' }), /verified email/);
  assert.equal(google.user.extraParams.access_type, 'offline');
  await db.query("INSERT INTO settings (key, value) VALUES ('auth.google.clientId', $1)", [JSON.stringify('signin-client')]);
  await db.query('INSERT INTO secrets (name, ciphertext) VALUES ($1, $2)', ['auth.google.clientSecret', keys.encrypt('signin-secret', 'auth.google.clientSecret')]);
  assert.deepEqual(await google.user.client(ctx), { clientId: 'signin-client', clientSecret: 'signin-secret' });
});

test('customer aliases are one per line in the form', () => {
  assert.equal(aliasesOf('Contoso = contoso.example, Contoso Ltd\n\nnot an alias\nFabrikam=fabrikam.example'), 'Contoso=contoso.example|Contoso Ltd;Fabrikam=fabrikam.example');
  assert.equal(aliasesOf(''), '');
});

test('enrichment is off without an Exa key', async (t) => {
  const { ctx } = await setup(t);
  assert.equal(google.enrich(ctx), null);
  assert.equal(typeof google.enrich({ ...ctx, secrets: { ...ctx.secrets, exaApiKey: 'exa-key' } }), 'function');
});

test('a rejected Google account stays flagged until the player reconnects', async (t) => {
  const { ctx, db, users } = await setup(t);
  const ben = { connector: 'google', userId: users.ben, scopes: scopesFor(ctx.settings),
    profile: { externalId: '1002', email: 'ben@northwind.example', label: 'Ben' } };
  await db.query("INSERT INTO settings (key, value) VALUES ('auth.google.clientId', $1)", [JSON.stringify('signin-client')]);
  await db.query('INSERT INTO secrets (name, ciphertext) VALUES ($1, $2)', ['auth.google.clientSecret', keys.encrypt('signin-secret', 'auth.google.clientSecret')]);
  await saveConnection(db, keys, { ...ben, tokens: { expires_at: 1, refresh_token: 'revoked' } });
  const sources = google.sources(ctx);
  const benStatus = async () => (await ctx.connections()).find((c) => c.playerId === 'ben');
  assert.ok((await sources.gmail({ player: 'ben' })).retryAt);
  assert.equal((await benStatus()).status, 'error');
  assert.ok((await sources.calendar({ player: 'ben' })).retryAt);
  assert.equal((await benStatus()).status, 'error');
  assert.match((await benStatus()).lastError, /invalid_grant/);
  assert.equal((await benStatus()).lastSyncAt, null);
  await saveConnection(db, keys, { ...ben, tokens: { access_token: 'renewed' } });
  assert.equal((await benStatus()).status, 'connected');
  assert.equal((await benStatus()).lastError, null);
});
