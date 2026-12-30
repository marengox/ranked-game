// Per-user connections: OAuth tokens (encrypted), a provider-held (hosted) account or a declared handle, one primary
// per user and connector, with independently authorized additional Gmail mailboxes.
import { googleTarget } from './google/accounts.js';
import { audit } from '../core/audit.js';
import { Conflict } from '../core/users.js';
import { ValidationError } from '../core/settings.js';

// Keep the existing associated data for primaries. Bind each extra grant to its own Google subject.
const aad = (connector, userId, primary, externalId) => `connection:${connector}:${userId}${primary ? '' : ':' + externalId}`;
const decryptTokens = (keys, r) => JSON.parse(keys.decrypt(r.tokens, aad(r.connector, r.user_id, r.is_primary, r.external_id)));
const target = 'connector = $1 AND user_id = $2 AND CASE WHEN $3::int IS NULL THEN is_primary ELSE id = $3 END';
const iso = (v) => (v ? new Date(v).toISOString() : null);

const view = (r) => ({
  id: r.id, primary: r.is_primary, userId: r.user_id, playerId: r.player_id ?? null, connector: r.connector, externalId: r.external_id, label: r.label,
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
  const { rows } = await db.query(`SELECT DISTINCT p.id, p.name FROM connections c
    JOIN players p ON p.user_id = c.user_id AND p.active
    JOIN settings s ON s.key = 'connectors.google.enabled' AND s.value = 'true'::jsonb
    WHERE c.connector = 'google' AND c.status = 'error' AND ($1::integer IS NULL OR c.user_id = $1)
      AND (c.is_primary OR NOT EXISTS (SELECT 1 FROM settings WHERE key = 'connectors.google.gmail' AND value = 'false'::jsonb))
      AND NOT EXISTS (SELECT 1 FROM settings WHERE key = 'connectors.google.auth' AND value = '"serviceAccount"'::jsonb)
    ORDER BY p.name, p.id`, [userId]);
  return rows;
}

export async function userConnections(db, userId) {
  const { rows } = await db.query(`${SELECT} WHERE c.user_id = $1 ORDER BY c.is_primary DESC, c.id`, [userId]);
  return rows.map(view);
}

// With decrypted tokens (null for identity connections).
export async function readConnection(db, keys, connector, userId, connectionId = null) {
  const { rows } = await db.query(`SELECT * FROM (${SELECT}) account WHERE ${target}`, [connector, userId, connectionId]);
  if (!rows.length) return null;
  const r = rows[0];
  return { ...view(r), tokens: r.tokens ? decryptTokens(keys, r) : null };
}

async function takenBy(q, connector, externalId, userId) {
  if (!externalId) return false;
  const { rows } = await q.query('SELECT user_id FROM connections WHERE connector = $1 AND lower(external_id) = lower($2) AND user_id <> $3', [connector, externalId, userId]);
  return rows.length > 0;
}

// An account the provider vouched for: OAuth (with tokens) or hosted (tokens null: the provider keeps the session).
export async function saveConnection(db, keys, { connector, userId, tokens = null, scopes = [], profile = {}, grant }, actor = null) {
  const externalId = profile.externalId ? String(profile.externalId) : null;
  return db.tx(async (t) => {
    if (await takenBy(t, connector, externalId, userId)) throw new Conflict('That account is already connected by someone else');
    let primary = true;
    if (connector === 'google') {
      const { rows } = await t.query(`SELECT * FROM connections WHERE user_id = $1 AND connector = 'google' FOR UPDATE`, [userId]);
      const target = googleTarget(rows, externalId, grant);
      primary = target.primary;
      // Google may return no new refresh token when renewing an existing consent.
      if (tokens && !tokens.refresh_token && target.existing?.tokens) {
        const old = decryptTokens(keys, target.existing);
        tokens = { ...tokens, refresh_token: old.refresh_token ?? null };
      }
    }
    const encrypted = tokens ? keys.encrypt(JSON.stringify(tokens), aad(connector, userId, primary, externalId)) : null;
    // A Google callback can only refresh the same subject on the same member. Unique indexes
    // arbitrate simultaneous connects by different members and concurrent first connections.
    const conflict = connector === 'google'
      ? '(connector, lower(external_id)) WHERE external_id IS NOT NULL'
      : '(user_id, connector) WHERE is_primary';
    const { rows } = await t.query(`INSERT INTO connections (user_id, connector, external_id, label, email, profile, tokens, scopes, is_primary)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      ON CONFLICT ${conflict} DO UPDATE SET external_id = EXCLUDED.external_id, label = EXCLUDED.label, email = EXCLUDED.email,
        profile = EXCLUDED.profile, tokens = EXCLUDED.tokens, scopes = EXCLUDED.scopes, status = 'connected', last_error = NULL, updated_at = now()
      WHERE connections.user_id = EXCLUDED.user_id AND connections.is_primary = EXCLUDED.is_primary RETURNING id`,
    [userId, connector, externalId, profile.label ?? profile.email ?? externalId, profile.email ?? null, JSON.stringify(profile.extra ?? {}),
      encrypted, JSON.stringify(scopes ?? []), primary]);
    if (!rows.length) throw new Conflict('That account is already connected by someone else');
    await audit(t, actor, 'connection.connect', connector, { user: userId, connection: rows[0].id, scopes });
  }).catch((error) => {
    if (error.code === '23505') throw new Conflict('That account is already connected');
    throw error;
  });
}

export async function updateTokens(db, keys, connection, tokens) {
  const { connector, userId, id, primary, externalId } = connection;
  await db.query(`UPDATE connections SET tokens = $4, status = 'connected', last_error = NULL, updated_at = now()
    WHERE connector = $1 AND user_id = $2 AND id = $3`,
  [connector, userId, id, keys.encrypt(JSON.stringify(tokens), aad(connector, userId, primary, externalId))]);
}

export async function markConnection(db, connector, userId, { error = null, syncedAt = null } = {}, connectionId = null) {
  await db.query(`UPDATE connections SET status = CASE WHEN $4::text IS NULL THEN 'connected' ELSE 'error' END,
    last_error = $4, last_sync_at = CASE WHEN $4 IS NULL THEN COALESCE($5, now()) ELSE last_sync_at END, updated_at = now()
    WHERE ${target}`, [connector, userId, connectionId, error ? String(error).slice(0, 500) : null, syncedAt ? new Date(syncedAt) : null]);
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
      ON CONFLICT (user_id, connector) WHERE is_primary DO UPDATE SET external_id = EXCLUDED.external_id, label = EXCLUDED.label, tokens = NULL, status = 'connected', last_error = NULL, updated_at = now()`,
    [userId, connector, handle]);
    await t.query('UPDATE players SET identities = identities || jsonb_build_object($2::text, $3::text), updated_at = now() WHERE user_id = $1', [userId, field, handle]);
    await audit(t, actor, 'connection.link', connector, { user: userId, value: handle });
    return handle;
  });
}

export async function disconnect(db, { connector, field = null, userId, connectionId = null }, actor = null) {
  return db.tx(async (t) => {
    const { rows } = await t.query(`DELETE FROM connections WHERE ${target} RETURNING id, external_id`, [connector, userId, connectionId]);
    if (!rows.length) return false;
    if (field && rows[0].external_id) {
      await t.query('UPDATE players SET identities = identities - $2::text, updated_at = now() WHERE user_id = $1 AND lower(identities->>$2) = lower($3)', [userId, field, rows[0].external_id]);
    }
    await audit(t, actor, 'connection.disconnect', connector, { user: userId, connection: rows[0].id });
    return true;
  });
}
