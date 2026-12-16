import test from 'node:test';
import assert from 'node:assert/strict';
import { createLiveClient, singleFlight } from '../src/data/live-client.js';

const tuple = (board = 'b1', game = 'g1', activity = 'a1') => ({ boardVersion: board, gameVersion: game, activityVersion: activity });
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
function setup(options = {}) {
  const page = new EventTarget(), document = new EventTarget();
  document.visibilityState = 'visible';
  let time = 0, seq = 0, value = tuple(), fail = false;
  const timers = new Map(), sources = [], calls = [], changes = [], statuses = [];
  class Source extends EventTarget {
    constructor(url) { super(); this.url = url; this.closed = false; sources.push(this); }
    close() { this.closed = true; }
    emit(value) { this.dispatchEvent(new MessageEvent('invalidate', { data: typeof value === 'string' ? value : JSON.stringify(value) })); }
  }
  const client = createLiveClient({
    document, page, EventSource: Source,
    setTimeout: (fn, ms) => { const id = ++seq; timers.set(id, { fn, at: time + ms }); return id; },
    clearTimeout: (id) => timers.delete(id),
    fetchFn: async (url, init) => { calls.push({ url, init }); if (fail) throw Error('offline'); return { ok: true, json: async () => value }; },
    onBoard: async (v) => changes.push(['board', v]), onGame: async (v) => changes.push(['game', v]),
    onActivity: async (v) => changes.push(['activity', v]), onStatus: (s) => statuses.push(s), ...options,
  });
  return {
    client, document, page, timers, sources, calls, changes, statuses,
    value(next) { value = next; }, fail(next) { fail = next; },
    async advance(ms) {
      const target = time + ms;
      await flush();
      for (;;) {
        const due = [...timers].filter(([, t]) => t.at <= target).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        timers.delete(due[0]); time = due[1].at; due[1].fn(); await flush();
      }
      time = target; await flush();
    },
    hidden() { document.visibilityState = 'hidden'; document.dispatchEvent(new Event('visibilitychange')); },
    visible() { document.visibilityState = 'visible'; document.dispatchEvent(new Event('visibilitychange')); },
  };
}

test('demo/offline gate creates no connection, listeners, requests or timers', async () => {
  const h = setup({ enabled: false }); await flush();
  h.page.dispatchEvent(new Event('focus')); await h.advance(120000);
  assert.equal(h.sources.length, 0); assert.equal(h.calls.length, 0); assert.equal(h.timers.size, 0);
});

test('initial tuple catches up all parts; duplicates and unchanged parts never refetch', async () => {
  const h = setup(); await flush();
  assert.deepEqual(h.changes, [['board', 'b1'], ['game', 'g1'], ['activity', 'a1']]);
  h.sources[0].emit(tuple()); await flush();
  assert.equal(h.changes.length, 3);
  h.sources[0].emit(tuple('b2')); await flush();
  assert.deepEqual(h.changes.at(-1), ['board', 'b2']); assert.equal(h.changes.length, 4);
  h.sources[0].emit(tuple('b2', 'g1', 'a2')); await flush();
  assert.deepEqual(h.changes.at(-1), ['activity', 'a2']); h.client.stop();
});

test('in-flight invalidations serialize and consume the latest tuple without dropping changes', async () => {
  let finish, active = 0, max = 0;
  const received = [];
  const h = setup({ onBoard: async (v) => {
    max = Math.max(max, ++active); received.push(v);
    if (v === 'b1') await new Promise((resolve) => { finish = resolve; });
    active--;
  } });
  await flush(); h.sources[0].emit(tuple('b2')); h.sources[0].emit(tuple('b3')); await flush();
  assert.deepEqual(received, ['b1']); finish(); await flush();
  assert.deepEqual(received, ['b1', 'b3']); assert.equal(max, 1); h.client.stop();
});


test('an activity-only delta during a board-only refresh drains immediately without polling', async () => {
  let finish, active = 0, max = 0;
  const h = setup({ onBoard: async (v) => {
    max = Math.max(max, ++active);
    if (v === 'b2') await new Promise((resolve) => { finish = resolve; });
    active--;
  } });
  await flush();
  h.sources[0].emit(tuple('b2')); await flush();
  h.sources[0].emit(tuple('b2', 'g1', 'a2')); await flush();
  assert.deepEqual(h.changes.filter(([kind]) => kind === 'activity'), [['activity', 'a1']]);
  finish(); await flush();
  assert.deepEqual(h.changes.filter(([kind]) => kind === 'activity'), [['activity', 'a1'], ['activity', 'a2']]);
  assert.equal(h.calls.length, 1, 'no polling or focus catchup was needed');
  assert.equal(max, 1); h.client.stop();
});

test('draining a newly changed key never hot-retries an unchanged failed consumer or acknowledges it', async () => {
  let finish, attempts = 0;
  const h = setup({ onBoard: async (v) => {
    if (v !== 'b2') return;
    attempts++;
    if (attempts === 1) await new Promise((resolve) => { finish = resolve; });
    if (attempts <= 2) throw Error('board offline');
  } });
  await flush();
  h.sources[0].emit(tuple('b2')); await flush();
  h.value(tuple('b2', 'g1', 'a2')); h.sources[0].emit(tuple('b2', 'g1', 'a2')); await flush();
  finish(); await flush();
  assert.deepEqual(h.changes.filter(([kind]) => kind === 'activity'), [['activity', 'a1'], ['activity', 'a2']]);
  assert.equal(attempts, 1, 'failed board is not retried while draining the newly pending activity');
  await h.advance(19999); assert.equal(attempts, 1);
  await h.advance(1); assert.equal(attempts, 2, 'failed version was not acknowledged and retries at bounded interval');
  await h.advance(20000); assert.equal(attempts, 3, 'second failure was not acknowledged either');
  await h.advance(20000); assert.equal(attempts, 3, 'successful version is acknowledged');
  h.client.stop();
});

test('failed refreshes retain their invalidation and retry only on the bounded polling loop', async () => {
  let attempts = 0;
  const h = setup({ onBoard: async () => { if (++attempts === 1) throw Error('temporary'); } });
  await flush(); assert.equal(attempts, 1); assert.equal(h.statuses.at(-1), 'unavailable');
  await h.advance(19999); assert.equal(attempts, 1);
  await h.advance(1); assert.equal(attempts, 2);
  await h.advance(20000); assert.equal(attempts, 2); h.client.stop();
});

test('hidden tabs close SSE and stop polling; visible/page restore catches up once without duplicate connections', async () => {
  const h = setup(); await flush(); h.hidden();
  assert.ok(h.sources[0].closed); assert.equal(h.timers.size, 0);
  const count = h.calls.length; await h.advance(120000); assert.equal(h.calls.length, count);
  h.value(tuple('b2')); h.visible(); h.page.dispatchEvent(new Event('pageshow')); await flush();
  assert.equal(h.sources.filter((s) => !s.closed).length, 1);
  assert.deepEqual(h.changes.at(-1), ['board', 'b2']);
  h.page.dispatchEvent(new Event('pagehide')); assert.equal(h.timers.size, 0);
  h.page.dispatchEvent(new Event('pageshow')); await flush();
  assert.equal(h.sources.filter((s) => !s.closed).length, 1);
  h.client.stop(); assert.equal(h.timers.size, 0);
  const requests = h.calls.length; h.page.dispatchEvent(new Event('focus')); h.visible(); await h.advance(60000);
  assert.equal(h.calls.length, requests);
});

test('SSE errors including auth rejection close native retry and use fallback polling before bounded reconnect', async () => {
  const h = setup(); await flush(); h.sources[0].onerror();
  assert.ok(h.sources[0].closed); h.value(tuple('b2'));
  await h.advance(20000); assert.deepEqual(h.changes.at(-1), ['board', 'b2']);
  assert.equal(h.sources.length, 1); await h.advance(40000); assert.equal(h.sources.length, 2); h.client.stop();
});

test('missing EventSource still polls; unreachable versions retain last board and report unknown status', async () => {
  const h = setup({ EventSource: null }); await flush();
  assert.equal(h.sources.length, 0); assert.equal(h.statuses.at(-1), 'polling');
  h.fail(true); await h.advance(20000);
  assert.equal(h.changes.length, 3); assert.equal(h.statuses.at(-1), 'unavailable');
  h.fail(false); h.value(tuple('b2')); h.page.dispatchEvent(new Event('focus')); await flush();
  assert.deepEqual(h.changes.at(-1), ['board', 'b2']); h.client.stop();
});

test('malformed stream messages do not corrupt acknowledged versions', async () => {
  const h = setup(); await flush();
  h.sources[0].emit('{bad'); h.sources[0].emit({ boardVersion: 'broken' }); await flush();
  assert.equal(h.changes.length, 3); assert.equal(h.statuses.at(-1), 'unavailable');
  h.sources[0].emit(tuple('b2')); await flush(); assert.deepEqual(h.changes.at(-1), ['board', 'b2']); h.client.stop();
});

test('singleFlight shares simultaneous reloads and releases failed work for a later retry', async () => {
  let release, calls = 0;
  const run = singleFlight(() => { calls++; return new Promise((resolve) => { release = resolve; }); });
  const first = run(), second = run(); await flush(); assert.equal(first, second); assert.equal(calls, 1);
  release('board'); assert.equal(await first, 'board');
  const third = run(); await flush(); assert.equal(calls, 2); release('new board'); await third;
  let attempts = 0; const retry = singleFlight(() => { if (++attempts === 1) throw Error('offline'); return 'ok'; });
  await assert.rejects(retry(), /offline/); assert.equal(await retry(), 'ok');
});

test('strict inventory failure is not acknowledged: retry keeps state and never reflashes scored cards', async () => {
  const { loadGame } = await import('../src/game/inventory.js');
  const { defaultLoadout } = await import('../src/game/catalog.js');
  const { eventCards } = await import('../src/data/lp-events.js');
  const board = { openDay: '2026-11-12', players: [{ id: 'ben', name: 'Ben', events: [
    { kind: 'pr', ref: 'repo#1', at: '2026-11-12T18:00:00Z', lp: 6.7 },
  ] }] };
  let broken = false, inventoryRequests = 0, flashes = 0;
  const server = { version: 1, launchWeek: '2026-11-13', inventory: { ben: [{ item: 'rag-tunic', week: null, reason: 'default' }] }, loadouts: { ben: defaultLoadout() } };
  const game = await loadGame({ board, me: 'ben', watch: false, storage: null,
    fetch: async () => { inventoryRequests++; if (broken) throw Error('offline'); return { ok: true, status: 200, json: async () => server }; } });
  const inventory = game.inventory, snapshot = structuredClone(inventory), seen = new Set();
  broken = true;
  const h = setup({
    onBoard: async () => { const result = eventCards(board, seen); flashes += result.cards.length; for (const key of result.all) seen.add(key); },
    onGame: () => game.refresh({ strict: true }),
  });
  await flush(); assert.equal(inventoryRequests, 2); assert.equal(flashes, 1);
  assert.equal(game.inventory, inventory); assert.deepEqual(game.inventory, snapshot);
  broken = false; await h.advance(20000);
  assert.equal(inventoryRequests, 3, 'unchanged failed game tuple is retried');
  assert.equal(flashes, 1, 'already-successful board tuple is not consumed again');
  await h.advance(20000); assert.equal(inventoryRequests, 3, 'successful retry is acknowledged');
  h.value(tuple('b2')); await h.advance(20000); assert.equal(flashes, 1, 'existing event keys stay deduplicated on later boards');
  h.client.stop(); game.stop();
});

test('a hung versions request times out, remains bounded, and is aborted on page hide', async () => {
  let attempts = 0, aborted = 0;
  const h = setup({ fetchFn: async (url, { signal }) => {
    attempts++;
    return new Promise((resolve, reject) => signal.addEventListener('abort', () => { aborted++; reject(Error('aborted')); }));
  } });
  await h.advance(12000); assert.equal(attempts, 1); assert.equal(aborted, 1);
  await h.advance(8000); assert.equal(attempts, 2);
  h.hidden(); await flush(); assert.equal(aborted, 2);
  await h.advance(120000); assert.equal(attempts, 2); h.client.stop();
});

test('a move refreshes only the street, without requiring newer servers for older clients', async () => {
  const seen = [];
  const h = setup({ onWorld: async v => seen.push(v) });
  await flush();
  const before = [...h.changes];
  h.sources[0].emit({ ...tuple(), worldVersion: '0:1' });
  await flush();
  h.sources[0].emit({ ...tuple(), worldVersion: '0:1' });
  h.sources[0].emit({ ...tuple(), worldVersion: '1:1' });
  await flush();
  assert.deepEqual(seen, ['0:1', '1:1']);
  assert.deepEqual(h.changes, before);
  h.client.stop();
});
