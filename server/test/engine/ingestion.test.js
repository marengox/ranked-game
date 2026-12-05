// Shared ingestion (engine/ingestion.js), tested through its interface with a fake "changes since cursor" provider:
// what a sync publishes, where the checkpoint ends up, and how many provider requests it costs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createIngestion, keyValueStorage, transientStatus } from '../../src/engine/ingestion.js';

// A key-value store with the lease port (claim/release), like the real store's judge_claims.
function memory() {
  const values = new Map(), leases = new Map();
  return {
    values, leases,
    getState: async (k) => values.get(k) ?? null,
    setState: async (k, v) => values.set(k, v),
    claim: async (kind, ref, owner) => {
      const key = kind + ':' + ref;
      if (leases.has(key)) return false;
      leases.set(key, owner); return true;
    },
    release: async (kind, ref, owner) => { if (leases.get(kind + ':' + ref) === owner) leases.delete(kind + ':' + ref); },
  };
}

// A provider whose cursor is the number of changes it has seen. Each request is one HTTP call through `request`
// (the provider HTTP port), so tests count calls and inject failures there.
function provider() {
  const items = new Map(), gone = new Set(), log = [];
  let changes = [], expiredBelow = 0, fail = null;
  const http = async (call) => {
    log.push(call.op + (call.id ? ':' + call.id : ''));
    if (fail?.(call)) throw fail(call);
    if (call.op === 'cursor') return String(changes.length);
    if (call.op === 'list') {
      const all = call.cursor == null ? [...items.keys()] : changes.slice(Number(call.cursor));
      if (call.cursor != null && Number(call.cursor) < expiredBelow) throw Object.assign(new Error('gone'), { status: 404 });
      const start = Number(call.page ?? 0), ids = all.slice(start, start + 2);
      return { ids, next: start + 2 < all.length ? String(start + 2) : null, cursor: String(changes.length) };
    }
    if (call.op === 'read') {
      if (gone.has(call.id)) throw Object.assign(new Error('missing'), { status: 404 });
      return items.get(call.id);
    }
  };
  const adapter = {
    name: 'fake', label: 'Fake', version: 1, kinds: ['conversations'],
    start: async (request) => request({ op: 'cursor' }),
    changes: async (request, { cursor, page }) => {
      try { return await request({ op: 'list', cursor, page }); }
      catch (error) { if (error.status === 404) return null; throw error; }
    },
    read: async (request, id) => {
      try { const item = await request({ op: 'read', id }); return { conversations: [{ ref: id, at: item.at, text: item.text }] }; }
      catch (error) { if (error.status === 404) return null; throw error; }
    },
  };
  return {
    adapter, http, log,
    add(id, text = id, at = '2026-11-01T00:00:00Z') { items.set(id, { text, at }); changes.push(id); },
    // Deleted between listing and reading: still listed, but a read answers 404.
    drop(id) { gone.add(id); },
    expire() { expiredBelow = changes.length + 1; },
    failWhen(predicate, error) { fail = predicate ? (call) => predicate(call) && error : null; },
  };
}

const ingest = (store, fake, options = {}) => createIngestion({
  store, owner: 'ada', adapter: fake.adapter, request: fake.http, since: '2026-10-01T00:00:00Z',
  storage: keyValueStorage(store, 'fake_feed:ada', fake.adapter.kinds), now: () => 0, random: () => 0, ...options,
});
const published = async (store) => Object.keys(JSON.parse(await store.getState('fake_feed:ada')).conversations ?? {}).sort();
const consumed = async (store) => (await ingest(store, provider()).state()).consumed;

test('a first sync takes the cursor before listing everything, then later syncs read only changes since it', async () => {
  const store = memory(), fake = provider();
  fake.add('a'); fake.add('b'); fake.add('c');
  await ingest(store, fake).sync();
  assert.deepEqual(fake.log, ['cursor', 'list', 'read:a', 'read:b', 'list', 'read:c']);
  assert.deepEqual(await published(store), ['a', 'b', 'c']);
  assert.equal(await consumed(store), '3');

  fake.log.length = 0;
  await ingest(store, fake).sync();
  assert.deepEqual(fake.log, ['list'], 'nothing changed: one changes request, no reads');
  fake.add('d'); fake.add('a', 'a again'); fake.add('d');
  fake.log.length = 0;
  await ingest(store, fake).sync();
  assert.deepEqual(fake.log, ['list', 'list', 'read:d', 'read:a'], 'every change page is listed first, then each changed item is read once');
  assert.equal(await consumed(store), '6');
  assert.equal(JSON.parse(await store.getState('fake_feed:ada')).conversations.a.text, 'a again');
});

test('a full scan stamps the rows it reads with when it started; a change scan does not', async () => {
  const store = memory(), fake = provider();
  let clock = Date.parse('2026-11-18T12:00:00Z');
  const rows = async () => JSON.parse(await store.getState('fake_feed:ada')).conversations;
  fake.add('a');
  await ingest(store, fake, { now: () => clock }).sync();
  assert.equal((await rows()).a.fullReadAt, '2026-11-18T12:00:00.000Z');
  clock += 3_600_000;
  fake.add('b'); fake.add('a', 'a again');
  await ingest(store, fake, { now: () => clock }).sync();
  assert.equal((await rows()).b.fullReadAt, undefined);
  assert.equal((await rows()).a.fullReadAt, undefined, 'read again by a change scan: the new row is live');
  // A full scan again (rebootstrapAfter) stamps everything it reads with its own start.
  clock += 3_600_000;
  await ingest(store, fake, { now: () => clock, rebootstrapAfter: clock }).sync();
  assert.deepEqual(Object.values(await rows()).map((r) => r.fullReadAt), ['2026-11-18T14:00:00.000Z', '2026-11-18T14:00:00.000Z']);
});

test('a provider error never moves the checkpoint, keeps staged work, and backs off before the next request', async () => {
  const store = memory(), fake = provider(), logs = [];
  fake.add('a'); await ingest(store, fake).sync();
  fake.add('b'); fake.add('c');
  fake.failWhen((call) => call.id === 'c', Object.assign(new Error('unavailable'), { status: 503, retryAfterMs: 120_000 }));
  let now = 1000;
  await assert.rejects(ingest(store, fake, { now: () => now, log: (...x) => logs.push(x) }).sync(), /unavailable/);
  const state = await ingest(store, fake).state();
  assert.equal(state.consumed, '1', 'the cursor stays where the last complete sync left it');
  assert.deepEqual(Object.keys(state.work.conversations), ['b'], 'what was read is staged, not published');
  assert.deepEqual(await published(store), ['a']);
  assert.equal(state.retryAt, 1000 + 120_000, 'Retry-After wins over a shorter backoff');
  assert.deepEqual(logs.map(([event]) => event), ['ranked_fake_cooldown']);

  fake.log.length = 0;
  await assert.rejects(ingest(store, fake, { now: () => now }).sync(), /Fake cooldown/);
  await assert.rejects(ingest(store, fake, { now: () => now }).call({ op: 'cursor' }), /Fake cooldown/, 'one-off reads share the cooldown');
  assert.deepEqual(fake.log, [], 'no request while cooling down');

  fake.failWhen(null);
  now += 120_001;
  await ingest(store, fake, { now: () => now }).sync();
  assert.deepEqual(fake.log, ['read:c'], 'the sync resumes where it stopped, without listing or reading again');
  assert.deepEqual(await published(store), ['a', 'b', 'c']);
  const done = await ingest(store, fake).state();
  assert.equal(done.consumed, '3'); assert.equal(done.retryAt, undefined); assert.equal(done.failures, 0);
});

test('a non-transient provider error does not move the checkpoint or cool down', async () => {
  const store = memory(), fake = provider();
  fake.add('a'); await ingest(store, fake).sync();
  fake.add('b');
  fake.failWhen((call) => call.op === 'list', Object.assign(new Error('bad request'), { status: 400 }));
  await assert.rejects(ingest(store, fake).sync(), /bad request/);
  const state = await ingest(store, fake).state();
  assert.equal(state.consumed, '1'); assert.equal(state.retryAt, undefined);
  fake.failWhen(null);
  await ingest(store, fake).sync();
  assert.equal(await consumed(store), '2');
});

test('backoff doubles per consecutive failure, with jitter, up to fifteen minutes', async () => {
  const store = memory(), fake = provider(), waits = [];
  fake.failWhen(() => true, Object.assign(new Error('quota'), { status: 429 }));
  let now = 0;
  for (let i = 0; i < 14; i++) {
    await assert.rejects(ingest(store, fake, { now: () => now, random: () => 1 }).sync(), /quota/);
    const { retryAt } = await ingest(store, fake).state();
    waits.push(retryAt - now); now = retryAt;
  }
  assert.deepEqual(waits.slice(0, 4), [2000, 4000, 8000, 16000]);
  assert.equal(Math.max(...waits), 15 * 60_000);
  await assert.rejects(ingest(store, fake, { now: () => now, random: () => 0 }).sync(), /quota/);
  assert.equal((await ingest(store, fake).state()).retryAt - now, 15 * 60_000 / 2, 'jitter takes up to half off');
});

test('an expired cursor re-reads everything, keeping the old cursor until the new scan is complete', async () => {
  const store = memory(), fake = provider();
  fake.add('a'); fake.add('b'); await ingest(store, fake).sync();
  fake.add('c'); fake.expire();
  await assert.rejects(ingest(store, fake, { maxCalls: 4 }).sync(), /Fake checkpoint pending/);
  assert.equal(await consumed(store), '2');
  fake.log.length = 0;
  await ingest(store, fake).sync();
  assert.equal(await consumed(store), '3');
  assert.deepEqual(await published(store), ['a', 'b', 'c']);
  assert.ok(!fake.log.includes('read:a'), 'items read before the budget ran out are not read again');
});

test('a bounded sync checkpoints its progress; a gone item is skipped, not retried', async () => {
  const store = memory(), fake = provider();
  for (const id of ['a', 'b', 'c', 'd', 'e']) fake.add(id);
  fake.drop('b');
  let passes = 0;
  for (;;) {
    passes++;
    try { await ingest(store, fake, { maxCalls: 2 }).sync(); break; }
    catch (error) { assert.equal(error.transient, true); assert.equal(error.pending, true); }
  }
  assert.equal(passes, 5);
  assert.equal(fake.log.length, 9, 'every request happens once: cursor, 3 list pages, 5 reads');
  assert.deepEqual(await published(store), ['a', 'c', 'd', 'e']);
  assert.equal(await consumed(store), '5');
});

test('one lease per feed: a held lease makes a sync or a one-off read wait, and is released after either', async () => {
  const store = memory(), fake = provider();
  fake.add('a');
  await store.claim('fake_ingest', 'ada', 'someone else');
  await assert.rejects(ingest(store, fake).sync(), (error) => error.pending && error.transient);
  await assert.rejects(ingest(store, fake).call({ op: 'cursor' }), (error) => error.pending);
  assert.deepEqual(fake.log, []);
  await store.release('fake_ingest', 'ada', 'someone else');
  await ingest(store, fake).sync();
  assert.equal(await ingest(store, fake).call({ op: 'cursor' }), '1');
  fake.failWhen(() => true, Object.assign(new Error('boom'), { status: 500 }));
  await assert.rejects(ingest(store, fake, { now: () => 5 }).sync(), /boom/);
  assert.equal(store.leases.size, 0);
});

test('status reports a feed that is bootstrapping, mid-scan, cooling down, or caught up', async () => {
  const store = memory(), fake = provider();
  assert.deepEqual(await ingest(store, fake).status(), { pending: true, bootstrapPending: true, nextPage: false, retryAt: null, consumed: null });
  fake.add('a'); fake.add('b'); fake.add('c');
  await assert.rejects(ingest(store, fake, { maxCalls: 2 }).sync(), /pending/);
  assert.deepEqual(await ingest(store, fake).status(), { pending: true, bootstrapPending: true, nextPage: true, retryAt: null, consumed: null });
  await ingest(store, fake).sync();
  assert.deepEqual(await ingest(store, fake).status(), { pending: false, bootstrapPending: false, nextPage: false, retryAt: null, consumed: '3' });
  fake.failWhen(() => true, Object.assign(new Error('quota'), { status: 429, endpoint: 'fake.list', reason: 'rate' }));
  await assert.rejects(ingest(store, fake, { now: () => 0 }).sync());
  const status = await ingest(store, fake).status();
  assert.equal(status.consumed, '3'); assert.ok(status.retryAt > 0);
  assert.deepEqual(status.error, { status: 429, endpoint: 'fake.list', reason: 'rate' });
});

test('transient statuses: rate limits, timeouts, server errors and network failures', () => {
  for (const status of [429, 408, 500, 503, undefined]) assert.equal(transientStatus({ status }), true, String(status));
  for (const status of [400, 401, 403, 404]) assert.equal(transientStatus({ status }), false, String(status));
});
