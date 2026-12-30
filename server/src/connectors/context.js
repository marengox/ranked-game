// Builds the ctx a connector receives (see README.md): its own settings and secrets, the company, the engine's store
// and judge, players and identities, per-user connections with token refresh, work requests, the LP wake-up and small
// state.
import { readSettings } from '../core/settings.js';
import { revealSecret } from '../core/secrets.js';
import { PLAYERS } from '../engine/rules.js';
import { settingKey } from './registry.js';
import { listConnections, readConnection, updateTokens, markConnection } from './connections.js';
import { oauthClient, refreshTokens } from './oauth.js';

const REFRESH_MARGIN_MS = 60_000;

// Short-name settings and secrets of one connector.
export async function connectorConfig(db, keys, connector, { settings = null } = {}) {
  const values = settings ?? (await readSettings(db));
  const own = Object.fromEntries(Object.keys(connector.company?.settings ?? {}).map((name) => [name, values[settingKey(connector.id, name)]]));
  const secrets = {};
  for (const name of Object.keys(connector.company?.secrets ?? {})) {
    try { secrets[name] = await revealSecret(db, keys, settingKey(connector.id, name)); } catch { secrets[name] = null; }
  }
  return { settings: own, secrets, all: values };
}

export async function buildContext({ connector, db, keys, fetch = globalThis.fetch, log = () => {}, now = () => new Date(), appUrl = '', store = null,
  judge = () => null, request = null, wake = () => {}, settings = null }) {
  const config = await connectorConfig(db, keys, connector, { settings });
  const id = connector.id;
  const s = config.all;
  const domains = [...(s['access.allowedDomains'] ?? [])];
  const ctx = {
    id, connector, db, keys, fetch, now, appUrl,
    hookUrl: `${appUrl}/hooks/${id}`,
    callbackUrl: `${appUrl}/connect/${id}/callback`,
    log: (event, details = {}) => log(`connector_${id}_${event}`, details),
    settings: Object.freeze(config.settings),
    secrets: Object.freeze(config.secrets),
    company: Object.freeze({ name: s['company.name'] ?? '', description: s['company.description'] ?? '', timezone: s['company.timezone'] ?? 'UTC', domains }),
    store,
    get judge() { return typeof judge === 'function' ? judge() : judge; },
    players: () => PLAYERS,
    async identities(field) {
      const map = new Map();
      for (const p of PLAYERS) {
        const v = p.identities?.[field];
        for (const handle of Array.isArray(v) ? v : [v]) if (typeof handle === 'string' && handle) map.set(handle.toLowerCase(), p.id);
      }
      if (connector.user?.kind === 'identity' && connector.user.field === field) {
        const active = new Set(PLAYERS.map((p) => p.id));
        for (const c of await listConnections(db, id)) if (c.externalId && c.playerId && active.has(c.playerId)) map.set(c.externalId.toLowerCase(), c.playerId);
      }
      return map;
    },
    connections: () => listConnections(db, id),
    async connection(userId, connectionId) {
      const conn = await readConnection(db, keys, id, userId, connectionId);
      if (!conn) return null;
      let tokens = conn.tokens;
      if (tokens?.expires_at && tokens.expires_at - REFRESH_MARGIN_MS <= +now()) {
        try {
          const client = await oauthClient(connector, ctx);
          if (!client) throw new Error('The OAuth client is not configured');
          tokens = await refreshTokens(connector.user, client, tokens, fetch, +now());
          await updateTokens(db, keys, conn, tokens);
        } catch (error) {
          if (!error.transient) await markConnection(db, id, userId, { error: error.message }, conn.id);
          throw error;
        }
      }
      return { ...conn, tokens, accessToken: tokens?.access_token ?? null };
    },
    markConnection: (userId, result = {}, connectionId) => markConnection(db, id, userId, result, connectionId),
    // New awards landed: the engine publishes the LP update now rather than on its next poll.
    wake,
    async request(key, payload = {}, options = {}) {
      if (!request) throw new Error('The engine is not running');
      return request(key, payload, options);
    },
    state: {
      get: async (name) => ((await db.query('SELECT value FROM sync_state WHERE key = $1', [`connector:${id}:${name}`])).rows[0]?.value ?? null),
      set: async (name, value) => {
        await db.query(`INSERT INTO sync_state (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [`connector:${id}:${name}`, String(value)]);
      },
    },
  };
  return ctx;
}
