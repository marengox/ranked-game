// The Slack feed end to end: what it posts, once, and never floods (src/ranked/slack/feed.js, poster.js, ledger.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { testStore } from '../engine/helpers.js';
import { postFeed, createFeed, plan, MAX_EVENTS_LOOSE, MAX_MESSAGES } from '../../src/connectors/slack/feed.js';
import { PgLedger, MemoryLedger } from '../../src/connectors/slack/ledger.js';
import { createPoster, SlackError, slackAuth } from '../../src/connectors/slack/poster.js';
import { slackConfig, KINDS } from '../../src/connectors/slack/config.js';
import { contextOf, detect } from '../../src/connectors/slack/detect.js';
import { board, player, event, dayRow, fakePoster, NOW, POINTS } from './slack-helpers.js';

const withEvents = (events, extra = {}) => board({ players: [player('cleo', { place: 1, rating: 30, events }), player('ben', { place: 2, rating: 20 }), player('ada', { place: 3, rating: 10 })], ...extra });
const ev = (n, at = '2026-11-18T17:00:00.000Z') => event(`northwind/app#${n}`, 1.5, { at });
const rows = async (db) => (await db.query('SELECT key, kind, ts, seeded, message FROM slack_posts ORDER BY key')).rows;

async function feedWorld(t) {
  const { store, db } = await testStore(t, '2026-11-18T12:00:00Z');
  return { store, db, ledger: new PgLedger(store), poster: fakePoster() };
}
const pass = (w, b, extra = {}) => postFeed({ board: b, ledger: w.ledger, poster: w.poster, now: NOW, ...extra });

test('the first pass on a database with history posts nothing: it only records what exists, and when it started', async (t) => {
  const w = await feedWorld(t);
  const history = withEvents(Array.from({ length: 30 }, (_, i) => ev(i)));
  const result = await pass(w, history);
  assert.equal(result.posted, 0);
  assert.ok(result.seeded > 30);
  assert.equal(w.poster.sent.length, 0);
  assert.equal(await w.store.getState('slack_feed_since'), NOW.toISOString());
  const stored = await rows(w.db);
  assert.ok(stored.length > 30 && stored.every((r) => r.seeded && r.ts === null));
  assert.ok(stored.some((r) => r.key === 'event:cleo:northwind/app#7' && r.kind === 'event'));
  // ...and a second pass over the same board is quiet too.
  assert.equal((await pass(w, history)).posted, 0);
  assert.equal(w.poster.sent.length, 0);
});

test('after the first pass, a new event is posted once, with its Slack ts stored, and never again', async (t) => {
  const w = await feedWorld(t);
  await pass(w, withEvents([ev(1)]));
  const next = withEvents([ev(2, '2026-11-18T19:00:00.000Z'), ev(1)]);
  const result = await pass(w, next);
  assert.equal(result.posted, 1);
  assert.equal(w.poster.sent.length, 1);
  assert.match(w.poster.sent[0].text, /\*Cleo\*.*\+1\.5 LP · “Title of northwind\/app#2”/);
  const posted = (await rows(w.db)).find((r) => r.key === 'event:cleo:northwind/app#2');
  assert.equal(posted.seeded, false);
  assert.match(posted.ts, /^1700000000\.\d{6}$/);
  // Another pass, and a new process (a new ledger over the same table): nothing more.
  assert.equal((await pass(w, next)).posted, 0);
  const restarted = { ...w, ledger: new PgLedger(w.store) };
  assert.equal((await pass(restarted, next)).posted, 0);
  assert.equal(w.poster.sent.length, 1);
});

test('a failed post writes nothing, stops the pass, and the next pass says it, in the same words', async (t) => {
  const w = await feedWorld(t);
  await pass(w, withEvents([]));
  const b = withEvents([ev(1), ev(2, '2026-11-18T18:00:00.000Z')]);
  w.poster = fakePoster({ fail: [{ kind: 'transient', code: 'ratelimited', message: 'Slack rate limit' }] });
  const logs = [];
  const failed = await pass(w, b, { log: (name, details) => logs.push([name, details]) });
  assert.equal(failed.posted, 0);
  assert.equal(failed.failed, 1);
  assert.match(failed.stopped, /rate limit/);
  assert.equal(w.poster.sent.length, 0);
  assert.equal((await rows(w.db)).filter((r) => !r.seeded).length, 0);
  assert.equal(logs[0][0], 'ranked_slack_post_failed');
  const retry = await pass(w, b);
  assert.equal(retry.posted, 2);
  assert.deepEqual(w.poster.sent.map((m) => m.text.includes('Title of northwind/app#1') || m.text.includes('#2')), [true, true]);
  // The retry's words match a clean run's.
  const clean = await feedWorld(t);
  await pass(clean, withEvents([]));
  await pass(clean, b);
  assert.deepEqual(w.poster.sent, clean.poster.sent);
});

test('a bad token or channel stops the pass for everything behind it', async (t) => {
  const w = await feedWorld(t);
  await pass(w, withEvents([]));
  w.poster = fakePoster({ fail: [{ kind: 'config', code: 'not_in_channel', message: 'Slack refused the message: not_in_channel' }] });
  const result = await pass(w, withEvents([ev(1), ev(2), ev(3)]));
  assert.equal(result.posted, 0);
  assert.equal(w.poster.sent.length, 0);
  assert.equal(result.pending, 2);
});

test('blocks Slack refuses are said in plain text instead; a message that cannot be said does not block the others', async (t) => {
  const w = await feedWorld(t);
  await pass(w, withEvents([]));
  w.poster = fakePoster({ fail: [{ kind: 'message', code: 'invalid_blocks' }] });
  const result = await pass(w, withEvents([ev(1)]));
  assert.equal(result.posted, 1);
  assert.deepEqual(Object.keys(w.poster.sent[0]), ['text']);
  // Plain text refused too: skip that one, carry on with the next, retry it next pass.
  const w2 = await feedWorld(t);
  await pass(w2, withEvents([]));
  w2.poster = fakePoster({ fail: [{ kind: 'message', code: 'invalid_blocks' }, { kind: 'message', code: 'msg_too_long' }] });
  const second = await pass(w2, withEvents([ev(1), ev(2, '2026-11-18T18:00:00.000Z')]));
  assert.equal(second.posted, 1);
  assert.equal(second.failed, 1);
  assert.equal((await pass(w2, withEvents([ev(1), ev(2, '2026-11-18T18:00:00.000Z')]))).posted, 1);
});

test('more than 8 new events at once are one combined message; 8 or fewer are one message each', async (t) => {
  assert.equal(MAX_EVENTS_LOOSE, 8);
  const w = await feedWorld(t);
  await pass(w, withEvents([]));
  const many = withEvents(Array.from({ length: 9 }, (_, i) => ev(i, `2026-11-18T1${i}:00:00.000Z`)));
  const result = await pass(w, many);
  assert.equal(result.posted, 1);
  assert.match(w.poster.sent[0].blocks[0].text.text, /9 things happened/);
  // all nine are recorded under that one message, so none is ever said again
  const posted = (await rows(w.db)).filter((r) => r.kind === 'event' && !r.seeded);
  assert.equal(posted.length, 9);
  assert.equal(new Set(posted.map((r) => r.ts)).size, 1);
  assert.equal((await pass(w, many)).posted, 0);
  const w2 = await feedWorld(t);
  await pass(w2, withEvents([]));
  assert.equal((await pass(w2, withEvents(Array.from({ length: 8 }, (_, i) => ev(i, `2026-11-18T1${i}:00:00.000Z`))))).posted, 8);
});

test('a batch leaves the ceremonial messages out of it: a promotion still stands alone', async (t) => {
  const w = await feedWorld(t);
  await pass(w, withEvents([]));
  const days = [dayRow('2026-11-17', { band: 1, lp: 50 }), dayRow('2026-11-18', { band: 2, lp: 75, open: true })];
  const b = board({ players: [player('cleo', { place: 1, band: 2, rating: 75, days, events: Array.from({ length: 10 }, (_, i) => ev(i, `2026-11-18T1${i}:00:00.000Z`)) }), player('ben', { place: 2 }), player('ada', { place: 3 })] });
  await pass(w, b);
  assert.deepEqual(w.poster.sent.map((m) => (m.blocks[0].type === 'header' ? 'batch' : 'single')).sort(), ['batch', 'single', 'single']);
});

test('a pass says at most 25 messages; the rest waits for the next pass', async (t) => {
  assert.equal(MAX_MESSAGES, 25);
  const w = await feedWorld(t);
  const goals = (n) => Array.from({ length: n }, (_, i) => ({ goal: `Goal ${i}`, state: 'beaten' }));
  await pass(w, board());
  const b = board({ bosses: [{ month: '2026-11-01', state: 'live', goals: [...goals(30), { goal: 'open', state: 'live' }], beaten: 30, total: 31, daysLeft: 3 }] });
  const first = await pass(w, b);
  assert.equal(first.posted, 25);
  assert.equal(first.pending, 5);
  assert.equal((await pass(w, b)).posted, 5);
  assert.equal((await pass(w, b)).posted, 0);
});

test('no points ever reach Slack, whatever is on the board', async (t) => {
  const w = await feedWorld(t);
  const day = (d, extra) => dayRow(d, { band: 1, lp: 50, ...extra });
  await pass(w, board());
  const b = withEvents([ev(1)], { openDay: '2026-11-18' });
  for (const p of b.players) p.days = [day('2026-11-16'), day('2026-11-17', { band: 2, gain: 3, close: -1, delta: 2 }), day('2026-11-18', { open: true })];
  b.players[0].band = 2;
  await pass(w, b);
  assert.ok(w.poster.sent.length >= 2);
  const all = JSON.stringify(w.poster.sent);
  for (const value of Object.values(POINTS)) assert.ok(!all.includes(String(Math.floor(value))), `${value} leaked`);
  assert.ok(!/\bpoints?\b/i.test(all));
});

test('a dry run logs the payloads and never touches Slack or the database', async (t) => {
  const { store, db } = await testStore(t, '2026-11-18T12:00:00Z');
  const calls = [], logs = [];
  const feed = createFeed({ config: slackConfig({}), store, log: (name, details) => logs.push([name, details]), fetchFn: async (...args) => { calls.push(args); throw new Error('must not be called'); } });
  assert.equal((await feed.config()).dryRun, true);
  await store.upsertPr({ repo: 'northwind/app', number: 1, player: 'ben', author: 'z', title: 'First', url: 'u', mergedAt: '2026-11-17T12:00:00Z', isRevert: false, reverts: null });
  await store.applyRuling('northwind/app', 1, { size: 'S', summary: 's', reason: 'r', promptVersion: 'v', model: 'm' });
  assert.equal((await feed.run({ now: new Date('2026-11-18T12:00:00Z') })).seeded > 0, true); // the first pass seeds, in memory
  await store.upsertPr({ repo: 'northwind/app', number: 2, player: 'ben', author: 'z', title: 'Second <one>', url: 'u', mergedAt: '2026-11-18T13:00:00Z', isRevert: false, reverts: null });
  await store.applyRuling('northwind/app', 2, { size: 'M', summary: 's', reason: 'r', promptVersion: 'v', model: 'm' });
  const later = new Date('2026-11-18T14:00:00Z');
  assert.equal((await feed.run({ now: later })).posted, 1);
  assert.equal((await feed.run({ now: later })).posted, 0); // logged once, not every pass
  const dry = logs.filter(([name]) => name === 'ranked_slack_dry_run');
  assert.equal(dry.length, 1);
  assert.match(dry[0][1].text, /Second &lt;one&gt;/);
  assert.ok(Array.isArray(dry[0][1].blocks));
  assert.equal(calls.length, 0);
  assert.equal((await rows(db)).length, 0);
  assert.equal(await store.getState('slack_feed_since'), null);
});

test('the feed is configured by a bot token and a channel; without either, or with dry run on, it runs dry', async () => {
  assert.equal(createFeed({ config: slackConfig({ token: 'xoxb-x', channel: 'C1' }), store: null }), null);
  const off = createFeed({ config: null, store: {} });
  assert.deepEqual(await off.materialize({ now: NOW }), { off: true });
  assert.equal(await off.needsSeed(), false);
  assert.deepEqual(slackConfig({ token: ' xoxb-1 ', channel: 'C1' }), { token: 'xoxb-1', channel: 'C1', dryRun: false, why: null, kinds: [...KINDS] });
  assert.equal(slackConfig({ token: 'xoxb-1', channel: 'C1', dryRun: true }).why, 'dry run is on');
  assert.equal(slackConfig({ channel: 'C2' }).why, 'no bot token');
  assert.equal(slackConfig({ token: 'xoxb-1' }).why, 'no channel');
  assert.deepEqual(slackConfig({ token: 'x', channel: 'C1', kinds: ['daily', 'nope'] }).kinds, ['daily']);
});

test('the poster speaks chat.postMessage, spaces messages about a second apart, and sorts errors by what to do', async () => {
  const requests = [];
  const respond = [];
  const fetchFn = async (url, init) => { requests.push({ url, init, body: JSON.parse(init.body) }); return respond.shift() ?? Response.json({ ok: true, ts: '1.2', channel: 'C1' }); };
  let clock = 0;
  const sleeps = [];
  const poster = createPoster({ token: 'xoxb-secret', channel: 'C1', fetchFn, now: () => clock, sleep: async (ms) => { sleeps.push(ms); clock += ms; } });
  const sent = await poster.post({ text: 'hi', blocks: [{ type: 'divider' }] });
  assert.deepEqual(sent, { ts: '1.2', channel: 'C1', dry: false });
  assert.equal(requests[0].url, 'https://slack.com/api/chat.postMessage');
  assert.equal(requests[0].init.headers.Authorization, 'Bearer xoxb-secret');
  assert.deepEqual(requests[0].body, { channel: 'C1', text: 'hi', blocks: [{ type: 'divider' }], unfurl_links: false, unfurl_media: false });
  await poster.post({ text: 'second' });
  await poster.post({ text: 'third' });
  assert.deepEqual(sleeps, [1100, 1100]); // never faster than one a second
  const kind = async (response) => { respond.push(response); try { await poster.post({ text: 'x' }); } catch (error) { assert.ok(error instanceof SlackError); return [error.kind, error.code, error.retryAfter]; } return null; };
  assert.deepEqual(await kind(new Response('', { status: 429, headers: { 'Retry-After': '7' } })), ['transient', 'ratelimited', 7]);
  assert.deepEqual(await kind(new Response('boom', { status: 502 })), ['transient', '502', null]);
  assert.deepEqual(await kind(Response.json({ ok: false, error: 'ratelimited' })), ['transient', 'ratelimited', null]);
  assert.deepEqual(await kind(Response.json({ ok: false, error: 'invalid_blocks' })), ['message', 'invalid_blocks', null]);
  assert.deepEqual(await kind(Response.json({ ok: false, error: 'not_in_channel' })), ['config', 'not_in_channel', null]);
  assert.deepEqual(await kind(Response.json({ ok: false, error: 'invalid_auth' })), ['config', 'invalid_auth', null]);
  const down = createPoster({ token: 't', channel: 'C1', fetchFn: async () => { throw new Error('ECONNRESET'); }, sleep: async () => {} });
  await assert.rejects(down.post({ text: 'x' }), (error) => error.kind === 'transient' && /ECONNRESET/.test(error.message));
  assert.ok(!JSON.stringify(requests.map((r) => r.body)).includes('xoxb-secret'));
});

test('a feed pass that cannot read the database is logged and reported, never thrown', async (t) => {
  const { store } = await testStore(t, '2026-11-18T12:00:00Z');
  const broken = { ...store, query: async () => { throw new Error('database down'); }, getState: async () => { throw new Error('database down'); } };
  const logs = [];
  const handled = await createFeed({ config: slackConfig({ token: 'x', channel: 'C1' }), store: broken, log: (name) => logs.push(name) }).run({ now: NOW });
  assert.equal(handled.failed, 1);
  assert.ok(logs.includes('ranked_slack_feed_failed'));
});

test('a burst of item unlocks outside any promotion (a backfill) is one combined message, a few stay single', async () => {
  const b = withEvents([]);
  const ranks = ['riveted-vest', 'bronze-buckle', 'silver-greaves', 'gilded-aegis'];
  const grants = ['cleo', 'ben', 'ada'].flatMap((p) => ranks.map((item) => ({ player: p, item, week: '2026-11-13', reason: 'Promoted' })));
  const burst = plan(detect(b, { grants, now: NOW }).filter((i) => i.type === 'item'), contextOf(b, { now: NOW }));
  assert.equal(burst.length, 1);
  assert.equal(burst[0].kind, 'batch');
  assert.equal(burst[0].keys.length, 12);
  assert.match(burst[0].build().text, /12 things happened/);
  const few = plan(detect(b, { grants: grants.slice(0, 3), now: NOW }).filter((i) => i.type === 'item'), contextOf(b, { now: NOW }));
  assert.deepEqual(few.map((m) => m.kind), ['item', 'item', 'item']);
});

test('plan() orders messages as detected and keys every message by everything it covers', async () => {
  const b = withEvents([ev(1), ev(2, '2026-11-18T18:00:00.000Z')]);
  const fresh = detect(b, { now: NOW }).filter((i) => i.type === 'event');
  const messages = plan(fresh, contextOf(b, { now: NOW }));
  assert.deepEqual(messages.map((m) => m.keys), [['event:cleo:northwind/app#1'], ['event:cleo:northwind/app#2']]);
  assert.ok(messages.every((m) => m.build().text.length > 0));
  const memory = new MemoryLedger();
  assert.equal(await memory.since(), null);
  await memory.record(['a', 'b']);
  assert.deepEqual([...await memory.posted(['a', 'b', 'c'])], ['a', 'b']);
});
