// What the feed already said: slack_posts (one row per key, written only after Slack answered ok) and the moment the
// feed was first enabled (sync_state 'slack_feed_since'). A dry run uses a ledger in memory instead, so it never touches the
// real one: it reports what would be posted from the moment the app started, once each.
const SINCE = 'slack_feed_since';

export class PgLedger {
  constructor(store) { this.store = store; }
  since() { return this.store.getState(SINCE); }
  async start(at) { await this.store.setState(SINCE, new Date(at).toISOString()); }
  async posted(keys) {
    if (!keys.length) return new Set();
    const { rows } = await this.store.query('SELECT key FROM slack_posts WHERE key = ANY($1::text[])', [keys]);
    return new Set(rows.map((r) => r.key));
  }
  // keys: every key one message covers (a combined message covers many). ts: Slack's id for it; none for a seeded row.
  async record(keys, { channel = null, ts = null, seeded = false } = {}) {
    if (!keys.length) return;
    await this.store.query(
      `INSERT INTO slack_posts (key, kind, channel, ts, seeded, message)
       SELECT k, split_part(k, ':', 1), $2, $3, $4, $5 FROM unnest($1::text[]) AS k ON CONFLICT (key) DO NOTHING`,
      [keys, channel, ts, seeded, keys[0]]);
  }
}

export class MemoryLedger {
  constructor() { this.keys = new Map(); this.startedAt = null; }
  async since() { return this.startedAt; }
  async start(at) { this.startedAt = new Date(at).toISOString(); }
  async posted(keys) { return new Set(keys.filter((k) => this.keys.has(k))); }
  async record(keys, info = {}) { for (const k of keys) if (!this.keys.has(k)) this.keys.set(k, { ...info, message: keys[0] }); }
}
