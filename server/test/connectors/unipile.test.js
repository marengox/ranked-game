// The Unipile connector through its context with a fake Unipile: the account status webhook (authentication, status
// mapping, unknown accounts), the account status webhook registration action, and the hosted shape the registry
// accepts.
import test from 'node:test';
import assert from 'node:assert/strict';
import unipileConnector from '../../src/connectors/unipile/index.js';
import { addConnector } from '../../src/connectors/registry.js';
import { saveConnection, userConnections } from '../../src/connectors/connections.js';
import { connectorContext, fakeApi } from './helpers.js';

const HOST = 'api8.unipile.example:13851';
const SETTINGS = { apiUrl: `https://${HOST}` };
const SECRETS = { apiKey: 'unipile-key', webhookSecret: 'hook-secret' };

async function withCleo(options = {}) {
  const env = await connectorContext({ connector: unipileConnector, settings: SETTINGS, secrets: SECRETS, ...options });
  const { rows } = await env.db.query("SELECT u.id FROM users u WHERE u.email = 'cleo@northwind.example'");
  const userId = rows[0].id;
  await saveConnection(env.db, env.keys, { connector: 'unipile', userId, profile: { externalId: 'acc-cleo', label: 'Cleo Nakamura' } });
  const status = async () => (await userConnections(env.db, userId)).find((c) => c.connector === 'unipile');
  return { ...env, userId, status };
}

const hook = (ctx, body, headers = { 'unipile-auth': 'hook-secret' }) =>
  unipileConnector.webhook.handle(ctx, { headers }, Buffer.from(JSON.stringify(body)), { path: 'accounts' });
const event = (message, account = 'acc-cleo') => ({ AccountStatus: { account_id: account, account_type: 'LINKEDIN', message } });

test('account status webhook: authenticated, maps statuses onto the player connection, ignores the rest', async () => {
  const { ctx, status } = await withCleo();
  await assert.rejects(hook(ctx, event('CREDENTIALS'), {}), { status: 401 });
  await assert.rejects(hook(ctx, event('CREDENTIALS'), { 'unipile-auth': 'hook-secreT' }), { status: 401 });

  assert.equal((await hook(ctx, event('CONNECTING'))).body.ignored, true);
  assert.equal((await status()).status, 'connected');
  assert.equal((await hook(ctx, event('CREDENTIALS', 'acc-someone-else'))).body.ignored, true);

  for (const message of ['CREDENTIALS', 'ERROR', 'STOPPED', 'PERMISSIONS', 'DELETED']) {
    assert.deepEqual((await hook(ctx, event(message))).body, { ok: true });
    const conn = await status();
    assert.equal(conn.status, 'error', message);
    assert.match(conn.lastError, /connect LinkedIn/, message);
    await hook(ctx, event('OK'));
    assert.deepEqual([(await status()).status, (await status()).lastError], ['connected', null]);
  }
  assert.ok((await status()).lastSyncAt);
  assert.equal(await unipileConnector.webhook.handle(ctx, { headers: {} }, Buffer.from('{}'), { path: 'elsewhere' }), null);
});

test('account status webhook needs the webhook secret set', async () => {
  const { ctx } = await connectorContext({ connector: unipileConnector, settings: SETTINGS, secrets: { apiKey: 'unipile-key' } });
  await assert.rejects(hook(ctx, event('CREDENTIALS')), { status: 503 });
});

test('register the account status webhook once, with the Unipile-Auth header', async () => {
  const hooks = [];
  const api = fakeApi({
    [`GET ${HOST}/api/v1/webhooks`]: () => ({ object: 'WebhookList', items: hooks.map((h, i) => ({ id: `wh-${i}`, ...h })) }),
    [`POST ${HOST}/api/v1/webhooks`]: ({ init }) => { hooks.push(JSON.parse(init.body)); return { object: 'WebhookCreated', webhook_id: 'wh-0' }; },
  });
  const { ctx } = await connectorContext({ connector: unipileConnector, settings: SETTINGS, secrets: SECRETS, fetch: api.fetch });
  const run = () => unipileConnector.actions.registerWebhook.run(ctx, {});
  assert.match((await run()).detail, /^Registered: http:\/\/127\.0\.0\.1:3000\/hooks\/unipile\/accounts$/);
  assert.match((await run()).detail, /^Already registered/);
  assert.equal(hooks.length, 1);
  assert.equal(hooks[0].source, 'account_status');
  assert.deepEqual(hooks[0].headers.find((h) => h.key === 'Unipile-Auth'), { key: 'Unipile-Auth', value: 'hook-secret' });
  assert.ok(api.calls.every((c) => c.headers['X-API-KEY'] === 'unipile-key'));
});

test('linking reads the account back and refuses anything but LinkedIn; disconnect tolerates a gone account', async () => {
  const api = fakeApi({
    [`GET ${HOST}/api/v1/accounts/acc-wa`]: () => ({ object: 'Account', type: 'WHATSAPP', id: 'acc-wa', name: 'Phone' }),
    [`GET ${HOST}/api/v1/accounts/acc-down`]: () => [503, { title: 'Service unavailable' }],
    [`DELETE ${HOST}/api/v1/accounts/acc-gone`]: () => [404, { title: 'Not found' }],
  });
  const { ctx } = await connectorContext({ connector: unipileConnector, settings: SETTINGS, secrets: SECRETS, fetch: api.fetch });
  const complete = (payload) => unipileConnector.user.complete(ctx, payload);
  assert.equal(await complete({ status: 'CREATION_FAIL', account_id: 'acc-wa' }), null);
  await assert.rejects(complete({ status: 'CREATION_SUCCESS', account_id: 'acc-wa' }), { message: /Only LinkedIn/, transient: false });
  await assert.rejects(complete({ status: 'CREATION_SUCCESS', account_id: 'acc-down' }), { transient: true });
  await unipileConnector.user.disconnect(ctx, { externalId: 'acc-gone' });
});

test('the registry accepts hosted connectors with link and complete, and refuses incomplete ones', () => {
  const health = async () => ({ ok: true });
  assert.throws(() => addConnector({ id: 'hostedbad', label: 'Bad', health, user: { kind: 'hosted', link: async () => ({}) } }), /hosted needs link/);
  assert.throws(() => addConnector({ id: 'kindbad', label: 'Bad', health, user: { kind: 'magic' } }), /oauth, identity or hosted/);
  assert.equal(addConnector({ id: 'hostedok', label: 'Fine', health, user: { kind: 'hosted', link: async () => ({ url: 'https://x.example' }), complete: async () => null } }).id, 'hostedok');
});
