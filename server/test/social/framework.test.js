// The X and LinkedIn connectors through the real connector framework: discovery, settings and secrets in Postgres,
// identity links and OAuth connections from connections.js, the context from context.js. Fake APIs only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { connectorContext } from '../connectors/helpers.js';
import { loadConnectors, settingKey } from '../../src/connectors/registry.js';
import { linkIdentity, saveOAuthConnection } from '../../src/connectors/connections.js';
import { authorizeUrl, oauthScopes } from '../../src/connectors/oauth.js';
import { SETTINGS } from '../../src/core/settings.js';
import { SECRETS } from '../../src/core/secrets.js';
import x from '../../src/connectors/x/index.js';
import linkedin from '../../src/connectors/linkedin/index.js';
import { xPage, liPage, post, response, ruling, START, NOW } from './harness.js';

const userOf = async (db, player) => (await db.query('SELECT user_id FROM players WHERE id = $1', [player])).rows[0].user_id;
const ledger = async (db) => (await db.query("SELECT * FROM ledger WHERE kind = 'social' ORDER BY event_at")).rows;

test('discovery finds x and linkedin (not the shared social folder) and registers their settings and secrets', async () => {
  const ids = (await loadConnectors()).map((c) => c.id);
  assert.ok(ids.includes('x') && ids.includes('linkedin'));
  assert.ok(!ids.includes('social'));
  assert.ok(ids.indexOf('x') < ids.indexOf('linkedin'));
  for (const key of ['connectors.x.enabled', 'connectors.x.timeoutMs', 'connectors.linkedin.mode', 'connectors.linkedin.apiVersion', 'connectors.linkedin.clientId']) assert.ok(SETTINGS[key], key);
  for (const key of ['connectors.x.bearerToken', 'connectors.linkedin.clientSecret']) assert.ok(SECRETS[key], key);
  assert.equal(settingKey('x', 'bearerToken'), 'connectors.x.bearerToken');
});

test('a player who links their X handle on the dashboard gets their post scored as a social event', async (t) => {
  const clock = { at: new Date(START) };
  const calls = [];
  let rows = [];
  const fetch = async (url, init) => {
    const u = new URL(url);
    calls.push({ u, init });
    if (u.pathname === '/2/users/by/username/ada_builds') return response({ data: { id: '42', username: 'ada_builds' } });
    if (u.pathname === '/2/users/42/tweets') return response(xPage(rows));
    return response({}, 404);
  };
  const judged = [];
  const { ctx, db } = await connectorContext({ connector: x, secrets: { bearerToken: 'fw-x-token' }, fetch, now: () => clock.at,
    judge: { evaluateEvent: async (event) => { judged.push(event); return ruling({ tier: 'moderate', points: 5 }); } } });
  t.after(() => db.close());
  const ada = await userOf(db, 'ada');
  await linkIdentity(db, { connector: 'x', field: 'x', userId: ada, value: '@ada_builds' });
  const handler = x.sources(ctx).x;
  assert.deepEqual(await handler({}, { key: 'x:scan' }), {});
  rows = [{ id: '7', text: 'Northwind Labs just shipped its public beta', created_at: '2026-11-18T03:00:00Z', author_id: '42', conversation_id: '7' }];
  clock.at = new Date(NOW);
  assert.deepEqual(await handler({}, { key: 'x:scan' }), {});
  assert.equal(judged.length, 1);
  assert.equal(judged[0].player, 'ada');
  const awards = await ledger(db);
  assert.equal(awards.length, 1);
  assert.equal(awards[0].player, 'ada');
  assert.equal(Number(awards[0].points), 5);
  assert.equal(JSON.parse(awards[0].note).url, 'https://x.com/i/web/status/7');
  assert.ok(calls.every((c) => c.init.headers.Authorization === 'Bearer fw-x-token'));
  assert.equal(calls.filter((c) => c.u.pathname.startsWith('/2/users/by/')).length, 1, 'the handle lookup is cached in connector state');
  const conn = (await db.query("SELECT last_sync_at, last_error FROM connections WHERE connector = 'x' AND user_id = $1", [ada])).rows[0];
  assert.ok(conn.last_sync_at);
  assert.equal(conn.last_error, null);
  assert.equal((await x.health(ctx)).ok, true);
});

test('a player who connects LinkedIn gets their post scored, read with their own decrypted token', async (t) => {
  const clock = { at: new Date(START) };
  const seen = [];
  let elements = [];
  const fetch = async (url, init) => {
    seen.push(init.headers);
    return response(new URL(url).pathname === '/rest/posts' ? liPage(elements) : {}, new URL(url).pathname === '/rest/posts' ? 200 : 404);
  };
  const { ctx, db, keys } = await connectorContext({ connector: linkedin, settings: { apiVersion: '202609', clientId: 'li-client' },
    secrets: { clientSecret: 'li-secret' }, fetch, now: () => clock.at, judge: { evaluateEvent: async () => ruling() } });
  t.after(() => db.close());
  const ben = await userOf(db, 'ben');
  await saveOAuthConnection(db, keys, { connector: 'linkedin', userId: ben, scopes: ['openid', 'profile', 'r_member_social'],
    tokens: { access_token: 'fw-ben-token', expires_at: Date.parse('2027-01-15T00:00:00Z') }, profile: { externalId: 'urn:li:person:ben1', label: 'Ben' } });
  const handler = linkedin.sources(ctx).linkedin;
  await handler({}, { key: 'linkedin:scan' });
  elements = [post(5, 'Northwind Labs is hiring engineers', '2026-11-18T02:00:00Z', { author: 'urn:li:person:ben1' })];
  clock.at = new Date(NOW);
  await handler({}, { key: 'linkedin:scan' });
  const awards = await ledger(db);
  assert.equal(awards.length, 1);
  assert.equal(awards[0].player, 'ben');
  assert.equal(JSON.parse(awards[0].note).source, 'linkedin');
  assert.ok(seen.every((h) => h.Authorization === 'Bearer fw-ben-token'));
  assert.equal((await linkedin.health(ctx)).ok, true);
});

test('LinkedIn OAuth asks for the scopes of the selected mode, without PKCE', async (t) => {
  const posts = await connectorContext({ connector: linkedin, settings: { clientId: 'li-client' } });
  t.after(() => posts.db.close());
  assert.deepEqual(await oauthScopes(linkedin, posts.ctx), ['openid', 'profile', 'r_member_social']);
  const portability = await connectorContext({ connector: linkedin, settings: { mode: 'portability' } });
  t.after(() => portability.db.close());
  assert.deepEqual(await oauthScopes(linkedin, portability.ctx), ['r_dma_portability_3rd_party']);
  const { url } = authorizeUrl(linkedin.user, { clientId: 'li-client', redirectUri: posts.ctx.callbackUrl, scopes: await oauthScopes(linkedin, posts.ctx) });
  const u = new URL(url);
  assert.equal(u.origin + u.pathname, 'https://www.linkedin.com/oauth/v2/authorization');
  assert.equal(u.searchParams.get('scope'), 'openid profile r_member_social');
  assert.equal(u.searchParams.get('redirect_uri'), 'http://127.0.0.1:3000/connect/linkedin/callback');
  assert.equal(u.searchParams.get('code_challenge'), null);
});
