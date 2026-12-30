// Connectors over HTTP: the admin page (configure, enable, test, actions, guided setup), the user's connected
// accounts (OAuth connect and callback, hosted login and its notify call, identity links, disconnect) and the
// webhook mount /hooks/<id>[/<sub>].
// The framework is described in server/src/connectors/README.md.
import { HttpError, cookie, readBody, SECURITY_HEADERS } from '../http/util.js';
import { readSettings, updateSettings, ValidationError } from '../core/settings.js';
import { listSecrets, putSecret, deleteSecret } from '../core/secrets.js';
import { readSession, SESSION_COOKIE } from '../core/sessions.js';
import { providerCredentials } from '../auth/providers.js';
import { audit } from '../core/audit.js';
import { engineFor } from '../engine/service.js';
import { loadConnectors, getConnector, settingKey, enabledKey } from '../connectors/registry.js';
import { readStatus, recordHealth, recordError } from '../connectors/status.js';
import { userConnections, saveConnection, readConnection, linkIdentity, disconnect } from '../connectors/connections.js';
import { canAddMailbox, googleAuthorization, googleConsent } from '../connectors/google/accounts.js';
import { hostedReady, hostedLink, hostedUser, completeHosted, releaseHosted } from '../connectors/hosted.js';
import { oauthClient, oauthScopes, authorizeUrl, exchangeCode, grantedScopes, ConnectError } from '../connectors/oauth.js';
import { randomToken } from '../core/crypto.js';
import { Conflict } from '../core/users.js';

const STATE_COOKIE = 'ranked_connect';
const SETUP_COOKIE = 'ranked_connector_setup';
const STATE_TTL_MS = 10 * 60 * 1000;
const HOOK_LIMIT = 1024 * 1024;

const engineOf = (ctx) => ctx.engine ?? engineFor(ctx);

async function known(id) {
  const connector = await getConnector(id);
  if (!connector) throw new HttpError(404, 'not_found', 'No such connector');
  return connector;
}

async function enabledOrThrow(ctx, id) {
  const connector = await known(id);
  if ((await readSettings(ctx.db))[enabledKey(id)] !== true) throw new HttpError(404, 'not_found', 'That connector is off');
  return connector;
}

const fieldView = (name, def, id) => ({
  name, key: settingKey(id, name), label: def.label ?? name, input: def.input ?? (typeof def.default === 'boolean' ? 'boolean' : Array.isArray(def.default) ? 'list' : 'text'),
  help: def.help ?? '', placeholder: def.placeholder ?? '', options: def.options ?? null, min: def.min ?? null, max: def.max ?? null, default: def.default,
});

async function adminView(ctx) {
  const connectors = await loadConnectors();
  const settings = await readSettings(ctx.db);
  const secrets = new Map((await listSecrets(ctx.db)).map((s) => [s.name, s]));
  const status = await readStatus(ctx.db, connectors.map((c) => c.id));
  const appUrl = ctx.config.appUrl;
  const counts = Object.fromEntries((await ctx.db.query('SELECT connector, count(DISTINCT user_id)::int AS n FROM connections GROUP BY connector')).rows.map((r) => [r.connector, r.n]));
  return {
    connectors: connectors.map((c) => ({
      id: c.id, label: c.label, description: c.description ?? '', docsUrl: c.docsUrl ?? `docs/connectors/${c.id}.md`, emits: c.emits ?? [],
      enabled: settings[enabledKey(c.id)] === true,
      fields: Object.entries(c.company?.settings ?? {}).map(([name, def]) => fieldView(name, def, c.id)),
      values: Object.fromEntries(Object.keys(c.company?.settings ?? {}).map((name) => [name, settings[settingKey(c.id, name)]])),
      secrets: Object.entries(c.company?.secrets ?? {}).map(([name, def]) => {
        const s = secrets.get(settingKey(c.id, name));
        return { name, label: def.label ?? name, help: def.help ?? '', multiline: Boolean(def.multiline), set: Boolean(s?.set), updatedAt: s?.updatedAt ?? null };
      }),
      user: c.user ? { kind: c.user.kind, label: c.user.label ?? c.user.provider ?? c.label, connected: counts[c.id] ?? 0 } : null,
      setup: {
        hookUrl: c.webhook ? `${appUrl}/hooks/${c.id}` : null,
        callbackUrl: c.user?.kind === 'oauth' ? `${appUrl}/connect/${c.id}/callback` : null,
        flow: c.setupFlow ? { label: c.setupFlow.label ?? 'Guided setup' } : null,
      },
      actions: Object.entries(c.actions ?? {}).map(([name, a]) => ({ name, label: a.label ?? name })),
      status: status[c.id],
    })),
  };
}

// Applies { enabled, settings, secrets } (short names) for one connector, audited, then reloads the engine's connectors.
async function applyConfig(ctx, connector, { enabled, settings, secrets } = {}, actor = ctx.user) {
  const patch = {};
  const errors = {};
  if (enabled !== undefined) patch[enabledKey(connector.id)] = enabled;
  if (settings !== undefined) {
    if (!settings || typeof settings !== 'object' || Array.isArray(settings)) throw new ValidationError({ settings: 'must be an object' });
    for (const [name, value] of Object.entries(settings)) {
      if (!connector.company?.settings?.[name]) errors[name] = 'is not a setting of this connector';
      else patch[settingKey(connector.id, name)] = value;
    }
  }
  if (secrets !== undefined && (!secrets || typeof secrets !== 'object' || Array.isArray(secrets))) throw new ValidationError({ secrets: 'must be an object' });
  for (const name of Object.keys(secrets ?? {})) if (!connector.company?.secrets?.[name]) errors[name] = 'is not a secret of this connector';
  if (Object.keys(errors).length) throw new ValidationError(errors);
  const changed = Object.keys(patch).length ? await updateSettings(ctx.db, patch, actor) : [];
  const secretChanges = [];
  for (const [name, value] of Object.entries(secrets ?? {})) {
    if (value === null || value === '') await deleteSecret(ctx.db, settingKey(connector.id, name), actor);
    else await putSecret(ctx.db, ctx.keys, settingKey(connector.id, name), value, actor);
    secretChanges.push(name);
  }
  if (changed.length || secretChanges.length) {
    await audit(ctx.db, actor, 'connector.update', connector.id, { settings: changed, secrets: secretChanges });
    await engineOf(ctx).reloadConnectors();
  }
  return { changed, secrets: secretChanges };
}

function validateHandle(userConfig, value) {
  if (typeof value !== 'string' || !value.trim()) throw new ValidationError({ value: 'is required' });
  const problem = userConfig.validate?.(value.trim());
  if (problem) throw new ValidationError({ value: problem });
}

async function currentUser(ctx) {
  return readSession(ctx.db, ctx.cookies[SESSION_COOKIE]);
}

const meView = async (ctx) => {
  const connectors = (await loadConnectors()).filter((c) => c.user);
  const settings = await readSettings(ctx.db);
  const mine = await userConnections(ctx.db, ctx.user.id);
  const signIns = new Set((await ctx.db.query('SELECT provider FROM identities WHERE user_id = $1', [ctx.user.id])).rows.map((r) => r.provider));
  const host = engineOf(ctx).connectors;
  const out = [];
  for (const c of connectors) {
    if (settings[enabledKey(c.id)] !== true) continue;
    const u = c.user;
    const cctx = await host.contextFor(c);
    const accounts = mine.filter((a) => a.connector === c.id).map(({ id, primary, externalId, label, email, scopes, status, lastSyncAt, lastError, connectedAt }) =>
      ({ id, primary, externalId, label, email, scopes, status, lastSyncAt, lastError, connectedAt }));
    const google = c.id === 'google' && cctx.settings.auth !== 'serviceAccount';
    out.push({
      id: c.id, label: c.label, description: c.description ?? '', kind: u.kind,
      provider: u.provider ?? c.label, field: u.field ?? null, fieldLabel: u.label ?? null, placeholder: u.placeholder ?? '',
      // Every member can type their own handle (X has no sign-in to prove it; GitHub sign-in may be off). Uniqueness is
      // still enforced: a handle another member or player holds is refused (linkIdentity).
      manualLink: u.kind === 'identity',
      fromSignIn: u.kind === 'identity' && u.fromSignIn && signIns.has(u.fromSignIn) ? u.fromSignIn : null,
      // Not signed in with that provider yet: verify the account there (/auth/login/<provider>?link=1), when it has a client.
      verify: u.kind === 'identity' && u.fromSignIn && !signIns.has(u.fromSignIn) && (await providerCredentials(ctx.db, ctx.keys, u.fromSignIn)) ? u.fromSignIn : null,
      scopes: u.kind === 'oauth' ? await oauthScopes(c, cctx) : [],
      ready: u.kind === 'oauth' ? Boolean(await oauthClient(c, cctx)) : u.kind === 'hosted' ? await hostedReady(c, cctx) : true,
      privacy: u.privacy ?? null,
      connection: accounts.find((a) => a.primary) ?? null,
      ...(google ? { accounts, canAdd: canAddMailbox(cctx.settings) } : {}),
    });
  }
  return { connections: out };
};

export const connectorRoutes = [
  // Admin
  { method: 'GET', path: '/api/admin/connectors', auth: 'admin', handler: adminView },
  {
    method: 'PATCH', path: '/api/admin/connectors/:id', auth: 'admin',
    async handler(ctx) {
      const connector = await known(ctx.params.id);
      const result = await applyConfig(ctx, connector, await ctx.body());
      return { ...result, ...(await adminView(ctx)) };
    },
  },
  {
    method: 'POST', path: '/api/admin/connectors/:id/players/:player', auth: 'admin',
    async handler(ctx) {
      const c = await enabledOrThrow(ctx, ctx.params.id);
      if (c.user?.kind !== 'identity') throw new HttpError(400, 'not_identity', 'This connector requires OAuth');
      const { value } = await ctx.body();
      validateHandle(c.user, value);
      const { rows } = await ctx.db.query('SELECT user_id FROM players WHERE id = $1', [ctx.params.player]);
      if (!rows[0]?.user_id) throw new ValidationError({ player: 'Choose a player linked to a member' });
      await linkIdentity(ctx.db, { connector: c.id, field: c.user.field, userId: rows[0].user_id, value }, ctx.user);
      return adminView(ctx);
    },
  },
  {
    method: 'POST', path: '/api/admin/connectors/:id/test', auth: 'admin',
    async handler(ctx) {
      const connector = await known(ctx.params.id);
      const cctx = await engineOf(ctx).connectors.contextFor(connector);
      let result;
      try {
        const r = await connector.health(cctx);
        result = { ok: Boolean(r?.ok), detail: String(r?.detail ?? '').slice(0, 1000) };
      } catch (error) {
        result = { ok: false, detail: String(error.message).slice(0, 1000) };
      }
      await recordHealth(ctx.db, connector.id, result);
      await audit(ctx.db, ctx.user, 'connector.test', connector.id, { ok: result.ok });
      return result;
    },
  },
  {
    method: 'POST', path: '/api/admin/connectors/:id/actions/:name', auth: 'admin',
    async handler(ctx) {
      const connector = await known(ctx.params.id);
      const action = Object.hasOwn(connector.actions ?? {}, ctx.params.name) ? connector.actions[ctx.params.name] : null;
      if (!action) throw new HttpError(404, 'not_found', 'No such action');
      const body = await ctx.body();
      const cctx = await engineOf(ctx).connectors.contextFor(connector);
      let result;
      try {
        result = { ok: true, ...(await action.run(cctx, body)) };
      } catch (error) {
        result = { ok: false, detail: String(error.message).slice(0, 1000) };
      }
      await audit(ctx.db, ctx.user, 'connector.action', connector.id, { action: ctx.params.name, ok: Boolean(result.ok) });
      return result;
    },
  },
  {
    method: 'GET', path: '/api/admin/connectors/:id/setup', auth: 'admin',
    async handler(ctx) {
      const connector = await known(ctx.params.id);
      if (!connector.setupFlow) throw new HttpError(404, 'not_found', 'This connector has no guided setup');
      const state = randomToken(16);
      const cctx = await engineOf(ctx).connectors.contextFor(connector);
      const start = await connector.setupFlow.start(cctx, { state, redirectUrl: `${ctx.config.appUrl}/connect/${connector.id}/setup`, query: Object.fromEntries(ctx.url.searchParams) });
      ctx.setCookie(cookie(SETUP_COOKIE, ctx.keys.sign({ id: connector.id, state, user: ctx.user.id }, STATE_TTL_MS), { maxAgeMs: STATE_TTL_MS, path: '/connect', secure: ctx.config.secure }));
      return { url: start.url, method: start.method ?? 'GET', fields: start.fields ?? {} };
    },
  },
  {
    method: 'GET', path: '/connect/:id/setup', auth: 'none',
    async handler(ctx) {
      const back = (q) => ctx.redirect(`/admin/connectors?${q}`);
      const user = await currentUser(ctx);
      if (!user) return ctx.redirect('/login');
      if (user.role !== 'admin') return ctx.redirect('/me');
      const connector = await getConnector(ctx.params.id);
      const saved = ctx.keys.verify(ctx.cookies[SETUP_COOKIE]);
      ctx.setCookie(cookie(SETUP_COOKIE, '', { maxAgeMs: 0, path: '/connect', secure: ctx.config.secure }));
      if (!connector?.setupFlow || !saved || saved.id !== connector.id || saved.user !== user.id || saved.state !== ctx.url.searchParams.get('state')) return back('error=setup_state');
      try {
        const cctx = await engineOf(ctx).connectors.contextFor(connector);
        const result = await connector.setupFlow.complete(cctx, Object.fromEntries(ctx.url.searchParams));
        await applyConfig(ctx, connector, { settings: result.settings ?? {}, secrets: result.secrets ?? {} }, user);
        await audit(ctx.db, user, 'connector.setup', connector.id, { detail: String(result.detail ?? '').slice(0, 200) });
        return back(`setup=${encodeURIComponent(connector.id)}`);
      } catch (error) {
        ctx.log('connector_setup_failed', { connector: connector.id, error: error.message });
        return back(`error=setup_failed&connector=${encodeURIComponent(connector.id)}`);
      }
    },
  },

  // The signed-in user's connected accounts
  { method: 'GET', path: '/api/me/connections', auth: 'user', handler: meView },
  {
    method: 'POST', path: '/api/me/connections/:id', auth: 'user',
    async handler(ctx) {
      const connector = await enabledOrThrow(ctx, ctx.params.id);
      const u = connector.user;
      if (u?.kind !== 'identity') throw new HttpError(400, 'not_identity', 'Connect this account with its sign-in button');
      const body = await ctx.body();
      let value = body.value;
      if (body.fromSignIn === true) {
        if (!u.fromSignIn || !u.resolve) throw new ValidationError({ fromSignIn: 'is not offered for this connector' });
        const { rows } = await ctx.db.query('SELECT subject, email FROM identities WHERE user_id = $1 AND provider = $2 ORDER BY created_at LIMIT 1', [ctx.user.id, u.fromSignIn]);
        if (!rows.length) throw new ValidationError({ fromSignIn: `you did not sign in with ${u.fromSignIn}` });
        const cctx = await engineOf(ctx).connectors.contextFor(connector);
        try { value = await u.resolve(cctx, rows[0]); } catch (error) { throw new HttpError(502, 'provider_error', `Could not read your account: ${error.message}`); }
      } else if (typeof value === 'string') {
        value = value.trim().replace(/^@/, ''); // stored without the @, as Admin > Players stores it
      }
      validateHandle(u, value);
      await linkIdentity(ctx.db, { connector: connector.id, field: u.field, userId: ctx.user.id, value }, ctx.user);
      return meView(ctx);
    },
  },
  {
    method: 'DELETE', path: '/api/me/connections/:id', auth: 'user',
    async handler(ctx) {
      const connector = await known(ctx.params.id);
      const selected = ctx.url.searchParams.get('connection');
      if (selected !== null && (connector.id !== 'google' || !/^[1-9]\d{0,9}$/.test(selected) || Number(selected) > 2147483647)) {
        throw new ValidationError({ connection: 'Choose a connected Google account' });
      }
      if (connector.user?.kind === 'hosted') {
        const connection = await readConnection(ctx.db, ctx.keys, connector.id, ctx.user.id);
        if (connection) await releaseHosted(connector, await engineOf(ctx).connectors.contextFor(connector), connection);
      }
      const removed = await disconnect(ctx.db, { connector: connector.id, field: connector.user?.kind === 'identity' ? connector.user.field : null,
        userId: ctx.user.id, connectionId: selected === null ? null : Number(selected) }, ctx.user);
      if (selected !== null && !removed) throw new HttpError(404, 'connection_changed', 'No such connected Google account');
      return meView(ctx);
    },
  },
  {
    method: 'GET', path: '/connect/:id', auth: 'none',
    async handler(ctx) {
      const user = await currentUser(ctx);
      if (!user) return ctx.redirect(`/login?next=${encodeURIComponent(ctx.url.pathname + ctx.url.search)}`);
      const connector = await getConnector(ctx.params.id);
      const settings = await readSettings(ctx.db);
      if (!connector || !['oauth', 'hosted'].includes(connector.user?.kind) || settings[enabledKey(connector.id)] !== true) return ctx.redirect('/me/connections?error=connector_unavailable');
      const cctx = await engineOf(ctx).connectors.contextFor(connector);
      if (connector.user.kind === 'hosted') {
        if (!(await hostedReady(connector, cctx))) return ctx.redirect('/me/connections?error=connector_not_configured');
        try {
          return ctx.redirect(await hostedLink(connector, cctx, { userId: user.id }));
        } catch (error) {
          ctx.log('connect_failed', { connector: connector.id, error: error.message });
          return ctx.redirect(`/me/connections?error=provider_error&connector=${encodeURIComponent(connector.id)}`);
        }
      }
      const client = await oauthClient(connector, cctx);
      if (!client) return ctx.redirect('/me/connections?error=connector_not_configured');
      let grant, auth = { user: connector.user, scopes: await oauthScopes(connector, cctx) };
      if (connector.id === 'google') {
        const accounts = (await userConnections(ctx.db, user.id)).filter((a) => a.connector === 'google');
        grant = googleConsent(cctx.settings, accounts, ctx.url.searchParams);
        if (!grant) return ctx.redirect('/me/connections?error=connection_changed&connector=google');
        auth = googleAuthorization(grant, connector.user, auth.scopes);
      }
      const { scopes } = auth;
      const { url, state, verifier } = authorizeUrl(auth.user, { clientId: client.clientId, redirectUri: cctx.callbackUrl, scopes });
      ctx.setCookie(cookie(STATE_COOKIE, ctx.keys.sign({ id: connector.id, state, verifier, user: user.id, scopes, grant }, STATE_TTL_MS), { maxAgeMs: STATE_TTL_MS, path: '/connect', secure: ctx.config.secure }));
      return ctx.redirect(url);
    },
  },
  {
    method: 'GET', path: '/connect/:id/callback', auth: 'none',
    async handler(ctx) {
      const fail = (code) => {
        ctx.setCookie(cookie(STATE_COOKIE, '', { maxAgeMs: 0, path: '/connect', secure: ctx.config.secure }));
        return ctx.redirect(`/me/connections?error=${encodeURIComponent(code)}&connector=${encodeURIComponent(ctx.params.id)}`);
      };
      const user = await currentUser(ctx);
      if (!user) return ctx.redirect('/login');
      const connector = await getConnector(ctx.params.id);
      if (!connector || connector.user?.kind !== 'oauth') return fail('connector_unavailable');
      const saved = ctx.keys.verify(ctx.cookies[STATE_COOKIE]);
      const state = ctx.url.searchParams.get('state');
      if (!saved || saved.id !== connector.id || saved.user !== user.id || !state || saved.state !== state) return fail('state_mismatch');
      if (ctx.url.searchParams.get('error')) return fail('cancelled');
      const code = ctx.url.searchParams.get('code');
      if (!code) return fail('cancelled');
      const cctx = await engineOf(ctx).connectors.contextFor(connector);
      const client = await oauthClient(connector, cctx);
      if (!client) return fail('connector_not_configured');
      if (connector.id === 'google' && (!saved.grant || (!saved.grant.primary && !canAddMailbox(cctx.settings)))) return fail('connection_changed');
      try {
        const tokens = await exchangeCode(connector.user, { ...client, redirectUri: cctx.callbackUrl, code, verifier: saved.verifier }, ctx.fetch);
        const profile = connector.user.profile ? await connector.user.profile(cctx, tokens) : {};
        await saveConnection(ctx.db, ctx.keys, { connector: connector.id, userId: user.id, grant: saved.grant, tokens, scopes: grantedScopes(tokens, saved.scopes ?? []), profile }, user);
      } catch (error) {
        ctx.log('connect_failed', { connector: connector.id, error: error.message });
        return fail(error instanceof ConnectError ? error.code : error instanceof Conflict ? 'already_connected' : 'provider_error');
      }
      ctx.setCookie(cookie(STATE_COOKIE, '', { maxAgeMs: 0, path: '/connect', secure: ctx.config.secure }));
      return ctx.redirect(`/me/connections?connected=${encodeURIComponent(connector.id)}`);
    },
  },

  // Hosted: the provider reports the linked account. No session; the signed state in the URL names the user.
  {
    method: 'POST', path: '/connect/:id/notify', auth: 'none', crossSite: true,
    async handler(ctx) {
      const connector = await getConnector(ctx.params.id);
      if (connector?.user?.kind !== 'hosted' || (await readSettings(ctx.db))[enabledKey(connector.id)] !== true) throw new HttpError(404, 'not_found', 'Not found');
      const userId = hostedUser(connector, ctx.keys, ctx.url.searchParams.get('state'));
      if (!userId) throw new HttpError(401, 'bad_state', 'Unknown or expired link');
      const payload = await ctx.body();
      const cctx = await engineOf(ctx).connectors.contextFor(connector);
      try {
        return { ok: true, linked: await completeHosted(connector, cctx, { userId, payload }) };
      } catch (error) {
        ctx.log('connect_failed', { connector: connector.id, error: error.message });
        // A transient failure answers 5xx so the provider calls again; anything else would fail again.
        if (error.transient) throw new HttpError(503, 'provider_unreachable', 'Try again later');
        await recordError(ctx.db, connector.id, 'connect', error instanceof Conflict ? 'An account was linked that another member already connected' : error.message).catch(() => {});
        return { ok: false, linked: false };
      }
    },
  },

  // Webhooks: raw body, no session, no same-origin check (the connector verifies the sender).
  ...['/hooks/:id', '/hooks/:id/:sub'].map((path) => ({
    method: 'POST', path, auth: 'none', crossSite: true,
    async handler(ctx) {
      const connector = await getConnector(ctx.params.id);
      if (!connector?.webhook) throw new HttpError(404, 'not_found', 'Not found');
      if ((await readSettings(ctx.db))[enabledKey(connector.id)] !== true) throw new HttpError(404, 'not_found', 'Not found');
      const body = await readBody(ctx.req, HOOK_LIMIT);
      let result;
      try {
        result = await engineOf(ctx).connectors.webhook(connector.id, ctx.req, body, ctx.params.sub ?? '');
      } catch (error) {
        const status = Number(error.status) || 500;
        if (status >= 500) ctx.log('webhook_failed', { connector: connector.id, error: error.message });
        throw new HttpError(status, status >= 500 ? 'webhook_failed' : 'webhook_refused', status >= 500 ? 'Webhook failed' : error.message);
      }
      if (!result) throw new HttpError(404, 'not_found', 'Not found');
      ctx.res.writeHead(result.status ?? 200, { ...SECURITY_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...(result.headers ?? {}) });
      ctx.res.end(JSON.stringify(result.body ?? { ok: true }));
      return undefined;
    },
  })),
];
