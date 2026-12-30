import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { issueSetupToken } from '../../../src/core/setup.js';
import { engineFor } from '../../../src/engine/service.js';
import { readConnection, googleWarnings, markConnection, saveConnection, userConnections } from '../../../src/connectors/connections.js';
import { GMAIL_SCOPE, CALENDAR_SCOPE } from '../../../src/connectors/google/client.js';
import google, { mailboxesOf } from '../../../src/connectors/google/index.js';
import { buildContext } from '../../../src/connectors/context.js';
import { createProcessing } from '../../../src/engine/processing.js';
import { Store } from '../../../src/engine/store.js';
import { listLogs } from '../../../src/admin/logs.js';
import { configure, scriptedJudge } from '../../engine/helpers.js';
import { startApp, googlePerson, fakeProviders } from '../../helpers.js';

const A = 'ada@northwind.example', B = 'ada@second.example';
const personal = '/api/me/connections';
const list = async (client) => (await client.get(personal)).data.connections.find((c) => c.id === 'google');

async function fixture(t) {
  const provider = fakeProviders({ one: googlePerson(A, 'Ada', '100'), two: googlePerson(B, 'Ada', '200') });
  const app = await startApp({ env: { RANKED_DEV_LOGIN: '1' }, fetch: provider.fetch });
  t.after(async () => { engineFor({ db: app.db }).close(); await app.close(); });
  const users = await configure(app.db);
  const ada = app.client(), ben = app.client();
  await ada.post('/api/auth/dev', { email: A, setup: await issueSetupToken(app.db) });
  await ben.post('/api/auth/dev', { email: 'ben@northwind.example' });
  const result = await ada.patch('/api/admin/connectors/google', { enabled: true, settings: { clientId: 'demo-client' }, secrets: { clientSecret: 'demo-secret' } });
  assert.equal(result.status, 200);
  return { ...app, users, ada, ben };
}

async function consent(client, params, code, outcome = 'connected=google') {
  const start = await client.get(`/connect/google${params}`);
  const url = new URL(start.location);
  const callback = await client.get(`/connect/google/callback?code=${code}&state=${url.searchParams.get('state')}`);
  assert.equal(callback.location, `/me/connections?${outcome}`);
  return url.searchParams;
}

test('Google OAuth adds a Gmail-only mailbox, binds reconnect and disconnect to its owner and leaves sign-in alone', async (t) => {
  const { ada, ben, db, keys, users } = await fixture(t);
  const primary = await consent(ada, '', 'one');
  assert.ok(primary.get('scope').includes(CALENDAR_SCOPE));
  const extra = await consent(ada, '?add=1', 'two');
  assert.deepEqual(extra.get('scope').split(' '), ['openid', 'email', 'profile', GMAIL_SCOPE]);
  assert.match(extra.get('prompt'), /select_account/);
  const view = await list(ada);
  assert.equal(view.canAdd, true);
  assert.equal(view.connection.email, A);
  assert.deepEqual(view.accounts.map((a) => [a.email, a.primary]), [[A, true], [B, false]]);
  assert.ok(!JSON.stringify(view).includes('access_token'));
  const [a, b] = view.accounts;
  const read = (id) => readConnection(db, keys, 'google', users.ada, id);
  assert.equal((await read(a.id)).tokens.access_token, 'one');
  assert.equal((await read(b.id)).tokens.access_token, 'two');
  assert.equal(await readConnection(db, keys, 'google', users.ben, b.id), null);
  await consent(ben, '', 'two', 'error=already_connected&connector=google');
  await consent(ada, '?add=1', 'one', 'error=account_exists&connector=google');
  await consent(ada, `?connection=${b.id}`, 'one', 'error=wrong_account&connector=google');
  await markConnection(db, 'google', users.ada, { error: 'reauthorize' }, b.id);
  assert.deepEqual((await list(ada)).accounts.map((c) => c.status), ['connected', 'error']);
  const toggleGmail = (gmail) => ada.patch('/api/admin/connectors/google', { settings: { gmail } });
  assert.equal((await toggleGmail(false)).status, 200);
  assert.equal((await list(ada)).canAdd, false);
  assert.match((await ada.get(`/connect/google?connection=${b.id}`)).location, /error=connection_changed/);
  assert.equal((await googleWarnings(db)).length, 0, 'do not prompt to reconnect a disabled Gmail-only grant');
  assert.equal((await toggleGmail(true)).status, 200);
  assert.equal((await googleWarnings(db)).length, 1);
  await markConnection(db, 'google', users.ada, { error: 'expired' }, a.id);
  assert.equal((await googleWarnings(db)).length, 1);
  const reconnect = await consent(ada, `?connection=${b.id}`, 'two');
  assert.equal(reconnect.get('scope'), extra.get('scope'));
  assert.deepEqual((await list(ada)).accounts.map((c) => [c.id, c.status]), [[a.id, 'error'], [b.id, 'connected']]);
  assert.equal((await ben.del(`${personal}/google?connection=${a.id}`)).status, 404);
  const summary = (await ada.get('/api/admin/connectors')).data.connectors.find((c) => c.id === 'google');
  assert.equal(summary.user.connected, 1, 'admin summary counts players, not accounts');
  assert.equal((await list(ada)).accounts.length, 2);
  assert.equal((await ada.del(`${personal}/google?connection=oops`)).status, 400);
  await ada.del(`${personal}/google?connection=${a.id}`);
  assert.equal((await list(ada)).connection, null);
  assert.equal((await read(b.id)).primary, false);
  await consent(ada, '', 'one');
  await ada.del(`${personal}/google?connection=${b.id}`);
  assert.deepEqual((await list(ada)).accounts.map((c) => c.email), [A]);
  assert.equal(await read(b.id), null);
  assert.equal((await db.query('SELECT email FROM users WHERE id=$1', [users.ada])).rows[0].email, A);
});

test('the migration keeps the old encrypted primary and offer window; a new account starts without either', async (t) => {
  const { db, keys, users } = await fixture(t);
  const legacy = { access_token: 'old', refresh_token: 'prior' };
  await db.exec(`DROP INDEX connections_google_mailbox; DROP INDEX connections_primary;
    ALTER TABLE connections DROP COLUMN is_primary, ADD UNIQUE (user_id, connector);`);
  const { rows: [row] } = await db.query(`INSERT INTO connections(user_id,connector,external_id,email,tokens)
    VALUES ($1,'google','100',$2,$3) RETURNING id`, [users.ada, A, keys.encrypt(JSON.stringify(legacy), 'connection:google:' + users.ada)]);
  await db.query("INSERT INTO sync_state(key,value) VALUES ('outreach_synced_at:ada','2026-11-17T12:00:00Z')");
  await db.exec(await readFile(new URL('../../../migrations/112_google_mailboxes.sql', import.meta.url), 'utf8'));
  assert.deepEqual((await readConnection(db, keys, 'google', users.ada)).tokens, legacy);
  const save = (sub, email, tokens) => saveConnection(db, keys, { connector: 'google', userId: users.ada, profile: { externalId: sub, email }, tokens });
  await save('200', B, { access_token: 'extra', refresh_token: 'other' });
  await save('100', A, { access_token: 'renewed' });
  const [a, b] = await userConnections(db, users.ada);
  assert.equal(a.id, row.id);
  assert.deepEqual((await readConnection(db, keys, 'google', users.ada, a.id)).tokens, { access_token: 'renewed', refresh_token: 'prior' });
  assert.equal((await readConnection(db, keys, 'google', users.ada, b.id)).tokens.refresh_token, 'other');
  assert.deepEqual((await db.query("SELECT key,value FROM sync_state WHERE key LIKE 'outreach_synced_at:google:%'")).rows,
    [{ key: `outreach_synced_at:google:${a.id}`, value: '2026-11-17T12:00:00Z' }]);
});

test('a reassigned legacy address keeps both grants but routes neither until Google verifies it again', async (t) => {
  const { db, keys, users, ada } = await fixture(t);
  await db.exec(`DROP INDEX connections_google_mailbox; DROP INDEX connections_primary;
    ALTER TABLE connections DROP COLUMN is_primary, ADD UNIQUE (user_id, connector);`);
  for (const [user, sub, address] of [[users.ada, '100', A], [users.ben, '300', A.toUpperCase()]]) {
    await db.query(`INSERT INTO connections(user_id,connector,external_id,email,tokens)
      VALUES ($1,'google',$2,$3,$4)`, [user, sub, address, keys.encrypt(JSON.stringify({ access_token: sub }), 'connection:google:' + user)]);
  }
  await db.exec(await readFile(new URL('../../../migrations/112_google_mailboxes.sql', import.meta.url), 'utf8'));
  const ctx = await buildContext({ connector: google, db, keys });
  const accounts = await ctx.connections();
  assert.deepEqual(accounts.map((c) => c.status), ['error', 'error']);
  for (const c of accounts) assert.equal((await ctx.connection(c.userId, c.id)).accessToken, c.externalId);
  assert.deepEqual(await mailboxesOf(ctx), []);
  await consent(ada, `?connection=${accounts[0].id}`, 'one');
  assert.deepEqual((await mailboxesOf(ctx)).map((box) => [box.id, box.email]), [['ada', A]]);
});

test('two mailboxes earn one outreach and reply per party; sibling addresses stay internal, other addresses at their domain count', async (t) => {
  const { db, keys, ada } = await fixture(t);
  await consent(ada, '', 'one');
  await consent(ada, '?add=1', 'two');
  const [a, b] = (await list(ada)).accounts;
  const benId = (await db.query("SELECT user_id FROM players WHERE id='ben'")).rows[0].user_id;
  await saveConnection(db, keys, { connector: 'google', userId: benId, profile: { externalId: '300', email: 'ben@personal.example' }, tokens: { access_token: 'ben' } });
  const pat = 'pat@second.example';
  const at = new Date('2026-11-18T12:00:00Z');
  const store = new Store(db, { now: () => at });
  const mail = (id, from, to, sent, hour) => ({
    id, labelIds: [sent ? 'SENT' : 'INBOX'], internalDate: String(Date.parse(`2026-11-17T${hour}:00:00Z`)), snippet: 'Pilot proposal',
    payload: { headers: [{ name: 'From', value: from }, { name: 'To', value: to }, { name: 'Subject', value: id }] },
  });
  const threads = {
    first: [mail('a1', A, `${pat}, ${B}`, true, '07'), mail('a2', pat, A, false, '08')],
    second: [mail('b1', B, pat, true, '09'), mail('b2', pat, B, false, '10')],
    proposal: [mail('a4', A, 'lee@outside.example', true, '13')],
    copied: [mail('a4', A, 'lee@outside.example', false, '13'), mail('b5', 'lee@outside.example', B, false, '14')],
    colleague: [mail('c1', 'ben@personal.example', 'jo@outside.example', false, '15'), mail('c2', 'jo@outside.example', B, false, '16')],
    internal: [mail('a3', A, B, true, '11')],
    other: [mail('b3', B, 'kim@other.example', true, '11')],
    teammates: [mail('b4', B, 'ben@personal.example', true, '12')],
  };
  const fetch = async (url, init) => {
    const path = new URL(url).pathname;
    const ids = { 'Bearer one': ['first', 'internal', 'proposal'], 'Bearer two': ['second', 'other', 'teammates', 'copied', 'colleague'], 'Bearer ben': [] }[init.headers.Authorization];
    if (path.endsWith('/profile')) return Response.json({ historyId: '100' });
    if (path.endsWith('/messages')) return Response.json({ messages: ids.map((threadId) => ({ threadId })) });
    if (path.endsWith('/history')) return Response.json({ historyId: '101' });
    const id = path.split('/').at(-1);
    assert.ok(ids.includes(id));
    return Response.json({ id, messages: threads[id] });
  };
  const ctx = await buildContext({ connector: google, db, keys, store, fetch, now: () => at, appUrl: 'http://localhost:3000',
    judge: () => scriptedJudge(() => ({})), request: (...args) => queue.request(...args) });
  const handlers = google.sources(ctx);
  const queue = createProcessing({ store, handlers, now: () => at, concurrency: 3 });
  for (let pass = 1; pass <= 2; pass++) {
    await handlers.gmail({});
    await queue.drainJobs();
    await queue.wait();
    // One concurrent pass can see the other still judging. Let the queue settle that retry.
    at.setMinutes(at.getMinutes() + 1);
    await queue.drainJobs();
    await queue.wait();
    const jobs = (await db.query('SELECT key, completed::int FROM processing_jobs ORDER BY key')).rows;
    for (const account of [a, b]) assert.ok(jobs.some((r) => r.key === `gmail:account:${account.id}` && r.completed === pass));
  }
  await ada.del(`${personal}/google?connection=${b.id}`);
  await handlers.gmail({});
  await queue.drainJobs();
  await queue.wait();
  queue.close();

  const entries = (await store.ledgerRows()).filter((r) => r.kind === 'outreach');
  assert.deepEqual(entries.map((r) => [r.player, r.ref]), [['ada', `${pat}:outreach`], ['ada', `${pat}:reply`], ['ada', 'kim@other.example:outreach'],
    ['ada', 'lee@outside.example:outreach'], ['ada', 'lee@outside.example:reply']]);
  assert.ok(entries.every((r) => r.history));
  const log = await listLogs(db, { days: 3, now: at });
  const mine = log.players.find((p) => p.id === 'ada').entries;
  assert.ok(mine.some((e) => e.type === 'read' && e.title === 'a3' && /Nobody outside/.test(e.why)));
  assert.equal(mine.filter((e) => e.title === 'b1' && e.outcome === 'duplicate').length, 2);
  assert.ok(mine.some((e) => e.type === 'read' && e.title === 'b4' && /Nobody outside/.test(e.why)), 'uncredited mail belongs to its player');
});

test('refreshing a secondary account cannot replace the primary, and late reconnect cannot undo disconnect', async (t) => {
  const { db, keys, users, ada } = await fixture(t);
  await consent(ada, '', 'one');
  await consent(ada, '?add=1', 'two');
  const [primary, extra] = (await list(ada)).accounts;
  await saveConnection(db, keys, { connector: 'google', userId: users.ada, profile: { externalId: '200', email: B },
    tokens: { access_token: 'expired', refresh_token: 'renew-second', expires_at: 1 } });
  const ctx = await buildContext({ connector: google, db, keys, fetch: async (_, init) => {
    assert.equal(init.body.get('refresh_token'), 'renew-second');
    return Response.json({ access_token: 'renewed-second', expires_in: 3600 });
  } });
  assert.equal((await ctx.connection(users.ada, extra.id)).accessToken, 'renewed-second');
  assert.equal((await ctx.connection(users.ada, primary.id)).accessToken, 'one');
  const renewed = await readConnection(db, keys, 'google', users.ada, extra.id);
  assert.deepEqual([renewed.tokens.access_token, renewed.tokens.refresh_token], ['renewed-second', 'renew-second']);

  const start = await ada.get(`/connect/google?connection=${extra.id}`);
  await ada.del(`${personal}/google?connection=${extra.id}`);
  const state = new URL(start.location).searchParams.get('state');
  assert.match((await ada.get(`/connect/google/callback?code=two&state=${state}`)).location, /error=connection_changed/);
  assert.deepEqual((await list(ada)).accounts.map((r) => r.id), [primary.id]);
});
