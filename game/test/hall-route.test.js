import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { playerRoute } from '../src/home/route.js';
import { catalogTabs } from '../src/home/edit/catalog.js';
import { defaultHome, validateHome, checkHomeSet } from '../src/game/home.js';
import { FURNITURE } from '../src/game/furniture.js';
import { hallLayout, hallMeta, hallTables } from '../src/game/halls.js';
import { hydrateGuildHall } from '../src/hall/guild-display.js';
import { createWorldPlay, hallDoorSpawn } from '../src/world/play.js';
import { createNavigation } from '../src/world/navigation.js';
import { buildModel } from '../src/voxel/model.js';
import { VOXEL } from '../src/voxel/contract.js';

const players = [{ id: 'ada' }, { id: 'ben' }];

test('playerRoute parses valid #hall/<venueId> routes and rejects malformed ones', () => {
  assert.deepEqual(playerRoute('#hall/tavern', players), { kind: 'hall', id: 'tavern', tab: null });
  assert.deepEqual(playerRoute('#hall/tavern-1', players), { kind: 'hall', id: 'tavern-1', tab: null });
  assert.deepEqual(playerRoute('#HALL/GUILD', players), { kind: 'hall', id: 'guild', tab: null });
  assert.deepEqual(playerRoute('#hall/library', players), { kind: 'hall', id: 'library', tab: null });
  // Halls work even when players list is empty
  assert.deepEqual(playerRoute('#hall/tavern', []), { kind: 'hall', id: 'tavern', tab: null });

  for (const bad of ['#hall', '#hall/', '#hall/market', '#hall/tavern-0', '#hall/guild-1', '#hall/library-2', '#hall/tavern/extra']) {
    assert.equal(playerRoute(bad, players), null, bad);
  }
});

test('hallOnly furniture is excluded from Home edit catalog and rejected in Home validation', () => {
  const home = defaultHome();
  const tabs = catalogTabs(home);
  const refs = new Set(tabs.flatMap((t) => t.groups.flatMap((g) => g.items.map((i) => i.ref))));
  const hallOnly = FURNITURE.filter((f) => f.hallOnly);
  assert.ok(hallOnly.length >= 9);
  for (const item of hallOnly) {
    assert.equal(refs.has(item.id), false, `${item.id} must not appear in Home catalog`);
  }
  const badHome = defaultHome();
  badHome.objects.push({ uid: 'poker', kind: 'furniture', ref: 'poker-table', space: 'main', at: [2, 2], rot: 0 });
  assert.equal(validateHome(badHome).ok, false);
  assert.equal(checkHomeSet(badHome).ok, false);
});

test('hydrateGuildHall places live beaten raid trophies on the north dais and binds top-rank crests', () => {
  const base = hallLayout('guild');
  const data = {
    board: {
      openWeek: '2026-10-12',
      rules: { ranks: ['Iron', 'Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Challenger'] },
      players: [
        { id: 'ben', name: 'Ben', rank: 4, rating: 420 },
        { id: 'ada', name: 'Ada', rank: 6, rating: 780 },
        { id: 'cleo', name: 'Cleo', rank: 5, rating: 610 },
      ],
      bosses: [
        { month: '2026-01-01', state: 'done', goals: [{ goal: 'g1', metric: 'm', target: 10, value: 10, state: 'hit' }] },
        { month: '2026-08-01', state: 'beaten', goals: [] },
      ],
    },
  };
  const { layout, honors } = hydrateGuildHall(base, data);
  assert.equal(validateHome(layout, { allowHallOnly: true }).ok, true);
  assert.equal(honors.topPlayers[0].id, 'ada');
  assert.equal(honors.topPlayers[1].id, 'cleo');
  assert.equal(honors.topPlayers[2].id, 'ben');
  assert.equal(honors.trophies.length, 2);

  const placedTrophies = layout.objects.filter((o) => o.kind === 'trophy');
  assert.equal(placedTrophies.length, 2);
  assert.equal(placedTrophies[0].ref, 'trophy-colossus');
  assert.equal(placedTrophies[1].ref, 'trophy-dragon');

  const banner0 = layout.objects.find((o) => o.uid === 'guild-banner-0');
  assert.equal(banner0.data.playerId, 'ada');
  assert.equal(banner0.data.position, 1);
});

test('world play mounts #hall/<venueId> and returns outside the exact hall doorway on exit', async (t) => {
  const district = { seed: 'test', addresses: [{ id: 'ada', slot: 0 }] };
  t.mock.method(globalThis, 'fetch', async () => ({ ok: true, json: async () => ({ district }) }));
  const calls = [];
  const play = createWorldPlay({
    data: { me: 'ada', source: 'api', board: { players } },
    live: false,
    clock: { get: () => ({}), onChange: () => () => {} },
    offline: { storage: null, fetch: async () => ({ ok: false }) },
    loadScene: (kind) => {
      calls.push(kind);
      return {
        openHall: (opts) => ({ kind: 'hall', opts, setSky() {}, setPeers() {}, setStatus() {}, dispose() {} }),
        openVillage: (opts) => ({ kind: 'village', opts, setSky() {}, setPeers() {}, setStatus() {}, dispose() {} }),
      };
    },
  });

  // Enter #hall/tavern
  const hallMount = await play.load({ kind: 'hall', id: 'tavern' }, new AbortController().signal);
  await hallMount.admit();
  const hallHandle = hallMount({ back() {}, door() {} });
  assert.equal(play.hall.opts.venueId, 'tavern');
  assert.deepEqual(calls, ['hall']);

  // Exit back to #village -> spawns right outside Tavern's doorway
  const villageMount = await play.load({ kind: 'village', id: null }, new AbortController().signal);
  await villageMount.admit();
  hallHandle.dispose();
  const villageHandle = villageMount({ back() {}, door() {} });
  const spawned = play.village.opts.spawn;
  const tavern = play.village.opts.district.venues.find((v) => v.id === 'tavern');
  assert.ok(tavern, 'tavern venue exists in district');
  assert.ok(Math.hypot(spawned.x - tavern.x, spawned.z - tavern.z) < 2.0, 'spawned right outside tavern doorway');
  villageHandle.dispose();

  // hallDoorSpawn prefers explicit venue.door when provided by PR 1
  const explicit = hallDoorSpawn({
    spawn: { x: 0, z: 0 },
    clear: () => true,
    venues: [{ id: 'guild', x: 7, z: 2, front: { x: 0, z: 1 }, door: { x: 7, z: 7.5, yaw: 0 } }],
  }, 'guild');
  assert.deepEqual(explicit, { x: 7, z: 7.5, yaw: 0 });
});

test('navigation door() exits #hall/<venueId> cleanly to #village', async () => {
  const listeners = new Map();
  const browser = {
    document: { activeElement: null, querySelector: () => null },
    location: { pathname: '/', search: '', hash: '#hall/tavern' },
    history: {
      state: null,
      replaceState(state, _t, url) { this.state = state; browser.location.hash = url.slice(url.indexOf('#')); },
      go() {},
    },
    addEventListener(ev, fn) { listeners.set(ev, fn); },
    removeEventListener(ev) { listeners.delete(ev); },
  };
  let doorFn = null;
  const nav = createNavigation({
    players: () => players,
    leaveStage() {},
    returnToStage() {},
    async load(route) {
      return ({ door }) => {
        if (route.kind === 'hall') doorFn = door;
        return { dispose() {} };
      };
    },
    browser,
  });
  await nav.start();
  assert.equal(typeof doorFn, 'function');
  doorFn();
  assert.equal(browser.location.hash, '#village');
  nav.dispose();
});

test('all 9 starter hall art modules build valid Three.js voxel models', async () => {
  const ids = [
    'poker-table', 'chess-table', 'checkers-table', 'dice-table',
    'bar-counter', 'bar-back', 'grand-hearth', 'map-table', 'guild-crest-banner',
  ];
  for (const id of ids) {
    const mod = (await import(`../src/hall/art/${id}.js`)).default;
    assert.equal(mod.id, id);
    const model = mod.build({ THREE });
    const built = buildModel(THREE, model, { scale: mod.voxel ?? VOXEL, ramps: model.ramps });
    assert.ok(built.root.children.length > 0, `${id} built geometry`);
    if (mod.animate) mod.animate(built.parts, { t: 0.5, reduced: false });
    built.dispose();
  }
  assert.equal(hallMeta('tavern').tables, hallTables('tavern').length);
});
