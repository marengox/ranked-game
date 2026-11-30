// Durable Gmail ingestion, shared by outbound outreach, replies and signing notices. A notification
// is only a hint (gmail_history:<email>); consumed advances only with persisted evidence. Work pages
// and their staged evidence survive restarts, quota failures and model failures.
import { randomUUID } from 'node:crypto';
const GMAIL = 'https://gmail.googleapis.com/gmail/v1/users/me';
const SCHEMA_VERSION = 2;
const pending = () => Object.assign(new Error('Gmail checkpoint pending'), { transient: true });
export class MailboxCache {
  constructor({ store, owner, get, extract, since, now = Date.now, random = Math.random, log = () => {}, maxCalls = 100 }) {
    Object.assign(this, { store, owner, get, extract, since, now, random, log, maxCalls });
    this.key = 'gmail_mailbox:' + owner;
  }
  async read() {
    const raw = JSON.parse(await this.store.getState(this.key) || '{"outreach":{},"replies":{},"signed":{}}');
    raw.outreach ??= {}; raw.replies ??= {}; raw.signed ??= {};
    return raw;
  }
  async refresh() {
    const claimOwner = randomUUID();
    if (this.store.claim && !await this.store.claim('gmail_ingest', this.owner, claimOwner, 10 * 60_000)) throw pending();
    try { return await this.ingest(); }
    finally { if (this.store.release) await this.store.release('gmail_ingest', this.owner, claimOwner); }
  }
  async access(url, { claimed = false } = {}) {
    // Evidence lookups use the same lease/cooldown as ingestion; a quota failure must
    // not overwrite a concurrent ingestion checkpoint with a stale JSON snapshot.
    if (!claimed && this.store.claim) {
      const owner = randomUUID();
      if (!await this.store.claim('gmail_ingest', this.owner, owner, 10 * 60_000)) throw pending();
      try { return await this.access(url, { claimed: true }); }
      finally { await this.store.release('gmail_ingest', this.owner, owner); }
    }
    const state = await this.read();
    if (state.retryAt > this.now()) throw Object.assign(new Error('Gmail mailbox cooldown'), { transient: true, retryAt: state.retryAt, ...state.lastError });
    try { return await this.get(url); }
    catch (error) {
      const quota = ['userRateLimitExceeded', 'rateLimitExceeded', 'quotaExceeded', 'dailyLimitExceeded'].includes(error.reason);
      if (error.status === 429 || quota || error.status === 408 || error.status >= 500 || !error.status) {
        state.failures = Math.min((state.failures || 0) + 1, 12);
        const backoff = Math.min(15 * 60_000, 1000 * 2 ** state.failures) * (0.5 + this.random() * 0.5);
        state.retryAt = this.now() + Math.max(error.retryAfterMs || 0, backoff);
        state.lastError = { status: error.status || null, endpoint: error.endpoint || 'gmail.request', reason: error.reason || 'transient' };
        await this.store.setState(this.key, JSON.stringify(state));
        this.log('ranked_gmail_cooldown', { ...state.lastError, retryAt: state.retryAt });
      }
      throw error;
    }
  }
  async ingest() {
    let state = await this.read(), calls = 0;
    const save = () => this.store.setState(this.key, JSON.stringify(state));
    const request = async path => {
      if (calls >= this.maxCalls) throw pending();
      calls++;
      return this.access(GMAIL + path, { claimed: true });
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
          if (error.status !== 404) throw error;
        }
        work.pending.shift(); work.seen[id] = true;
        await save();
        continue;
      }
      if (work.done) {
        // The single JSON write commits both cursor and evidence; judgement is separate.
        state.v = SCHEMA_VERSION;
        Object.assign(state.outreach, work.outreach); Object.assign(state.replies, work.replies); Object.assign(state.signed, work.signed);
        state.consumed = work.mode === 'bootstrap' ? work.baseline : work.latest || work.baseline;
        delete state.work; delete state.retryAt; delete state.lastError; state.failures = 0;
        await save(); return state;
      }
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
      Object.assign(state.outreach, state.work.outreach); Object.assign(state.replies, state.work.replies); Object.assign(state.signed, state.work.signed);
      state.consumed = state.work.mode === 'bootstrap' ? state.work.baseline : state.work.latest || state.work.baseline;
      delete state.work; delete state.retryAt; delete state.lastError; state.failures = 0;
      await save(); return state;
    }
    throw pending();
  }
}
