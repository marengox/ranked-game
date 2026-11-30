// Sessions: a random token in an HttpOnly cookie; only its SHA-256 is stored. Sliding 30-day expiry.
import { randomToken, sha256 } from './crypto.js';

export const SESSION_COOKIE = 'ranked_session';
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const TOUCH_AFTER_MS = 10 * 60 * 1000;

export async function createSession(q, userId) {
  const token = randomToken(32);
  await q.query('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES ($1, $2, $3)', [sha256(token), userId, new Date(Date.now() + SESSION_TTL_MS)]);
  return token;
}

// The signed-in user for a session token, or null (unknown, expired, or the user is disabled).
export async function readSession(db, token) {
  if (!token || token.length > 200) return null;
  const hash = sha256(token);
  const { rows } = await db.query(
    `SELECT u.id, u.email, u.name, u.avatar_url, u.role, s.last_seen_at
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.id_hash = $1 AND s.expires_at > now() AND u.status = 'active'`,
    [hash],
  );
  if (!rows.length) return null;
  const row = rows[0];
  if (Date.now() - new Date(row.last_seen_at).getTime() > TOUCH_AFTER_MS) {
    await db.query('UPDATE sessions SET last_seen_at = now(), expires_at = $2 WHERE id_hash = $1', [hash, new Date(Date.now() + SESSION_TTL_MS)]);
  }
  return { id: row.id, email: row.email, name: row.name, avatarUrl: row.avatar_url, role: row.role };
}

export async function deleteSession(db, token) {
  if (token) await db.query('DELETE FROM sessions WHERE id_hash = $1', [sha256(token)]);
}

export async function pruneExpired(db) {
  await db.query('DELETE FROM sessions WHERE expires_at < now()');
  await db.query("DELETE FROM setup_tokens WHERE expires_at < now() - interval '7 days'");
}
