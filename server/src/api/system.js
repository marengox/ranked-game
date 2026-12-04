// Admin API for the System page: version, health, migrations, and the state of background work (the processing head,
// source jobs, judge queues). API tokens are in api/tokens.js.
import { readFileSync, readdirSync } from 'node:fs';
import { loadJudges } from '../engine/judge-runner.js';
import { readLatency } from '../admin/latency.js';

const VERSION = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version;
const MIGRATIONS = readdirSync(new URL('../../migrations/', import.meta.url)).filter((f) => /^\d{3}_[a-z0-9_]+\.sql$/.test(f)).map((f) => f.slice(0, -4)).sort();
const STARTED = new Date();

const count = async (db, sql, args) => Number((await db.query(sql, args)).rows[0]?.n ?? 0);

export async function systemState({ db, keys, fetch, log }) {
  const t0 = performance.now();
  await db.query('SELECT 1');
  const dbMs = Math.round((performance.now() - t0) * 10) / 10;
  const applied = (await db.query('SELECT version, applied_at FROM schema_migrations ORDER BY version')).rows;
  const head = (await db.query('SELECT board_version, activity_version, published_version, lease_owner, lease_until, updated_at FROM processing_head WHERE id = 1')).rows[0] ?? null;
  const jobs = (await db.query(`SELECT key, requested, completed, attempts, retry_at, last_error, lease_owner, lease_until, updated_at FROM processing_jobs
    ORDER BY (requested > completed) DESC, (last_error IS NOT NULL) DESC, updated_at DESC LIMIT 50`)).rows
    .map((j) => ({ key: j.key, pending: Number(j.requested) > Number(j.completed), attempts: j.attempts, retryAt: j.retry_at, lastError: j.last_error, running: Boolean(j.lease_until && new Date(j.lease_until) > new Date()), updatedAt: j.updated_at }));
  const [pendingJobs, failingJobs, unjudgedPrs, scorePending, unjudgedSignals, claims, openDisputes] = await Promise.all([
    count(db, 'SELECT count(*) AS n FROM processing_jobs WHERE requested > completed'),
    count(db, 'SELECT count(*) AS n FROM processing_jobs WHERE last_error IS NOT NULL AND requested > completed'),
    count(db, 'SELECT count(*) AS n FROM prs WHERE size IS NULL AND NOT is_revert AND reverted_at IS NULL'),
    count(db, 'SELECT count(*) AS n FROM verdicts WHERE score_pending'),
    count(db, 'SELECT count(*) AS n FROM signals WHERE judged_at IS NULL'),
    count(db, 'SELECT count(*) AS n FROM judge_claims WHERE claimed_until > now()'),
    count(db, "SELECT count(*) AS n FROM disputes WHERE status = 'open'"),
  ]);
  let judges = { gate: false, score: false, judge: false };
  try {
    const loaded = await loadJudges({ db, keys, fetch, log });
    if (loaded) judges = await loaded.runner.available();
  } catch { /* reported as not configured */ }
  return {
    version: VERSION, node: process.version, startedAt: STARTED.toISOString(), uptimeSeconds: Math.round(process.uptime()),
    health: { database: { ok: true, kind: db.kind ?? null, latencyMs: dbMs }, judges },
    migrations: { applied: applied.map((m) => m.version), pending: MIGRATIONS.filter((m) => !applied.some((a) => a.version === m)) },
    processing: head ? {
      boardVersion: Number(head.board_version), activityVersion: Number(head.activity_version), publishedVersion: Number(head.published_version),
      leaseOwner: head.lease_owner, leaseUntil: head.lease_until, updatedAt: head.updated_at,
    } : null,
    queues: { pendingJobs, failingJobs, unjudgedPrs, scorePending, unjudgedSignals, activeClaims: claims, openDisputes },
    jobs,
  };
}

export const systemRoutes = [
  { method: 'GET', path: '/api/admin/system', auth: 'admin', handler: (ctx) => systemState(ctx) },
  { method: 'GET', path: '/api/admin/latency', auth: 'admin', handler: (ctx) => readLatency(ctx.db, { window: ctx.url.searchParams.get('window') ?? undefined }) },
];
