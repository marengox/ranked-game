// The HTTP app: routes, auth levels, error handling, and the web app. createApp() returns a node:http handler so
// tests can mount it on an ephemeral port.
import { fileURLToPath } from 'node:url';
import { HttpError, readJson, parseCookies, sameOrigin, SECURITY_HEADERS } from './http/util.js';
import { createStatic } from './http/static.js';
import { ValidationError } from './core/settings.js';
import { Conflict } from './core/users.js';
import { readSession, SESSION_COOKIE } from './core/sessions.js';
import { setupRoutes } from './api/setup.js';
import { authRoutes } from './api/auth.js';
import { meRoutes } from './api/me.js';
import { adminRoutes } from './api/admin.js';

const DEFAULT_WEB = fileURLToPath(new URL('../../web/dist/', import.meta.url));

function compile(routes) {
  return routes.map((route) => {
    const names = [];
    const pattern = route.path.replace(/:([a-z]+)/g, (_, name) => {
      names.push(name);
      return '([^/]+)';
    });
    return { ...route, regex: new RegExp(`^${pattern}$`), names };
  });
}

export function createApp({ db, config, keys, log = () => {}, fetch = globalThis.fetch, webDir = DEFAULT_WEB }) {
  const routes = compile([
    { method: 'GET', path: '/api/health', auth: 'none', handler: async (ctx) => { await ctx.db.query('SELECT 1'); return { ok: true }; } },
    ...setupRoutes, ...authRoutes, ...meRoutes, ...adminRoutes,
  ]);
  const serveStatic = createStatic(webDir);

  return async function handler(req, res) {
    const url = new URL(req.url, config.appUrl);
    const cookies = [];
    const send = (status, body, extra = {}) => {
      if (res.headersSent) return;
      res.writeHead(status, { ...SECURITY_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...(cookies.length ? { 'Set-Cookie': cookies } : {}), ...extra });
      res.end(JSON.stringify(body));
    };
    try {
      const method = req.method === 'HEAD' ? 'GET' : req.method;
      const isApi = url.pathname.startsWith('/api/') || url.pathname.startsWith('/auth/');
      if (!isApi) {
        if (method !== 'GET' || !(await serveStatic(url.pathname, res, SECURITY_HEADERS))) send(404, { error: { code: 'not_found', message: 'Not found' } });
        return;
      }
      let params = null;
      const route = routes.find((r) => {
        if (r.method !== method) return false;
        const m = r.regex.exec(url.pathname);
        if (!m) return false;
        params = Object.fromEntries(r.names.map((n, i) => [n, decodeURIComponent(m[i + 1])]));
        return true;
      });
      if (!route) throw new HttpError(404, 'not_found', 'Not found');
      if (method !== 'GET' && !sameOrigin(req, config.appUrl)) throw new HttpError(403, 'cross_origin', 'Cross-origin request refused');

      const parsedCookies = parseCookies(req.headers.cookie);
      const user = route.auth === 'none' ? null : await readSession(db, parsedCookies[SESSION_COOKIE]);
      if (route.auth !== 'none' && !user) throw new HttpError(401, 'signed_out', 'Sign in first');
      if (route.auth === 'admin' && user.role !== 'admin') throw new HttpError(403, 'admin_only', 'Admins only');

      let body;
      const ctx = {
        req, res, url, params, db, config, keys, log, fetch, user, cookies: parsedCookies,
        body: async () => (body ??= await readJson(req)),
        setCookie: (c) => cookies.push(c),
        redirect: (location) => {
          res.writeHead(302, { ...SECURITY_HEADERS, Location: location, 'Cache-Control': 'no-store', ...(cookies.length ? { 'Set-Cookie': cookies } : {}) });
          res.end();
        },
      };
      const result = await route.handler(ctx);
      if (!res.headersSent) send(200, result ?? { ok: true });
    } catch (error) {
      if (error instanceof HttpError) send(error.status, { error: { code: error.code, message: error.message, fields: error.fields } });
      else if (error instanceof ValidationError) send(400, { error: { code: 'invalid', message: error.message, fields: error.errors } });
      else if (error instanceof Conflict) send(409, { error: { code: 'conflict', message: error.message } });
      else {
        log('request_failed', { method: req.method, path: url.pathname, error: error.stack || String(error) });
        send(500, { error: { code: 'server_error', message: 'Something went wrong' } });
      }
    }
  };
}
