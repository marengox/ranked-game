// Members: who may sign in, with which role. People join by invite, by an allowed email domain, or through a setup
// link (which makes them admin). There is always at least one active admin.
import { audit } from './audit.js';
import { readSettings, ValidationError } from './settings.js';
import { consumeSetupToken } from './setup.js';
import { sha256 } from './crypto.js';

export class Conflict extends Error {}
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,253}\.[^\s@]{2,63}$/;
const ROLES = ['admin', 'member'];
const STATUSES = ['active', 'disabled'];

export const normalizeEmail = (email) => String(email ?? '').trim().toLowerCase();

// Adds a verified identity to a signed-in user (a member who signed in with Google verifies their GitHub account, so the
// connectors can trust the login). Refused when the account already belongs to someone else. Returns { ok } or { denied }.
export async function attachIdentity(db, user, { provider, subject, email = null }) {
  return db.tx(async (t) => {
    const owner = (await t.query('SELECT user_id FROM identities WHERE provider = $1 AND subject = $2', [provider, subject])).rows[0];
    if (owner && owner.user_id !== user.id) return { denied: 'already_connected' };
    if (!owner) {
      await t.query('INSERT INTO identities (provider, subject, user_id, email) VALUES ($1, $2, $3, $4)', [provider, subject, user.id, email ? normalizeEmail(email) : null]);
      await audit(t, user, 'identity.verified', user.email, { provider });
    }
    return { ok: true };
  });
}

// Signs a verified identity in. Returns { user } or { denied: 'not_invited' | 'disabled' | 'setup_link_invalid' }.
export async function signIn(db, { provider, subject, email, name = null, avatarUrl = null }, { setupToken = null } = {}) {
  email = normalizeEmail(email);
  if (!EMAIL.test(email)) return { denied: 'no_verified_email' };
  return db.tx(async (t) => {
    if (setupToken && !(await consumeSetupToken(t, setupToken))) return { denied: 'setup_link_invalid' };
    const claim = Boolean(setupToken);

    let { rows } = await t.query('SELECT u.* FROM identities i JOIN users u ON u.id = i.user_id WHERE i.provider = $1 AND i.subject = $2', [provider, subject]);
    if (!rows.length) ({ rows } = await t.query('SELECT * FROM users WHERE email = $1', [email]));
    let user = rows[0] ?? null;

    if (!user) {
      const settings = await readSettings(t);
      const invite = (await t.query('SELECT role FROM invites WHERE email = $1', [email])).rows[0];
      const domainOk = settings['access.allowedDomains'].includes(email.split('@')[1]);
      const role = claim ? 'admin' : invite?.role ?? (domainOk ? settings['access.defaultRole'] : null);
      if (!role) return { denied: 'not_invited' };
      user = (await t.query('INSERT INTO users (email, name, avatar_url, role) VALUES ($1, $2, $3, $4) RETURNING *', [email, name, avatarUrl, role])).rows[0];
      await t.query('DELETE FROM invites WHERE email = $1', [email]);
      await audit(t, user, 'user.joined', email, { via: claim ? 'setup_link' : invite ? 'invite' : 'domain', role, provider });
    } else if (claim) {
      user = (await t.query("UPDATE users SET role = 'admin', status = 'active' WHERE id = $1 RETURNING *", [user.id])).rows[0];
      await audit(t, user, 'user.promoted', email, { via: 'setup_link', provider });
    } else if (user.status !== 'active') {
      return { denied: 'disabled' };
    }

    if (claim) await t.query('UPDATE setup_tokens SET used_by = $1 WHERE token_hash = $2', [user.id, sha256(setupToken)]);
    await t.query(
      `INSERT INTO identities (provider, subject, user_id, email) VALUES ($1, $2, $3, $4)
       ON CONFLICT (provider, subject) DO UPDATE SET email = EXCLUDED.email`,
      [provider, subject, user.id, email],
    );
    user = (await t.query(
      'UPDATE users SET last_login_at = now(), name = COALESCE(name, $2), avatar_url = COALESCE($3, avatar_url) WHERE id = $1 RETURNING *',
      [user.id, name, avatarUrl],
    )).rows[0];
    return { user: { id: user.id, email: user.email, name: user.name, avatarUrl: user.avatar_url, role: user.role } };
  });
}

export async function listMembers(db) {
  const users = (await db.query(
    `SELECT u.id, u.email, u.name, u.avatar_url, u.role, u.status, u.created_at, u.last_login_at,
            COALESCE(array_agg(DISTINCT i.provider) FILTER (WHERE i.provider IS NOT NULL), '{}') AS providers
       FROM users u LEFT JOIN identities i ON i.user_id = u.id
      GROUP BY u.id ORDER BY u.created_at`,
  )).rows.map((u) => ({
    id: u.id, email: u.email, name: u.name, avatarUrl: u.avatar_url, role: u.role, status: u.status,
    createdAt: u.created_at, lastLoginAt: u.last_login_at, providers: u.providers,
  }));
  const invites = (await db.query('SELECT i.email, i.role, i.created_at, u.email AS invited_by FROM invites i LEFT JOIN users u ON u.id = i.invited_by ORDER BY i.created_at')).rows
    .map((i) => ({ email: i.email, role: i.role, createdAt: i.created_at, invitedBy: i.invited_by }));
  return { users, invites };
}

export async function inviteMember(db, { email, role = 'member' }, actor) {
  email = normalizeEmail(email);
  if (!EMAIL.test(email)) throw new ValidationError({ email: 'must be an email address' });
  if (!ROLES.includes(role)) throw new ValidationError({ role: `must be one of ${ROLES.join(', ')}` });
  await db.tx(async (t) => {
    if ((await t.query('SELECT 1 FROM users WHERE email = $1', [email])).rows.length) throw new Conflict(`${email} is already a member`);
    await t.query(
      'INSERT INTO invites (email, role, invited_by) VALUES ($1, $2, $3) ON CONFLICT (email) DO UPDATE SET role = EXCLUDED.role, invited_by = EXCLUDED.invited_by',
      [email, role, actor?.id ?? null],
    );
    await audit(t, actor, 'invite.create', email, { role });
  });
}

export async function revokeInvite(db, email, actor) {
  email = normalizeEmail(email);
  await db.tx(async (t) => {
    const { rows } = await t.query('DELETE FROM invites WHERE email = $1 RETURNING email', [email]);
    if (rows.length) await audit(t, actor, 'invite.revoke', email);
  });
}

// Changes a member's role or status. Refuses to leave the instance without an active admin.
export async function updateMember(db, id, { role, status }, actor) {
  const errors = {};
  if (role !== undefined && !ROLES.includes(role)) errors.role = `must be one of ${ROLES.join(', ')}`;
  if (status !== undefined && !STATUSES.includes(status)) errors.status = `must be one of ${STATUSES.join(', ')}`;
  if (role === undefined && status === undefined) errors.member = 'nothing to change';
  if (Object.keys(errors).length) throw new ValidationError(errors);
  return db.tx(async (t) => {
    const admins = (await t.query("SELECT id FROM users WHERE role = 'admin' AND status = 'active' FOR UPDATE")).rows.map((r) => r.id);
    const before = (await t.query('SELECT * FROM users WHERE id = $1', [Number(id)])).rows[0];
    if (!before) return null;
    const next = { role: role ?? before.role, status: status ?? before.status };
    const stillAdmin = next.role === 'admin' && next.status === 'active';
    if (admins.includes(before.id) && !stillAdmin && admins.length === 1) throw new Conflict('There must be at least one active admin');
    const after = (await t.query('UPDATE users SET role = $2, status = $3 WHERE id = $1 RETURNING id, email, role, status', [before.id, next.role, next.status])).rows[0];
    if (next.status === 'disabled') await t.query('DELETE FROM sessions WHERE user_id = $1', [before.id]);
    await audit(t, actor, 'user.update', before.email, { from: { role: before.role, status: before.status }, to: next });
    return after;
  });
}
