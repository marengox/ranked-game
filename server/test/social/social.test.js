// Ported from the original social tests: X and LinkedIn posts of linked players, de-duplicated, capped per day and
// scored by the judge. Fake APIs only (harness.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, tweet, post, xPage, liPage, response, ruling, START, NOW } from './harness.js';
import { dayOf } from '../../src/engine/weeks.js';
import { legacyEvaluator } from '../engine/helpers.js';

const both = { x: { ada: 'ada_builds' }, linkedin: { ada: 'urn:li:person:ada1' } };

test('activation is persisted before polling: no historical awards, including retries after permission denial', async (t) => {
  let blocked = true;
  const f = await setup(t, { route: () => (blocked ? response({}, 403) : xPage([tweet(1, 'Before activation', '2026-11-17T23:59:59Z'), tweet(2)])) });
  f.setRoute(() => (blocked ? response({}, 403) : xPage([tweet(1, 'Before activation', '2026-11-17T23:59:59Z'), tweet(2)])));
  await f.sync('2026-11-18T06:00:00Z');
  assert.equal((await f.state()).sources.x.status, 'permission_blocked');
  assert.equal((await f.state()).sources.x.activatedAt, START);
  blocked = false;
  await f.sync(NOW);
  assert.equal(f.events.length, 1);
  assert.equal((await f.ledger()).length, 1);
});

test('X resolves the handle once, follows every page, requests exclusions and verifies author; reposts and replies are rejected', async (t) => {
  const f = await setup(t);
  f.setRoute((u) => (u.searchParams.has('pagination_token') ? xPage([
    tweet(1, 'First work', '2026-11-18T01:00:00Z'),
  ]) : xPage([
    tweet(9, 'I am ada', undefined, { author_id: '99' }),
    tweet(8, 'Missing identity', undefined, { author_id: undefined }),
    tweet(7, 'Reshare', undefined, { referenced_tweets: [{ type: 'retweeted', id: '4' }] }),
    tweet(6, 'Reply', undefined, { referenced_tweets: [{ type: 'replied_to', id: '4' }] }),
    tweet(5, 'https://x.com/someone/status/4', undefined, { referenced_tweets: [{ type: 'quoted', id: '4' }] }),
    tweet(2, 'Second work', '2026-11-18T02:00:00Z'),
  ], 'next')));
  await f.sync();
  assert.equal(f.calls.filter((c) => c.url.pathname.startsWith('/2/users/by/')).length, 0, 'the handle lookup is cached from activation');
  const calls = f.apiCalls();
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url.pathname, '/2/users/42/tweets');
  assert.equal(calls[0].url.searchParams.get('exclude'), 'retweets');
  assert.match(calls[0].url.searchParams.get('tweet.fields'), /author_id/);
  assert.match(calls[0].url.searchParams.get('tweet.fields'), /conversation_id/);
  assert.equal(calls[0].options.headers.Authorization, 'Bearer test-x-token');
  assert.ok(calls[0].options.signal instanceof AbortSignal);
  assert.equal(calls[0].options.redirect, 'error');
  assert.deepEqual(f.events.map((e) => e.title), ['First work', 'Second work']);
  const rows = await f.ledger();
  assert.equal(rows.length, 2);
  assert.equal(rows[0].player, 'ada');
  const note = JSON.parse(rows[0].note);
  assert.deepEqual(Object.keys(note).sort(), ['reason', 'source', 'title', 'url']);
  assert.equal(note.source, 'x');
  assert.match(note.url, /^https:\/\/x.com\//);
});

test('a failed later X page does not advance the watermark or award a partial read; the next pass rereads all pages', async (t) => {
  const f = await setup(t);
  const before = (await f.state()).sources.x;
  f.setRoute((u) => (u.searchParams.has('pagination_token') ? response({}, 429) : xPage([tweet(3)], 'next')));
  await f.sync();
  assert.equal((await f.ledger()).length, 0);
  let s = await f.state();
  assert.equal(s.sources.x.through, before.through);
  assert.equal(s.sources.x.sinceId, before.sinceId);
  assert.equal(s.sources.x.status, 'rate_limited');
  f.setRoute((u) => (u.searchParams.has('pagination_token') ? xPage([tweet(2, 'Another launch')]) : xPage([tweet(3)], 'next')));
  await f.sync();
  s = await f.state();
  assert.equal(s.sources.x.sinceId, '3');
  assert.equal(s.sources.x.through, NOW);
  assert.equal((await f.ledger()).length, 2);
});

test('LinkedIn uses only the personal Posts finder with explicit headers, follows pages and verifies authors', async (t) => {
  const f = await setup(t, { links: { linkedin: { ada: 'urn:li:person:ada1' } } });
  f.setRoute((u) => (u.searchParams.get('start') === '100' ? liPage([post(1)], [], 100) : liPage([
    post(2, 'Wrong person', undefined, { author: 'urn:li:person:other' }),
    post(3, 'Company', undefined, { author: 'urn:li:organization:abc' }),
    post(4, '', undefined, { reshareContext: { parent: 'urn:li:share:1' } }),
    post(5, 'Draft', undefined, { lifecycleState: 'DRAFT' }),
  ], [{ rel: 'next', href: '/rest/posts?q=author&start=100' }])));
  await f.sync();
  assert.equal(f.calls.length, 2);
  for (const c of f.calls) {
    assert.equal(c.url.origin + c.url.pathname, 'https://api.linkedin.com/rest/posts');
    assert.equal(c.url.searchParams.get('q'), 'author');
    assert.equal(c.url.searchParams.get('author'), 'urn:li:person:ada1');
    assert.equal(c.url.searchParams.get('sortBy'), 'CREATED');
    assert.equal(c.options.headers['Linkedin-Version'], '202609');
    assert.equal(c.options.headers['X-Restli-Protocol-Version'], '2.0.0');
    assert.equal(c.options.headers.Authorization, 'Bearer test-linkedin-token-ada');
  }
  assert.equal(f.events.length, 1);
  assert.equal((await f.ledger()).length, 1);
});

test('credentials, approved LinkedIn access and the API version are explicit blocking gates, without fallback', async (t) => {
  {
    const f = await setup(t, { links: { linkedin: { ada: 'urn:li:person:ada1' } }, settings: { apiVersion: '' } });
    await f.sync();
    assert.equal(f.calls.length, 0);
    assert.equal((await f.state()).sources.linkedin.status, 'configuration_blocked');
  }
  {
    const f = await setup(t, { links: { linkedin: { ada: 'urn:li:person:ada1' } }, tokens: { ada: new Error('refresh failed') } });
    await f.sync();
    assert.equal(f.calls.length, 0);
    assert.equal((await f.state()).sources.linkedin.status, 'permission_blocked');
    assert.match((await f.state()).sources.linkedin.reason, /reconnect/);
  }
  {
    const f = await setup(t, { secrets: { bearerToken: '' } });
    await f.sync();
    assert.equal(f.calls.length, 0);
    assert.equal((await f.state()).sources.x.status, 'configuration_blocked');
    assert.match((await f.state()).sources.x.reason, /paid/);
  }
  const f = await setup(t, { links: { linkedin: { ada: 'urn:li:person:ada1' } } });
  f.setRoute(() => response({ message: 'not approved' }, 403));
  const report = await f.sync();
  assert.equal((await f.state()).sources.linkedin.status, 'permission_blocked');
  assert.match(JSON.stringify(report), /r_member_social/);
  assert.doesNotMatch(JSON.stringify(report), /test-linkedin-token/);
  assert.equal(f.calls.length, 1);
  assert.equal(f.events.length, 0);
  assert.match(f.marks.at(-1).error, /r_member_social/);
});

test('an incomplete source holds back the other network and keeps its fetched work', async (t) => {
  const f = await setup(t, { links: both });
  let failing = true;
  f.setRoute((u) => (u.hostname === 'api.x.com' ? xPage([tweet(1)]) : failing ? response({}, 503) : liPage()));
  await f.sync();
  assert.equal((await f.ledger()).length, 0);
  assert.equal(f.events.length, 0);
  failing = false;
  await f.sync('2026-11-18T13:00:00Z');
  assert.equal((await f.ledger()).length, 1);
});

test('a source blocked on permissions does not hold back the other network', async (t) => {
  const f = await setup(t, { links: both });
  f.setRoute((u) => (u.hostname === 'api.x.com' ? xPage([tweet(1)]) : response({}, 403)));
  await f.sync();
  await f.sync('2026-11-18T13:00:00Z');
  assert.equal((await f.ledger()).length, 1);
});

test('no judge means durable deferral, unrelated posts are rejected and verdicts are not rejudged', async (t) => {
  const f = await setup(t);
  f.setRoute(() => xPage([tweet(1, 'Lunch with friends')]));
  f.setJudge(null);
  const report = await f.sync();
  assert.equal(report.players.ada.x.status, 'deferred');
  assert.equal((await f.ledger()).length, 0);
  assert.match((await f.state()).judgeStatus.reason, /judge/i);
  let judged = 0;
  f.setJudge({ evaluateEvent: async () => { judged++; return ruling({ relevant: false, tier: 'none', points: 0 }); } });
  await f.sync(); await f.sync();
  assert.equal(judged, 1);
  assert.equal((await f.ledger()).length, 0);
});

test('a pending gate is cached across scorer failures; the oldest pending post blocks later awards', async (t) => {
  const f = await setup(t);
  f.setRoute(() => xPage([tweet(2, 'Later work', '2026-11-18T02:00:00Z'), tweet(1, 'First work')]));
  let gates = 0; let fail = true;
  f.setJudge({ evaluator: { evaluate: async (event, { previous, onGate }) => {
    if (!previous) { gates++; await onGate(ruling({ scorePending: true })); }
    if (fail) throw new Error('temporary scorer failure');
    return ruling();
  } } });
  await f.sync();
  assert.equal(gates, 1);
  assert.equal((await f.ledger()).length, 0);
  fail = false;
  await f.sync();
  assert.equal(gates, 2);
  assert.equal((await f.ledger()).length, 2);
  await f.sync();
  assert.equal(gates, 2);
});

test('an award failure keeps the completed verdict and the retry never rejudges', async (t) => {
  const f = await setup(t);
  f.setRoute(() => xPage([tweet(1)]));
  const tx = f.store.tx.bind(f.store); let fail = true;
  f.store.tx = (work) => tx(async (db) => {
    const award = db.award.bind(db);
    db.award = async (args) => { if (fail) throw new Error('storage failure'); return award(args); };
    return work(db);
  });
  await assert.rejects(f.sync(), /storage failure/);
  assert.equal(f.events.length, 1);
  assert.equal((await f.ledger()).length, 0);
  fail = false;
  await f.sync();
  assert.equal(f.events.length, 1);
  assert.equal((await f.ledger()).length, 1);
});

test('cross-posts with the same content match across expanded URLs, Unicode and tracking parameters', async (t) => {
  const f = await setup(t, { links: both });
  let later = false;
  f.setRoute((u) => (u.hostname === 'api.x.com' ? xPage([tweet(1, 'Northwind  launch https://t.co/abc', undefined, {
    entities: { urls: [{ url: 'https://t.co/abc', expanded_url: 'https://www.northwind.example/demo?utm_source=x' }] },
  })]) : later ? liPage([post(2, 'Ｎorthwind launch https://northwind.example/demo?utm_source=linkedin')]) : liPage()));
  await f.sync();
  later = true;
  await f.sync('2026-11-18T13:00:00Z'); await f.sync('2026-11-18T14:00:00Z');
  assert.equal((await f.ledger()).length, 1);
  assert.equal(f.events.length, 1);
});

test('an X conversation is one group including later installments and cross-posts', async (t) => {
  const f = await setup(t, { links: both });
  let later = false;
  f.setRoute((u) => (u.hostname === 'api.x.com' ? xPage([
    tweet(1, 'Northwind launch', undefined, { conversation_id: '100' }),
    tweet(2, 'Northwind demo details', '2026-11-18T01:01:00Z', { conversation_id: '100' }),
    ...(later ? [tweet(3, 'Northwind new detail', '2026-11-18T02:00:00Z', { conversation_id: '100' })] : []),
  ]) : later ? liPage([post(4, 'Northwind new detail')]) : liPage()));
  await f.sync();
  await f.sync('2026-11-18T12:30:00Z');
  assert.equal(f.events.length, 1);
  assert.equal(f.events[0].posts.length, 2);
  later = true;
  await f.sync('2026-11-18T13:00:00Z');
  assert.equal((await f.ledger()).length, 1);
  assert.equal(f.events.length, 1);
});

test('the daily cap is 2 per player per company day, oldest first across networks', async (t) => {
  const f = await setup(t, { links: { x: { ada: 'ada_builds', ben: 'ben_ships' }, linkedin: { ada: 'urn:li:person:ada1' } } });
  f.setRoute((u) => (u.pathname.includes('/99/') ? xPage([tweet(9, 'Ben work', '2026-11-18T01:00:00Z', { author_id: '99' })])
    : u.hostname === 'api.x.com' ? xPage([tweet(3, 'Third work', '2026-11-18T03:00:00Z'), tweet(1, 'First work')])
      : liPage([post(2, 'Second work', '2026-11-18T02:00:00Z')])));
  await f.sync(); await f.sync('2026-11-18T13:00:00Z');
  const rows = await f.ledger();
  assert.equal(rows.filter((r) => r.player === 'ada').length, 2);
  assert.equal(rows.filter((r) => r.player === 'ben').length, 1);
  assert.deepEqual(rows.filter((r) => r.player === 'ada').map((r) => JSON.parse(r.note).title), ['First work', 'Second work']);
  assert.equal(new Set(rows.filter((r) => r.player === 'ada').map((r) => dayOf(r.event_at))).size, 1);
});

test('the company day turns at the week-close time (16:00 Pacific), not UTC midnight; the next day has a new cap', async (t) => {
  const f = await setup(t);
  f.setRoute(() => xPage([
    tweet(1, 'Day one A', '2026-11-18T20:00:00Z'), tweet(2, 'Day one B', '2026-11-18T23:00:00Z'),
    tweet(3, 'Day one C', '2026-11-19T00:00:00Z'), tweet(4, 'Day two A', '2026-11-19T00:00:01Z'),
  ]));
  await f.sync('2026-11-19T12:00:00Z');
  const rows = await f.ledger();
  assert.deepEqual(rows.map((r) => JSON.parse(r.note).title), ['Day one A', 'Day one B', 'Day two A']);
  assert.deepEqual(rows.map((r) => dayOf(r.event_at)), ['2026-11-18', '2026-11-18', '2026-11-19']);
});

test('scores are baseline 3 and bounded to 5/8; an invalid or incomplete verdict cannot award', async (t) => {
  const f = await setup(t);
  f.setRoute(() => xPage([tweet(1)]));
  for (const verdict of [{ points: 8 }, { relevant: true }, ruling({ scorePending: true }), ruling({ relevant: 'true' })]) {
    f.setJudge({ evaluateEvent: async () => verdict });
    await f.sync();
    assert.equal((await f.ledger()).length, 0);
  }
  f.setJudge({ evaluateEvent: async () => ruling({ tier: 'exceptional', points: 50 }) });
  await f.sync();
  assert.equal(Number((await f.ledger())[0].points), 8);
});

test('HTTP timeouts, partial errors and looping pagination fail closed without moving the watermark', async (t) => {
  const f = await setup(t, { settings: { timeoutMs: 1000 } });
  const before = (await f.state()).sources.x.through;
  f.setRoute(() => ({ ok: true, status: 200, json: () => new Promise(() => {}) }));
  await f.sync();
  assert.equal((await f.state()).sources.x.status, 'timeout');
  for (const route of [
    () => ({ ...xPage([tweet(1)]), errors: [{ detail: 'partial failure' }] }),
    () => xPage([tweet(1)], 'loop'),
    () => ({ data: [tweet(1)] }),
  ]) {
    f.setRoute(route); await f.sync();
    assert.equal((await f.state()).sources.x.through, before);
    assert.equal((await f.ledger()).length, 0);
  }
});

test('unsafe LinkedIn next links cannot leak credentials or advance the source', async (t) => {
  const f = await setup(t, { links: { linkedin: { ada: 'urn:li:person:ada1' } } });
  f.setRoute(() => liPage([post(1)], [{ rel: 'next', href: 'https://evil.example/rest/posts?start=100' }]));
  await f.sync();
  assert.equal(f.calls.length, 1);
  assert.equal((await f.state()).sources.linkedin.through, START);
  assert.equal((await f.ledger()).length, 0);
});

test('simultaneous passes keep dedup and the cap atomic', async (t) => {
  const f = await setup(t);
  f.setRoute(() => xPage([tweet(1, 'First'), tweet(2, 'Second'), tweet(3, 'Third')]));
  await Promise.all([f.sync(), f.sync(), f.sync()]);
  await f.sync();
  assert.equal((await f.ledger()).length, 2);
  assert.equal(f.events.length, 2);
});

test('activation keeps milliseconds, and a changed handle gets a new activation fence', async (t) => {
  const f = await setup(t);
  f.setRoute(() => xPage([tweet(1, 'Too early', '2026-11-17T23:59:59.500Z'), tweet(2, 'Eligible original', '2026-11-18T00:00:00.800Z')]));
  await f.sync();
  assert.equal((await f.ledger()).length, 1);
  f.links.x.ada = 'cleo_codes';
  f.setRoute(() => xPage([
    tweet(3, 'Old other-account post', '2026-11-18T01:00:00Z', { author_id: '77' }),
    tweet(4, 'New other-account post', '2026-11-19T01:00:00Z', { author_id: '77' }),
  ]));
  await f.sync();
  assert.equal((await f.state()).sources.x.activatedAt, NOW);
  assert.equal((await f.state()).sources.x.handle, 'cleo_codes');
  await f.sync('2026-11-19T12:00:00Z');
  assert.equal((await f.ledger()).length, 2);
});

test('unlinking drops the source; relinking starts a new activation', async (t) => {
  const f = await setup(t);
  delete f.links.x.ada;
  f.links.x.ben = 'ben_ships';
  await f.sync();
  assert.equal((await f.state()).sources.x, undefined);
  f.links.x.ada = 'ada_builds';
  f.setRoute((u) => xPage(u.pathname.includes('/42/') ? [tweet(1, 'Posted while unlinked', '2026-11-18T06:00:00Z')] : []));
  await f.sync('2026-11-18T13:00:00Z');
  assert.equal((await f.state()).sources.x.activatedAt, '2026-11-18T13:00:00.000Z');
  assert.equal((await f.ledger()).length, 0);
});

test('tiers map to 3, 5 and 8 points and the X window starts at activation', async (t) => {
  const f = await setup(t);
  const values = [
    { id: 1, at: '2026-11-18T01:00:00Z', until: NOW, tier: 'minimal', points: 1 },
    { id: 2, at: '2026-11-19T01:00:00Z', until: '2026-11-19T12:00:00Z', tier: 'moderate', points: 5 },
    { id: 3, at: '2026-11-20T01:00:00Z', until: '2026-11-20T12:00:00Z', tier: 'significant', points: 8 },
  ];
  for (const value of values) {
    f.setRoute(() => xPage([tweet(value.id, `Original work ${value.id}`, value.at)]));
    f.setJudge({ evaluateEvent: async () => ruling({ tier: value.tier, points: value.points }) });
    await f.sync(value.until);
  }
  assert.deepEqual((await f.ledger()).map((r) => Number(r.points)), [3, 5, 8]);
  const calls = f.apiCalls();
  assert.equal(calls[0].url.searchParams.get('start_time'), '2026-11-18T00:00:00Z');
  assert.equal(calls[0].url.searchParams.get('end_time'), '2026-11-18T12:00:00Z');
});

test('the same content by different players is not de-duplicated across players', async (t) => {
  const f = await setup(t, { links: { x: { ada: 'ada_builds', ben: 'ben_ships' } } });
  f.setRoute((u) => xPage([tweet(1, 'Identical team announcement', undefined, { author_id: u.pathname.includes('/99/') ? '99' : '42' })]));
  await f.sync();
  assert.deepEqual((await f.ledger()).map((r) => r.player).sort(), ['ada', 'ben']);
});

test('two passes share the durable player lease; the busy one retries later without double judging', async (t) => {
  const f = await setup(t);
  let resume; let entered;
  const enteredPromise = new Promise((resolve) => { entered = resolve; });
  const paused = new Promise((resolve) => { resume = resolve; });
  f.setRoute(async () => { entered(); await paused; return xPage([tweet(1)]); });
  const first = f.sync();
  await enteredPromise;
  f.setRoute(() => xPage([tweet(1)]));
  const second = await f.sync();
  assert.equal(second.players.ada.x.status, 'busy');
  resume(); await first;
  f.setJudge({ evaluateEvent: async () => { throw new Error('Must use cached verdict'); } });
  await f.sync();
  assert.equal((await f.ledger()).length, 1);
});

test('a saturated X timeline window is blocked rather than accepting a truncated batch', async (t) => {
  const f = await setup(t);
  f.setRoute((u) => {
    const page = Number(u.searchParams.get('pagination_token') ?? '0');
    const rows = Array.from({ length: 100 }, (_, i) => tweet(page * 100 + i + 1, `Work ${page * 100 + i}`));
    return xPage(rows, page < 31 ? String(page + 1) : undefined);
  });
  await f.sync();
  assert.equal(f.apiCalls().length, 32);
  assert.equal((await f.state()).sources.x.status, 'history_blocked');
  assert.equal((await f.state()).sources.x.through, START);
  assert.equal((await f.ledger()).length, 0);
});

test('the HTTP deadline also bounds body decoding, and malformed LinkedIn pagination is retryable', async (t) => {
  const f = await setup(t, { links: { linkedin: { ada: 'urn:li:person:ada1' } }, settings: { timeoutMs: 1000 } });
  f.setRoute(() => ({ ok: true, status: 200, json: () => new Promise(() => {}) }));
  await f.sync();
  assert.equal((await f.state()).sources.linkedin.status, 'timeout');
  f.setRoute(() => ({ elements: [post(1)] }));
  await f.sync();
  assert.equal((await f.state()).sources.linkedin.status, 'invalid_response');
  f.setRoute((u) => (u.searchParams.get('start') === '100' ? response({}, 503)
    : liPage([post(1)], [{ rel: 'next', href: '/rest/posts?start=100' }])));
  await f.sync();
  assert.equal((await f.state()).sources.linkedin.status, 'upstream_error');
  assert.equal((await f.state()).sources.linkedin.through, START);
  f.setRoute(() => liPage([post(1)]));
  await f.sync();
  assert.equal((await f.ledger()).length, 1);
});

test('corrupt durable state is not reset and cannot re-award', async (t) => {
  const f = await setup(t);
  await f.store.setState('social:v1:ada', '{"version":0}');
  await assert.rejects(f.sync(), /Invalid social sync state/);
  assert.equal((await f.ledger()).length, 0);
});

test('an unjudged thread takes in new posts before a verdict is cached', async (t) => {
  const f = await setup(t);
  let later = false;
  f.setRoute(() => xPage([
    tweet(1, 'Northwind launch', undefined, { conversation_id: '100' }),
    ...(later ? [tweet(2, 'Concrete demo evidence', '2026-11-18T02:00:00Z', { conversation_id: '100' })] : []),
  ]));
  f.setJudge(null);
  const report = await f.sync();
  assert.equal(report.players.ada.x.status, 'deferred');
  later = true;
  f.setJudge({ evaluateEvent: async (event) => { assert.equal(event.posts.length, 2); return ruling({ tier: 'moderate', points: 5 }); } });
  await f.sync();
  assert.equal(Number((await f.ledger())[0].points), 5);
});

test('the engine relevance evaluator gates social evidence and resumes a cached gate after a scorer outage', async (t) => {
  const f = await setup(t);
  f.setRoute(() => xPage([tweet(1, 'Northwind product demo: concrete useful engineering')]));
  let gates = 0; let scores = 0; let fail = true;
  f.setJudge({ evaluator: legacyEvaluator({
    client: async (path, request) => {
      assert.equal(path, 'decisions');
      assert.match(request.input, /"kind":\s*"social"/);
      gates++;
      return { answers: [{ type: 'predicate', name: 'real', probability: 1 }] };
    },
    run: async () => { scores++; if (fail) throw new Error('retry scorer'); return { tier: 'moderate', rationale: 'Substantial useful product demonstration.' }; },
  }) });
  await f.sync();
  assert.equal((await f.ledger()).length, 0);
  assert.equal(gates, 1);
  fail = false;
  await f.sync();
  assert.equal(gates, 1);
  assert.equal(scores, 2);
  assert.equal(Number((await f.ledger())[0].points), 5);
});

test('real self-replies form one thread and de-duplicate its LinkedIn cross-post', async (t) => {
  const f = await setup(t, { links: both });
  f.setRoute((u) => (u.hostname === 'api.x.com' ? xPage([
    tweet(1, 'Northwind launches a new product'),
    tweet(2, 'A detailed demo and engineering lessons', '2026-11-18T01:01:00Z', {
      conversation_id: '1', referenced_tweets: [{ type: 'replied_to', id: '1' }],
    }),
    tweet(3, 'Reply to somebody else', '2026-11-18T01:02:00Z', {
      conversation_id: '999', referenced_tweets: [{ type: 'replied_to', id: '999' }],
    }),
  ]) : liPage([post(4, 'Northwind launches a new product\n\nA detailed demo and engineering lessons')])));
  await f.sync();
  await f.sync('2026-11-18T13:00:00Z');
  assert.equal((await f.ledger()).length, 1);
  assert.equal(f.events.length, 1);
  assert.ok(f.events[0].text.includes('engineering lessons'));
  assert.ok(!f.events[0].text.includes('somebody else'));
});

test('accepted and rejected social verdicts are recorded; the scored one carries its tier', async (t) => {
  const f = await setup(t);
  f.setRoute(() => xPage([tweet(1, 'Original Northwind post'), tweet(2, 'Unrelated personal chatter', '2026-11-18T02:00:00Z')]));
  f.setJudge({ evaluateEvent: async (event) => ruling({ relevant: !event.text.includes('Unrelated'), tier: event.text.includes('Unrelated') ? 'none' : 'small', points: event.text.includes('Unrelated') ? 0 : 3 }) });
  await f.sync();
  const rows = (await f.store.query("SELECT * FROM verdicts WHERE kind = 'social' ORDER BY relevant")).rows;
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((r) => r.relevant), [false, true]);
  assert.equal(rows[1].points, 3);
  assert.equal(rows[1].evidence.kind, 'social');
  assert.ok((await f.store.eventLabels()).tiers.has('social:' + rows[1].ref));
});

test('media and quote context reach the judge; the evidence names the company, not a hardcoded one', async (t) => {
  const f = await setup(t);
  f.setRoute(() => ({
    data: [
      { id: '10', text: 'Customers love this graph https://t.co/abc', created_at: '2026-11-18T08:40:46Z', author_id: '42', conversation_id: '10', attachments: { media_keys: ['3_1'] } },
      { id: '11', text: 'We are backed by a new fund https://t.co/q', created_at: '2026-11-18T03:00:52Z', author_id: '42', conversation_id: '11', referenced_tweets: [{ type: 'quoted', id: '99' }] },
    ],
    includes: {
      media: [{ media_key: '3_1', type: 'photo', url: 'https://pbs.example/media/chart.jpg', alt_text: 'Usage growth chart' }],
      tweets: [{ id: '99', text: 'Excited to back Northwind!' }],
    },
    errors: [{ section: 'includes', parameter: 'referenced_tweets.id', resource_type: 'tweet', title: 'Authorization Error' }],
    meta: { result_count: 2 },
  }));
  const report = await f.sync();
  assert.equal(report.players.ada.x.awarded, 2);
  assert.equal(f.events.length, 2);
  assert.deepEqual(f.events[0].quoted, [{ id: '99', text: 'Excited to back Northwind!' }]);
  assert.deepEqual(f.events[1].media, [{ type: 'photo', url: 'https://pbs.example/media/chart.jpg', altText: 'Usage growth chart' }]);
  assert.match(f.events[0].scoring, /about Northwind Labs/);
});
