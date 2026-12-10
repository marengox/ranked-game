// LinkedIn direct messages through Unipile, end to end with a fake Unipile speaking its documented payloads: the
// message webhook (authentication, receipts), the Unipile adapter on the shared ingestion module (full and change
// scans), the conversation builder, and the outreach pipeline scoring LinkedIn like email.
import test from 'node:test';
import assert from 'node:assert/strict';
import unipileConnector from '../../src/connectors/unipile/index.js';
import { conversationOf, exchangeOf } from '../../src/connectors/unipile/chats.js';
import { chatFeed } from '../../src/connectors/unipile/messages.js';
import { saveConnection } from '../../src/connectors/connections.js';
import { createProcessing } from '../../src/engine/processing.js';
import { createOutreachPipeline } from '../../src/engine/outreach-pipeline.js';
import { connectorContext } from './helpers.js';
import { outbound } from '../engine/helpers.js';
import { readBoard } from '../../src/engine/view.js';

const HOST = 'api8.unipile.example:13851';
const SETTINGS = { apiUrl: `https://${HOST}` };
const SECRETS = { apiKey: 'unipile-key', webhookSecret: 'hook-secret' };
const ADA = 'ACoAAAda0000PlayerAda';
const CLEO = 'ACoAACleo000PlayerCleo';
const PAT = 'ACoAAPat0000ProspectPat';
const KIM = 'ACoAAKim0000ProspectKim';
const AT = '2026-11-18T12:00:00.000Z';
const plus = (seconds) => new Date(Date.parse(AT) + seconds * 1000);
const iso = (v) => new Date(v).toISOString();

// A fake Unipile: accounts with chats (newest activity first, paginated by cursor), attendees and messages, as
// GET /api/v1/chats, /chats/{id}, /chats/{id}/attendees and /chats/{id}/messages return them.
function fakeUnipile({ pageSize = 2 } = {}) {
  const chats = new Map(); // id -> { chat, attendees, messages }
  const profiles = new Map(); // public identifier -> LinkedIn member id (GET /api/v1/users/<identifier>)
  const calls = [];
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const page = (items, cursor, limit, object) => {
    const start = Number(cursor ?? 0);
    const size = Math.min(limit, pageSize);
    const next = start + size < items.length ? String(start + size) : null;
    return { object, items: items.slice(start, start + size), cursor: next };
  };
  const fetch = async (url, init = {}) => {
    const u = new URL(url);
    calls.push({ method: init.method ?? 'GET', path: u.pathname, search: u.search, headers: init.headers ?? {} });
    if (u.host !== HOST || init.headers?.['X-API-KEY'] !== 'unipile-key') return json({ title: 'Unauthorized' }, 401);
    const limit = Number(u.searchParams.get('limit') ?? 100);
    const cursor = u.searchParams.get('cursor');
    if (u.pathname === '/api/v1/chats') {
      const account = u.searchParams.get('account_id');
      const items = [...chats.values()].map((c) => c.chat).filter((c) => c.account_id === account).sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
      return json(page(items, cursor, limit, 'ChatList'));
    }
    const user = /^\/api\/v1\/users\/([^/]+)$/.exec(u.pathname);
    if (user) {
      const id = profiles.get(decodeURIComponent(user[1]).toLowerCase());
      return id ? json({ object: 'UserProfile', provider: 'LINKEDIN', provider_id: id, public_identifier: decodeURIComponent(user[1]) }) : json({ title: 'Not found' }, 404);
    }
    const m = /^\/api\/v1\/chats\/([^/]+)(?:\/(attendees|messages))?$/.exec(u.pathname);
    const found = m && chats.get(decodeURIComponent(m[1]));
    if (!found) return json({ title: 'Not found' }, 404);
    if (!m[2]) return json(found.chat);
    if (m[2] === 'attendees') return json({ object: 'ChatAttendeeList', items: found.attendees, cursor: null });
    const newest = [...found.messages].sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
    return json(page(newest, cursor, limit, 'MessageList'));
  };
  const attendee = (account, providerId, name, self = false) => ({
    object: 'ChatAttendee', id: `att-${providerId}`, account_id: account, provider_id: providerId, name, is_self: self ? 1 : 0, hidden: 0,
    picture_url: null, profile_url: `https://www.linkedin.com/in/${providerId}/`, specifics: { provider: 'LINKEDIN', member_urn: `urn:li:member:${providerId}` },
  });
  return {
    fetch, calls,
    profile(publicIdentifier, providerId) { profiles.set(publicIdentifier.toLowerCase(), providerId); },
    // A one-to-one chat in `account` (whose member is `self`) with `other`.
    chat(id, account, self, [selfName, otherName], other) {
      chats.set(id, {
        chat: { object: 'Chat', id, account_id: account, account_type: 'LINKEDIN', provider_id: `2-${id}`, attendee_provider_id: other, name: null,
          type: 0, timestamp: null, unread_count: 0, archived: 0, muted_until: null, read_only: 0, subject: null, content_type: null, folder: ['INBOX', 'INBOX_LINKEDIN_CLASSIC'], pinned: 0 },
        attendees: [attendee(account, self, selfName, true), attendee(account, other, otherName)],
        messages: [],
      });
    },
    // A message in chat `id`; mine: sent by the account's member.
    message(id, { sender, mine, at, text, ...extra }) {
      const c = chats.get(id);
      const n = c.messages.length + 1;
      c.messages.push({ object: 'Message', id: `${id}-m${n}`, provider_id: `2-${id}-${n}`, account_id: c.chat.account_id, chat_id: id, chat_provider_id: c.chat.provider_id,
        sender_id: sender, sender_attendee_id: `att-${sender}`, text, attachments: [], timestamp: at, is_sender: mine ? 1 : 0, seen: 0, hidden: 0, deleted: 0,
        edited: 0, is_event: 0, delivered: 1, behavior: null, message_type: 'MESSAGE', reactions: [], quoted: null, ...extra });
      if (Date.parse(at) > Date.parse(c.chat.timestamp ?? 0)) c.chat.timestamp = at;
      return `${id}-m${n}`;
    },
  };
}

// Unipile's new message webhook body (source 'messaging', event 'message_received').
const notice = (account, member, chatId, messageId, text = 'Hello') => ({
  account_id: account, account_type: 'LINKEDIN', account_info: { type: 'LINKEDIN', feature: 'classic', user_id: member },
  event: 'message_received', chat_id: chatId, timestamp: AT, webhook_name: 'Ranked LinkedIn messages', message_id: messageId, message: text,
  sender: { attendee_id: 'att', attendee_name: 'Pat Prospect', attendee_provider_id: PAT, attendee_profile_url: `https://www.linkedin.com/in/${PAT}/` },
  attendees: [], attachments: [],
});

// Ada and Cleo linked LinkedIn; the engine's processing queue runs the connector's sources, and a counted award wakes
// its publication (the LP update) as the engine does.
async function world(t, { secrets = SECRETS } = {}) {
  const clock = { at: plus(0) };
  const api = fakeUnipile();
  let processing = null;
  const env = await connectorContext({ connector: unipileConnector, settings: SETTINGS, secrets, fetch: api.fetch, now: () => clock.at,
    request: (...args) => processing.request(...args), wake: () => processing.publish() });
  const users = Object.fromEntries((await env.db.query("SELECT u.id, p.id AS player FROM users u JOIN players p ON p.user_id = u.id")).rows.map((r) => [r.player, r.id]));
  await saveConnection(env.db, env.keys, { connector: 'unipile', userId: users.ada, profile: { externalId: 'acc-ada', label: 'Ada', extra: { linkedinId: ADA, publicIdentifier: 'ada' } } });
  await saveConnection(env.db, env.keys, { connector: 'unipile', userId: users.cleo, profile: { externalId: 'acc-cleo', label: 'Cleo', extra: { linkedinId: CLEO, publicIdentifier: 'cleo' } } });
  processing = createProcessing({ store: env.store, handlers: unipileConnector.sources(env.ctx), now: () => clock.at, setInterval: () => 0, clearInterval: () => {} });
  t.after(() => processing.close());
  // Twice: the pass's wake starts a publication while the first wait is already under way.
  const run = async () => { await processing.drainJobs(); await processing.wait(); await processing.wait(); };
  const hook = (body, headers = { 'unipile-auth': 'hook-secret' }) =>
    unipileConnector.webhook.handle(env.ctx, { headers }, Buffer.from(JSON.stringify(body)), { path: 'messages' });
  const outreach = async () => (await env.store.ledgerRows()).filter((r) => r.kind === 'outreach').map((r) => [r.player, r.ref]).sort();
  const jobs = async () => (await env.db.query('SELECT key, requested::int, completed::int FROM processing_jobs ORDER BY key')).rows;
  return { ...env, clock, api, users, run, hook, outreach, jobs, processing: () => processing };
}

test('a LinkedIn reply scores for the player from the webhook hint, within the latency target', async (t) => {
  const w = await world(t);
  // Ada wrote to Pat on LinkedIn an hour ago; nothing scored yet (no webhook, no scan).
  w.api.chat('chat-pat', 'acc-ada', ADA, ['Ada', 'Pat Prospect'], PAT);
  w.api.message('chat-pat', { sender: ADA, mine: true, at: iso(plus(-3600)), text: 'Hi Pat, would Northwind help your team?' });
  // Pat answers; Unipile calls the webhook five seconds later and the queue picks it up at once.
  const reply = w.api.message('chat-pat', { sender: PAT, at: iso(plus(-5)), text: 'Yes, let us talk next week.' });
  assert.deepEqual((await w.hook(notice('acc-ada', ADA, 'chat-pat', reply))).body, { ok: true });
  await w.run();

  assert.deepEqual(await w.outreach(), [['ada', `${PAT.toLowerCase()}:outreach`], ['ada', `${PAT.toLowerCase()}:reply`]]);
  const { rows } = await w.db.query(`SELECT ref, occurred_at, seen_at, awarded_at, applied_at FROM outreach_timings WHERE source = 'linkedin' ORDER BY ref`);
  assert.deepEqual(rows.map((r) => r.ref), ['chat-pat', 'chat-pat:outreach']);
  const replied = rows.find((r) => r.ref === 'chat-pat');
  assert.equal(iso(replied.occurred_at), iso(plus(-5)), 'dated by Pat\'s message');
  assert.ok(replied.awarded_at - replied.occurred_at < 60_000, 'awarded within 60 seconds of the reply');
  assert.ok(replied.applied_at && replied.applied_at - replied.occurred_at < 60_000, 'the award woke the LP update: applied with no poll');

  // The candidate carries a channel-neutral LinkedIn conversation with Ada as the player and Pat as the party.
  const { rows: [candidate] } = await w.db.query("SELECT payload FROM outreach_candidates WHERE source = 'linkedin' AND ref = 'chat-pat'");
  const { conversation } = candidate.payload;
  assert.equal(conversation.channel, 'linkedin');
  assert.deepEqual(conversation.participants, [{ role: 'player', identity: ADA.toLowerCase(), name: 'Ada' }, { role: 'party', identity: PAT.toLowerCase(), name: 'Pat Prospect' }]);
  assert.deepEqual(conversation.messages.map((m) => [m.sender, m.text]), [[ADA.toLowerCase(), 'Hi Pat, would Northwind help your team?'], [PAT.toLowerCase(), 'Yes, let us talk next week.']]);
  const { rows: [connection] } = await w.db.query("SELECT status, last_sync_at FROM connections WHERE connector = 'unipile' AND user_id = $1", [w.users.ada]);
  assert.equal(connection.status, 'connected');
  assert.ok(connection.last_sync_at);
});

test('a repeated webhook is deduplicated by its receipt; a change scan reads only the chats that changed', async (t) => {
  const w = await world(t);
  w.api.chat('chat-pat', 'acc-ada', ADA, ['Ada', 'Pat'], PAT);
  w.api.message('chat-pat', { sender: ADA, mine: true, at: iso(plus(-7200)), text: 'Hello Pat' });
  w.api.chat('chat-kim', 'acc-ada', ADA, ['Ada', 'Kim'], KIM);
  w.api.message('chat-kim', { sender: ADA, mine: true, at: iso(plus(-3600)), text: 'Hello Kim' });
  // A chat older than the start of history is never read.
  w.api.chat('chat-old', 'acc-ada', ADA, ['Ada', 'Old'], 'ACoAAOld');
  w.api.message('chat-old', { sender: ADA, mine: true, at: '2026-09-01T10:00:00.000Z', text: 'Long ago' });

  // The full scan (the reconcile pass fans out to each connected player) reads both recent chats.
  await w.processing().request('unipile:scan', {});
  await w.run(); await w.run();
  assert.deepEqual(await w.outreach(), [['ada', `${KIM.toLowerCase()}:outreach`], ['ada', `${PAT.toLowerCase()}:outreach`]]);
  const read = (calls) => calls.filter((c) => /\/chats\/[^/]+$/.test(c.path)).map((c) => c.path.split('/').pop()).sort();
  assert.deepEqual(read(w.api.calls), ['chat-kim', 'chat-pat']);

  // Kim answers. Unipile delivers the same webhook twice: one pass, one reply.
  w.clock.at = plus(60);
  const reply = w.api.message('chat-kim', { sender: KIM, at: iso(plus(55)), text: 'Sure' });
  const before = w.api.calls.length;
  await w.hook(notice('acc-ada', ADA, 'chat-kim', reply));
  await w.hook(notice('acc-ada', ADA, 'chat-kim', reply));
  assert.deepEqual((await w.jobs()).find((j) => j.key === 'unipile:ada'), { key: 'unipile:ada', requested: 2, completed: 1 }, 'one more request, not two');
  await w.run();
  assert.deepEqual(await w.outreach(), [['ada', `${KIM.toLowerCase()}:outreach`], ['ada', `${KIM.toLowerCase()}:reply`], ['ada', `${PAT.toLowerCase()}:outreach`]]);
  assert.deepEqual(read(w.api.calls.slice(before)), ['chat-kim'], 'only the chat that changed is re-read');
});

// Unipile imports a new account's LinkedIn history in the background: chats it imports after the first read keep their
// own, older activity times, so the change scans (chats active since the checkpoint) never list them.
const DAY = 86_400;
async function lateHistory(w) {
  w.api.chat('chat-pat', 'acc-ada', ADA, ['Ada', 'Pat'], PAT);
  w.api.message('chat-pat', { sender: ADA, mine: true, at: iso(plus(-60)), text: 'Hi Pat' });
  await w.processing().request('unipile:ada', { player: 'ada' });
  await w.run();
  assert.deepEqual(await w.outreach(), [['ada', `${PAT.toLowerCase()}:outreach`]]);
  // Imported later: Ada's chat with Kim three days ago, before the checkpoint and before the last offer's overlap.
  w.api.chat('chat-kim', 'acc-ada', ADA, ['Ada', 'Kim'], KIM);
  w.api.message('chat-kim', { sender: ADA, mine: true, at: iso(plus(-3 * DAY)), text: 'Hello Kim' });
  w.api.message('chat-kim', { sender: KIM, at: iso(plus(-3 * DAY + 600)), text: 'Hello Ada' });
  w.clock.at = plus(600);
  await w.processing().request('unipile:ada', { player: 'ada' });
  await w.run();
  assert.deepEqual(await w.outreach(), [['ada', `${PAT.toLowerCase()}:outreach`]], 'a change scan does not see backfilled history');
}
const everything = [['ada', `${KIM.toLowerCase()}:outreach`], ['ada', `${KIM.toLowerCase()}:reply`], ['ada', `${PAT.toLowerCase()}:outreach`]];
const accountHook = (w, message, account = 'acc-ada') => unipileConnector.webhook.handle(w.ctx, { headers: { 'unipile-auth': 'hook-secret' } },
  Buffer.from(JSON.stringify({ AccountStatus: { account_id: account, account_type: 'LINKEDIN', message } })), { path: 'accounts' });
const chatReads = (calls) => calls.filter((c) => /\/chats\/[^/]+$/.test(c.path)).map((c) => c.path.split('/').pop()).sort();

test('history Unipile imports after the first read is read once Unipile says the sync finished, and counts once', async (t) => {
  const w = await world(t);
  await lateHistory(w);
  assert.deepEqual((await accountHook(w, 'SYNC_SUCCESS')).body, { ok: true });
  assert.ok((await w.jobs()).some((j) => j.key === 'unipile:ada' && j.requested > j.completed), 'the pass is requested at once');
  await w.run();
  assert.deepEqual(await w.outreach(), everything);

  // Later statuses that may follow an import read in full again; nothing is offered or counted twice.
  for (const message of ['CREATION_SUCCESS', 'RECONNECTED', 'SYNC_SUCCESS']) {
    w.clock.at = new Date(+w.clock.at + 60_000);
    const before = w.api.calls.length;
    await accountHook(w, message);
    await w.run();
    assert.deepEqual(chatReads(w.api.calls.slice(before)), ['chat-kim', 'chat-pat'], message);
    assert.deepEqual(await w.outreach(), everything, message);
  }
  const { rows } = await w.db.query("SELECT ref, count(*)::int AS n FROM outreach_candidates WHERE source = 'linkedin' GROUP BY ref ORDER BY ref");
  assert.ok(rows.every((r) => r.n === 1), JSON.stringify(rows));
});

test('backfilled history counts on the day it happened, not on the day the full read scored it', async (t) => {
  const w = await world(t);
  await lateHistory(w);
  // The full read runs the next day: Kim's chat (2026-11-15) is history; Pat's, scored live, stays where it was.
  w.clock.at = plus(DAY + 60);
  await accountHook(w, 'SYNC_SUCCESS');
  await w.run();
  assert.deepEqual(await w.outreach(), everything);
  const ada = (await readBoard(w.store, w.clock.at)).players.find((p) => p.id === 'ada');
  const at = (ref) => ada.events.find((e) => e.ref === ref)?.at;
  assert.equal(at(`${KIM.toLowerCase()}:outreach`), iso(plus(-3 * DAY)));
  assert.equal(at(`${KIM.toLowerCase()}:reply`), iso(plus(-3 * DAY + 600)));
  assert.equal(at(`${PAT.toLowerCase()}:outreach`), iso(plus(-60)));
  const weeks = Object.fromEntries((await w.store.ledgerRows()).map((r) => [r.ref, [r.week, r.history]]));
  assert.deepEqual(weeks[`${KIM.toLowerCase()}:reply`], ['2026-11-20', true]);
  const read = async () => (await chatFeed(w.ctx, { account: 'acc-ada', owner: ADA, teammates: [] }).evidence({ conversations: null })).conversations;
  assert.equal((await read()).find((c) => c.ref === 'chat-kim').fullReadAt, iso(plus(DAY + 60)), 'the full read stamps what it read with its start');

  // Ada's next message in the chat is read by a change read, which is live: it stamps nothing.
  w.clock.at = plus(DAY + 3600);
  const late = w.api.message('chat-kim', { sender: ADA, mine: true, at: iso(plus(DAY + 3000)), text: 'Following up' });
  await w.hook(notice('acc-ada', ADA, 'chat-kim', late));
  await w.run();
  assert.equal((await read()).find((c) => c.ref === 'chat-kim').fullReadAt, undefined, 'a change read is not a full read');
});

test('without any webhook, the daily catch-up reads backfilled history', async (t) => {
  const w = await world(t);
  await lateHistory(w);
  // Within the day: change scans only (Pat's chat is in their overlap).
  w.clock.at = plus(12 * 3600);
  let before = w.api.calls.length;
  await w.processing().request('unipile:scan', {});
  await w.run(); await w.run();
  assert.deepEqual(chatReads(w.api.calls.slice(before)), ['chat-pat']);
  assert.deepEqual(await w.outreach(), [['ada', `${PAT.toLowerCase()}:outreach`]]);
  // A day after the last full read, the reconcile pass reads Ada's account in full again.
  w.clock.at = plus(DAY + 60);
  before = w.api.calls.length;
  await w.processing().request('unipile:scan', {});
  await w.run(); await w.run();
  assert.deepEqual(chatReads(w.api.calls.slice(before)), ['chat-kim', 'chat-pat']);
  assert.deepEqual(await w.outreach(), everything);
  // And not again the same day.
  w.clock.at = plus(DAY + 3600);
  before = w.api.calls.length;
  await w.processing().request('unipile:scan', {});
  await w.run(); await w.run();
  assert.deepEqual(chatReads(w.api.calls.slice(before)), ['chat-pat']);
  assert.deepEqual(await w.outreach(), everything);
});

test('a full read again resumes across passes under the call budget and never moves the checkpoint back', async (t) => {
  const w = await world(t);
  const feed = (maxCalls, rebootstrapAfter = null) => chatFeed(w.ctx, { account: 'acc-ada', owner: ADA, teammates: [], maxCalls, rebootstrapAfter });
  const people = ['ACoAAOne', 'ACoAATwo', 'ACoAAThree', 'ACoAAFour', 'ACoAAFive', 'ACoAASix', 'ACoAASeven'];
  people.slice(0, 3).forEach((p, i) => {
    w.api.chat(`chat-${i}`, 'acc-ada', ADA, ['Ada', p], p);
    w.api.message(`chat-${i}`, { sender: ADA, mine: true, at: iso(plus(-60 * (i + 1))), text: 'Hi' });
  });
  await feed(500).sync();
  const { consumed } = await feed(500).state();
  assert.equal(consumed, iso(plus(-60)));
  // Four chats backfilled with older times: invisible to a change scan.
  people.slice(3).forEach((p, i) => {
    w.api.chat(`chat-${i + 3}`, 'acc-ada', ADA, ['Ada', p], p);
    w.api.message(`chat-${i + 3}`, { sender: ADA, mine: true, at: iso(plus(-DAY - 60 * i)), text: 'Hi' });
  });
  w.clock.at = plus(60);
  await feed(500).sync();
  assert.equal(Object.keys((await feed(500).state()).conversations).length, 3);

  // A full read on a budget of 6 calls per pass: each pass resumes where the last stopped.
  const before = w.api.calls.length;
  const after = +w.clock.at;
  let passes = 0;
  for (;;) {
    passes++;
    try { await feed(6, after).sync(); break; }
    catch (error) { assert.equal(error.pending, true, error.message); }
    const state = await feed(500).state();
    assert.equal(state.consumed, consumed, 'the checkpoint stays while the full read is under way');
    assert.equal(Object.keys(state.conversations).length, 3, 'published conversations are kept');
    assert.ok(passes < 20);
  }
  const calls = w.api.calls.slice(before);
  assert.ok(passes > 2, `${passes} passes`);
  // The listing is never restarted: the baseline page, then the four pages of seven chats.
  assert.equal(calls.filter((c) => c.path === '/api/v1/chats').length, 5);
  // A chat is read again only when the budget ran out in the middle of its read.
  assert.ok(chatReads(calls).length <= 7 + passes);
  assert.deepEqual([...new Set(chatReads(calls))], people.map((_, i) => `chat-${i}`));
  const state = await feed(500).state();
  assert.deepEqual(Object.keys(state.conversations).sort(), people.map((_, i) => `chat-${i}`));
  assert.equal(state.consumed, consumed, 'the full read publishes at the newest chat, not before');
  assert.equal(state.bootstrappedAt, after);
  // Done for that request: the next pass is a change scan again (the three recent chats are in its overlap).
  const again = w.api.calls.length;
  await feed(500, after).sync();
  assert.deepEqual(chatReads(w.api.calls.slice(again)), ['chat-0', 'chat-1', 'chat-2']);
});

test('message webhook: refused without the secret, ignores other events and unknown accounts', async (t) => {
  const w = await world(t);
  await assert.rejects(w.hook(notice('acc-ada', ADA, 'c', 'm1'), {}), { status: 401 });
  await assert.rejects(w.hook(notice('acc-ada', ADA, 'c', 'm1'), { 'unipile-auth': 'hook-secreT' }), { status: 401 });
  await assert.rejects(unipileConnector.webhook.handle(w.ctx, { headers: { 'unipile-auth': 'hook-secret' } }, Buffer.from('nope'), { path: 'messages' }), { status: 400 });
  assert.equal((await w.hook({ ...notice('acc-ada', ADA, 'c', 'm1'), event: 'message_read' })).body.ignored, true);
  assert.equal((await w.hook(notice('acc-stranger', 'x', 'c', 'm1'))).body.ignored, true);
  assert.deepEqual(await w.jobs(), []);

  const { ctx } = await connectorContext({ connector: unipileConnector, settings: SETTINGS, secrets: { apiKey: 'unipile-key' } });
  await assert.rejects(unipileConnector.webhook.handle(ctx, { headers: { 'unipile-auth': '' } }, Buffer.from('{}'), { path: 'messages' }), { status: 503 });
});

test('a LinkedIn profile and an email address are separate parties, and teammates are never parties', async (t) => {
  const w = await world(t);
  // Pat by email (Gmail) and by LinkedIn: two parties, each scored once.
  const pipeline = createOutreachPipeline({ store: w.store, now: () => w.clock.at });
  await pipeline.offer([outbound('thread-pat', 'ada', 'pat@acme.example', iso(plus(-7200)))]);
  w.api.chat('chat-pat', 'acc-ada', ADA, ['Ada', 'Pat'], PAT);
  w.api.message('chat-pat', { sender: ADA, mine: true, at: iso(plus(-3600)), text: 'Hi Pat' });
  w.api.message('chat-pat', { sender: PAT, at: iso(plus(-1800)), text: 'Hi Ada' });
  // Ada messaging Cleo on LinkedIn is not outreach.
  w.api.chat('chat-cleo', 'acc-ada', ADA, ['Ada', 'Cleo'], CLEO);
  w.api.message('chat-cleo', { sender: ADA, mine: true, at: iso(plus(-600)), text: 'Lunch?' });
  w.api.message('chat-cleo', { sender: CLEO, at: iso(plus(-500)), text: 'Sure' });
  await w.processing().request('unipile:ada', { player: 'ada' });
  await w.run();
  assert.deepEqual(await w.outreach(), [
    ['ada', `${PAT.toLowerCase()}:outreach`], ['ada', `${PAT.toLowerCase()}:reply`],
    ['ada', 'pat@acme.example:outreach'], ['ada', 'pat@acme.example:reply'],
  ]);
});

test('a provider outage cools the account down and retries later; nothing is lost', async (t) => {
  const w = await world(t);
  w.api.chat('chat-pat', 'acc-ada', ADA, ['Ada', 'Pat'], PAT);
  w.api.message('chat-pat', { sender: ADA, mine: true, at: iso(plus(-60)), text: 'Hi Pat' });
  const healthy = w.api.fetch;
  let down = true;
  const fetch = async (url, init) => (down ? new Response(JSON.stringify({ title: 'Service unavailable' }), { status: 503 }) : healthy(url, init));
  const { ctx } = await connectorContext({ connector: unipileConnector, settings: SETTINGS, secrets: SECRETS, fetch, now: () => w.clock.at, db: w.db });
  const source = unipileConnector.sources(ctx).unipile;
  const first = await source({ player: 'ada' });
  assert.ok(Date.parse(first.retryAt) > +w.clock.at, 'retry scheduled');
  assert.deepEqual(await w.outreach(), []);
  down = false;
  w.clock.at = plus(3600);
  assert.deepEqual(await source({ player: 'ada' }), {});
  assert.deepEqual(await w.outreach(), [['ada', `${PAT.toLowerCase()}:outreach`]]);
});

test('register the new messages webhook once, for message_received, with the Unipile-Auth header', async () => {
  const hooks = [];
  const fetch = async (url, init = {}) => {
    const { pathname } = new URL(url);
    if (pathname !== '/api/v1/webhooks') return new Response('{}', { status: 404 });
    if ((init.method ?? 'GET') === 'POST') { hooks.push(JSON.parse(init.body)); return new Response(JSON.stringify({ object: 'WebhookCreated', webhook_id: 'wh' }), { status: 201 }); }
    return new Response(JSON.stringify({ object: 'WebhookList', items: hooks.map((h, i) => ({ id: `wh-${i}`, ...h })) }), { status: 200 });
  };
  const { ctx } = await connectorContext({ connector: unipileConnector, settings: SETTINGS, secrets: SECRETS, fetch });
  const run = () => unipileConnector.actions.registerMessageWebhook.run(ctx, {});
  assert.equal((await run()).detail, 'Registered: http://127.0.0.1:3000/hooks/unipile/messages');
  assert.match((await run()).detail, /^Already registered/);
  assert.equal(hooks.length, 1);
  assert.equal(hooks[0].source, 'messaging');
  assert.deepEqual(hooks[0].events, ['message_received']);
  assert.deepEqual(hooks[0].headers.find((h) => h.key === 'Unipile-Auth'), { key: 'Unipile-Auth', value: 'hook-secret' });
  const { ctx: unset } = await connectorContext({ connector: unipileConnector, settings: SETTINGS, secrets: { apiKey: 'unipile-key' }, fetch });
  assert.equal((await unipileConnector.actions.registerMessageWebhook.run(unset, {})).ok, false);
});

test('the conversation builder: own messages, events, hidden and deleted messages, sponsored chats', () => {
  const chat = { id: 'c1', subject: null, content_type: null };
  const attendees = [{ provider_id: ADA, name: 'Ada', is_self: 1 }, { provider_id: PAT, name: 'Pat', is_self: 0 }];
  const messages = [
    { sender_id: PAT, is_sender: 0, timestamp: '2026-11-18T10:05:00.000Z', text: 'Thanks!', message_type: 'MESSAGE' },
    { sender_id: ADA, is_sender: 1, timestamp: '2026-11-18T10:00:00.000Z', text: 'Hi', message_type: 'MESSAGE' },
    { sender_id: PAT, is_sender: 0, timestamp: '2026-11-18T10:06:00.000Z', text: 'Pat reacted', is_event: 1, event_type: 1 },
    { sender_id: PAT, is_sender: 0, timestamp: '2026-11-18T10:07:00.000Z', text: 'oops', deleted: 1 },
    { sender_id: PAT, is_sender: 0, timestamp: '2026-11-18T10:08:00.000Z', text: '', hidden: 1 },
  ];
  const conversation = conversationOf(chat, attendees, messages, { owner: ADA });
  assert.deepEqual(conversation.messages.map((m) => [m.sender, m.text]), [[ADA.toLowerCase(), 'Hi'], [PAT.toLowerCase(), 'Thanks!']]);
  assert.equal(exchangeOf(chat, attendees, messages, { owner: ADA }).at, '2026-11-18T10:05:00.000Z');
  // Only Pat wrote: not an exchange of Ada's.
  assert.equal(exchangeOf(chat, attendees, messages.filter((m) => !m.is_sender), { owner: ADA }), null);
  // A sponsored message in the inbox is a machine, never a party.
  assert.equal(exchangeOf({ ...chat, content_type: 'sponsored' }, attendees, messages, { owner: ADA }), null);
});

test('an accepted InMail thread is read: its written messages are people\'s words, only an empty notice is LinkedIn\'s', () => {
  const owner = 'ACoAAOwner', laura = 'ACoAALaura';
  const chat = { id: 'inmail-1', content_type: 'inmail' };
  const attendees = [{ provider_id: laura, is_self: 0, name: 'Laura' }];
  const messages = [
    { sender_id: laura, is_sender: 0, timestamp: '2026-12-05T10:00:00Z', message_type: 'INMAIL_ACCEPT', text: 'Hi! Coffee?' },
    { sender_id: owner, is_sender: 1, timestamp: '2026-12-05T11:00:00Z', message_type: 'INMAIL_ACCEPT', text: 'Great, Monday?' },
    { sender_id: laura, is_sender: 0, timestamp: '2026-12-05T11:05:00Z', message_type: 'INMAIL_ACCEPT', text: '' },
    { sender_id: laura, is_sender: 0, timestamp: '2026-12-05T11:06:00Z', message_type: 'INMAIL_DECLINE', text: 'Not interested' },
  ];
  const conversation = exchangeOf(chat, attendees, messages, { owner });
  assert.ok(conversation, 'the thread is a conversation');
  assert.deepEqual(conversation.messages.map((m) => Boolean(m.automated)), [false, false, true, true]);
});


test('a chat stored before a teammate connected LinkedIn never makes the teammate a party', async (t) => {
  const w = await world(t);
  const { unipileSource } = await import('../../src/connectors/unipile/messages.js');
  await w.db.query("DELETE FROM connections WHERE connector = 'unipile' AND user_id = $1", [w.users.cleo]);
  w.api.chat('chat-cleo', 'acc-ada', ADA, ['Ada', 'Cleo'], CLEO);
  w.api.message('chat-cleo', { sender: ADA, mine: true, at: iso(plus(-600)), text: 'Lunch?' });
  const offered = [];
  const pipeline = { offer: async (items) => { offered.push(items); return {}; } };
  await unipileSource(w.ctx, { pipeline })({ player: 'ada' });
  const roleOfCleo = (items) => items.find((c) => c.ref === 'chat-cleo')?.participants.find((p) => p.identity === CLEO.toLowerCase())?.role;
  assert.equal(roleOfCleo(offered[0]), 'party', 'not a teammate yet when the chat was read');
  // Cleo connects; the chat is not read again, but offered again it has her as a player
  await saveConnection(w.db, w.keys, { connector: 'unipile', userId: w.users.cleo, profile: { externalId: 'acc-cleo', label: 'Cleo', extra: { linkedinId: CLEO, publicIdentifier: 'cleo' } } });
  w.clock.at = new Date(+w.clock.at + 60_000);
  await unipileSource(w.ctx, { pipeline })({ player: 'ada' });
  assert.equal(roleOfCleo(offered[1]), 'player');
});


test('a teammate who never connected LinkedIn is a teammate once an admin sets their LinkedIn profile', async (t) => {
  const w = await world(t);
  await w.db.query("DELETE FROM connections WHERE connector = 'unipile' AND user_id = $1", [w.users.cleo]);
  w.api.profile('cleo-n', CLEO);
  w.api.chat('chat-cleo', 'acc-ada', ADA, ['Ada', 'Cleo'], CLEO);
  w.api.message('chat-cleo', { sender: ADA, mine: true, at: iso(plus(-600)), text: 'Lunch?' });
  w.api.message('chat-cleo', { sender: CLEO, at: iso(plus(-500)), text: 'Sure' });
  // the admin types her profile URL; the handle is stored
  const { setPlayerIdentity, listPlayers } = await import('../../src/api/players.js');
  await setPlayerIdentity(w.db, 'cleo', 'linkedin', 'https://www.linkedin.com/in/Cleo-N/', null);
  assert.equal((await w.db.query("SELECT identities->>'linkedin' AS li FROM players WHERE id = 'cleo'")).rows[0].li, 'cleo-n');
  assert.equal((await w.db.query("SELECT count(*)::int AS n FROM connections WHERE connector = 'unipile' AND user_id = $1", [w.users.cleo])).rows[0].n, 0, 'no connected account is made');
  assert.ok((await listPlayers(w.db)).identityFields.some((f) => f.field === 'linkedin' && f.connection === false));
  const { loadEngine } = await import('../../src/engine/config.js');
  await loadEngine(w.db);
  await w.processing().request('unipile:ada', { player: 'ada' });
  await w.run();
  assert.deepEqual(await w.outreach(), [], 'messages with a teammate are not outreach');
  assert.ok(w.api.calls.some((c) => c.path === '/api/v1/users/cleo-n'), 'looked up once through Unipile');
});

test('a teammate who connected LinkedIn once stays a teammate after disconnecting', async (t) => {
  const w = await world(t);
  const { unipileSource } = await import('../../src/connectors/unipile/messages.js');
  const offered = [];
  const pipeline = { offer: async (items) => { offered.push(...items); return {}; } };
  await unipileSource(w.ctx, { pipeline })({ player: 'cleo' }); // Cleo is connected: her member id is remembered
  await w.db.query("DELETE FROM connections WHERE connector = 'unipile' AND user_id = $1", [w.users.cleo]);
  w.api.chat('chat-cleo', 'acc-ada', ADA, ['Ada', 'Cleo'], CLEO);
  w.api.message('chat-cleo', { sender: ADA, mine: true, at: iso(plus(-600)), text: 'Lunch?' });
  await unipileSource(w.ctx, { pipeline })({ player: 'ada' });
  // with Cleo a teammate the chat has no outside person: it is no conversation to score at all
  assert.ok(w.api.calls.some((c) => c.path === '/api/v1/chats/chat-cleo/messages'), 'the chat was read');
  assert.equal(offered.filter((c) => c.ref === 'chat-cleo').length, 0);
});

test('a LinkedIn profile is stored as its public identifier, however it is typed', async () => {
  const { publicIdentifierOf } = await import('../../src/connectors/unipile/messages.js');
  for (const typed of ['https://www.linkedin.com/in/Zeno-de-Angeli/', 'linkedin.com/in/zeno-de-angeli?trk=x', 'zeno-de-angeli', '@zeno-de-angeli/']) {
    assert.equal(publicIdentifierOf(typed), 'zeno-de-angeli', typed);
  }
});

test('a reconcile pass never clears an error status when cached chats still answer 200', async (t) => {
  const w = await world(t);
  w.api.chat('chat-pat', 'acc-ada', ADA, ['Ada', 'Pat'], PAT);
  w.api.message('chat-pat', { sender: ADA, mine: true, at: iso(plus(-60)), text: 'Hi Pat' });
  await w.processing().request('unipile:ada', { player: 'ada' });
  await w.run();

  // Unipile reports the LinkedIn session signed out; subsequent polls still get 200 from cached /chats.
  await accountHook(w, 'CREDENTIALS');
  const readStatus = async () => (await w.db.query("SELECT status, last_error FROM connections WHERE connector = 'unipile' AND user_id = $1", [w.users.ada])).rows[0];
  assert.equal((await readStatus()).status, 'error');

  w.clock.at = plus(300);
  await w.processing().request('unipile:ada', { player: 'ada' });
  await w.run();
  const after = await readStatus();
  assert.equal(after.status, 'error', 'reconcile must keep the connection in error until Unipile reports it healthy');
  assert.match(after.last_error, /reconnect LinkedIn/);
});

test('changes pagination does not stop early on a chat with a missing timestamp', async () => {
  const { unipileAdapter } = await import('../../src/connectors/unipile/messages.js');
  const pages = {
    '': { items: [{ id: 'c-null', timestamp: null }, { id: 'c-1', timestamp: '2026-11-18T11:59:00.000Z' }], cursor: 'p2' },
    p2: { items: [{ id: 'c-2', timestamp: '2026-11-18T11:58:00.000Z' }, { id: 'c-old', timestamp: '2026-11-18T10:00:00.000Z' }], cursor: 'p3' },
  };
  const adapter = unipileAdapter({ account: 'acc-ada', owner: ADA });
  const req = async (url) => pages[new URL(`https://x${url}`).searchParams.get('cursor') ?? ''];
  const first = await adapter.changes(req, { cursor: '2026-11-18T11:55:00.000Z', page: null, since: '2026-11-01T00:00:00.000Z' });
  assert.deepEqual(first.ids, ['c-1']);
  assert.equal(first.next, 'p2', 'null timestamp must not prematurely exhaust pagination');
  const second = await adapter.changes(req, { cursor: '2026-11-18T11:55:00.000Z', page: first.next, since: '2026-11-01T00:00:00.000Z' });
  assert.deepEqual(second.ids, ['c-2']);
  assert.equal(second.next, null);
});

test('unipile:scan flags a signed-out LinkedIn account from GET /api/v1/accounts even if the webhook was missed', async (t) => {
  const w = await world(t);
  let accountStatus = 'CREDENTIALS';
  const baseFetch = w.api.fetch;
  const fetch = async (url, init) => {
    const u = new URL(url);
    if (u.pathname === '/api/v1/accounts') {
      return new Response(JSON.stringify({ object: 'AccountList', items: [
        { id: 'acc-ada', type: 'LINKEDIN', sources: [{ id: 's1', status: accountStatus }] },
        { id: 'acc-cleo', type: 'LINKEDIN', sources: [{ id: 's2', status: 'OK' }] },
      ], cursor: null }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return baseFetch(url, init);
  };
  const { ctx } = await connectorContext({ connector: unipileConnector, settings: SETTINGS, secrets: SECRETS, fetch, now: () => w.clock.at, db: w.db,
    request: (...args) => w.processing().request(...args) });
  const source = unipileConnector.sources(ctx).unipile;
  const readStatus = async (userId) => (await w.db.query("SELECT status, last_error FROM connections WHERE connector = 'unipile' AND user_id = $1", [userId])).rows[0];

  await source({});
  assert.equal((await readStatus(w.users.ada)).status, 'error');
  assert.match((await readStatus(w.users.ada)).last_error, /reconnect LinkedIn/);
  assert.equal((await readStatus(w.users.cleo)).status, 'connected');

  // Once Unipile reports the source healthy again, the next scan clears the error.
  accountStatus = 'OK';
  await source({});
  assert.deepEqual(await readStatus(w.users.ada), { status: 'connected', last_error: null });
});
