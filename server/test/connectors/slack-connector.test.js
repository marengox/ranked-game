// The Slack connector as the framework runs it: the durable outbox through the processing seam, the kinds switch, the
// admin's test message and health, all against a fake Slack API (no network).
import test from 'node:test';
import assert from 'node:assert/strict';
import { testStore } from '../engine/helpers.js';
import { createFeed } from '../../src/connectors/slack/feed.js';
import { slackConfig, SETTINGS, KINDS } from '../../src/connectors/slack/config.js';
import { createProcessing } from '../../src/engine/processing.js';
import slack, { configOf } from '../../src/connectors/slack/index.js';

const ruling = { size: 'L', summary: 's', reason: 'r', promptVersion: 'v', model: 'm' };
const START = '2026-11-18T12:00:00Z';

// A fake Slack: records requests, answers from a script (default ok).
function fakeSlack(script = []) {
  const requests = [];
  const fetch = async (url, init) => {
    const body = init.body ? (String(init.body).startsWith('{') ? JSON.parse(init.body) : init.body) : null;
    requests.push({ url, body, auth: init.headers?.Authorization });
    const next = script.shift();
    if (next) return typeof next === 'function' ? next(url, body) : next;
    if (url.endsWith('/auth.test')) return Response.json({ ok: true, team: 'Northwind Labs', user: 'ranked' });
    return Response.json({ ok: true, ts: `1700000000.${String(requests.length).padStart(6, '0')}`, channel: body.channel });
  };
  return { requests, fetch, posts: () => requests.filter((r) => r.url.endsWith('/chat.postMessage')) };
}

async function world(t, { config = { token: 'xoxb-test', channel: 'C0TEST' }, script } = {}) {
  const { store, clock, db } = await testStore(t, START);
  const slackApi = fakeSlack(script);
  const feed = createFeed({ config: () => slackConfig(config), store, fetchFn: slackApi.fetch, sleep: async () => {} });
  let n = 0;
  const pr = async (player, at) => {
    n += 1;
    await store.upsertPr({ repo: 'northwind/app', number: n, player, author: player, title: `PR ${n}`, url: 'u', mergedAt: at, isRevert: false, reverts: null });
    await store.applyRuling('northwind/app', n, ruling);
  };
  return { store, clock, db, feed, pr, slack: slackApi };
}
const rows = async (db, sql) => (await db.query(sql)).rows;

test('the outbox seeds first, freezes a new event as one message, sends it once and records its ts', async (t) => {
  const w = await world(t);
  assert.equal(await w.feed.needsSeed(), true);
  const seeded = await w.feed.seed({ now: new Date(START) });
  assert.ok(seeded.seeded >= 1);
  assert.equal(await w.feed.needsSeed(), false);
  await w.pr('cleo', '2026-11-18T13:00:00Z');
  const queued = await w.feed.materialize({ now: new Date('2026-11-18T14:00:00Z') });
  assert.equal(queued.queued, 1);
  assert.equal((await w.feed.materialize({ now: new Date('2026-11-18T14:00:00Z') })).queued, 0, 'reserved keys are not planned twice');
  assert.equal(w.slack.posts().length, 0, 'materialize never calls Slack');
  assert.equal((await w.feed.drain()).posted, 1);
  const [post] = w.slack.posts();
  assert.equal(post.auth, 'Bearer xoxb-test');
  assert.equal(post.body.channel, 'C0TEST');
  assert.match(post.body.text, /\*Cleo\*.*\+.* LP · “PR 1”/);
  assert.match(post.body.client_msg_id, /^[0-9a-f-]{36}$/);
  const [sent] = await rows(w.db, "SELECT key, ts, seeded FROM slack_posts WHERE NOT seeded");
  assert.deepEqual(sent, { key: 'event:cleo:northwind/app#1', ts: '1700000000.000001', seeded: false });
  assert.equal((await rows(w.db, 'SELECT count(*)::int AS n FROM slack_outbox WHERE sent_at IS NULL'))[0].n, 0);
  assert.equal((await w.feed.drain()).posted, 0);
});

test('a rate limit keeps the message frozen and retries after Retry-After; a refused block is resent as plain text', async (t) => {
  const w = await world(t, { script: [new Response('', { status: 429, headers: { 'Retry-After': '7' } })] });
  await w.feed.seed({ now: new Date(START) });
  await w.pr('ben', '2026-11-18T13:00:00Z');
  await w.feed.materialize({ now: new Date('2026-11-18T14:00:00Z') });
  assert.equal((await w.feed.drain()).failed, 1);
  const [row] = await rows(w.db, 'SELECT attempts, retry_at, sent_at FROM slack_outbox');
  assert.equal(row.attempts, 1);
  assert.equal(row.sent_at, null);
  assert.ok(+new Date(row.retry_at) - Date.now() > 5000, 'waits at least Retry-After');
  assert.equal((await rows(w.db, 'SELECT count(*)::int AS n FROM slack_posts WHERE NOT seeded'))[0].n, 0);

  const v = await world(t, { script: [Response.json({ ok: false, error: 'invalid_blocks' })] });
  await v.feed.seed({ now: new Date(START) });
  await v.pr('ben', '2026-11-18T13:00:00Z');
  await v.feed.materialize({ now: new Date('2026-11-18T14:00:00Z') });
  assert.equal((await v.feed.drain()).posted, 1);
  const [first, second] = v.slack.posts();
  assert.ok(first.body.blocks && !second.body.blocks);
  assert.equal(second.body.text, first.body.text);
});

test('kinds the admin switched off are recorded as said, never posted, and do not replay when switched on', async (t) => {
  const config = { token: 'xoxb-test', channel: 'C0TEST', kinds: KINDS.filter((k) => k !== 'event') };
  const w = await world(t, { config });
  await w.feed.seed({ now: new Date(START) });
  await w.pr('cleo', '2026-11-18T13:00:00Z');
  const result = await w.feed.materialize({ now: new Date('2026-11-18T14:00:00Z') });
  assert.equal(result.queued, 0);
  assert.equal(result.skipped, 1);
  assert.deepEqual(await rows(w.db, "SELECT key, seeded, ts FROM slack_posts WHERE key LIKE 'event:%'"), [{ key: 'event:cleo:northwind/app#1', seeded: true, ts: null }]);
  config.kinds = [...KINDS];
  assert.equal((await w.feed.materialize({ now: new Date('2026-11-18T15:00:00Z') })).queued, 0);
});

test('with no token the feed runs dry: it logs, never calls Slack and never writes the feed tables; null config is off', async (t) => {
  const { store, db } = await testStore(t, START);
  const logs = [];
  const feed = createFeed({ config: slackConfig({ channel: 'C0TEST' }), store, log: (name, d) => logs.push([name, d]), fetchFn: async () => { throw new Error('no network'); } });
  await feed.seed({ now: new Date(START) });
  await store.upsertPr({ repo: 'northwind/app', number: 1, player: 'ada', author: 'a', title: 'Dry', url: 'u', mergedAt: '2026-11-18T13:00:00Z', isRevert: false, reverts: null });
  await store.applyRuling('northwind/app', 1, ruling);
  assert.equal((await feed.materialize({ now: new Date('2026-11-18T14:00:00Z') })).posted, 1);
  assert.ok(logs.some(([name, d]) => name === 'ranked_slack_dry_run' && /Dry/.test(d.text)));
  assert.equal((await rows(db, 'SELECT count(*)::int AS n FROM slack_posts'))[0].n, 0);
  assert.equal((await rows(db, 'SELECT count(*)::int AS n FROM slack_outbox'))[0].n, 0);
  assert.equal(await store.getState('slack_feed_since'), null);
});

test('the processing loop seeds the feed before scoring, materializes on publication and drains on its tick', async (t) => {
  const w = await world(t);
  const processing = createProcessing({ store: w.store, feed: w.feed, now: () => w.clock.at, setInterval: () => 0, clearInterval: () => {} });
  t.after(() => processing.close());
  await processing.tick();
  assert.ok(await w.store.getState('slack_feed_since'));
  w.clock.at = new Date('2026-11-18T14:00:00Z');
  await w.pr('cleo', '2026-11-18T13:00:00Z');
  await processing.tick(); // publishes (materialize) and drains in the same tick; drain may run first
  await processing.tick();
  await processing.wait();
  assert.equal(w.slack.posts().length, 1);
  assert.match(w.slack.posts()[0].body.text, /PR 1/);
});

test('settings: a channel id, known kinds and a boolean dry run; config reads the short names', () => {
  assert.equal(SETTINGS.channel.validate(''), null);
  assert.equal(SETTINGS.channel.validate('C0123456789'), null);
  assert.ok(SETTINGS.channel.validate('#general'));
  assert.equal(SETTINGS.kinds.validate(['daily', 'month']), null);
  assert.ok(SETTINGS.kinds.validate(['daily', 'gossip']));
  assert.ok(SETTINGS.dryRun.validate('yes'));
  for (const def of Object.values(SETTINGS)) assert.equal(def.validate(def.default), null);
  const cfg = configOf({ settings: { channel: 'C0TEST', kinds: ['daily'], dryRun: false }, secrets: { botToken: 'xoxb-1' } });
  assert.deepEqual(cfg, { token: 'xoxb-1', channel: 'C0TEST', dryRun: false, why: null, kinds: ['daily'] });
  assert.equal(configOf({ settings: { channel: 'C0TEST' }, secrets: { botToken: null } }).why, 'no bot token');
  assert.equal(slack.id, 'slack');
  assert.equal(slack.user, null);
  assert.deepEqual(Object.keys(slack.company.secrets), ['botToken']);
});

test('send a test message posts to the channel, even in dry run, and explains Slack refusals', async () => {
  const api = fakeSlack();
  const ctx = { settings: { channel: 'C0TEST', dryRun: true, kinds: KINDS }, secrets: { botToken: 'xoxb-test' }, fetch: api.fetch, now: () => new Date(START) };
  const ok = await slack.actions.sendTest.run(ctx, {});
  assert.equal(ok.ok, true);
  assert.match(ok.detail, /Posted to C0TEST/);
  assert.match(api.posts()[0].body.text, /Ranked is connected/);
  assert.match(JSON.stringify(api.posts()[0].body.blocks), /Haunted tower/); // November: the haunted theme
  const refused = await slack.actions.sendTest.run({ ...ctx, fetch: fakeSlack([Response.json({ ok: false, error: 'not_in_channel' })]).fetch }, {});
  assert.equal(refused.ok, false);
  assert.equal(refused.code, 'not_in_channel');
  assert.match(refused.detail, /Invite the bot/);
  assert.deepEqual(await slack.actions.sendTest.run({ ...ctx, secrets: { botToken: null } }, {}), { ok: false, detail: 'Set the bot token first.' });
});

test('health checks the token with auth.test and says where it posts', async (t) => {
  const { db } = await testStore(t, START);
  const api = fakeSlack();
  const ctx = { db, settings: { channel: 'C0TEST', dryRun: false, kinds: KINDS }, secrets: { botToken: 'xoxb-test' }, fetch: api.fetch };
  const good = await slack.health(ctx);
  assert.equal(good.ok, true);
  assert.match(good.detail, /Bot ranked in Northwind Labs; posting to C0TEST/);
  assert.equal(api.requests[0].url, 'https://slack.com/api/auth.test');
  const bad = await slack.health({ ...ctx, fetch: fakeSlack([Response.json({ ok: false, error: 'invalid_auth' })]).fetch });
  assert.deepEqual(bad, { ok: false, detail: 'Slack refused the token: invalid_auth.' });
  assert.equal((await slack.health({ ...ctx, secrets: { botToken: null } })).ok, false);
  assert.match((await slack.health({ ...ctx, settings: { ...ctx.settings, channel: '' } })).detail, /no channel set/);
  assert.ok(!JSON.stringify(await slack.health(ctx)).includes('xoxb'));
});
