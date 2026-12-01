// Encrypted secrets (OAuth client secrets now; AI keys and connector credentials in later phases).
// The API only ever reports whether a secret is set; the plaintext is read server-side with revealSecret().
import { audit } from './audit.js';
import { ValidationError } from './settings.js';

// The registry. Feature modules add their secrets with registerSecrets() at import time.
export const SECRETS = {
  'auth.google.clientSecret': { label: 'Google OAuth client secret' },
  'auth.github.clientSecret': { label: 'GitHub OAuth client secret' },
};

export function registerSecrets(defs) {
  for (const [name, def] of Object.entries(defs)) {
    if (SECRETS[name]) throw new Error(`secret ${name} is already registered`);
    SECRETS[name] = { label: def.label ?? name };
  }
}

const check = (name) => {
  if (!SECRETS[name]) throw new ValidationError({ [name]: 'is not a secret' });
};

export async function listSecrets(db) {
  const { rows } = await db.query('SELECT name, updated_at FROM secrets');
  const set = new Map(rows.map((r) => [r.name, r.updated_at]));
  return Object.entries(SECRETS).map(([name, def]) => ({ name, label: def.label, set: set.has(name), updatedAt: set.get(name) ?? null }));
}

export async function putSecret(db, keys, name, value, actor) {
  check(name);
  if (typeof value !== 'string' || !value.trim() || value.length > 16384) throw new ValidationError({ [name]: 'must be non-empty text up to 16 KB' });
  await db.tx(async (t) => {
    await t.query(
      `INSERT INTO secrets (name, ciphertext, updated_by) VALUES ($1, $2, $3)
       ON CONFLICT (name) DO UPDATE SET ciphertext = EXCLUDED.ciphertext, updated_at = now(), updated_by = EXCLUDED.updated_by`,
      [name, keys.encrypt(value.trim(), name), actor?.id ?? null],
    );
    await audit(t, actor, 'secret.set', name);
  });
}

export async function deleteSecret(db, name, actor, validateResult) {
  check(name);
  await db.tx(async (t) => {
    const { rows } = await t.query('DELETE FROM secrets WHERE name = $1 RETURNING name', [name]);
    if (validateResult) await validateResult(t);
    if (rows.length) await audit(t, actor, 'secret.delete', name);
  });
}

// Null when unset. Throws when the ciphertext cannot be decrypted (APP_SECRET changed).
export async function revealSecret(q, keys, name) {
  check(name);
  const { rows } = await q.query('SELECT ciphertext FROM secrets WHERE name = $1', [name]);
  return rows.length ? keys.decrypt(rows[0].ciphertext, name) : null;
}
