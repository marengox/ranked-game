// Gmail on the shared ingestion module, end to end with a fake fetch behind the real GoogleClient: a verified push
// notification is only a hint that requests the mailbox's pass; the pass re-reads Gmail's history since the
// checkpoint through engine/ingestion.js and offers what changed to the pipeline. A Gmail error never moves the
// checkpoint, and further hints while it cools down cost no Gmail request.
import test from 'node:test';
import assert from 'node:assert/strict';
import { GoogleClient } from '../../../src/connectors/google/client.js';
import { OutreachSource } from '../../../src/connectors/google/outreach.js';
import { createGoogleHandlers } from '../../../src/connectors/google/sync.js';
import { createPush } from '../../../src/connectors/google/push.js';
import { testStore, scriptedJudge } from '../../engine/helpers.js';

const AT = '2026-11-18T12:00:00Z';
const owner = 'ada@northwind.example';
const players = [{ id: 'ada', email: owner }];

// Gmail's REST API in its wire format, with a history id that grows as threads arrive.
function fakeGmail() {
  const threads = new Map(), history = [], requests = [];
  let historyId = 100, outage = null;
  const json = (status, body) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body });
  const header = (name, value) => ({ name, value });
  const fetch = async (raw) => {
    const url = new URL(raw), path = url.pathname.replace('/gmail/v1/users/me', '');
    requests.push(path + url.search);
    if (outage) return json(outage, { error: { errors: [{ reason: 'backendError' }] } });
    if (path === '/profile') return json(200, { emailAddress: owner, historyId: String(historyId) });
    if (path === '/messages') return json(200, { messages: [] });
    if (path === '/history') {
      const start = Number(url.searchParams.get('startHistoryId'));
      const changes = history.filter((h) => Number(h.id) > start);
      return json(200, { historyId: String(historyId), ...(changes.length ? { history: changes } : {}) });
    }
    const id = /^\/threads\/([^/]+)$/.exec(path)?.[1];
    if (id && threads.has(id)) return json(200, threads.get(id));
    return json(404, { error: { errors: [{ reason: 'notFound' }] } });
  };
  return {
    fetch, requests,
    get historyId() { return String(historyId); },
    fail(status) { outage = status; },
    // A prospect writes in and the player answers: a reply.
    arrive(id, party, at) {
      const message = (n, from, to, when, text) => ({
        id: id + n, threadId: id, internalDate: String(Date.parse(when)), snippet: text,
        payload: { mimeType: 'text/plain', headers: [header('From', from), header('To', to), header('Subject', 'Data center design')],
          body: { data: Buffer.from(text).toString('base64url') } },
      });
      threads.set(id, { id, messages: [message('a', party, owner, at, 'Can we talk?'), message('b', owner, party, new Date(Date.parse(at) + 60_000).toISOString(), 'Happy to.')] });
      history.push({ id: String(++historyId), messagesAdded: [{ message: { id: id + 'b', threadId: id } }] });
    },
  };
}

async function setup(t) {
  const { store } = await testStore(t, AT);
  const gmail = fakeGmail();
  const google = new GoogleClient({ fetch: gmail.fetch, tokenFor: async () => 'token', now: () => new Date(AT) });
  // wake: the engine publishes LP the moment a pass counts an award.
  const wakes = [];
  const handlers = createGoogleHandlers({ store, judge: scriptedJudge(), now: () => new Date(AT), wake: () => wakes.push(new Date(AT)),
    createSource: () => new OutreachSource({ google, players }) });
  // ctx.request runs the requested pass; here at once, so the test sees the re-read the hint asked for.
  const results = [];
  const push = createPush({ store, players, verifyOidc: async () => {},
    config: { gmailEnabled: true, audience: 'audience', serviceAccount: 'push@example.com' },
    enqueue: async (key, payload) => { results.push(await handlers[key.split(':')[0]](payload)); } });
  const hint = (historyId) => push({ method: 'POST', headers: {} },
    Buffer.from(JSON.stringify({ message: { data: Buffer.from(JSON.stringify({ emailAddress: owner, historyId })).toString('base64') } })), 'gmail');
  const consumed = async () => (await store.query('SELECT state FROM gmail_mailboxes WHERE owner=$1', [owner])).rows[0]?.state.consumed;
  const replies = async () => (await store.ledgerRows()).filter((r) => r.kind === 'outreach').map((r) => r.ref);
  return { store, gmail, handlers, hint, results, consumed, replies, wakes };
}

test('a Gmail push hint triggers an immediate re-read of the history since the checkpoint', async (t) => {
  const { gmail, handlers, hint, results, consumed, replies, wakes } = await setup(t);
  assert.deepEqual(await handlers.gmail({ player: 'ada' }), {}, 'the first pass bootstraps the mailbox');
  assert.equal(await consumed(), '100');

  gmail.arrive('t1', 'founder@contoso.io', '2026-11-18T09:00:00Z');
  gmail.requests.length = 0;
  assert.equal((await hint(gmail.historyId)).status, 204);
  assert.deepEqual(results.at(-1), {});
  assert.deepEqual(gmail.requests, ['/history?maxResults=50&startHistoryId=100&historyTypes=messageAdded', '/threads/t1?format=full'],
    'only what changed since the checkpoint is read; the hinted history id is never used as the cursor');
  assert.equal(await consumed(), '101');
  assert.equal((await replies()).length, 1);
  assert.match((await replies())[0], /contoso\.io.*reply/);
  assert.equal(wakes.length, 1, 'the counted reply wakes the LP update at once');

  gmail.requests.length = 0;
  await hint(gmail.historyId);
  assert.deepEqual(gmail.requests, ['/history?maxResults=50&startHistoryId=101&historyTypes=messageAdded'], 'a repeated hint re-reads, finds nothing new');
  assert.equal((await replies()).length, 1);
  assert.equal(wakes.length, 1, 'nothing counted, nothing to wake');
});

test('a Gmail error during a hinted re-read never moves the checkpoint, and later hints wait out the backoff', async (t) => {
  const { store, gmail, handlers, hint, results, consumed, replies } = await setup(t);
  await handlers.gmail({ player: 'ada' });
  gmail.arrive('t1', 'founder@contoso.io', '2026-11-18T09:00:00Z');
  gmail.fail(503);
  assert.equal((await hint(gmail.historyId)).status, 204, 'the hook answers whatever Gmail does');
  assert.ok(results.at(-1).retryAt, 'the pass asks to be retried');
  assert.equal(await consumed(), '100');
  assert.deepEqual(await replies(), []);
  assert.deepEqual(JSON.parse(await store.getState('gmail_history:' + owner)), { historyId: '101' }, 'the hint is kept, as a hint');

  gmail.requests.length = 0;
  await hint(gmail.historyId);
  assert.deepEqual(gmail.requests, [], 'while the mailbox cools down a hint makes no Gmail request');
  assert.equal(await consumed(), '100');
});
