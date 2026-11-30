// The audit log: every admin change, never a secret value.
export async function audit(q, actor, action, target = null, details = {}) {
  await q.query('INSERT INTO audit_log (actor_id, actor_email, action, target, details) VALUES ($1, $2, $3, $4, $5)', [
    actor?.id ?? null, actor?.email ?? null, action, target, JSON.stringify(details),
  ]);
}

export async function readAudit(db, { before = null, limit = 50 } = {}) {
  const lim = Math.min(Math.max(Number(limit) || 50, 1), 200);
  const { rows } = before
    ? await db.query('SELECT id, at, actor_email, action, target, details FROM audit_log WHERE id < $1 ORDER BY id DESC LIMIT $2', [Number(before), lim])
    : await db.query('SELECT id, at, actor_email, action, target, details FROM audit_log ORDER BY id DESC LIMIT $1', [lim]);
  return { entries: rows, nextBefore: rows.length === lim ? rows.at(-1).id : null };
}
