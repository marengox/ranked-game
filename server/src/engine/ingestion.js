// Shared ingestion for conversation providers (Gmail and Unipile). This module owns the checkpoint, the lease,
// retries and backoff; a provider supplies only a "changes since cursor" adapter. Webhooks never carry data in: a hint
// only requests a sync, which reads the provider like a poll would, so a lost or repeated hint costs nothing.
//
// The checkpoint is { v, consumed, bootstrappedAt, retryAt, failures, lastError, work }. consumed is the provider cursor
// up to which everything has been read and published; bootstrappedAt is when the last published full scan started. A
// row a full scan reads carries fullReadAt, the instant that scan started, so what it finds from before then counts as
// history on its own day (engine/weeks.js readAsHistory); a change scan's rows carry none. work is the scan in flight: mode 'bootstrap' lists everything since `since`
// from a baseline cursor taken first, mode 'history' lists the changes since consumed. It holds the item ids still to
// read, the listing page, and the evidence staged so far. consumed only moves when a scan publishes, so a provider
// error, an exhausted budget or a restart never moves it; the next sync resumes the work where it stopped.
//
// A full scan again (rebootstrapAfter): a provider can backfill items dated before the checkpoint (an account whose
// history is still being imported), which change scans never list. A feed whose last full scan started before
// rebootstrapAfter scans in full again, from a fresh baseline: an in-flight scan is replaced, keeping what it staged,
// and published rows are kept (a full scan publishes over them by ref), so nothing read is lost and only the calls are
// spent again. An in-flight full scan that started after rebootstrapAfter just resumes.
//
// Ports:
// - adapter: { name, label, version, kinds, start, changes, read, transient? } (see createIngestion).
// - request(arg): the provider's HTTP; every call the adapter makes goes through it, so this module can budget, cool
//   down and back off each one. Tests pass a fake.
// - storage: { state(), checkpoint(state, publish) }. checkpoint(state) persists the cursor and the work in flight with
//   its staged evidence; checkpoint(state, true) also publishes the staged evidence and drops the work.
// - store: claim/release for the lease (optional; without them there is no lease).
import { randomUUID } from 'node:crypto';

const LEASE_MS = 10 * 60_000;
const SAVE_EVERY = 50;
const MAX_FAILURES = 12;
const MAX_BACKOFF_MS = 15 * 60_000;

// Rate limits, timeouts, server errors and network failures (no status) are worth retrying later.
export const transientStatus = (error) => error.status === 429 || error.status === 408 || error.status >= 500 || !error.status;

// A sync that could not finish now (lease held elsewhere, budget spent) but made or kept its progress.
const pendingError = (label) => Object.assign(new Error(`${label} checkpoint pending`), { transient: true, pending: true });
const cooldownError = (label, state) => Object.assign(new Error(`${label} cooldown`), { transient: true, retryAt: state.retryAt, ...state.lastError });

// The checkpoint kept as one JSON value under `key` in the store's key-value state, for providers without their own
// tables. evidence(windows) reads published rows by kind: { kind: since-or-null }.
export function keyValueStorage(store, key, kinds) {
  const empty = () => Object.fromEntries(kinds.map((k) => [k, {}]));
  return {
    async state() { return { ...empty(), ...JSON.parse(await store.getState(key) || '{}') }; },
    async checkpoint(state, publish = false) {
      if (publish) {
        for (const k of kinds) Object.assign(state[k] ??= {}, state.work[k]);
        delete state.work;
      }
      await store.setState(key, JSON.stringify(state));
    },
    async evidence(windows) {
      const state = await this.state();
      return Object.fromEntries(kinds.map((k) => [k, Object.values(state[k]).filter((r) => k in windows && (!windows[k] || r.at >= windows[k]))]));
    },
  };
}

// One provider feed (one account of one provider). adapter:
// - name: lease kind `${name}_ingest` and log event `ranked_${name}_cooldown`; label: the provider in error messages.
// - version: a checkpoint written by another version re-bootstraps once.
// - kinds: the evidence kinds read() returns, each a list of rows keyed by row.ref.
// - start(request) -> cursor: the provider's current cursor, taken before a full scan so nothing arriving during it is
//   skipped.
// - changes(request, { cursor, page, since }) -> { ids, next, cursor? } or null when the cursor has expired. A null
//   cursor lists everything since `since`. next is the following page; cursor, when given, is the newest cursor seen.
// - read(request, id) -> { kind: rows } or null when the item is gone.
// - transient(error): whether an error cools the feed down (default transientStatus).
export function createIngestion({ store, owner, adapter, request, storage, since, now = Date.now, random = Math.random, log = () => {}, maxCalls = 500, rebootstrapAfter = null }) {
  const { label, kinds } = adapter;
  const lease = adapter.name + '_ingest';
  const transient = adapter.transient ?? transientStatus;
  const empty = () => Object.fromEntries(kinds.map((k) => [k, {}]));
  const cooling = (state) => { if (state.retryAt > now()) throw cooldownError(label, state); };

  async function leased(fn) {
    if (!store?.claim) return fn();
    const holder = randomUUID();
    if (!await store.claim(lease, owner, holder, LEASE_MS)) throw pendingError(label);
    try { return await fn(); }
    finally { await store.release?.(lease, owner, holder); }
  }

  // One provider request. A transient failure cools the whole feed down with exponential backoff and jitter (or the
  // provider's Retry-After when longer), persisted so every process and the one-off reads honour it.
  async function attempt(state, arg) {
    cooling(state);
    try { return await request(arg); }
    catch (error) {
      if (transient(error)) {
        state.failures = Math.min((state.failures || 0) + 1, MAX_FAILURES);
        const backoff = Math.min(MAX_BACKOFF_MS, 1000 * 2 ** state.failures) * (0.5 + random() * 0.5);
        state.retryAt = now() + Math.max(error.retryAfterMs || 0, backoff);
        state.lastError = { status: error.status || null, endpoint: error.endpoint || adapter.name + '.request', reason: error.reason || 'transient' };
        await storage.checkpoint(state);
        log(`ranked_${adapter.name}_cooldown`, { ...state.lastError, retryAt: state.retryAt });
      }
      throw error;
    }
  }

  async function scan() {
    const state = await storage.state();
    const save = () => storage.checkpoint(state);
    let calls = 0, read = 0;
    const budgeted = async (arg) => {
      if (calls >= maxCalls) throw pendingError(label);
      calls++;
      return attempt(state, arg);
    };
    cooling(state);
    const bootstrap = async () => {
      const baseline = await adapter.start(budgeted);
      const staged = Object.fromEntries(kinds.map((k) => [k, { ...state.work?.[k] }]));
      state.work = { mode: 'bootstrap', baseline, startedAt: now(), pending: [], seen: {}, ...staged };
      await save();
    };
    const lastFull = state.work?.mode === 'bootstrap' ? state.work.startedAt : state.bootstrappedAt;
    const stale = rebootstrapAfter !== null && rebootstrapAfter !== undefined && !(lastFull >= rebootstrapAfter);
    if ((!state.work && (!state.consumed || state.v !== adapter.version)) || stale) await bootstrap();
    if (!state.work) {
      state.work = { mode: 'history', baseline: state.consumed, pending: [], seen: {}, ...empty() };
      await save();
    }
    for (const k of kinds) state.work[k] ??= {};
    while (calls < maxCalls) {
      const work = state.work;
      // A full scan reads as it lists (its backlog can be large); a change scan lists every page first, so an item
      // changed many times is read once.
      if (work.pending.length && (work.mode === 'bootstrap' || work.done)) {
        const id = work.pending[0];
        let found;
        try { found = await adapter.read(budgeted, id); }
        catch (error) { await save(); throw error; }
        // A full scan stamps what it reads with when it started: what it finds from before then is history, read
        // after the fact (engine/weeks.js readAsHistory). A change scan's rows carry no stamp.
        const fullReadAt = work.mode === 'bootstrap' ? new Date(work.startedAt ?? now()).toISOString() : null;
        for (const k of kinds) for (const row of found?.[k] ?? []) work[k][row.ref] = fullReadAt ? { ...row, fullReadAt } : row;
        work.pending.shift(); work.seen[id] = true;
        if (++read % SAVE_EVERY === 0 || (!work.pending.length && !work.done)) await save();
        continue;
      }
      if (work.done) break;
      const page = await adapter.changes(budgeted, { cursor: work.mode === 'history' ? work.baseline : null, page: work.pageToken ?? null, since });
      if (!page) { await bootstrap(); continue; }
      if (page.cursor) work.latest = String(page.cursor);
      work.pending = [...new Set([...work.pending, ...(page.ids ?? []).filter((id) => id && !work.seen[id])])];
      work.pageToken = page.next || null; work.done = !work.pageToken;
      await save();
    }
    // Publish a finished scan without charging another request.
    if (state.work.done && !state.work.pending.length) {
      state.v = adapter.version;
      state.consumed = state.work.mode === 'bootstrap' ? state.work.baseline : state.work.latest || state.work.baseline;
      if (state.work.mode === 'bootstrap') state.bootstrappedAt = state.work.startedAt ?? now();
      delete state.retryAt; delete state.lastError; state.failures = 0;
      await storage.checkpoint(state, true);
      return;
    }
    await save();
    throw pendingError(label);
  }

  return {
    // Read every change since the checkpoint and publish it. Throws a pending error (transient) when it could not
    // finish now, a cooldown error while backing off, or the provider's error; none of them moves the checkpoint.
    sync: () => leased(scan),
    // One request outside a sync (an evidence lookup), under the same lease and cooldown.
    call: (arg) => leased(async () => attempt(await storage.state(), arg)),
    state: () => storage.state(),
    async status() {
      const state = await storage.state();
      const unbootstrapped = !state.consumed || state.v !== adapter.version;
      return {
        pending: Boolean(state.work) || unbootstrapped,
        bootstrapPending: state.work?.mode === 'bootstrap' || unbootstrapped,
        nextPage: Boolean(state.work?.pageToken || state.work?.pending?.length),
        retryAt: state.retryAt ?? null, consumed: state.consumed ?? null,
        ...(state.lastError ? { error: state.lastError } : {}),
      };
    },
  };
}
