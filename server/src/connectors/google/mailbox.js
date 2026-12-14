// Gmail on the shared ingestion module (engine/ingestion.js), shared by conversations and signing notices. The module
// owns the checkpoint, lease, retries and backoff; this file is Gmail's "changes since cursor" adapter (profile,
// messages and history listings, threads) and Gmail's durable storage. A push notification is only a hint
// (gmail_history:<email>) that requests a sync; consumed advances only with persisted evidence.
import { gmailObservations, withConversation } from './gmail.js';
import { customerFeed } from './customer-feed.js';
import { createIngestion, keyValueStorage, transientStatus } from '../../engine/ingestion.js';
const GMAIL = 'https://gmail.googleapis.com/gmail/v1/users/me';
const SCHEMA_VERSION = 2;
const QUOTA_REASONS = ['userRateLimitExceeded', 'rateLimitExceeded', 'quotaExceeded', 'dailyLimitExceeded'];
// 'conversations' and 'signed' are written now; 'outreach' and 'replies' are what the cache kept before conversations,
// still read for deal attribution.
const kinds = ['conversations', 'signed', 'outreach', 'replies'];
const empty = () => Object.fromEntries(kinds.map((k) => [k, {}]));
const stagedKinds = kinds.map((k) => `'staged:${k}'`).join(',');
const staged = 'staged:';

// Gmail's evidence in SQL: published rows in gmail_evidence, rows staged by the scan in flight under 'staged:<kind>',
// and the checkpoint itself in gmail_mailboxes. Lightweight stores keep the original single-JSON wire format.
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
          SELECT owner,substr(kind,8),ref,occurred_at,payload FROM gmail_evidence WHERE owner=$1 AND kind IN (${stagedKinds})
          ON CONFLICT (owner,kind,ref) DO UPDATE SET occurred_at=excluded.occurred_at,payload=excluded.payload`, [this.owner]);
        await db.query(`DELETE FROM gmail_evidence WHERE owner=$1 AND kind IN (${stagedKinds})`, [this.owner]);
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
    const result = Object.fromEntries(kinds.map((k) => [k, []]));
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
  return store.query && store.tx ? new SqlMailbox(store, owner) : keyValueStorage(store, 'gmail_mailbox:' + owner, kinds);
}

// Rows stored before conversations existed are read as conversations too.
async function readEvidence(storage, owner, windows) {
  const rows = await storage.evidence(windows);
  return Object.fromEntries(Object.entries(rows).map(([kind, list]) => [kind, list.map((row) => withConversation(row, owner))]));
}

export async function readAttributionMailboxes(store, configured) {
  return Promise.all(configured.filter(box => box.email).map(async ({id, email}) => ({
    player: id, ...await readEvidence(mailboxStorage(store, email.toLowerCase()), email.toLowerCase(), Object.fromEntries(kinds.map((k) => [k, null]))),
  })));
}

// Gmail's "changes since cursor" adapter. The cursor is a history id: a full scan lists the messages since `since`,
// a change scan lists messagesAdded since the cursor (404 means Gmail no longer keeps that history). Items are threads.
// Safe quota reasons arrive as 403s and cool down like a 429.
export function gmailAdapter(extract) {
  return {
    name: 'gmail', label: 'Gmail', version: SCHEMA_VERSION, kinds,
    async start(request) {
      const profile = await request(GMAIL + '/profile');
      if (!/^\d+$/.test(profile.historyId || '')) throw new Error('Gmail profile missing historyId');
      return profile.historyId;
    },
    async changes(request, { cursor, page, since }) {
      const params = new URLSearchParams({ maxResults: '50' });
      if (page) params.set('pageToken', page);
      if (!cursor) {
        params.set('q', 'after:' + Math.floor(new Date(since).getTime() / 1000));
        const listed = await request(GMAIL + '/messages?' + params);
        return { ids: (listed.messages || []).map((m) => m.threadId), next: listed.nextPageToken || null };
      }
      params.set('startHistoryId', cursor);
      params.set('historyTypes', 'messageAdded');
      let listed;
      try { listed = await request(GMAIL + '/history?' + params); }
      catch (error) { if (error.status === 404) return null; throw error; }
      return {
        ids: (listed.history || []).flatMap((h) => (h.messagesAdded || []).map((m) => m.message?.threadId)),
        next: listed.nextPageToken || null,
        ...(listed.historyId ? { cursor: String(listed.historyId) } : {}),
      };
    },
    async read(request, id) {
      // A thread deleted between list and get is not an unconsumed event.
      try { return extract(await request(GMAIL + '/threads/' + encodeURIComponent(id) + '?format=full')); }
      catch (error) { if (error.status === 404) return null; throw error; }
    },
    transient: (error) => transientStatus(error) || QUOTA_REASONS.includes(error.reason),
  };
}

// One mailbox's ingestion. get(url): Gmail HTTP for this mailbox; extract(thread): the thread's evidence by kind.
export class MailboxCache {
  constructor({ store, owner, get, extract, feedContext, since, now = Date.now, random = Math.random, log = () => {}, maxCalls = 500 }) {
    Object.assign(this, { store, owner });
    const handoff = customerFeed(feedContext, 'gmail', owner, store, (db) => mailboxStorage(db, owner));
    this.storage = handoff.storage;
    this.activate = handoff.activate;
    const adapter = gmailAdapter((thread) => {
      handoff.capture?.(gmailObservations(thread, owner));
      return extract(thread);
    });
    this.feed = createIngestion({ store, owner, adapter, request: get, storage: this.storage, since, now, random, log, maxCalls });
  }
  read() { return this.feed.state(); }
  status() { return this.feed.status(); }
  evidence(windows) { return readEvidence(this.storage, this.owner, windows); }
  async refresh() {
    await this.activate?.();
    return this.feed.sync();
  }
  // Evidence lookups share the ingestion lease and cooldown, so a quota failure never overwrites a concurrent
  // ingestion checkpoint with a stale snapshot.
  access(url) { return this.feed.call(url); }
}
