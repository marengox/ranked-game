// First run and recovery. A setup link (/setup?token=...) lets whoever holds it configure the company and sign-in,
// and signing in through it makes that person an admin. Boot prints one while there is no admin; the CLI prints one
// on demand (recovery). Issuing a link revokes earlier unused ones.
import { randomToken, sha256 } from './crypto.js';

export const SETUP_TTL_MS = 24 * 60 * 60 * 1000;

export async function isSetupComplete(q) {
  const { rows } = await q.query("SELECT 1 FROM users WHERE role = 'admin' AND status = 'active' LIMIT 1");
  return rows.length > 0;
}

export async function issueSetupToken(db) {
  const token = randomToken(24);
  await db.tx(async (t) => {
    await t.query('DELETE FROM setup_tokens WHERE used_at IS NULL');
    await t.query('INSERT INTO setup_tokens (token_hash, expires_at) VALUES ($1, $2)', [sha256(token), new Date(Date.now() + SETUP_TTL_MS)]);
  });
  return token;
}

export async function checkSetupToken(q, token) {
  if (typeof token !== 'string' || !token || token.length > 200) return false;
  const { rows } = await q.query('SELECT 1 FROM setup_tokens WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()', [sha256(token)]);
  return rows.length > 0;
}

// Marks the token used, atomically. False when it was already used, expired or unknown.
export async function consumeSetupToken(q, token) {
  if (typeof token !== 'string' || !token) return false;
  const { rows } = await q.query(
    'UPDATE setup_tokens SET used_at = now() WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now() RETURNING token_hash',
    [sha256(token)],
  );
  return rows.length > 0;
}

export const setupUrl = (appUrl, token) => `${appUrl}/setup?token=${encodeURIComponent(token)}`;
