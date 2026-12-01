// Frozen Slack payloads, durable key reservations, and a DB-fenced channel sender.
// Delivery is at least once: Slack may accept a request whose DB acknowledgement crashes.
import { createHash, randomUUID } from 'node:crypto';
import { readBoardView, recentEvents } from '../../engine/view.js';
import { detect, contextOf } from './detect.js';
import { PgLedger } from './ledger.js';

const idOf = (keys) => createHash('sha256').update([...keys].sort().join('\n')).digest('hex');
const uuidOf = (id) => `${id.slice(0,8)}-${id.slice(8,12)}-4${id.slice(13,16)}-a${id.slice(17,20)}-${id.slice(20,32)}`;

export async function publicationBoard(store, now) {
  const { board, career, labels } = await (store.boardSnapshot ? store.boardSnapshot(now) : readBoardView(store, now));
  const histories = new Map(career.players.map((p) => [p.id, p]));
  // Never use the game's 50-entry/current-season UI projection as the publication source.
  return { ...board, players: board.players.map((p) => {
    const history = histories.get(p.id);
    return { ...p, days: history?.days ?? p.days, events: recentEvents(history?.events ?? [], labels, Infinity) };
  }) };
}

// kinds: the message kinds to post (config.js KINDS); a candidate of any other kind is recorded as said (seeded) without
// posting, so switching a kind on later does not replay its history.
export function createOutbox({ store, game, poster, plan, channel, kinds = null, log = () => {}, now = () => new Date(),
  board = (at) => publicationBoard(store, at), minIntervalMs = 1100, leaseMs = 60_000 } = {}) {
  let active = null, closed = false;
  async function snapshot(at) {
    const [b, grants] = await Promise.all([board(at), game ? game.db.grants() : store.query('SELECT player,item,week::text AS week,reason FROM game_grants').then((r) => r.rows)]);
    return { b, candidates: detect(b, { grants, now: at }) };
  }
  async function materialize({ now: at = now(), seedOnly = false } = {}) {
    // Retry a racing first baseline only after releasing the head lock.
    for (;;) {
      const result = await capture(at, seedOnly);
      if (result !== null) return result;
    }
  }
  async function capture(at, seedOnly) {
    const head = `SELECT board_version::text, (SELECT version::text FROM game_head WHERE id=1) AS game_version FROM processing_head WHERE id=1`;
    const before = (await store.query(head)).rows[0];
    // Capture before locking: scoring is never held behind board reads or model/network work.
    const { b, candidates } = await snapshot(at);
    if (b.demo) return { skipped: 'demo data' };
    const all = candidates.flatMap((c) => [c.key, ...(c.absorbs ?? [])]);
    return store.tx(async (db) => {
      // Serializes baseline+planning across processes, not Slack HTTP delivery.
      const locked = (await db.query(`${head} FOR UPDATE`)).rows[0];
      const ledger = new PgLedger(db);
      const since = await ledger.since();
      if (!since) {
        if (locked.board_version !== before.board_version || locked.game_version !== before.game_version) return null;
        await ledger.record(all, { seeded: true });
        await ledger.start(at);
        log('ranked_slack_seeded', { keys: all.length });
        return { seeded: all.length, queued: 0 };
      }
      if (seedOnly) return { seeded: 0, queued: 0 };
      const known = await ledger.posted(all);
      const reserved = (await db.query('SELECT key FROM slack_outbox_keys WHERE key=ANY($1::text[])', [all])).rows;
      for (const r of reserved) known.add(r.key);
      const unseen = candidates.filter((c) => !known.has(c.key));
      const off = kinds ? unseen.filter((c) => !kinds.includes(c.type)) : [];
      if (off.length) await ledger.record(off.map((c) => c.key), { seeded: true });
      const fresh = unseen.filter((c) => !off.includes(c));
      const messages = plan(fresh, contextOf(b, { now: at }));
      let queued = 0;
      for (const message of messages) {
        // A format error rolls back the whole plan; its source intent remains dirty for retry.
        const payload = message.build();
        const id = idOf(message.keys);
        await db.query(`INSERT INTO slack_outbox (id,keys,payload,retry_at,created_at)
          VALUES ($1,$2,$3,$4,$4) ON CONFLICT DO NOTHING`, [id, JSON.stringify(message.keys), JSON.stringify(payload), at]);
        await db.query(`INSERT INTO slack_outbox_keys (key,message)
          SELECT k,$2 FROM unnest($1::text[]) k ON CONFLICT DO NOTHING`, [message.keys, id]);
        queued++;
      }
      return { queued, skipped: off.length };
    });
  }

  async function sendOne() {
    const at = new Date(now());
    const token = randomUUID();
    const claimed = await store.tx(async (db) => {
      await db.query('INSERT INTO slack_channel_leases (channel,next_at) VALUES ($1,$2) ON CONFLICT DO NOTHING', [channel, at]);
      const { rows } = await db.query(`UPDATE slack_channel_leases SET owner=$2,lease_until=$3
        WHERE channel=$1 AND next_at <= $4 AND (owner IS NULL OR lease_until < $4) RETURNING channel`,
      [channel, token, new Date(+at + leaseMs), at]);
      if (!rows.length) return null;
      const pending = (await db.query(`SELECT id,keys,payload,attempts,created_at FROM slack_outbox
        WHERE sent_at IS NULL AND retry_at <= $1 ORDER BY created_at,id LIMIT 1`, [at])).rows[0];
      if (!pending) await db.query('UPDATE slack_channel_leases SET owner=NULL,lease_until=NULL WHERE channel=$1 AND owner=$2', [channel, token]);
      return pending;
    });
    if (!claimed) return { posted: 0 };
    let sent, failure;
    try {
      const payload = { ...claimed.payload, client_msg_id: uuidOf(claimed.id) };
      try { sent = await poster.post(payload); }
      catch (error) {
        if (error.kind !== 'message') throw error;
        // Freeze the fallback too: retry after a crash uses the accepted plain-text payload.
        await store.query('UPDATE slack_outbox SET payload=$2 WHERE id=$1 AND sent_at IS NULL', [claimed.id, JSON.stringify({ text: payload.text })]);
        sent = await poster.post({ text: payload.text, client_msg_id: payload.client_msg_id });
      }
    } catch (error) { failure = error; }
    const finished = new Date(now());
    const retryMs = failure ? Math.max(minIntervalMs,
      Number(failure.retryAfter ?? 0) * 1000, Math.min(5 * 60_000, 1000 * 2 ** Math.min(claimed.attempts, 8))) : minIntervalMs;
    const next = new Date(+finished + retryMs);
    await store.tx(async (db) => {
      const lease = (await db.query('SELECT owner,lease_until FROM slack_channel_leases WHERE channel=$1 FOR UPDATE', [channel])).rows[0];
      if (lease?.owner !== token || +new Date(lease.lease_until) < +finished) return; // lost lease: never ack another sender's work
      if (!failure) {
        await new PgLedger(db).record(claimed.keys, { channel: sent.channel, ts: sent.ts });
        await db.query('UPDATE slack_outbox SET sent_at=$2,channel=$3,ts=$4 WHERE id=$1', [claimed.id, finished, sent.channel, sent.ts]);
      } else {
        await db.query('UPDATE slack_outbox SET attempts=attempts+1,retry_at=$2 WHERE id=$1', [claimed.id, next]);
      }
      await db.query('UPDATE slack_channel_leases SET owner=NULL,lease_until=NULL,next_at=$3 WHERE channel=$1 AND owner=$2', [channel, token, next]);
    });
    if (failure) log('ranked_slack_post_failed', { kind: failure.kind ?? 'unknown', code: failure.code ?? null, retry_at: next.toISOString() });
    else log('ranked_slack_posted', { message: claimed.id, channel: sent.channel, duration_ms:+finished-+at, queue_age_ms:+at-+new Date(claimed.created_at) });
    return { posted: failure ? 0 : 1, failed: failure ? 1 : 0 };
  }
  return {
    seed: (options = {}) => materialize({ ...options, seedOnly: true }),
    materialize,
    drain() {
      if (closed) return Promise.resolve({ posted: 0 });
      active ??= sendOne().catch((error) => {
        log('ranked_slack_outbox_failed', { error: error.message }); return { posted: 0, failed: 1 };
      }).finally(() => { active = null; });
      return active;
    },
    close() { closed = true; },
    wait: () => active ?? Promise.resolve(),
  };
}
