// Test harness: the real app on an ephemeral port over an in-memory PGlite, with a fake OAuth provider.
import http from 'node:http';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { fromPGlite } from '../src/core/db.js';
import { migrate } from '../src/core/migrate.js';
import { createKeys } from '../src/core/crypto.js';
import { loadConfig } from '../src/core/config.js';
import { createApp } from '../src/app.js';

export const SECRET = 'test-secret-0123456789abcdef0123456789abcdef';

export async function freshDb() {
  const db = fromPGlite(new PGlite());
  await migrate(db);
  return db;
}

// people: { code: { google?: {...userinfo}, github?: { user, emails } } }. The OAuth code doubles as the access token.
export function fakeProviders(people) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const u = new URL(url);
    calls.push(`${init.method ?? 'GET'} ${u.host}${u.pathname}`);
    const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    if (u.pathname === '/token' || u.pathname === '/login/oauth/access_token') {
      const code = new URLSearchParams(String(init.body)).get('code');
      // a secret that does not belong to the client, as Google answers it
      if (new URLSearchParams(String(init.body)).get('client_secret') === 'GOCSPX-mistyped') return json(401, { error: 'invalid_client', error_description: 'The provided client secret is invalid.' });
      return people[code] ? json(200, { access_token: code, token_type: 'bearer' }) : json(400, { error: 'bad_verification_code' });
    }
    const token = String(init.headers?.Authorization ?? '').replace('Bearer ', '');
    const person = people[token];
    if (!person) return json(401, { message: 'Bad credentials' });
    if (u.host === 'openidconnect.googleapis.com') return json(200, person.google);
    if (u.pathname === '/user') return json(200, person.github.user);
    if (u.pathname === '/user/emails') return json(200, person.github.emails);
    return json(404, {});
  };
  return { fetch, calls };
}

// fetch: replaces the fake OAuth provider as the app's outbound fetch (AI providers, connectors).
export async function startApp({ people = {}, env = {}, fetch: extraFetch = null } = {}) {
  const db = await freshDb();
  const server = http.createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const config = loadConfig({ APP_URL: base, APP_SECRET: SECRET, DATABASE_URL: 'pglite://memory', ...env });
  const keys = createKeys(config.secret);
  const webDir = await mkdtemp(join(tmpdir(), 'ranked-web-'));
  await writeFile(join(webDir, 'index.html'), '<!doctype html><title>Ranked</title><div id="root"></div>');
  // A built game (game/dist): its page and one content-hashed asset.
  const gameDir = await mkdtemp(join(tmpdir(), 'ranked-game-'));
  await writeFile(join(gameDir, 'index.html'), '<!doctype html><title>Ranked game</title><main id="hud"></main>');
  await mkdir(join(gameDir, 'assets'));
  await writeFile(join(gameDir, 'assets', 'index-abc123.js'), 'console.log("game")');
  const providers = fakeProviders(people);
  const logs = [];
  server.on('request', createApp({ db, config, keys, fetch: extraFetch ?? providers.fetch, webDir, gameDir, log: (event, details) => logs.push({ event, ...details }) }));

  // A browser-ish client: keeps its own cookies, never follows redirects.
  const client = () => {
    const jar = new Map();
    const request = async (method, path, { body, headers = {} } = {}) => {
      const res = await fetch(new URL(path, base), {
        method,
        redirect: 'manual',
        headers: {
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...(method !== 'GET' ? { Origin: base } : {}),
          ...(jar.size ? { Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') } : {}),
          ...headers,
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      for (const c of res.headers.getSetCookie()) {
        const [pair, ...attrs] = c.split(';');
        const [name, value] = pair.split('=');
        if (attrs.some((a) => a.trim() === 'Max-Age=0')) jar.delete(name);
        else jar.set(name, value);
      }
      const text = await res.text();
      let data = null;
      try { data = JSON.parse(text); } catch { data = text; }
      return { status: res.status, data, location: res.headers.get('location'), headers: res.headers };
    };
    // Runs the OAuth dance against the fake provider: start, then the provider's redirect back with `code`.
    const oauth = async (startPath, code) => {
      const start = await request('GET', startPath);
      if (start.status !== 302 || !start.location.startsWith('https://')) return start;
      const state = new URL(start.location).searchParams.get('state');
      const provider = startPath.split('/')[3].split('?')[0];
      return request('GET', `/auth/callback/${provider}?code=${encodeURIComponent(code)}&state=${state}`);
    };
    return { request, oauth, jar, get: (p) => request('GET', p), post: (p, b = {}) => request('POST', p, { body: b }), patch: (p, b) => request('PATCH', p, { body: b }), put: (p, b) => request('PUT', p, { body: b }), del: (p) => request('DELETE', p) };
  };

  return {
    base, db, keys, config, client, providers, logs,
    close: async () => {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
      await db.close();
    },
  };
}

export const googlePerson = (email, name, sub = email) => ({ google: { sub, email, email_verified: true, name, picture: null } });
export const githubPerson = (email, login, id) => ({ github: { user: { id, login, name: null, avatar_url: null }, emails: [{ email, primary: true, verified: true }] } });
