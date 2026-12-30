// Push endpoints (/hooks/google/gmail, /hooks/google/calendar): Pub/Sub OIDC verification, Gmail notifications for
// connected mailboxes only, Calendar channel tokens, and work requested before the answer, never a full sync.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { createOidcVerifier, gmailMessage, calendarNotification, createPush } from '../../../src/connectors/google/push.js';

const pair = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...pair.publicKey.export({ format: 'jwk' }), kid: 'test', alg: 'RS256' };
const now = 1800000000000;
const claims = { iss: 'https://accounts.google.com', aud: 'audience', email: 'push@example.com', email_verified: true, exp: now / 1000 + 600 };
function token(payload = {}, key = pair.privateKey, header = {}) {
  const a = Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'test', ...header })).toString('base64url');
  const b = Buffer.from(JSON.stringify({ ...claims, ...payload })).toString('base64url');
  return 'Bearer ' + a + '.' + b + '.' + sign('RSA-SHA256', Buffer.from(a + '.' + b), key).toString('base64url');
}
const identity = { audience: claims.aud, serviceAccount: claims.email };
test('Pub/Sub OIDC: local RSA verification, required claims, cached fake certs', async () => {
  let fetched = 0, clock = now;
  const verify = createOidcVerifier({ now: () => clock, fetch: async (url) => {
    fetched++; assert.equal(url, 'https://www.googleapis.com/oauth2/v3/certs');
    return { ok: true, headers: new Headers({ 'cache-control': 'public, max-age=60' }), json: async () => ({ keys: [jwk] }) };
  } });
  assert.equal((await verify(token(), identity)).email, claims.email);
  assert.equal((await verify(token({ iss: 'accounts.google.com' }), identity)).iss, 'accounts.google.com');
  for (const payload of [{ aud: 'wrong' }, { email: 'other@example.com' }, { exp: now / 1000 }, { email_verified: false }, { iss: 'evil' }, { nbf: now / 1000 + 1 }]) {
    await assert.rejects(verify(token(payload), identity), { status: 401 });
  }
  await assert.rejects(verify(token({}, generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey), identity), { status: 401 });
  await assert.rejects(verify(token({}, pair.privateKey, { alg: 'HS256' }), identity), { status: 401 });
  await assert.rejects(verify('Bearer garbage', identity), { status: 401 });
  await assert.rejects(verify(token(), { audience: '', serviceAccount: '' }), { status: 503 }, 'unconfigured push never accepts a token');
  assert.equal(fetched, 1);
  clock += 61000; await verify(token(), identity); assert.equal(fetched, 2);
});

const players = [{ id: 'ada', email: 'ada@northwind.example' }];
const message = (data, extra = {}) => ({ message: { data: Buffer.from(JSON.stringify(data)).toString('base64'), ...extra } });
test('Gmail decodes only notifications for connected mailboxes', () => {
  const data = { emailAddress: players[0].email, historyId: '12345678901234567890' };
  assert.deepEqual(gmailMessage(message(data), players), data);
  assert.equal(gmailMessage(message({ ...data, historyId: 123 }), players).historyId, '123');
  assert.equal(gmailMessage(message({ ...data, emailAddress: 'Ada@Northwind.example' }), players).emailAddress, players[0].email);
  for (const body of [{}, { message: { data: '!' } }, message({ ...data, emailAddress: 'other@example.com' }), message({ ...data, historyId: 'bad' })]) {
    assert.throws(() => gmailMessage(body, players), { status: 400 });
  }
});
test('Calendar requires both channel token and a known channel', () => {
  const headers = { 'x-goog-channel-token': 'test', 'x-goog-resource-state': 'sync' };
  assert.equal(calendarNotification(headers, { calendarToken: 'test' }, true), 'sync');
  assert.throws(() => calendarNotification(headers, { calendarToken: 'wrong' }, true), { status: 401 });
  assert.throws(() => calendarNotification(headers, { calendarToken: 'test' }, false), { status: 401 });
  assert.throws(() => calendarNotification({ 'x-goog-resource-state': 'sync' }, { calendarToken: '' }, true), { status: 401 });
});

function push(overrides = {}, options = {}) {
  const states = new Map(), queued = [], refreshes = [];
  const store = { getState: async (key) => states.get(key) ?? null, setState: async (key, value) => states.set(key, value) };
  const config = { gmailEnabled: true, calendarEnabled: true, calendarToken: 'calendar', ...identity, ...overrides };
  const handle = createPush({ config, store, players, enqueue: async (key, payload, opts) => queued.push({ key, payload, opts }), verifyOidc: async () => {},
    watches: { hasChannel: async (id) => id === 'ours', refreshTimers: async () => refreshes.push(true) }, ...options });
  const call = (path, { method = 'POST', headers = {}, body = '' } = {}) => handle({ method, headers }, Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)), path);
  return { call, states, queued, refreshes };
}
test('Unknown sub-paths and methods are refused; disabled pieces fail closed', async () => {
  const { call } = push();
  for (const path of ['', 'github', 'api/board', 'gmail/x']) assert.equal((await call(path)).status, 404);
  assert.equal((await call('gmail', { method: 'GET' })).status, 405);
  const off = push({ gmailEnabled: false, calendarEnabled: false });
  assert.equal((await off.call('gmail', { body: message({ emailAddress: players[0].email, historyId: '1' }) })).status, 503);
  assert.equal((await off.call('calendar')).status, 503);
});
test('A refused OIDC token is a 401 and requests nothing', async () => {
  const { call, queued } = push({}, { verifyOidc: async () => { throw Object.assign(new Error('Invalid bearer token'), { status: 401 }); } });
  assert.equal((await call('gmail', { body: message({ emailAddress: players[0].email, historyId: '1' }) })).status, 401);
  assert.equal(queued.length, 0);
});
test('Hook routes answer without waiting for a sync and persist the Gmail history hint', async () => {
  const { call, queued, states, refreshes } = push();
  assert.equal((await call('gmail', { body: message({ emailAddress: players[0].email, historyId: '123' }, { messageId: 'm-1' }) })).status, 204);
  assert.deepEqual(JSON.parse(states.get('gmail_history:' + players[0].email)), { historyId: '123' });
  assert.equal(queued[0].opts.receipt, 'gmail:m-1');
  assert.equal((await call('gmail', { body: 'not json' })).status, 400);
  const headers = { 'x-goog-channel-id': 'ours', 'x-goog-channel-token': 'calendar', 'x-goog-resource-state': 'sync' };
  assert.equal((await call('calendar', { headers })).status, 200);
  assert.equal(refreshes.length, 0);
  headers['x-goog-resource-state'] = 'exists';
  assert.equal((await call('calendar', { headers })).status, 200);
  assert.deepEqual(queued.map((q) => q.key), ['gmail:ada', 'calendar:ada']);
  assert.equal(refreshes.length, 1);
  headers['x-goog-channel-id'] = 'foreign';
  assert.equal((await call('calendar', { headers })).status, 401);
});
test('Gmail push names the notified OAuth account; Calendar fan-out skips Gmail-only mailboxes', async () => {
  const primary = { ...players[0], connectionId: 17 }, extra = { id: 'ada', email: 'second@example.com', connectionId: 28, primary: false };
  const { call, queued, states } = push({}, { players: [extra, primary] });
  for (const box of [extra, primary]) {
    const body = message({ emailAddress: box.email, historyId: '123' }, { messageId: `m-${box.connectionId}` });
    assert.equal((await call('gmail', { body })).status, 204);
    assert.equal(JSON.parse(states.get('gmail_history:' + box.email)).historyId, '123');
  }
  const headers = { 'x-goog-channel-id': 'ours', 'x-goog-channel-token': 'calendar', 'x-goog-resource-state': 'exists' };
  assert.equal((await call('calendar', { headers })).status, 200);
  assert.deepEqual(queued, [
    { key: 'gmail:account:28', payload: { player: 'ada', connectionId: 28 }, opts: { receipt: 'gmail:m-28' } },
    { key: 'gmail:account:17', payload: { player: 'ada', connectionId: 17 }, opts: { receipt: 'gmail:m-17' } },
    { key: 'calendar:ada', payload: { player: 'ada' }, opts: { receipt: null } },
  ]);
});

test('duplicate and out-of-order Gmail pushes do not consume history or lower the sequential observed hint', async () => {
  const { call, states } = push();
  states.set('gmail_mailbox:' + players[0].email, JSON.stringify({ consumed: '90' }));
  for (const historyId of ['150', '150', '120']) {
    assert.equal((await call('gmail', { body: message({ emailAddress: players[0].email, historyId }) })).status, 204);
  }
  assert.equal(JSON.parse(states.get('gmail_history:' + players[0].email)).historyId, '150');
  assert.equal(JSON.parse(states.get('gmail_mailbox:' + players[0].email)).consumed, '90');
});
test('Calendar change enqueues the identified calendar and independent attendance before ACK, never a full sync', async () => {
  const queued = [];
  const handle = createPush({ store: {}, config: { calendarEnabled: true, calendarToken: 'token' }, attendance: true, players,
    watches: { hasChannel: async () => true, playerOfChannel: async () => 'ada', refreshTimers: async () => {} },
    enqueue: async (...args) => { queued.push(args); } });
  const res = await handle({ method: 'POST', headers: { 'x-goog-channel-id': 'ours', 'x-goog-channel-token': 'token', 'x-goog-resource-state': 'exists', 'x-goog-message-number': '7' } }, Buffer.from(''), 'calendar');
  assert.equal(res.status, 200);
  assert.deepEqual(queued.map((x) => x[0]), ['calendar:ada', 'attendance:scan']);
  assert.equal(queued[0][2].receipt, 'calendar:ours:7:ada');
});
