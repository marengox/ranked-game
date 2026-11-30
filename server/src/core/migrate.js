// Applies server/migrations/NNN_name.sql in order, each in its own transaction, under an advisory lock so two
// instances starting together do not race. Applied versions are recorded in schema_migrations.
import { readdir, readFile } from 'node:fs/promises';

const DIR = new URL('../../migrations/', import.meta.url);
const LOCK = 7428311;

export async function migrate(db, { log = () => {} } = {}) {
  const files = (await readdir(DIR)).filter((f) => /^\d{3}_[a-z0-9_]+\.sql$/.test(f)).sort();
  await db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
  const applied = [];
  for (const file of files) {
    const version = file.slice(0, -4);
    const sql = await readFile(new URL(file, DIR), 'utf8');
    const ran = await db.tx(async (t) => {
      await t.query('SELECT pg_advisory_xact_lock($1)', [LOCK]);
      const { rows } = await t.query('SELECT 1 FROM schema_migrations WHERE version = $1', [version]);
      if (rows.length) return false;
      await t.exec(sql);
      await t.query('INSERT INTO schema_migrations (version) VALUES ($1)', [version]);
      return true;
    });
    if (ran) {
      applied.push(version);
      log('migration_applied', { version });
    }
  }
  return applied;
}
