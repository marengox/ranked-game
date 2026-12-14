import test from 'node:test';
import assert from 'node:assert/strict';
import google from '../../src/connectors/google/index.js';
import unipile from '../../src/connectors/unipile/index.js';
import { MailboxPass } from '../../src/connectors/google/outreach.js';
import { chatFeed } from '../../src/connectors/unipile/messages.js';
import { connectorContext, fakeApi } from './helpers.js';

process.env.CUSTOMER_FEED_URL = 'https://feed.example.org/';
process.env.CUSTOMER_FEED_INTAKE_TOKEN = 'synthetic';
const owner = 'pilot@example.com';
const start = '2030-01-01T10:00:00.000Z';
const since = '2029-12-01T00:00:00Z';
const send = (ctx) => ctx.connector.jobs.find((job) => job.name === 'customer-feed').run(ctx);
const mail = (id, from, labelIds, text) => ({
  id, labelIds, internalDate: String(Date.parse(start) + 1000),
  payload: { mimeType: 'text/plain', body: { data: Buffer.from(text).toString('base64url') },
    headers: [{ name: 'From', value: from }, { name: 'To', value: from === owner ? 'ask@example.org' : owner },
      { name: 'Message-Id', value: `<${id}@example.org>` }] },
});

async function mailbox(t, messages, statuses = []) {
  let clock = Date.parse(start);
  const posted = [];
  const { fetch } = fakeApi({
    'POST /customer-feed/observations': ({ init }) => {
      assert.equal(init.headers.Authorization, 'Bearer synthetic');
      posted.push(JSON.parse(init.body));
      return [statuses.shift() ?? 200, { saved: [] }];
    },
  });
  const { ctx, store, db } = await connectorContext({ connector: google, now: () => new Date(clock), fetch,
    settings: { customerFeedAccounts: [owner] } });
  t.after(() => db.close());
  const provider = { async get(_owner, _scope, url) {
    const path = new URL(url).pathname;
    if (path.endsWith('/profile')) return { historyId: '1' };
    if (path.endsWith('/messages')) return { messages: [{ threadId: 'topic' }] };
    if (path.endsWith('/history')) return { historyId: '2', history: [{ messagesAdded: [{ message: { threadId: 'topic' } }] }] };
    assert.ok(path.endsWith('/threads/topic'));
    return { id: 'topic', messages };
  } };
  const pass = (feedContext = ctx) => new MailboxPass({ owner, store, since, google: provider, feedContext });
  return { ctx, store, provider, posted, pass, tick: () => { clock += 60_000; } };
}

test('inbound Gmail survives an outage without scoring; replay keeps identity and activation', async (t) => {
  const { ctx, posted, pass, tick } = await mailbox(t, [mail('ask', 'ask@example.org', ['INBOX'], 'Demo?\nOn Tuesday someone wrote:\n> old')], [503]);
  const result = await pass().refreshAll();
  assert.equal(result.error, null);
  assert.deepEqual(result.conversations, []);
  assert.equal(posted.length, 0);
  await assert.rejects(send(ctx), /503/);
  await send(ctx);
  assert.deepEqual(posted[1], { observations: [], sources: [{ source_key: `gmail:${owner}`, activated_at: start,
    last_ok_at: start, last_error: null, last_error_at: null, oldest_unsent_at: start }] });
  tick();
  await send(ctx);
  await send(ctx);
  assert.deepEqual(posted.filter((p) => p.observations.length), [posted[0], posted[0]]);
  assert.equal(posted.at(-1).sources[0].oldest_unsent_at, null);
  assert.deepEqual(posted[0].observations, [{ provider: 'gmail', account: owner, provider_message_id: 'ask', thread_id: 'topic',
    internet_message_id: '<ask@example.org>', direction: 'inbound', send_state: 'received', source_time: '2030-01-01T10:00:01.000Z',
    source_ref: 'https://mail.google.com/mail/?authuser=pilot%40example.com#all/topic',
    content: { from: 'ask@example.org', to: [owner], subject: '', text: 'Demo?' } }]);
  await pass().cache().refresh();
  await send(ctx);
  assert.deepEqual(posted.at(-2).observations, posted[0].observations);
  assert.equal(posted.at(-2).sources[0].activated_at, start);
  assert.equal(posted.at(-2).sources[0].oldest_unsent_at, ctx.now().toISOString());
});

test('quiet Gmail passes report the last success and safe failure times across recovery', async (t) => {
  const { ctx, pass, posted, provider, tick } = await mailbox(t, []);
  await pass().cache().refresh();
  await send(ctx);
  const initial = { source_key: `gmail:${owner}`, activated_at: start, last_ok_at: start,
    last_error: null, last_error_at: null, oldest_unsent_at: null };
  assert.deepEqual(posted[0], { observations: [], sources: [initial] });
  tick();
  const failed = { ...initial, last_error: 'HTTP 403', last_error_at: ctx.now().toISOString() };
  provider.get = async () => { throw Object.assign(new Error('sensitive details'), { status: 403 }); };
  await assert.rejects(pass().cache().refresh(), /sensitive details/);
  await send(ctx);
  assert.deepEqual(posted[1], { observations: [], sources: [failed] });
  tick();
  provider.get = async () => ({ historyId: '3', history: [] });
  await pass().cache().refresh();
  await send(ctx);
  assert.deepEqual(posted[2], { observations: [], sources: [{ ...failed, last_ok_at: ctx.now().toISOString() }] });
});

test('unlisted mailboxes and an unset URL skip capture, not ingestion', async (t) => {
  const { ctx, pass, posted } = await mailbox(t, [mail('private', 'ask@example.org', [], 'Demo?')]);
  await pass({ ...ctx, settings: { customerFeedAccounts: ['other@example.com'] } }).cache().refresh();
  delete process.env.CUSTOMER_FEED_URL;
  try {
    const cache = pass().cache();
    await cache.refresh();
    assert.equal((await cache.status()).consumed, '2');
  } finally { process.env.CUSTOMER_FEED_URL = 'https://feed.example.org/'; }
  await send(ctx);
  assert.deepEqual(posted, [{ observations: [], sources: [] }]);
});

test('both providers meet strict intake rules with sparse messages and missing participant data', async (t) => {
  const sparse = { id: 17, internalDate: String(Date.parse(start)), payload: { headers: [
    { name: 'Message-ID', value: ' \0 ' }, { name: 'Subject', value: 42 },
  ] } };
  const { ctx, pass, posted } = await mailbox(t, [sparse]);
  await pass().cache().refresh();
  await send(ctx);
  const chat = { id: 'chat', timestamp: start, provider_id: '  ' };
  const { fetch } = fakeApi({
    'GET /api/v1/chats': () => ({ items: [chat] }), 'GET /api/v1/chats/chat': () => chat,
    'GET /api/v1/chats/chat/attendees': () => ({ items: [] }),
    'GET /api/v1/chats/chat/messages': () => ({ items: [{ id: 18, timestamp: start, text: '😀'.repeat(4001) }] }),
    'POST /customer-feed/observations': ({ init }) => { posted.push(JSON.parse(init.body)); return {}; },
  });
  const { ctx: linked } = await connectorContext({ connector: unipile, now: () => new Date(start), fetch, db: ctx.db,
    settings: { customerFeedAccounts: ['account'], apiUrl: 'https://provider.example.org' }, secrets: { apiKey: 'fake' } });
  await chatFeed(linked, { owner: null, account: 'account' }).sync();
  await send(linked);

  const nonempty = (s) => typeof s === 'string' && s.trim().length > 0;
  const iso = (s) => nonempty(s) && new Date(s).toISOString() === s;
  const messages = posted.flatMap((p) => p.observations);
  assert.deepEqual(messages.map((m) => m.provider), ['gmail', 'unipile']);
  assert.equal(messages[1].source_ref, 'Unipile chat chat');
  for (const { sources, observations } of posted) {
    assert.equal(sources.length, 1);
    for (const s of sources) {
      assert.match(s.source_key, /^(gmail|unipile):\S+$/);
      assert.ok(iso(s.activated_at));
      for (const at of [s.last_ok_at, s.last_error_at, s.oldest_unsent_at]) assert.ok(at === null || iso(at));
      assert.ok(s.last_error === null || (nonempty(s.last_error) && iso(s.last_error_at)));
    }
    for (const m of observations) {
      assert.equal(`${m.provider}:${m.account}`, sources[0].source_key);
      assert.ok([m.account, m.provider_message_id, m.thread_id, m.source_ref].every(nonempty));
      assert.ok(m.internet_message_id === null || nonempty(m.internet_message_id));
      assert.ok(iso(m.source_time));
      assert.ok(['inbound', 'outbound', 'internal', null].includes(m.direction));
      assert.ok(['sent', 'draft', 'received', null].includes(m.send_state));
      assert.deepEqual(Object.keys(m.content).sort(), ['from', 'subject', 'text', 'to']);
      assert.ok([m.content.from, m.content.subject, m.content.text].every((v) => typeof v === 'string'));
      assert.ok(Array.isArray(m.content.to) && m.content.to.every(nonempty));
      assert.ok(m.content.text.length <= 4000);
    }
  }
});

test('Gmail needs SENT evidence; drafts and quote-only bodies do not imply outreach', async (t) => {
  const { ctx, posted, pass } = await mailbox(t, [mail('draft', owner, ['DRAFT'], '> old'),
    mail('edited', owner, ['DRAFT'], 'Hi'), mail('unknown', owner, [], 'Hi'), mail('delivery', owner, ['SENT'], 'a'.repeat(5000))]);
  await pass().cache().refresh();
  await send(ctx);
  const byId = Object.fromEntries(posted[0].observations.map((m) => [m.provider_message_id, m]));
  assert.equal(byId.draft.content.text, '');
  assert.equal(byId.draft.send_state, 'draft');
  assert.equal(byId.edited.send_state, 'draft');
  assert.equal(byId.unknown.send_state, null);
  assert.equal(byId.delivery.send_state, 'sent');
  assert.equal(byId.delivery.content.text.length, 4000);
});

test('crash after outbox insert rolls back checkpoint; restart re-reads the message', async (t) => {
  const { ctx, store, posted, pass } = await mailbox(t, [mail('retry', 'ask@example.org', [], 'Demo?')]);
  await store.query(`CREATE FUNCTION crash_on_publish() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN IF EXISTS (SELECT FROM customer_feed_outbox) THEN RAISE EXCEPTION 'simulated crash'; END IF; RETURN NEW; END $$`);
  await store.query('CREATE TRIGGER crash BEFORE UPDATE ON gmail_mailboxes FOR EACH ROW EXECUTE FUNCTION crash_on_publish()');
  await assert.rejects(pass().cache().refresh(), /simulated crash/);
  assert.equal((await pass().cache().status()).consumed, null);
  await send(ctx);
  assert.deepEqual(posted[0].observations, []);
  assert.equal(posted[0].sources[0].last_ok_at, null);
  await store.query('DROP TRIGGER crash ON gmail_mailboxes');
  await pass().cache().refresh();
  await send(ctx);
  assert.equal(posted[1].observations[0].provider_message_id, 'retry');
});

test('LinkedIn heartbeat includes quiet and failed accounts, excluding cooldown retries', async (t) => {
  let clock = Date.parse(start);
  const posted = [];
  const { fetch } = fakeApi({
    'GET /api/v1/chats': ({ url }) => url.searchParams.get('account_id') === 'quiet'
      ? { items: [] } : [503, { detail: 'private upstream details' }],
    'POST /customer-feed/observations': ({ init }) => { posted.push(JSON.parse(init.body)); return {}; },
  });
  const { ctx, db } = await connectorContext({ connector: unipile, now: () => new Date(clock), fetch,
    settings: { customerFeedAccounts: ['quiet', 'failed'], apiUrl: 'https://provider.example.org' }, secrets: { apiKey: 'fake' } });
  t.after(() => db.close());
  await chatFeed(ctx, { owner: 'me', account: 'quiet' }).sync();
  const feed = chatFeed(ctx, { owner: 'peer', account: 'failed' });
  await assert.rejects(feed.sync(), /503/);
  clock += 100;
  await assert.rejects(feed.sync(), /cooldown/);
  await send(ctx);
  assert.deepEqual(posted, [{ observations: [], sources: [
    { source_key: 'unipile:failed', activated_at: start, last_ok_at: null, last_error: 'HTTP 503', last_error_at: start, oldest_unsent_at: null },
    { source_key: 'unipile:quiet', activated_at: start, last_ok_at: start, last_error: null, last_error_at: null, oldest_unsent_at: null },
  ] }]);
});

test('inbound-only LinkedIn chat includes history and the new ask, not hidden messages or scoring', async (t) => {
  const chat = { id: 'chat', provider_id: 'native', timestamp: '2030-01-01T10:01:00Z' };
  const message = { id: 'ask', sender_id: 'peer', timestamp: chat.timestamp, text: 'Demo?' };
  const posted = [];
  const { fetch } = fakeApi({
    'GET /api/v1/chats': () => ({ items: [chat] }), 'GET /api/v1/chats/chat': () => chat,
    'GET /api/v1/chats/chat/attendees': () => ({ items: [{ provider_id: 'peer' }] }),
    'GET /api/v1/chats/chat/messages': () => ({ items: [message, { ...message, id: 'hidden', hidden: 1 },
      { ...message, id: 'old', text: 'Hi', timestamp: since }] }),
    'POST /customer-feed/observations': ({ init }) => { posted.push(JSON.parse(init.body)); return {}; },
  });
  const { ctx, db } = await connectorContext({ connector: unipile, now: () => new Date(start), fetch,
    settings: { customerFeedAccounts: ['account'], apiUrl: 'https://provider.example.org' }, secrets: { apiKey: 'fake' } });
  t.after(() => db.close());
  const feed = chatFeed(ctx, { owner: 'me', account: 'account' });
  await db.query(`CREATE FUNCTION crash_on_chat() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN IF EXISTS (SELECT FROM customer_feed_outbox) THEN RAISE EXCEPTION 'simulated crash'; END IF; RETURN NEW; END $$`);
  await db.query('CREATE TRIGGER crash BEFORE UPDATE ON sync_state FOR EACH ROW EXECUTE FUNCTION crash_on_chat()');
  await assert.rejects(feed.sync(), /simulated crash/);
  await send(ctx);
  assert.deepEqual(posted[0], { observations: [], sources: [{ source_key: 'unipile:account', activated_at: start,
    last_ok_at: null, last_error: 'sync failed', last_error_at: start, oldest_unsent_at: null }] });
  assert.equal((await feed.status()).consumed, null);
  await db.query('DROP TRIGGER crash ON sync_state');
  await chatFeed(ctx, { owner: 'me', account: 'account' }).sync();
  assert.deepEqual((await feed.evidence({ conversations: since })).conversations, []);
  await send(ctx);
  assert.equal(posted[1].sources[0].last_ok_at, start);
  assert.equal(posted[1].sources[0].oldest_unsent_at, start);
  assert.equal(posted[2].sources[0].oldest_unsent_at, null);
  assert.deepEqual(posted[1].observations.map((m) => m.provider_message_id).sort(), ['ask', 'old']);
  const ask = posted[1].observations.find((m) => m.provider_message_id === 'ask');
  assert.equal(ask.send_state, 'received');
  assert.equal(ask.source_ref, 'https://www.linkedin.com/messaging/thread/native/');
  assert.deepEqual(ask.content, { from: 'peer', to: ['me'], subject: '', text: 'Demo?' });
});
