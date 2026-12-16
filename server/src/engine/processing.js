// Durable processing seam: request work, publish committed state, and read safe activity.
// SQL revisions are committed with scores; polling is a wake-up optimization, not the queue.
import { randomUUID } from 'node:crypto';
import { PLAYERS, rulesVersion } from './rules.js';
import { dayOf } from './weeks.js';
import { CATALOG_TAG } from '../game/index.js';

// Changes with the live rules and the catalog, so a rule change republishes the board.
const boardTag = () => rulesVersion().slice(0, 8) + ':' + CATALOG_TAG;
const LEASE_MS = 25 * 60_000;
const safeDate = (v) => v ? new Date(v).toISOString() : null;
const backoff = (attempts) => Math.min(5 * 60_000, 1000 * 2 ** Math.min(attempts, 8));
const stamp = (now) => new Date(now()).toISOString();
const timed = async (log, stage, key, work) => {
  const started = performance.now();
  try { return await work(); }
  finally { log('ranked_stage', { stage, key, duration_ms: Math.round(performance.now() - started) }); }
};

export function processingConcurrency(env = process.env) {
  const raw = env.PROCESSING_CONCURRENCY;
  if (raw === undefined || raw === '') return 32;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 1) throw new Error('PROCESSING_CONCURRENCY must be a positive integer');
  return value;
}

export function createProcessing({ store, game = null, feed = null, handlers = {}, now = () => new Date(),
  log = () => {}, pollMs = 500, concurrency = processingConcurrency(), leaseMs = LEASE_MS,
  setInterval: every = setInterval, clearInterval: cancel = clearInterval } = {}) {
  if (!Number.isSafeInteger(concurrency) || concurrency < 1) throw new Error('Processing concurrency must be a positive integer');
  const owner = randomUUID();
  let closed = false, timer = null, initializing = null, initialized = false, publishing = null, claiming = null;
  const active = new Map();

  async function request(key, payload = {}, { receipt = null } = {}) {
    if (closed) throw new Error('Ranked processing is stopping');
    if (!handlers[key.split(':')[0]]) throw new Error('Unknown Ranked source');
    await store.tx(async (db) => {
      if (receipt) {
        const inserted = await db.query('INSERT INTO processing_receipts (id) VALUES ($1) ON CONFLICT DO NOTHING RETURNING id', [receipt]);
        if (!inserted.rows.length) return;
      }
      await db.query(`INSERT INTO processing_jobs (key, payload, retry_at, created_at, updated_at)
        VALUES ($1,$2,$3,$3,$3) ON CONFLICT (key) DO UPDATE SET payload = EXCLUDED.payload,
        requested = processing_jobs.requested + 1, retry_at = CASE WHEN processing_jobs.completed=processing_jobs.requested AND processing_jobs.lease_owner IS NULL
          THEN EXCLUDED.retry_at ELSE processing_jobs.retry_at END,
        updated_at = EXCLUDED.updated_at`, [key, JSON.stringify(payload), stamp(now)]);
    });
  }
  async function initialize() {
    if (initialized) return;
    initializing ??= (async () => {
      // A baseline is established before newly requested source work can score.
      if (feed?.seed && (!feed.needsSeed || await feed.needsSeed())) {
        // Cold installs may have historical LP but no materialized grants yet. Include
        // those derived rewards in the baseline rather than announcing them as new.
        await timed(log,'baseline_grants','baseline',() => game?.refreshGrants());
        await feed.seed({ now: now() });
      }
      initialized = true;
    })().finally(() => { initializing = null; });
    return initializing;
  }

  async function clock() {
    // Day closes must grant even when no source produced a score. A catalog/launch change also rechecks grants.
    const key = dayOf(now()) + ':' + boardTag() + ':' + (game?.launchWeek ?? '');
    await store.query(`UPDATE processing_head SET clock_key=$1, board_version=board_version+1, updated_at=$2
      WHERE id=1 AND clock_key IS DISTINCT FROM $1`, [key, stamp(now)]);
  }
  async function publish() {
    if (closed) return;
    if (publishing) return publishing;
    publishing = (async () => {
      await initialize();
      // Claim one watermark per poll. Concurrent writes stay dirty for the next
      // cycle instead of triggering a back-to-back full materialization.
      if (closed) return;
      const at = stamp(now);
      const { rows } = await store.query(`UPDATE processing_head SET lease_owner=$1, lease_until=$2
        WHERE id=1 AND board_version > published_version
        AND (lease_owner IS NULL OR lease_until < $3)
        RETURNING board_version::text AS version`, [owner, new Date(+new Date(at) + leaseMs), at]);
      if (!rows.length) return;
      const version = rows[0].version;
      try {
        await timed(log, 'grants', version, () => game?.refreshGrants());
        // Freeze message payloads before acknowledging publication. Sending is a different worker.
        await timed(log, 'materialize', version, () => feed?.materialize?.({ now: now() }));
        await store.query(`UPDATE processing_head SET published_version=GREATEST(published_version,$2),
          lease_owner=NULL,lease_until=NULL WHERE id=1 AND lease_owner=$1`, [owner, version]);
        // Latency: outreach awarded in this version or earlier has now reached LP.
        await store.query(`UPDATE outreach_timings SET applied_at=$2 WHERE applied_at IS NULL AND board_version <= $1`, [version, at]);
        log('ranked_published', { version });
      } catch (error) {
        await store.query('UPDATE processing_head SET lease_owner=NULL,lease_until=NULL WHERE id=1 AND lease_owner=$1', [owner]);
        log('ranked_publication_failed', { error: error.message });
        return; // durable head remains dirty; next tick retries
      }
    })().finally(() => { publishing = null; });
    return publishing;
  }

  async function runJob(row) {
    const renew = every(() => {
      void store.query(`UPDATE processing_jobs SET lease_until=$3 WHERE key=$1 AND lease_owner=$2`,
        [row.key, row.lease_owner, new Date(+new Date(now()) + leaseMs)]).catch((error) => log('ranked_job_renew_failed', { key: row.key, error: error.message }));
    }, Math.max(1000, Math.floor(leaseMs / 3)));
    renew.unref?.();
    try {
      const handler = handlers[row.key.split(':')[0]];
      if (!handler) throw new Error('Source is no longer configured');
      const result = await timed(log, 'source', row.key, () => handler(row.payload, { key: row.key }));
      if (result?.retryAt || result?.waitingCount || result?.failed || result?.error) {
        throw Object.assign(new Error('Source work is delayed'), { retryAt: result.retryAt });
      }
      await store.query(`UPDATE processing_jobs SET completed=GREATEST(completed,$3), lease_owner=NULL,
        lease_until=NULL,attempts=0,last_error=NULL,retry_at=$4,updated_at=$4 WHERE key=$1 AND lease_owner=$2`,
      [row.key, row.lease_owner, row.requested, stamp(now)]);
    } catch (error) {
      const at = new Date(now());
      const retry = error.retryAt && +new Date(error.retryAt) > +at ? new Date(error.retryAt) : new Date(+at + backoff(row.attempts));
      await store.query(`UPDATE processing_jobs SET lease_owner=NULL,lease_until=NULL,
        attempts=attempts+1,last_error='Source unavailable; retry scheduled',retry_at=$3,updated_at=$4
        WHERE key=$1 AND lease_owner=$2`, [row.key, row.lease_owner, retry, at]);
      log('ranked_job_delayed', { key: row.key, retry_at: retry.toISOString(), error: error.message });
    } finally {
      cancel(renew);
      if (active.get(row.key)?.leaseOwner === row.lease_owner) active.delete(row.key);
    }
  }
  async function drainJobs() {
    if (closed) return;
    if (claiming) return claiming;
    claiming = (async () => {
      await initialize();
      while (!closed && active.size < concurrency) {
        const slots = concurrency - active.size;
        const at = stamp(now), batchOwner = owner + ':' + randomUUID();
        const { rows } = await store.query(`UPDATE processing_jobs SET lease_owner=$1,lease_until=$2,updated_at=$3
          WHERE key IN (SELECT key FROM processing_jobs WHERE requested > completed AND retry_at <= $3
            AND (lease_owner IS NULL OR lease_until < $3) ORDER BY retry_at,key LIMIT $4 FOR UPDATE SKIP LOCKED)
          RETURNING key,payload,requested::text,attempts,lease_owner`, [batchOwner, new Date(+new Date(at) + leaseMs), at, slots]);
        if (!rows.length) break;
        for (const row of rows) {
          // Set before entering the async handler; never await a slow lane while claiming other keys.
          const work = Promise.resolve().then(() => runJob(row)).catch((error) => {
            // If even the retry write failed, the durable lease expires and another boot
            // recovers it. Never turn a temporary database outage into an unhandled rejection.
            log('ranked_job_state_failed', { key: row.key, error: error.message });
          });
          work.leaseOwner = row.lease_owner;
          active.set(row.key, work);
        }
        if (rows.length < slots) break;
      }
    })().finally(() => { claiming = null; });
    return claiming;
  }
  async function tick() {
    if (closed) return;
    try {
      await initialize();
      await clock();
      await Promise.all([drainJobs(), publish(), feed?.drain?.({ now: now() })]);
    } catch (error) { log('ranked_processing_failed', { error: error.message }); }
  }
  const versions = () => readVersions(store, { now, game });
  return {
    request, publish, drainJobs, tick, versions,
    activity: () => readActivity(store, { now, game }),
    start() {
      if (timer || closed) return;
      void tick();
      timer = every(() => void tick(), pollMs); timer.unref?.();
    },
    close() { closed = true; if (timer) cancel(timer); timer = null; feed?.close?.(); },
    async wait() { await claiming; await Promise.allSettled([...active.values(), publishing, feed?.wait?.()]); },
  };
}

export async function readVersions(store, { now = () => new Date(), game = null } = {}) {
  const { rows } = await store.query(`SELECT board_version::text,activity_version::text,
    (SELECT version::text FROM game_head WHERE id=1) AS game_version,
    w.plot_revision AS plots, w.roster_revision AS roster,
    (SELECT max(event_version) FROM game_homes) AS homes
    FROM processing_head p JOIN game_world w ON w.id=p.id WHERE p.id=1`);
  const row = rows[0];
  const day = dayOf(now());
  return { boardVersion: `${row?.board_version ?? '0'}:${day}:${Math.floor(+new Date(now()) / 60_000)}:${boardTag()}`,
    gameVersion: String(row?.game_version ?? '0'),
    worldVersion: `${row?.plots ?? 0}:${row?.homes ?? 0}:${row?.roster ?? 0}`,
    activityVersion: `${row?.activity_version ?? '0'}:${Math.floor(+new Date(now()) / 60_000)}` };
}

export async function readActivity(store, options = {}) {
  const at = new Date(options.now?.() ?? new Date());
  const [versions, result] = await Promise.all([readVersions(store, options), store.query(`
    SELECT 'pr:' || p.repo || '#' || p.number AS id, 'github' AS source,p.player,'pr' AS kind,p.title,
      p.merged_at AS detected_at,p.judged_at AS updated_at,p.judge_attempts AS attempts,
      p.judge_error IS NOT NULL AS failed,c.claimed_until AS judging_until,NULL::timestamptz AS retry_at
    FROM prs p LEFT JOIN judge_claims c ON c.kind IN ('pr','direct_split') AND c.ref=p.repo || '#' || p.number
    WHERE p.size IS NULL AND NOT p.is_revert AND p.reverted_at IS NULL
    UNION ALL
    SELECT 'signal:' || s.ref,s.source,s.player,'outreach',s.subject,
      s.occurred_at,s.judged_at,s.attempts,s.judge_error IS NOT NULL,c.claimed_until,NULL::timestamptz
    FROM signals s LEFT JOIN judge_claims c ON c.kind='outreach' AND c.ref=s.source || ':' || s.ref
    WHERE s.judged_at IS NULL
    UNION ALL
    SELECT 'outreach:' || o.source || ':' || o.ref,o.source,o.payload->>'player',o.stage,o.payload->>'title',
      o.occurred_at,o.updated_at,0,o.delayed,c.claimed_until,NULL::timestamptz
    FROM outreach_candidates o LEFT JOIN judge_claims c ON c.kind='outreach' AND c.ref=o.source || ':' || o.ref
    WHERE NOT o.settled
    UNION ALL
    SELECT CASE WHEN v.kind IN ('pr','direct') THEN 'pr:' || v.ref
      WHEN v.kind='outreach' THEN 'outreach:' || v.ref ELSE v.kind || ':' || v.ref END,
      CASE WHEN v.kind IN ('pr','direct') THEN 'github' ELSE COALESCE(v.evidence->>'source',v.kind) END,
      v.evidence->>'player',v.kind,COALESCE(v.evidence->>'title',v.evidence->>'summary','Activity being scored'),
      v.decided_at,v.decided_at,0,true,c.claimed_until,NULL::timestamptz
    FROM verdicts v LEFT JOIN judge_claims c ON c.kind=v.kind AND c.ref=v.ref
    WHERE v.score_pending
    UNION ALL
    SELECT 'source:' || key,split_part(key,':',1),NULL,'source',NULL,created_at,updated_at,attempts,
      last_error IS NOT NULL,lease_until,retry_at FROM processing_jobs WHERE requested > completed
    ORDER BY detected_at DESC,id LIMIT 100`)]);
  const represented = new Map();
  // Event rows win over generic pending-score projections; exact PR jobs don't double count them.
  for (const row of result.rows) if (!represented.has(row.id)) represented.set(row.id,row);
  for (const key of represented.keys()) if (key.startsWith('source:github:') && represented.has('pr:' + key.slice('source:github:'.length))) represented.delete(key);
  const items = [...represented.values()].map((r) => {
    const judging = r.judging_until && +new Date(r.judging_until) > +at;
    const delayed = r.failed || (r.judging_until && !judging);
    return { id: r.id, source: r.source, player: PLAYERS.some((p) => p.id === r.player) ? r.player : null, kind: r.kind, title: String(r.title ?? 'Source update').slice(0, 160),
      state: judging ? 'judging' : delayed ? 'delayed' : 'detected', detectedAt: safeDate(r.detected_at), updatedAt: safeDate(r.updated_at ?? r.detected_at),
      retryAt: safeDate(r.retry_at), reason: delayed ? (r.retry_at ? 'Processing delayed; retry scheduled' : 'Processing delayed') : null };
  });
  return { version: versions.activityVersion, updatedAt: at.toISOString(),
    counts: Object.fromEntries(['detected','judging','delayed'].map((s) => [s,items.filter((i) => i.state === s).length])), items };
}
