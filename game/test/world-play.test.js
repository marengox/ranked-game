import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as flush } from 'node:timers/promises';
import { createSky } from '../../server/src/engine/sky.js';
import { readWorldWeather } from '../../server/src/engine/world-weather.js';
import { buildEstate } from '../src/game/estate.js';
import { memoryStorage } from '../src/game/inventory.js';
import { createWorldPlay } from '../src/world/play.js';

const office = { lat: 37.7749, lon: -122.4194 };
const now = Date.parse('2026-03-20T12:00:00Z');
const report = weather_code => ({ ok: true, json: async () => ({ current: { weather_code } }) });

// Mount real World play without presence or WebGL; the two clients share the
// server's office cache and receive separate snapshots through getJson.
function world(t, { office, regions, fetchFn }) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now });
  const sky = createSky({ fetchFn });
  const district = { seed: 'test', addresses: [{ id: 'ada', slot: 0 }] };
  const reads = [];
  t.mock.method(globalThis, 'fetch', async url => {
    assert.equal(url, 'api/world');
    reads.push(Date.now() - now);
    const weather = await readWorldWeather({ office, regions, sky });
    return { ok: true, json: async () => ({ district, weather }) };
  });
  const open = ({ sky, onMove }) => ({
    sky, onMove, reports: [],
    setSky(next, { refresh } = {}) {
      this.sky = next;
      if (refresh) this.reports.push(next);
    },
    setPeers() {}, dispose() {},
  });
  return {
    reads,
    async tick(ms) {
      t.mock.timers.tick(ms);
      await flush();
    },
    async enter(me, kind = 'village') {
      const play = createWorldPlay({
        data: { me, source: 'api', board: { players: [] } }, live: false,
        offline: { storage: null, fetch: async () => ({ ok: false }) },
        loadScene: () => ({ openVillage: open, openHome: open }),
      });
      const mount = await play.load({ kind, id: kind === 'home' ? me : undefined }, new AbortController().signal);
      await mount.admit();
      const handle = mount({});
      t.after(() => { if (play[kind]) handle.dispose(); });
      return { view: play[kind], leave: handle.dispose };
    },
  };
}

test('the first player catches up with a later arrival when rain arrives after entry', async t => {
  let calls = 0;
  const { tick, enter, reads } = world(t, { office, fetchFn: () => {
    calls++;
    return new Promise(resolve => setTimeout(() => resolve(report(65)), 2728));
  } });
  const opening = enter('ada');
  await tick(1500);
  const first = (await opening).view;
  assert.equal(first.sky.weather, 'clear', 'do not block entry on a slow office');
  await tick(1228);
  const later = (await enter('ben')).view;
  assert.equal(later.sky.weather, 'rain');
  await tick(4000 - 2728);
  assert.equal(first.sky.weather, later.sky.weather);
  assert.equal(first.sky.look.rain, 0.9);
  assert.equal(first.reports.length, 1, 'fade in the new report once');
  assert.equal(later.reports.length, 0);
  await tick(60_000);
  assert.equal(reads.length, 3);
  assert.equal(calls, 1, 'both players use the same cached report');
});

test('a late office report samples the new position outside and the Gate inside, never a departed scene', async t => {
  const north = { id: 'north', name: 'North', lat: 45, lon: 9, x: 0, z: -28 };
  const { tick, enter, reads } = world(t, { office, regions: [north], fetchFn: async url => {
    if (new URL(url).searchParams.get('latitude') === '37.8') return report(65);
    await new Promise(resolve => setTimeout(resolve, 3500));
    return report(75);
  } });
  const opening = Promise.all([enter('ben'), enter('ada', 'home'), enter('dev')]);
  await tick(0);
  await tick(1500);
  const [outside, inside, gone] = await opening;
  gone.leave();
  for (const { view } of [outside, inside]) {
    view.onMove({ x: 0, z: -28 });
    assert.equal(view.sky.look.snow, 0);
  }
  await tick(2000);
  await tick(500);
  assert.equal(outside.view.sky.look.snow, 0.9);
  assert.equal(inside.view.reports.length, 1);
  assert.ok(inside.view.sky.look.snow > 0 && inside.view.sky.look.snow < 0.1);
  assert.ok(inside.view.sky.look.rain > 0.8);
  assert.equal(gone.view.reports.length, 0);
  assert.equal(reads.length, 5, 'only the two mounted scenes recheck');
});

test('a failed office waits for normal polling; a pending result of that poll still catches up', async t => {
  let calls = 0;
  const { tick, enter, reads } = world(t, { office, fetchFn: async () => {
    if (++calls === 1) return { ok: false };
    await new Promise(resolve => setTimeout(resolve, 3200));
    return report(65);
  } });
  const { view } = await enter('ada');
  assert.equal(view.sky.weather, 'clear');
  await tick(299_999);
  assert.deepEqual(reads, [0]);
  await tick(1);
  await tick(1500);
  assert.equal(view.sky.weather, 'clear');
  await tick(1700);
  await tick(800);
  assert.equal(view.sky.weather, 'rain');
  assert.deepEqual(reads, [0, 300_000, 304_000]);
  assert.equal(calls, 2);
});

function playHarness(data, storage) {
  const play = createWorldPlay({
    data, game: { inventory: { ada: [{ item: 'riveted-vest' }] } },
    live: false, offline: { storage, fetch: async () => ({ ok: false, status: 404 }) },
    clock: { get() { return {}; }, onChange() { return () => {}; } },
    loadScene: () => ({
      openVillage(options) {
        return { ...options, changes: 0, syncHomes() { this.changes++; }, setPeers() {}, setSky() {}, dispose() {} };
      },
      openHome: options => ({ ...options, setSky() {}, dispose() {} }),
    }),
  });
  async function visit(kind, id) {
    const mount = await play.load({ kind, id }, new AbortController().signal);
    return async () => {
      await mount.admit();
      const handle = mount({});
      return { ...handle, view: play[kind] };
    };
  }
  return { play, visit };
}

test('a plot choice keeps the survey, moves the saved building, and reopens on the new Gate', async () => {
  const storage = memoryStorage();
  const data = { source: 'fixture', demo: true, me: 'ada', board: { players: [{ id: 'ada' }, { id: 'ben' }] } };
  const { visit } = playHarness(data, storage);
  const indoors = await (await visit('home', 'ada'))();
  const leave = await visit('village', 'ada');
  // Navigation prepares a destination before the dirty-exit prompt can commit.
  const { client } = indoors.view;
  const plan = buildEstate(client.home, 'study', new Set(['riveted-vest']));
  await client.save(plan.home);
  indoors.dispose();
  const outside = await leave();
  const { district, store, plots } = outside.view;
  const [first, neighbour] = district.homes;
  assert.equal(first.stage, 1);
  assert.equal(district.lots.length, 66);
  const { available, slot } = await plots.read();
  const choice = available.at(-1);
  await plots.select({ from: slot, slot: choice });
  assert.equal(district.homes[0], neighbour);
  assert.equal(district.homes.at(-1).stage, 1);
  assert.equal(district.homes.at(-1).slot, choice);
  assert.equal(outside.view.changes, 1);
  await store.record('swim');
  outside.dispose();
  const fresh = playHarness(data, storage);
  const again = await (await fresh.visit('village', 'ada'))();
  assert.deepEqual(again.view.spawn, district.lots[choice].gate);
  assert.equal(again.view.district.homes.at(-1).stage, 1);
  assert.equal((await again.view.store.get()).records.swim.count, 1);
  again.dispose();
});

test('an open Village updates surveyed Gates without changing terrain or waiting for the board', async t => {
  const ada = { id: 'ada', slot: 0 }, wren = { id: 'wren', slot: 1 };
  let addresses = [ada];
  t.mock.method(globalThis, 'fetch', async () => Response.json({ district: {
    seed: 'demo', surveySize: addresses.length + 64, addresses,
  } }));
  const { play, visit } = playHarness({ source: 'api', board: { players: [{ id: 'ada', name: 'Ada' }] } });
  const { view, dispose } = await (await visit('village'))();
  t.after(dispose);
  const { lots, homes } = view.district;
  const first = homes[0];
  addresses = [ada, wren, { id: 'later', slot: lots.length }];
  await play.refreshWorld();
  assert.deepEqual(homes.map(h => h.id), ['ada', 'wren']);
  const gate = homes[1].gate;
  addresses = [ada];
  await play.refreshWorld();
  assert.deepEqual(homes, [first]);
  addresses = [ada, wren];
  await play.refreshWorld();
  assert.equal(homes[1].gate, gate);
  assert.equal(homes[0], first);
  assert.equal(view.district.lots, lots);
  assert.equal(view.changes, 3);
});

test('a late street read cannot reverse a newer relocation or redraw an unchanged Village', async t => {
  const street = slot => Response.json({ district: {
    seed: 'demo', surveySize: 66, addresses: [{ id: 'ada', stage: 2, slot }, { id: 'ben', stage: 0, slot: 4 }],
  } });
  let resolve, requests = 0;
  t.mock.method(globalThis, 'fetch', async url => {
    if (url === 'api/world') return street(0);
    assert.equal(url, 'api/world?district=1');
    if (++requests === 1) return new Promise(done => { resolve = done; });
    return street(3);
  });
  const { play, visit } = playHarness({ source: 'api', board: { players: [] } });
  const { view, dispose } = await (await visit('village'))();
  const neighbour = view.district.homes[1];
  const old = play.refreshWorld();
  await play.refreshWorld();
  resolve(street(1));
  await old;
  await play.refreshWorld();
  assert.equal(view.district.homes[0].slot, 3);
  assert.equal(view.district.homes[1], neighbour);
  assert.equal(view.changes, 1);
  dispose();
});
