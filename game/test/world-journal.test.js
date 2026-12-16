import test from 'node:test';
import assert from 'node:assert/strict';
import { createJournalStore, JOURNAL_CELL_SIZE } from '../src/world/journal.js';

function memory() {
  const values = new Map();
  return { getItem: key => values.get(key) ?? null, setItem: (key, text) => values.set(key, text), values };
}

const fixture = { source: 'fixture', demo: true, me: 'ada' };
const api = { source: 'api', demo: false, me: 'ada' };
const blank = { cells: [], records: {} };

test('fixture and demo journals survive reopening, isolated by player, World and preview; no network', async () => {
  const storage = memory();
  const open = (data = fixture, seed = 'isles') => createJournalStore({
    data, live: true, seed, storage, fetch: () => assert.fail('preview used the network'),
  });
  assert.equal(JOURNAL_CELL_SIZE, 16);
  const store = open();
  assert.deepEqual(await store.get(), blank);
  await store.reveal(['1,-1', '0,0', '1,-1']);
  await store.record('blue-pass');
  await open().record('blue-pass');
  const fromDisk = await open().get();
  assert.deepEqual(fromDisk, { cells: ['0,0', '1,-1'], records: { 'blue-pass': { count: 1 } } });
  fromDisk.records['blue-pass'].count = 99;
  assert.equal((await store.get()).records['blue-pass'].count, 1);
  assert.deepEqual(await open({ ...fixture, me: 'ben' }).get(), blank);
  assert.deepEqual(await open(fixture, 'valley').get(), blank);
  assert.deepEqual(await open({ ...api, demo: true }).get(), blank);
  assert.equal(storage.values.size, 1);
});

test('activity completions from two visits merge, replay once, keep personal bests and no history of results', async () => {
  const storage = memory();
  const open = () => createJournalStore({ data: fixture, seed: 'camp', storage });
  const a = open(), b = open();
  await Promise.all([a.record('race', { eventId: 'one', ms: 1500 }), b.record('race', { eventId: 'two', ms: 1100 })]);
  await open().record('race', { eventId: 'one', ms: 800 });
  await b.record('music', { score: 8 });
  await a.record('music', { score: 0 });
  await a.record('fishing', {});
  await b.record('fishing', {});
  assert.deepEqual((await open().get()).records, {
    race: { count: 2, bestMs: 1100 }, music: { count: 2, best: 8 }, fishing: { count: 2 },
  });
  assert.ok(![...storage.values.values()][0].includes('1500'));
});

test('invalid entries, missing identity and blocked storage reject, not silent successes', async () => {
  const storage = memory();
  const store = createJournalStore({ data: fixture, storage, seed: 'camp' });
  for (const cells of [['-257,0'], ['0,256'], ['00,1'], ['-0,1'], ['1,1', '1.5,1'], [[1, 1]]]) {
    await assert.rejects(store.reveal(cells));
  }
  await assert.rejects(store.record('constructor'));
  await assert.rejects(store.record('pass', { ms: -1 }));
  await assert.rejects(store.record('pass', { score: 1.5 }));
  await assert.rejects(store.record('pass', { lp: 1 }));
  await assert.rejects(store.record('pass', { eventId: '' }));
  await assert.rejects(createJournalStore({ data: { ...api, me: null }, live: true, seed: 'camp', storage }).get());
  assert.deepEqual(await store.get(), blank);
  storage.setItem = () => { throw new Error('storage full'); };
  await assert.rejects(store.record('pass'), /storage full/);
  assert.deepEqual(await store.get(), blank);
});

function live(reply, storage = memory()) {
  const calls = [];
  const fetch = async (url, init) => {
    const query = new URL(url, 'https://example.test/play/');
    assert.equal(query.pathname, '/play/api/journal');
    assert.equal(query.searchParams.get('player'), 'ada');
    assert.equal(query.searchParams.get('seed'), 'camp');
    assert.equal(init.cache, 'no-store');
    const body = init.body && JSON.parse(init.body);
    calls.push(body);
    return reply(body);
  };
  const store = createJournalStore({ data: api, live: true, seed: 'camp', fetch, storage });
  return { store, calls };
}

const snapshot = delta => Response.json({ player: 'ada', seed: 'camp', ...blank, ...delta });

test('lazy live load, coalesced incremental reveals and record deltas retain the rest of the journal', async () => {
  const { store, calls } = live(body => {
    if (!body) return snapshot({ cells: ['0,0'], records: { stone: { count: 1 } } });
    if (body.cells) return snapshot(body);
    assert.equal(body.id, 'race');
    assert.equal(body.detail.ms, 500);
    assert.ok(body.detail.eventId);
    return snapshot({ records: { race: { count: 2, bestMs: 400 } } });
  });
  assert.equal(calls.length, 0);
  await Promise.all([store.get(), store.reveal(['0,0', '1,1']), store.reveal(['1,1', '-2,3'])]);
  await store.reveal(['1,1']);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1].cells.sort(), ['-2,3', '1,1']);
  const state = await store.record('race', { ms: 500 });
  assert.deepEqual(state.cells.sort(), ['-2,3', '0,0', '1,1']);
  assert.deepEqual(state.records, { stone: { count: 1 }, race: { count: 2, bestMs: 400 } });
  const cells = Array.from({ length: 512 }, (_, i) => (i - 256) + ',1');
  await store.reveal(cells);
  assert.equal(calls.length, 5);
  assert.ok(calls.slice(-2).every(body => body.cells.length <= 256));
});

test('failed live reads/writes and unexpected identities never fall back to local data or poison the queue', async () => {
  const storage = memory();
  const replies = [
    snapshot({ player: 'ben' }), snapshot({ seed: 'elsewhere' }), Response.json({}),
    new Response(null, { status: 403 }), snapshot({}), new Response(null, { status: 503 }),
    snapshot({ cells: ['1,0'] }),
  ];
  const { store, calls } = live(() => replies.shift(), storage);
  for (let i = 0; i < 4; i++) await assert.rejects(store.get());
  await store.get();
  await assert.rejects(store.reveal(['1,0']));
  const state = await store.reveal(['1,0']);
  assert.deepEqual(state.cells, ['1,0']);
  assert.deepEqual(calls.at(-2), calls.at(-1));
  assert.equal(storage.values.size, 0);
});

test('a stale session invalidates cached map cells, and an incomplete acknowledgement is not success', async () => {
  const stale = () => new Response(null, { status: 409 });
  const replies = [
    snapshot({ cells: ['0,0'], records: { pass: { count: 1 } } }), stale(), stale(),
    snapshot({}), snapshot({}),
  ];
  const { store } = live(() => replies.shift());
  await store.get();
  await assert.rejects(store.record('pass'), { status: 409 });
  await assert.rejects(store.reveal(['0,0']), { status: 409 });
  await store.get();
  await assert.rejects(store.record('fishing', {}));
});
