// Connector test helpers: a connector context over PGlite without the HTTP app, and a fake HTTP JSON API.
import { createKeys } from '../../src/core/crypto.js';
import { buildContext } from '../../src/connectors/context.js';
import { registerConnector, settingKey } from '../../src/connectors/registry.js';
import { putSecret } from '../../src/core/secrets.js';
import { freshEngineDb } from '../engine/helpers.js';
import { Store } from '../../src/engine/store.js';

export const SECRET = 'test-secret-0123456789abcdef0123456789abcdef';

// ctx for one connector: { connector, settings (short names), secrets (short names), fetch, now, judge, request, wake, db }.
// Registers the connector's settings, writes the given settings and secrets, and returns { ctx, db, store, keys }.
export async function connectorContext({ connector, settings = {}, secrets = {}, fetch = async () => { throw new Error('no network in tests'); },
  now = () => new Date(), judge = null, request = null, wake = undefined, db: given = null, appUrl = 'http://127.0.0.1:3000', log = () => {} }) {
  registerConnector(connector);
  const db = given ?? (await freshEngineDb()).db;
  const keys = createKeys(SECRET);
  for (const [name, value] of Object.entries(settings)) {
    await db.query('INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [settingKey(connector.id, name), JSON.stringify(value)]);
  }
  for (const [name, value] of Object.entries(secrets)) await putSecret(db, keys, settingKey(connector.id, name), value, null);
  const store = new Store(db, { now });
  const ctx = await buildContext({ connector, db, keys, fetch, log, now, appUrl, store, judge: () => judge, request, wake });
  return { ctx, db, store, keys };
}

// A fake JSON API: routes { 'GET /path': (req) => body | [status, body] }; unmatched requests are 404. Records calls.
export function fakeApi(routes) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const u = new URL(url);
    const method = init.method ?? 'GET';
    const key = `${method} ${u.pathname}`;
    calls.push({ method, url: String(url), path: u.pathname, search: u.search, headers: init.headers ?? {}, body: init.body });
    const handler = routes[key] ?? routes[`${method} ${u.host}${u.pathname}`];
    if (!handler) return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404, headers: { 'Content-Type': 'application/json' } });
    const out = await handler({ url: u, init });
    const [status, body] = Array.isArray(out) && typeof out[0] === 'number' ? out : [200, out];
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  };
  return { fetch, calls };
}
