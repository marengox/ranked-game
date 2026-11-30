// Per-connector status: last successful run, last error, last health check, and the recent errors list.
const KEEP_ERRORS = 50;

export async function recordSuccess(db, id, at = new Date()) {
  await db.query(`INSERT INTO connectors (id, last_sync_at, updated_at) VALUES ($1, $2, $2)
    ON CONFLICT (id) DO UPDATE SET last_sync_at = EXCLUDED.last_sync_at, updated_at = EXCLUDED.updated_at`, [id, new Date(at)]);
}

export async function recordError(db, id, source, message, at = new Date()) {
  const text = String(message ?? 'error').slice(0, 1000);
  await db.query(`INSERT INTO connectors (id, last_error, last_error_at, updated_at) VALUES ($1, $2, $3, $3)
    ON CONFLICT (id) DO UPDATE SET last_error = EXCLUDED.last_error, last_error_at = EXCLUDED.last_error_at, updated_at = EXCLUDED.updated_at`, [id, text, new Date(at)]);
  await db.query('INSERT INTO connector_errors (connector, at, source, message) VALUES ($1, $2, $3, $4)', [id, new Date(at), source ?? null, text]);
  await db.query(`DELETE FROM connector_errors WHERE connector = $1 AND id NOT IN
    (SELECT id FROM connector_errors WHERE connector = $1 ORDER BY id DESC LIMIT ${KEEP_ERRORS})`, [id]);
}

export async function recordHealth(db, id, result, at = new Date()) {
  await db.query(`INSERT INTO connectors (id, health, health_at, updated_at) VALUES ($1, $2, $3, $3)
    ON CONFLICT (id) DO UPDATE SET health = EXCLUDED.health, health_at = EXCLUDED.health_at, updated_at = EXCLUDED.updated_at`, [id, JSON.stringify(result), new Date(at)]);
}

const iso = (v) => (v ? new Date(v).toISOString() : null);

// { [id]: { lastSyncAt, lastError, lastErrorAt, health, healthAt, errors: [{ at, source, message }] } }
export async function readStatus(db, ids, { errors = 10 } = {}) {
  const out = Object.fromEntries(ids.map((id) => [id, { lastSyncAt: null, lastError: null, lastErrorAt: null, health: null, healthAt: null, errors: [] }]));
  if (!ids.length) return out;
  const { rows } = await db.query('SELECT * FROM connectors WHERE id = ANY($1)', [ids]);
  for (const r of rows) Object.assign(out[r.id], { lastSyncAt: iso(r.last_sync_at), lastError: r.last_error, lastErrorAt: iso(r.last_error_at), health: r.health, healthAt: iso(r.health_at) });
  const recent = await db.query(`SELECT connector, at, source, message FROM (
      SELECT *, row_number() OVER (PARTITION BY connector ORDER BY id DESC) AS n FROM connector_errors WHERE connector = ANY($1)) e
    WHERE n <= $2 ORDER BY id DESC`, [ids, errors]);
  for (const r of recent.rows) out[r.connector].errors.push({ at: iso(r.at), source: r.source, message: r.message });
  return out;
}
