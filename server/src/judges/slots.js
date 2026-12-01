// Distributed per-role concurrency slots: combines an in-process FIFO queue with Postgres-backed leases
// (ai_role_leases) so horizontal app replicas enforce a single global ai.<role>.concurrency limit.
// Single-replica deploys acquire slots in one round-trip with zero polling; crashed replicas self-heal on lease expiry.
import { randomUUID } from 'node:crypto';

const LOCK_BASE = 7428900;
function roleLockId(role) {
  let h = 0;
  for (let i = 0; i < role.length; i++) h = (Math.imul(h, 31) + role.charCodeAt(i)) | 0;
  return LOCK_BASE + (Math.abs(h) % 100_000);
}

const waitMs = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// In-process counting semaphore whose max can change between calls.
function createLocalLimiter() {
  let active = 0;
  const waiting = [];
  const next = (max) => {
    while (active < max && waiting.length) {
      active++;
      waiting.shift()();
    }
  };
  return async (max, fn) => {
    await new Promise((resolve) => {
      waiting.push(resolve);
      next(max);
    });
    try {
      return await fn();
    } finally {
      active--;
      next(max);
    }
  };
}

export function createRoleSlots({ db = null, roles = [], leaseMs = 180_000, pollMs = 50, maxPollMs = 250, sleep = waitMs, now = Date.now } = {}) {
  const local = new Map(roles.map((r) => [r, createLocalLimiter()]));
  const limiterFor = (role) => {
    let lim = local.get(role);
    if (!lim) { lim = createLocalLimiter(); local.set(role, lim); }
    return lim;
  };
  let tableAvailable = Boolean(db && typeof db.tx === 'function');

  async function tryAcquire(role, max, owner) {
    if (!tableAvailable) return { slot: null, fallback: true };
    const at = new Date(now());
    const until = new Date(at.getTime() + leaseMs);
    try {
      return await db.tx(async (tx) => {
        await tx.query('SELECT pg_advisory_xact_lock($1)', [roleLockId(role)]);
        await tx.query('DELETE FROM ai_role_leases WHERE role = $1 AND lease_until <= $2', [role, at.toISOString()]);
        const { rows } = await tx.query(
          `SELECT s FROM generate_series(1, $2::int) AS s
           WHERE NOT EXISTS (SELECT 1 FROM ai_role_leases WHERE role = $1 AND slot = s)
           ORDER BY s LIMIT 1`,
          [role, max],
        );
        if (!rows.length) return { slot: null, fallback: false };
        const slot = rows[0].s;
        await tx.query(
          'INSERT INTO ai_role_leases (role, slot, owner, lease_until) VALUES ($1, $2, $3, $4)',
          [role, slot, owner, until.toISOString()],
        );
        return { slot, fallback: false };
      });
    } catch (error) {
      // Unmigrated or fake test DB without ai_role_leases: degrade cleanly to the in-process limiter.
      if (error?.code === '42P01' || /ai_role_leases/i.test(error?.message ?? '')) {
        tableAvailable = false;
        return { slot: null, fallback: true };
      }
      throw error;
    }
  }

  async function withSlot(role, max, fn) {
    const cap = Math.max(1, Number(max) || 1);
    return limiterFor(role)(cap, async () => {
      if (!tableAvailable) return fn();
      const owner = randomUUID();
      let slot = null;
      let delay = pollMs;
      while (slot === null) {
        const res = await tryAcquire(role, cap, owner);
        if (res.fallback) return fn();
        if (res.slot !== null) { slot = res.slot; break; }
        await sleep(delay);
        delay = Math.min(maxPollMs, Math.round(delay * 1.5));
      }
      const renewEvery = Math.max(1000, Math.floor(leaseMs / 3));
      const renew = setInterval(() => {
        const until = new Date(now() + leaseMs).toISOString();
        void db.query(
          'UPDATE ai_role_leases SET lease_until = $4 WHERE role = $1 AND slot = $2 AND owner = $3',
          [role, slot, owner, until],
        ).catch(() => {});
      }, renewEvery);
      renew.unref?.();
      try {
        return await fn();
      } finally {
        clearInterval(renew);
        await db.query(
          'DELETE FROM ai_role_leases WHERE role = $1 AND slot = $2 AND owner = $3',
          [role, slot, owner],
        ).catch(() => {});
      }
    });
  }

  return { withSlot };
}
