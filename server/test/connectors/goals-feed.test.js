// Goals feed connector: reads a month's goals and numbers from a company system; the raid pass uses it as its provider.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import goalsFeed, { normalizeFeed, provider } from '../../src/connectors/goals-feed/index.js';
import { connectorContext, fakeApi } from './helpers.js';
import { runRaid } from '../../src/engine/raids.js';

const settings = { url: 'http://dashboard:3000/api/goals/feed', timeoutMs: 5000 };
const secrets = { token: 'feed-token-0123456789' };
const now = () => new Date('2026-12-09T12:00:00Z');

test('normalizeFeed keeps goals and known numbers only', () => {
  const r = normalizeFeed({ goals: [{ text: ' Ship it ', status: 'hit' }, { text: '' }, { text: 'Grow', status: 'weird' }, 'x'], numbers: { revenue: 1200.5, cash: 'lots', bogus: 3 } });
  assert.deepEqual(r.goals, [{ text: 'Ship it', status: 'hit' }, { text: 'Grow', status: 'open' }]);
  assert.equal(r.numbers.revenue, 1200.5);
  assert.equal(r.numbers.cash, null);
  assert.ok(!('bogus' in r.numbers));
  assert.throws(() => normalizeFeed({ numbers: {} }), /goals list/);
});

test('health and provider: month query, bearer token, one request per month, refusals explained', async () => {
  const api = fakeApi({ 'GET /api/goals/feed': ({ url }) => ({ goals: [{ text: `Goal ${url.searchParams.get('month')}`, status: 'open' }], numbers: { revenue: 7000 } }) });
  const { ctx } = await connectorContext({ connector: goalsFeed, settings, secrets, fetch: api.fetch, now });
  assert.deepEqual(await goalsFeed.health(ctx), { ok: true, detail: '1 goal for 2026-12; numbers: revenue' });
  assert.equal(api.calls[0].search, '?month=2026-12');
  assert.equal(api.calls[0].headers.Authorization, 'Bearer feed-token-0123456789');
  const p = goalsFeed.goals(ctx);
  assert.deepEqual(await p.goals('2026-11'), [{ text: 'Goal 2026-11', status: 'open' }]);
  assert.equal((await p.numbers('2026-11')).revenue, 7000);
  assert.equal(api.calls.filter((c) => c.search === '?month=2026-11').length, 1, 'goals and numbers share one request');
  await assert.rejects(p.goals('2026-13'), /YYYY-MM/);

  const refused = fakeApi({ 'GET /api/goals/feed': () => [401, { error: 'no' }] });
  const { ctx: c2 } = await connectorContext({ connector: goalsFeed, settings, secrets, fetch: refused.fetch, now });
  await assert.rejects(goalsFeed.health(c2), /refused the token \(HTTP 401\)/);
  const { ctx: c3 } = await connectorContext({ connector: goalsFeed, settings: {}, secrets: {}, now });
  assert.equal(goalsFeed.goals(c3), null, 'unconfigured: no provider, goals stay hand-typed');
});

test('settings validation: http(s) URL without query or credentials', () => {
  const v = goalsFeed.company.settings.url.validate;
  assert.equal(v('https://dash.example.com/api/goals/feed'), null);
  assert.equal(v('http://dashboard:3000/api/goals/feed'), null);
  for (const bad of ['ftp://x/y', 'https://u:p@x/y', 'https://x/y?month=1', 'javascript:alert(1)']) assert.ok(v(bad), bad);
});

test('the raid pass with the feed: goals copied in, a hit in the source and a number at target pay out', async () => {
  let goals = [{ text: 'Sign 3 design partners', status: 'open' }, { text: '$50K revenue', status: 'open' }];
  let revenue = 12000;
  const api = fakeApi({ 'GET /api/goals/feed': ({ url }) => (url.searchParams.get('month') === '2026-12' ? { goals, numbers: { revenue } } : { goals: [], numbers: {} }) });
  const { ctx, store } = await connectorContext({ connector: goalsFeed, settings, secrets, fetch: api.fetch, now });
  const judge = { readGoal: async ({ goal }) => (goal.includes('revenue') ? { measurable: true, metric: 'revenue', target: 50000, direction: 'at_least', reason: 'revenue' } : { measurable: false, metric: 'none', target: 0, direction: 'at_least', reason: 'not a number' }) };
  const company = provider(ctx);
  const first = await runRaid({ store, now: now(), company, judge });
  assert.deepEqual(first.hits, []);
  const rows = (await store.listRaidGoals()).filter((r) => r.present).map((r) => r.goal).sort();
  assert.deepEqual(rows, ['$50K revenue', 'Sign 3 design partners']);
  goals = [{ text: 'Sign 3 design partners', status: 'hit' }, { text: '$50K revenue', status: 'open' }];
  revenue = 50500;
  const later = () => new Date('2026-12-09T12:05:00Z');
  const second = await runRaid({ store, now: later(), company: provider({ ...ctx, now: later }), judge });
  assert.deepEqual(second.hits.sort(), ['$50K revenue', 'Sign 3 design partners']);
});
