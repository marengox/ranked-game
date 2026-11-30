// Ported from the original social-credentials tests, plus the connector surface: per-member LinkedIn tokens, the
// Member Data Portability mode, profiles, handles and health. Fake APIs only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, post, liPage, response, ruling, START, NOW, x, linkedin } from './harness.js';

const changelog = (elements) => ({ elements, paging: { start: 0, count: 50, links: [] } });
const created = (n, text, at, extra = {}) => ({
  id: 1000 + n, activityId: `a-${n}`, owner: 'urn:li:person:ada1', actor: 'urn:li:person:ada1', resourceName: 'ugcPosts', method: 'CREATE',
  resourceId: encodeURIComponent(`urn:li:ugcPost:${n}`), capturedAt: Date.parse(at), processedAt: Date.parse(at) + 5000,
  activity: { id: `urn:li:ugcPost:${n}`, author: 'urn:li:person:ada1', lifecycleState: 'PUBLISHED', firstPublishedAt: Date.parse(at),
    specificContent: { 'com.linkedin.ugc.ShareContent': { shareCommentary: { text }, shareMediaCategory: 'NONE', media: [] } } },
  ...extra,
});

test('each player\'s LinkedIn posts are read with their own connection token', async (t) => {
  const seen = [];
  const f = await setup(t, { links: { linkedin: { ada: 'urn:li:person:ada1', ben: 'urn:li:person:ben1' } } });
  f.setRoute((u, { headers }) => {
    seen.push([u.searchParams.get('author'), headers.Authorization]);
    const ada = u.searchParams.get('author') === 'urn:li:person:ada1';
    return liPage([post(ada ? 1 : 2, 'Original work', undefined, { author: ada ? 'urn:li:person:ada1' : 'urn:li:person:ben1' })]);
  });
  f.marks.length = 0;
  const report = await f.sync();
  assert.equal(report.players.ada.linkedin.status, 'ready');
  assert.equal(report.players.ben.linkedin.status, 'ready');
  assert.deepEqual(seen.sort(), [
    ['urn:li:person:ada1', 'Bearer test-linkedin-token-ada'],
    ['urn:li:person:ben1', 'Bearer test-linkedin-token-ben'],
  ]);
  assert.doesNotMatch(JSON.stringify(report), /test-linkedin-token/);
  assert.equal((await f.ledger()).length, 2);
  assert.deepEqual(f.marks.map((m) => m.userId).sort(), [2, 3]);
});

test('activation keeps milliseconds: a LinkedIn post published earlier in the activation second is excluded', async (t) => {
  let judged = 0;
  const f = await setup(t, { links: { linkedin: { ada: 'urn:li:person:ada1' } }, judge: { evaluateEvent: async () => { judged++; return ruling(); } } });
  f.setRoute(() => liPage([post(1, 'A post before activation', '2026-11-17T23:59:59.900Z')]));
  await f.sync();
  assert.equal(judged, 0);
  assert.equal((await f.ledger()).length, 0);
});

test('a linked player\'s LinkedIn post becomes a scored social event in portability mode (member changelog)', async (t) => {
  const f = await setup(t, { links: { linkedin: { ada: 'urn:li:person:ada1' } }, settings: { mode: 'portability', apiVersion: '' } });
  f.setRoute((u) => {
    assert.equal(u.pathname, '/rest/memberChangeLogs');
    return changelog([
      created(1, 'Northwind shipped a new release', '2026-11-18T02:00:00Z'),
      created(2, 'A comment', '2026-11-18T02:10:00Z', { resourceName: 'socialActions/comments' }),
      created(3, 'Posted as a company page', '2026-11-18T02:20:00Z', { activity: { ...created(3, 'x', '2026-11-18T02:20:00Z').activity, author: 'urn:li:organization:5' } }),
      created(4, '', '2026-11-18T02:30:00Z', { activity: { ...created(4, '', '2026-11-18T02:30:00Z').activity, responseContext: { parent: 'urn:li:ugcPost:1' } } }),
      created(5, 'Deleted', '2026-11-18T02:40:00Z', { method: 'DELETE' }),
      created(6, 'Before consent', '2026-11-17T22:00:00Z'),
    ]);
  });
  await f.sync();
  const call = f.calls[0];
  assert.equal(call.options.headers['Linkedin-Version'], '202312');
  assert.equal(call.url.searchParams.get('q'), 'memberAndApplication');
  assert.equal(call.url.searchParams.get('startTime'), String(Date.parse(START)));
  const rows = await f.ledger();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].player, 'ada');
  assert.equal(Number(rows[0].points), 3);
  const note = JSON.parse(rows[0].note);
  assert.equal(note.source, 'linkedin');
  assert.equal(note.title, 'Northwind shipped a new release');
  assert.match(note.url, /^https:\/\/www\.linkedin\.com\/feed\/update\/urn%3Ali%3AugcPost%3A1\/$/);
  const s = await f.state();
  assert.equal(s.sources.linkedin.sinceId, String(Date.parse('2026-11-18T02:40:00Z') + 5000));
  f.calls.length = 0;
  await f.sync('2026-11-18T13:00:00Z');
  assert.equal(f.calls[0].url.searchParams.get('startTime'), s.sources.linkedin.sinceId);
  assert.equal((await f.ledger()).length, 1);
});

test('the LinkedIn profile hook names the member: userinfo for the Posts API, member authorizations for portability', async (t) => {
  const f = await setup(t, { links: { linkedin: { ada: 'urn:li:person:ada1' } } });
  f.setRoute((u) => (u.pathname === '/v2/userinfo' ? { sub: 'ada1', name: 'Ada', email: 'ada@northwind.example' }
    : { elements: [{ memberComplianceAuthorizationKey: { member: 'urn:li:person:ada1', developerApplication: 'urn:li:developerApplication:1' } }] }));
  const posts = await linkedin.user.profile(f.ctxFor(linkedin), { access_token: 'tok' });
  assert.deepEqual(posts, { externalId: 'urn:li:person:ada1', label: 'Ada', email: 'ada@northwind.example', name: 'Ada' });
  const portability = await linkedin.user.profile(f.ctxFor(linkedin, { settings: { mode: 'portability' } }), { access_token: 'tok' });
  assert.equal(portability.externalId, 'urn:li:person:ada1');
  assert.equal(f.calls.at(-1).options.headers.Authorization, 'Bearer tok');
  assert.deepEqual(linkedin.user.scopesFor(f.ctxFor(linkedin)), ['openid', 'profile', 'r_member_social']);
  assert.deepEqual(linkedin.user.scopesFor(f.ctxFor(linkedin, { settings: { mode: 'portability' } })), ['r_dma_portability_3rd_party']);
});

test('a connection without a member id asks the player to reconnect', async (t) => {
  const f = await setup(t, { links: { linkedin: { ada: 'not-a-urn' } } });
  await f.sync();
  assert.equal(f.calls.length, 0);
  assert.match((await f.state()).sources.linkedin.reason, /reconnect/);
});

test('X handles are validated, an unknown handle is reported, and a 402 says the read API is paid', async (t) => {
  assert.equal(x.user.validate('@ada_builds'), null);
  assert.match(x.user.validate('not a handle!'), /X handle/);
  const f = await setup(t, { links: { x: { ada: 'nobody_here' } } });
  assert.equal((await f.state()).sources.x.status, 'identity_unknown');
  assert.match((await f.state()).sources.x.reason, /@nobody_here/);
  const g = await setup(t);
  g.setRoute(() => response({}, 402));
  await g.sync();
  assert.equal((await g.state()).sources.x.status, 'permission_blocked');
  assert.match((await g.state()).sources.x.reason, /paid/);
});

test('health checks say what is missing and never need a player', async (t) => {
  const f = await setup(t);
  assert.match((await x.health(f.ctxFor(x, { secrets: { bearerToken: null } }))).detail, /paid/);
  const ok = await x.health(f.ctxFor(x));
  assert.equal(ok.ok, true);
  assert.match(ok.detail, /@ada_builds/);
  const li = await linkedin.health(f.ctxFor(linkedin, { settings: { clientId: '' } }));
  assert.equal(li.ok, false);
  assert.match(li.detail, /client ID/);
  const ready = await linkedin.health(f.ctxFor(linkedin, { settings: { clientId: 'client-1', apiVersion: '202609' } }));
  assert.equal(ready.ok, true);
});

test('the processing handlers retry later only when a player was busy or the judge deferred', async (t) => {
  const f = await setup(t);
  f.clock.at = new Date(NOW);
  const handler = x.sources(f.ctxFor(x)).x;
  assert.deepEqual(await handler({}, { key: 'x:scan' }), {});
  f.setJudge(null);
  f.setRoute(() => ({ data: [{ id: '1', text: 'Northwind news', created_at: '2026-11-18T01:00:00Z', author_id: '42', conversation_id: '1' }], meta: { result_count: 1 } }));
  const deferred = await x.sources(f.ctxFor(x)).x({}, { key: 'x:scan' });
  assert.ok(deferred.retryAt > NOW);
  assert.deepEqual(x.reconcile(), [['x:scan', {}]]);
  assert.deepEqual(linkedin.reconcile(), [['linkedin:scan', {}]]);
});
