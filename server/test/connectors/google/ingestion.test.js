// Gmail on the shared ingestion module, end to end with a fake fetch behind the real GoogleClient: a verified push
// notification is only a hint that requests the mailbox's pass; the pass re-reads Gmail's history since the
// checkpoint through engine/ingestion.js and offers what changed to the pipeline. A Gmail error never moves the
// checkpoint, and further hints while it cools down cost no Gmail request. Drafts are not mail: they score nothing until
// they are sent, and the ones an older version stored go away. Neither that nor a full read again moves past points.
import test from 'node:test';
import assert from 'node:assert/strict';
import { GoogleClient } from '../../../src/connectors/google/client.js';
import { OutreachSource } from '../../../src/connectors/google/outreach.js';
import { createGoogleHandlers } from '../../../src/connectors/google/sync.js';
import { createPush } from '../../../src/connectors/google/push.js';
import { heldOutreach } from '../../../src/admin/logs.js';
import { testStore, scriptedJudge } from '../../engine/helpers.js';

const AT = '2026-11-18T12:00:00Z';
const owner = 'ada@northwind.example';
const players = [{ id: 'ada', email: owner }];

// Gmail's REST API in its wire format, with a history id that grows as threads arrive.
function fakeGmail() {
  const threads = new Map(), history = [], requests = [];
  let historyId = 100, outage = null, oldest = 0;
  const json = (status, body) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body });
  const header = (name, value) => ({ name, value });
  const fetch = async (raw) => {
    const url = new URL(raw), path = url.pathname.replace('/gmail/v1/users/me', '');
    requests.push(path + url.search);
    if (outage) return json(outage, { error: { errors: [{ reason: 'backendError' }] } });
    if (path === '/profile') return json(200, { emailAddress: owner, historyId: String(historyId) });
    if (path === '/messages') return json(200, { messages: [...threads.values()].flatMap((thread) => thread.messages.map((m) => ({ id: m.id, threadId: thread.id }))) });
    if (path === '/history') {
      const start = Number(url.searchParams.get('startHistoryId'));
      if (start < oldest) return json(404, { error: { errors: [{ reason: 'notFound' }] } });
      const changes = history.filter((h) => Number(h.id) > start);
      return json(200, { historyId: String(historyId), ...(changes.length ? { history: changes } : {}) });
    }
    const id = /^\/threads\/([^/]+)$/.exec(path)?.[1];
    if (id && threads.has(id)) return json(200, threads.get(id));
    return json(404, { error: { errors: [{ reason: 'notFound' }] } });
  };
  const change = (what) => history.push({ id: String(++historyId), ...what });
  return {
    fetch, requests, threads,
    // Gmail no longer keeps the history up to now: the next pass reads the mailbox in full.
    forget() { oldest = ++historyId; },
    // One message in a thread. labels: SENT, DRAFT, or none for what others wrote.
    put(threadId, id, { from = owner, to, at, text = 'Hello', labels = from === owner ? ['SENT'] : [], headers = {} }) {
      const thread = threads.get(threadId) ?? { id: threadId, messages: [] };
      const message = { id, threadId, labelIds: labels, internalDate: String(Date.parse(at)), snippet: text, payload: { mimeType: 'text/plain',
        headers: Object.entries({ From: from, To: to, Subject: 'Data center design', ...headers }).map(([name, value]) => header(name, value)), body: { data: Buffer.from(text).toString('base64url') } } };
      threads.set(threadId, { ...thread, messages: [...thread.messages, message] });
      change({ messagesAdded: [{ message: { id, threadId, labelIds: labels } }] });
    },
    // A message gone for good: a discarded draft, or the version of a draft an edit replaced.
    drop(threadId, id) {
      const messages = threads.get(threadId).messages.filter((m) => m.id !== id);
      if (messages.length) threads.set(threadId, { id: threadId, messages }); else threads.delete(threadId);
      change({ messagesDeleted: [{ message: { id, threadId } }] });
    },
    // The draft goes out as the message it was: only its labels change.
    relabel(threadId, id) {
      threads.get(threadId).messages.find((m) => m.id === id).labelIds = ['SENT'];
      change({ labelsAdded: [{ message: { id, threadId }, labelIds: ['SENT'] }] });
      change({ labelsRemoved: [{ message: { id, threadId }, labelIds: ['DRAFT'] }] });
    },
    read(threadId, id) { change({ labelsRemoved: [{ message: { id, threadId }, labelIds: ['UNREAD'] }] }); },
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
  const wakes = [], judged = [];
  const judge = scriptedJudge((event) => { judged.push({ stage: event.stage, party: event.party, texts: event.conversation.messages.map((m) => m.text) }); return {}; });
  const handlers = createGoogleHandlers({ store, judge, now: () => new Date(AT), wake: () => wakes.push(new Date(AT)),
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
  const pass = async () => { assert.deepEqual(await handlers.gmail({ player: 'ada' }), {}); return replies(); };
  const stored = async () => (await store.query("SELECT ref, payload FROM gmail_evidence WHERE owner = $1 AND kind = 'conversations' ORDER BY ref", [owner])).rows;
  return { store, gmail, handlers, hint, results, consumed, replies, wakes, judged, pass, stored };
}

test('a Gmail push hint triggers an immediate re-read of the history since the checkpoint', async (t) => {
  const { gmail, handlers, hint, results, consumed, replies, wakes } = await setup(t);
  assert.deepEqual(await handlers.gmail({ player: 'ada' }), {}, 'the first pass bootstraps the mailbox');
  assert.equal(await consumed(), '100');

  gmail.arrive('t1', 'founder@contoso.io', '2026-11-18T09:00:00Z');
  gmail.requests.length = 0;
  assert.equal((await hint(gmail.historyId)).status, 204);
  assert.deepEqual(results.at(-1), {});
  assert.deepEqual(gmail.requests, ['/history?maxResults=500&startHistoryId=100&historyTypes=messageAdded&historyTypes=labelAdded&historyTypes=labelRemoved', '/threads/t1?format=full'],
    'only what changed since the checkpoint is read; the hinted history id is never used as the cursor');
  assert.equal(await consumed(), '101');
  assert.equal((await replies()).length, 1);
  assert.match((await replies())[0], /contoso\.io.*reply/);
  assert.equal(wakes.length, 1, 'the counted reply wakes the LP update at once');

  gmail.requests.length = 0;
  await hint(gmail.historyId);
  assert.deepEqual(gmail.requests, ['/history?maxResults=500&startHistoryId=101&historyTypes=messageAdded&historyTypes=labelAdded&historyTypes=labelRemoved'], 'a repeated hint re-reads, finds nothing new');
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

const PAT = 'pat@acme.example', KIM = 'kim@globex.example';
const h = (hour) => `2026-11-18T${String(hour).padStart(2, '0')}:00:00Z`;
const DRAFT = ['DRAFT'];

test('a draft counts for nothing while it is written, edited or discarded; sending it is what scores, on what was sent', async (t) => {
  const { gmail, pass, judged, stored } = await setup(t);
  await pass();
  gmail.put('t1', 'in', { from: PAT, to: owner, at: h(8), text: 'Can we talk?' });
  gmail.put('t1', 'v1', { to: PAT, at: h(9), text: 'Ada', labels: DRAFT });
  assert.deepEqual(await pass(), []);
  // Every edit is another message.
  gmail.drop('t1', 'v1'); gmail.put('t1', 'v2', { to: PAT, at: h(9), text: 'Happy to ta', labels: DRAFT });
  assert.deepEqual(await pass(), []);
  gmail.put('t2', 'cold', { to: KIM, at: h(9), text: 'Hi Kim', labels: DRAFT });
  assert.deepEqual(await pass(), []);
  gmail.drop('t2', 'cold');
  assert.deepEqual(await pass(), []);
  assert.deepEqual([judged, await stored()], [[], []], 'nothing was judged or kept');

  gmail.drop('t1', 'v2'); gmail.put('t1', 'sent', { to: PAT, at: h(10), text: 'Happy to talk.' });
  assert.deepEqual(await pass(), [`${PAT}:reply`]);
  assert.deepEqual(judged, [{ stage: 'reply', party: PAT, texts: ['Can we talk?', 'Happy to talk.'] }]);
});

test('a draft sent as the message it was has its thread read again; reading mail does not', async (t) => {
  const { gmail, pass, judged } = await setup(t);
  await pass();
  gmail.put('t1', 'd', { to: PAT, at: h(9), text: 'Shall we meet?', labels: DRAFT });
  assert.deepEqual(await pass(), []);
  gmail.relabel('t1', 'd');
  assert.deepEqual(await pass(), [`${PAT}:outreach`]);
  assert.deepEqual(judged.map((j) => j.texts), [['Shall we meet?']]);
  gmail.requests.length = 0;
  gmail.read('t1', 'd');
  await pass();
  assert.deepEqual(gmail.requests.filter((r) => r.startsWith('/threads/')), []);
});

test('a draft on a thread that already scored changes nothing, whoever it is to', async (t) => {
  const { store, gmail, pass, judged, stored } = await setup(t);
  await pass();
  gmail.put('t1', 'in', { from: PAT, to: owner, at: h(8) });
  gmail.put('t1', 'out', { to: PAT, at: h(9) });
  assert.deepEqual(await pass(), [`${PAT}:reply`]);
  const rows = async () => JSON.stringify([await store.ledgerRows(), (await store.query('SELECT * FROM outreach_candidates ORDER BY ref')).rows, await stored()]);
  const before = await rows();
  gmail.put('t1', 'd', { to: `${PAT}, ${KIM}`, at: h(10), text: 'Not sent', labels: DRAFT });
  assert.deepEqual(await pass(), [`${PAT}:reply`]);
  assert.equal(await rows(), before);
  assert.equal(judged.length, 1);
});

// A mailbox as the version before left it: what it stored has no reader, its stages are settled or held.
async function upgraded(w, threads) {
  await w.store.query(`INSERT INTO gmail_mailboxes (owner, state) VALUES ($1, $2)`, [owner, JSON.stringify({ v: 2, consumed: w.gmail.historyId, bootstrappedAt: 1 })]);
  await w.store.setState('outreach_synced_at:ada', h(11));
  await w.store.query("INSERT INTO outreach_holds (channel, owner, before) VALUES ('email', $1, $2)", [owner, h(11)]);
  for (const [ref, messages] of Object.entries(threads)) {
    await w.store.query("INSERT INTO gmail_evidence (owner, kind, ref, occurred_at, payload) VALUES ($1, 'conversations', $2, $3, $4)", [owner, ref, messages.at(-1).at, JSON.stringify({
      channel: 'email', ref, owner, at: messages.at(-1).at, messages,
      participants: [...new Set(messages.flatMap((m) => [m.sender, ...m.to]))].map((identity) => ({ role: identity === owner ? 'player' : 'party', identity })) })]);
  }
}
const said = (sender, to, at, text = 'Hello') => ({ sender, to: [to], at, text });

test('drafts an older version stored go away once, by reading only the threads it kept, and no points move', async (t) => {
  const w = await setup(t);
  const { store, gmail, stored, judged } = w;
  // Sent and answered; the draft in it was discarded. A thread with only a draft, still there. One whose draft was the whole thread, discarded.
  gmail.put('kept', 'a', { to: PAT, at: h(6) }); gmail.put('kept', 'b', { from: PAT, to: owner, at: h(7) });
  gmail.put('draft', 'c', { from: KIM, to: owner, at: h(6) }); gmail.put('draft', 'd', { to: KIM, at: h(7), labels: DRAFT });
  await upgraded(w, {
    kept: [said(owner, PAT, h(6)), said(PAT, owner, h(7)), said(owner, PAT, h(8), 'Never sent')],
    draft: [said(KIM, owner, h(6)), said(owner, KIM, h(7), 'Never sent')],
    gone: [said(owner, 'lee@fund.example', h(7), 'Never sent')],
  });
  gmail.requests.length = 0;
  assert.deepEqual(await w.pass(), []);
  assert.deepEqual(gmail.requests.filter((r) => r.startsWith('/threads/')).length, 3);
  assert.ok(!gmail.requests.some((r) => r.startsWith('/messages')), 'the mailbox is not read in full');
  const [row, ...others] = await stored();
  assert.deepEqual([others.length, row.ref, row.payload.messages.map((m) => m.text), row.payload.fullReadAt], [0, 'kept', ['Hello', 'Hello'], undefined]);
  assert.deepEqual([judged, await store.ledgerRows()], [[], []]);

  gmail.requests.length = 0;
  await w.pass();
  assert.deepEqual(gmail.requests.filter((r) => r.startsWith('/threads/')), [], 'once');
});

test('a full read again after the upgrade finds the people who were hidden before and moves no points', async (t) => {
  const w = await setup(t);
  const { store, gmail, judged } = w;
  const relayed = 'New messages with Ana Lee\n\nAna Lee · Contoso (W26)·9:29 AM ( https://chat.example/messages/501?c=1#message-1 )Hi Ada';
  gmail.put('desk', 'a', { from: 'support@acme.example', to: owner, at: h(6) }); gmail.put('desk', 'b', { to: 'support@acme.example', at: h(7) });
  gmail.put('list', 'c', { from: PAT, to: 'founders@group.example', at: h(6), headers: { 'List-Id': '<founders.group.example>', Precedence: 'list' } }); gmail.put('list', 'd', { to: PAT, at: h(7) });
  gmail.put('relay', 'e', { from: 'bookface@ycombinator.com', to: owner, at: h(6), text: relayed }); gmail.put('relay', 'f', { to: 'bf-m-501-77-0a1b@inbound.ycombinator.com', at: h(7) });
  gmail.put('draft', 'g', { to: KIM, at: h(7), labels: DRAFT });
  await upgraded(w, {});
  gmail.forget();
  assert.deepEqual(await w.pass(), []);
  assert.ok(gmail.requests.some((r) => r.startsWith('/messages')));
  assert.deepEqual([judged, await store.ledgerRows()], [[], []]);
  assert.deepEqual((await heldOutreach(store)).map((e) => e.party).sort(), ['bookface+ana-lee@ycombinator.com', PAT, 'support@acme.example']);

  // The next thing said counts, once each, and another full read adds nothing.
  gmail.put('desk', 'h', { to: 'support@acme.example', at: '2026-11-18T11:30:00Z' });
  gmail.put('desk', 'i', { from: 'support@acme.example', to: owner, at: '2026-11-18T11:40:00Z' });
  assert.deepEqual(await w.pass(), ['support@acme.example:reply']);
  gmail.forget();
  assert.deepEqual(await w.pass(), ['support@acme.example:reply']);
});

test('two people writing through one relay each score, and the same person scores once', async (t) => {
  const { gmail, pass } = await setup(t);
  await pass();
  const from = 'bookface@ycombinator.com', chat = (n) => `bf-m-${n}-77-0a1b@inbound.ycombinator.com`;
  const text = (who, n) => `New messages with ${who}\n\n${who} · Contoso (W26)·9:29 AM ( https://chat.example/messages/${n}?c=1#message-1 )Hi Ada`;
  const exchange = (ref, who, n) => { gmail.put(ref, `${ref}a`, { from, to: owner, at: h(8), text: text(who, n) }); gmail.put(ref, `${ref}b`, { to: chat(n), at: h(9) }); };
  exchange('t1', 'Ana Lee', 501); exchange('t2', 'Bo Katz', 502);
  const both = ['bookface+ana-lee@ycombinator.com:reply', 'bookface+bo-katz@ycombinator.com:reply'];
  assert.deepEqual((await pass()).sort(), both);
  exchange('t3', 'Ana Lee', 501);
  assert.deepEqual((await pass()).sort(), both);
});
