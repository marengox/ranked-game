// The database: Postgres through pg in production, PGlite (Postgres in WASM) for a trial and for tests.
// Both expose the same small interface: query(text, params) -> { rows }, exec(sql), tx(fn), close().
import { mkdir } from 'node:fs/promises';

export async function openDatabase(databaseUrl) {
  if (databaseUrl.startsWith('pglite://')) {
    const { PGlite } = await import('@electric-sql/pglite');
    const dir = databaseUrl.slice('pglite://'.length);
    const memory = !dir || dir === 'memory';
    if (!memory) await mkdir(dir, { recursive: true }); // PGlite does not create parent directories
    const pg = memory ? new PGlite() : new PGlite(dir);
    await pg.waitReady;
    return fromPGlite(pg);
  }
  const { default: pg } = await import('pg');
  const max = Number(process.env.PG_POOL_MAX ?? 25);
  if (!Number.isSafeInteger(max) || max < 1) throw new Error('PG_POOL_MAX must be a positive integer');
  return fromPool(new pg.Pool({ connectionString: databaseUrl, max }));
}

export function fromPGlite(pg) {
  const wrap = (q) => ({ query: (text, params) => q.query(text, params), exec: (sql) => q.exec(sql) });
  return {
    kind: 'pglite',
    ...wrap(pg),
    tx: (fn) => pg.transaction((t) => fn(wrap(t))),
    close: () => pg.close(),
  };
}

export function fromPool(pool) {
  return {
    kind: 'postgres',
    query: (text, params) => pool.query(text, params),
    exec: (sql) => pool.query(sql),
    async tx(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn({ query: (text, params) => client.query(text, params), exec: (sql) => client.query(sql) });
        await client.query('COMMIT');
        return result;
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        throw error;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}
