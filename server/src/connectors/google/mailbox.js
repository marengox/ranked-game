// Durable Gmail ingestion, shared by outbound outreach, replies and signing notices. A notification
// is only a hint (gmail_history:<email>); consumed advances only with persisted evidence. Work pages
// and their staged evidence survive restarts, quota failures and model failures.
import { randomUUID } from 'node:crypto';
import { withConversation } from './gmail.js';
const GMAIL = 'https://gmail.googleapis.com/gmail/v1/users/me';
const SCHEMA_VERSION = 2;
const pending = () => Object.assign(new Error('Gmail checkpoint pending'), { transient: true });
const kinds = ['outreach', 'replies', 'signed'];
const empty = () => ({ outreach: {}, replies: {}, signed: {} });
const staged = 'staged:';
const batchSize = 50;

// The KV adapter keeps the original wire format for lightweight stores.
class KeyValueMailbox {
  constructor(store, owner) { this.store = store; this.key = 'gmail_mailbox:' + owner; }
  async state() { return { ...empty(), ...JSON.parse(await this.store.getState(this.key) || '{}') }; }
  async checkpoint(state, publish = false) {
    if (publish) {
      for (const k of kinds) Object.assign(state[k], state.work[k]);
      delete state.work;
    }
    await this.store.setState(this.key, JSON.stringify(state));
  }
  async evidence(windows) {
    const state = await this.state();
    return Object.fromEntries(kinds.map(k => [k, Object.values(state[k]).filter(r => k in windows && (!windows[k] || r.at >= windows[k]))]));
  }
}

class SqlMailbox {
  constructor(store, owner) { this.store = store; this.owner = owner; }

  async writeRows(db, maps, prefix = '') {
    const rows = kinds.flatMap(k => Object.entries(maps?.[k] ?? {}).map(([ref, payload]) =>
      ({ kind: prefix + k, ref, payload, occurred_at: payload.at })));
    if (rows.length) await db.query(`INSERT INTO gmail_evidence (owner,kind,ref,occurred_at,payload)
      SELECT $1,r.* FROM jsonb_to_recordset($2) AS r(kind text,ref text,occurred_at timestamptz,payload jsonb)
      ON CONFLICT (owner,kind,ref) DO UPDATE SET occurred_at=excluded.occurred_at,payload=excluded.payload`,
    [this.owner, JSON.stringify(rows)]);
  }

  async state() {
    const read = async db => (await db.query('SELECT state FROM gmail_mailboxes WHERE owner=$1', [this.owner])).rows[0]?.state;
    const existing = await read(this.store);
    if (existing) return existing;
    // Only the transaction that creates the mailbox moves its legacy snapshot.
    return this.store.tx(async db => {
      const inserted = await db.query('INSERT INTO gmail_mailboxes(owner) VALUES ($1) ON CONFLICT DO NOTHING RETURNING owner', [this.owner]);
      if (!inserted.rows.length) return read(db);
      const key = 'gmail_mailbox:' + this.owner;
      const legacy = await db.getState(key);
      if (!legacy) return {};
      const state = JSON.parse(legacy);
      await this.writeRows(db, state);
      await this.writeRows(db, state.work, staged);
      for (const k of kinds) { delete state[k]; if (state.work) delete state.work[k]; }
      await db.query('UPDATE gmail_mailboxes SET state=$2 WHERE owner=$1', [this.owner, JSON.stringify(state)]);
      await db.query('DELETE FROM sync_state WHERE key=$1', [key]);
      return state;
    });
  }
  async checkpoint(state, publish = false) {
    const work = state.work;
    await this.store.tx(async db => {
      await this.writeRows(db, work, staged);
      if (publish) {
        await db.query(`INSERT INTO gmail_evidence (owner,kind,ref,occurred_at,payload)
          SELECT owner,substr(kind,8),ref,occurred_at,payload FROM gmail_evidence WHERE owner=$1 AND kind IN ('staged:outreach','staged:replies','staged:signed')
          ON CONFLICT (owner,kind,ref) DO UPDATE SET occurred_at=excluded.occurred_at,payload=excluded.payload`, [this.owner]);
        await db.query("DELETE FROM gmail_evidence WHERE owner=$1 AND kind IN ('staged:outreach','staged:replies','staged:signed')", [this.owner]);
      }
      const metadata = { ...state };
      if (publish) delete metadata.work;
      else if (work) {
        metadata.work = { ...work };
        for (const k of kinds) delete metadata.work[k];
      }
      await db.query('UPDATE gmail_mailboxes SET state=$2 WHERE owner=$1', [this.owner, JSON.stringify(metadata)]);
    });
    if (publish) delete state.work;
    else if (work) Object.assign(work, empty());
  }
  async evidence(windows) {
    await this.state(); // Also migrates legacy mailboxes on a read-only attribution pass.
    const result = { outreach: [], replies: [], signed: [] };
    const args = [this.owner];
    const selects = kinds.filter(kind => kind in windows).map(kind => {
      const kindArg = args.push(kind);
      const cutoff = windows[kind] ? ' AND occurred_at >= $' + args.push(windows[kind]) : '';
      return `SELECT kind,payload FROM gmail_evidence WHERE owner=$1 AND kind=$${kindArg}${cutoff}`;
    });
    // A single snapshot, even if a different pass publishes between the readers.
    if (selects.length) {
      const {rows} = await this.store.query(selects.join(' UNION ALL '), args);
      for (const {kind, payload} of rows) result[kind].push(payload);
    }
    return result;
  }
}

function mailboxStorage(store, owner) {
  return store.query && store.tx ? new SqlMailbox(store, owner) : new KeyValueMailbox(store, owner);
}

// Rows stored before conversations existed are read as conversations too.
async function readEvidence(storage, owner, windows) {
  const rows = await storage.evidence(windows);
  return Object.fromEntries(Object.entries(rows).map(([kind, list]) => [kind, list.map((row) => withConversation(row, owner))]));
}

export async function readAttributionMailboxes(store, configured) {
  return Promise.all(configured.filter(box => box.email).map(async ({id, email}) => ({
    player: id, ...await readEvidence(mailboxStorage(store, email.toLowerCase()), email.toLowerCase(), { outreach: null, replies: null, signed: null }),
  })));
}

export class MailboxCache {
  constructor({ store, owner, get, extract, since, now = Date.now, random = Math.random, log = () => {}, maxCalls = 500 }) {
    Object.assign(this, { store, owner, get, extract, since, now, random, log, maxCalls });
    this.storage = mailboxStorage(store, owner);
  }
  read() { return this.storage.state(); }
  evidence(windows) { return readEvidence(this.storage, this.owner, windows); }
  async refresh() {
    const claimOwner = randomUUID();
    if (this.store.claim && !await this.store.claim('gmail_ingest', this.owner, claimOwner, 10 * 60_000)) throw pending();
    try { return await this.ingest(); }
    finally { if (this.store.release) await this.store.release('gmail_ingest', this.owner, claimOwner); }
  }
  async access(url, { claimed = false, state = null } = {}) {
    // Evidence lookups use the same lease/cooldown as ingestion; a quota failure must
    // not overwrite a concurrent ingestion checkpoint with a stale JSON snapshot.
    if (!claimed && this.store.claim) {
      const owner = randomUUID();
      if (!await this.store.claim('gmail_ingest', this.owner, owner, 10 * 60_000)) throw pending();
      try { return await this.access(url, { claimed: true }); }
      finally { await this.store.release('gmail_ingest', this.owner, owner); }
    }
    state ??= await this.read();
    if (state.retryAt > this.now()) throw Object.assign(new Error('Gmail mailbox cooldown'), { transient: true, retryAt: state.retryAt, ...state.lastError });
    try { return await this.get(url); }
    catch (error) {
      const quota = ['userRateLimitExceeded', 'rateLimitExceeded', 'quotaExceeded', 'dailyLimitExceeded'].includes(error.reason);
      if (error.status === 429 || quota || error.status === 408 || error.status >= 500 || !error.status) {
        state.failures = Math.min((state.failures || 0) + 1, 12);
        const backoff = Math.min(15 * 60_000, 1000 * 2 ** state.failures) * (0.5 + this.random() * 0.5);
        state.retryAt = this.now() + Math.max(error.retryAfterMs || 0, backoff);
        state.lastError = { status: error.status || null, endpoint: error.endpoint || 'gmail.request', reason: error.reason || 'transient' };
        await this.storage.checkpoint(state);
        this.log('ranked_gmail_cooldown', { ...state.lastError, retryAt: state.retryAt });
      }
      throw error;
    }
  }
  async ingest() {
    let state = await this.read(), calls = 0;
    const save = () => this.storage.checkpoint(state);
    let processed = 0;
    const request = async path => {
      if (calls >= this.maxCalls) throw pending();
      calls++;
      return this.access(GMAIL + path, { claimed: true, state });
    };
    if (state.retryAt > this.now()) throw Object.assign(new Error('Gmail mailbox cooldown'), { transient: true, retryAt: state.retryAt, ...state.lastError });
    const bootstrap = async () => {
      // Take the baseline BEFORE listing. Changes arriving during bootstrap are replayed
      // by history from this baseline, never skipped by a later profile/watch cursor.
      const profile = await request('/profile');
      if (!/^\d+$/.test(profile.historyId || '')) throw new Error('Gmail profile missing historyId');
      state.work = { mode: 'bootstrap', baseline: profile.historyId, pending: [], seen: {}, outreach: {}, replies: {}, signed: {} };
      await save();
    };
    if (!state.work && (!state.consumed || state.v !== SCHEMA_VERSION)) await bootstrap();
    if (!state.work) {
      state.work = { mode: 'history', baseline: state.consumed, pending: [], seen: {}, outreach: {}, replies: {}, signed: {} };
      await save();
    }
    state.work.outreach ??= {}; state.work.replies ??= {}; state.work.signed ??= {};
    while (calls < this.maxCalls) {
      const work = state.work;
      if (work.pending.length && (work.mode === 'bootstrap' || work.done)) {
        const id = work.pending[0];
        try {
          const thread = await request('/threads/' + encodeURIComponent(id) + '?format=full');
          const evidence = this.extract(thread);
          for (const row of evidence.outreach ?? []) work.outreach[row.ref] = row;
          for (const row of evidence.replies ?? []) work.replies[row.ref] = row;
          for (const row of evidence.signed ?? []) work.signed[row.ref] = row;
        } catch (error) {
          // A thread deleted between list and get is not an unconsumed event.
          if (error.status !== 404) { await save(); throw error; }
        }
        work.pending.shift(); work.seen[id] = true;
        if (++processed % batchSize === 0 || (!work.pending.length && !work.done)) await save();
        continue;
      }
      if (work.done) break;
      const params = new URLSearchParams({ maxResults: '50' });
      if (work.pageToken) params.set('pageToken', work.pageToken);
      let page, ids;
      if (work.mode === 'bootstrap') {
        params.set('q', 'after:' + Math.floor(new Date(this.since).getTime() / 1000));
        page = await request('/messages?' + params);
        ids = (page.messages || []).map(m => m.threadId);
      } else {
        params.set('startHistoryId', work.baseline);
        params.set('historyTypes', 'messageAdded');
        try { page = await request('/history?' + params); }
        catch (error) {
          if (error.status !== 404) throw error;
          await bootstrap(); continue;
        }
        ids = (page.history || []).flatMap(h => (h.messagesAdded || []).map(m => m.message?.threadId));
        if (page.historyId) work.latest = String(page.historyId);
      }
      work.pending = [...new Set([...work.pending, ...ids.filter(id => id && !work.seen[id])])];
      work.pageToken = page.nextPageToken || null; work.done = !work.pageToken;
      await save();
    }
    // Commit a finished last thread/page without charging another API call.
    if (state.work.done && !state.work.pending.length) {
      state.v = SCHEMA_VERSION;
      state.consumed = state.work.mode === 'bootstrap' ? state.work.baseline : state.work.latest || state.work.baseline;
      delete state.retryAt; delete state.lastError; state.failures = 0;
      await this.storage.checkpoint(state, true); return;
    }
    await save();
    throw pending();
  }
}
