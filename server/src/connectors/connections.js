// Per-user connections: OAuth tokens (encrypted), a provider-held (hosted) account or a declared handle, one row per
// user and connector.
import { audit } from '../core/audit.js';
import { Conflict } from '../core/users.js';
import { ValidationError } from '../core/settings.js';

const aad = (connector, userId) => `connection:${connector}:${userId}`;
const iso = (v) => (v ? new Date(v).toISOString() : null);

const view = (r) => ({
  id: r.id, userId: r.user_id, playerId: r.player_id ?? null, connector: r.connector, externalId: r.external_id, label: r.label,
  email: r.email, profile: r.profile ?? {}, scopes: r.scopes ?? [], status: r.status, lastSyncAt: iso(r.last_sync_at),
  lastError: r.last_error, connectedAt: iso(r.created_at),
});

const SELECT = `SELECT c.*, p.id AS player_id FROM connections c LEFT JOIN players p ON p.user_id = c.user_id`;

export async function listConnections(db, connector) {
  const { rows } = await db.query(`${SELECT} WHERE c.connector = $1 ORDER BY c.id`, [connector]);
  return rows.map(view);
}

// The admin overview needs player names; personal endpoints expose only a flag for the signed-in user.
export async function googleWarnings(db, userId = null) {
  const { rows } = await db.query(`SELECT p.id, p.name FROM connections c
    JOIN players p ON p.user_id = c.user_id AND p.active
    JOIN settings s ON s.key = 'connectors.google.enabled' AND s.value = 'true'::jsonb
    WHERE c.connector = 'google' AND c.status = 'error' AND ($1::integer IS NULL OR c.user_id = $1)
      AND NOT EXISTS (SELECT 1 FROM settings WHERE key = 'connectors.google.auth' AND value = '"serviceAccount"'::jsonb)
    ORDER BY p.name, p.id`, [userId]);
  return rows;
}

export async function userConnections(db, userId) {
  const { rows } = await db.query(`${SELECT} WHERE c.user_id = $1 ORDER BY c.id`, [userId]);
  return rows.map(view);
}

// With decrypted tokens (null for identity connections).
export async function readConnection(db, keys, connector, userId) {
  const { rows } = await db.query(`${SELECT} WHERE c.connector = $1 AND c.user_id = $2`, [connector, userId]);
  if (!rows.length) return null;
  const r = rows[0];
  return { ...view(r), tokens: r.tokens ? JSON.parse(keys.decrypt(r.tokens, aad(connector, userId))) : null };
}

async function takenBy(q, connector, externalId, userId) {
  if (!externalId) return false;
  const { rows } = await q.query('SELECT user_id FROM connections WHERE connector = $1 AND lower(external_id) = lower($2) AND user_id <> $3', [connector, externalId, userId]);
  return rows.length > 0;
}

// An account the provider vouched for: OAuth (with tokens) or hosted (tokens null: the provider keeps the session).
export async function saveConnection(db, keys, { connector, userId, tokens = null, scopes = [], profile = {} }, actor = null) {
  const externalId = profile.externalId ? String(profile.externalId) : null;
  return db.tx(async (t) => {
    if (await takenBy(t, connector, externalId, userId)) throw new Conflict('That account is already connected by someone else');
    await t.query(`INSERT INTO connections (user_id, connector, external_id, label, email, profile, tokens, scopes, status, last_error, updated_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'connected', NULL, now())
      ON CONFLICT (user_id, connector) DO UPDATE SET external_id = EXCLUDED.external_id, label = EXCLUDED.label, email = EXCLUDED.email,
        profile = EXCLUDED.profile, tokens = EXCLUDED.tokens, scopes = EXCLUDED.scopes, status = 'connected', last_error = NULL, updated_at = now()`,
    [userId, connector, externalId, profile.label ?? profile.email ?? externalId, profile.email ?? null, JSON.stringify(profile.extra ?? {}),
      tokens ? keys.encrypt(JSON.stringify(tokens), aad(connector, userId)) : null, JSON.stringify(scopes ?? [])]);
    await audit(t, actor, 'connection.connect', connector, { user: userId, scopes });
  });
}

export async function updateTokens(db, keys, connector, userId, tokens) {
  await db.query('UPDATE connections SET tokens = $3, status = \'connected\', last_error = NULL, updated_at = now() WHERE connector = $1 AND user_id = $2',
    [connector, userId, keys.encrypt(JSON.stringify(tokens), aad(connector, userId))]);
}

export async function markConnection(db, connector, userId, { error = null, syncedAt = null } = {}) {
  if (error) {
    await db.query("UPDATE connections SET status = 'error', last_error = $3, updated_at = now() WHERE connector = $1 AND user_id = $2", [connector, userId, String(error).slice(0, 500)]);
  } else {
    await db.query("UPDATE connections SET status = 'connected', last_error = NULL, last_sync_at = COALESCE($3, now()), updated_at = now() WHERE connector = $1 AND user_id = $2", [connector, userId, syncedAt ? new Date(syncedAt) : null]);
  }
}

// A declared handle: stored as the connection's external id and mirrored into the user's player identities.
export async function linkIdentity(db, { connector, field, userId, value }, actor = null) {
  if (typeof value !== 'string' || !value.trim() || value.length > 200) throw new ValidationError({ value: 'is required' });
  const handle = value.trim();
  return db.tx(async (t) => {
    if (await takenBy(t, connector, handle, userId)) throw new Conflict('Someone else already linked that account');
    const { rows: others } = await t.query('SELECT id FROM players WHERE (user_id IS NULL OR user_id <> $1) AND lower(identities->>$2) = lower($3)', [userId, field, handle]);
    if (others.length) throw new Conflict('That account belongs to another player');
    await t.query(`INSERT INTO connections (user_id, connector, external_id, label, status, updated_at) VALUES ($1, $2, $3, $3, 'connected', now())
      ON CONFLICT (user_id, connector) DO UPDATE SET external_id = EXCLUDED.external_id, label = EXCLUDED.label, tokens = NULL, status = 'connected', last_error = NULL, updated_at = now()`,
    [userId, connector, handle]);
    await t.query('UPDATE players SET identities = identities || jsonb_build_object($2::text, $3::text), updated_at = now() WHERE user_id = $1', [userId, field, handle]);
    await audit(t, actor, 'connection.link', connector, { user: userId, value: handle });
    return handle;
  });
}

export async function disconnect(db, { connector, field = null, userId }, actor = null) {
  return db.tx(async (t) => {
    const { rows } = await t.query('DELETE FROM connections WHERE connector = $1 AND user_id = $2 RETURNING external_id', [connector, userId]);
    if (!rows.length) return false;
    if (field && rows[0].external_id) {
      await t.query('UPDATE players SET identities = identities - $2::text, updated_at = now() WHERE user_id = $1 AND lower(identities->>$2) = lower($3)', [userId, field, rows[0].external_id]);
    }
    await audit(t, actor, 'connection.disconnect', connector, { user: userId });
    return true;
  });
}
