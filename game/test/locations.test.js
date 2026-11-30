// Where the players are (src/game/locations.js, docs/ranked-game-backend.md "Locations"): the game's copy, the posting of mine, the sky clock's notice.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGame } from '../src/game/inventory.js';
import { DEMO_LOCATIONS, parseLocs, DEV_CITIES } from '../src/game/locations.js';
import { createSkyClock } from '../src/game/sky-client.js';
import { sceneState } from '../src/data/scene-state.js';
import { derive } from '../src/data/derive.js';
import { defaultLoadout } from '../src/game/catalog.js';
import { board, demoFixture } from './fixtures/boards.js';

const memory = () => { const map = new Map(); return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => void map.set(k, String(v)), removeItem: (k) => void map.delete(k) }; };
const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
const server = (extra = {}) => ({ launchWeek: '2026-11-13', version: 7, inventory: { ben: [{ item: 'rag-tunic', week: null, reason: 'default' }] }, loadouts: { ben: defaultLoadout() }, ...extra });

test('server mode: the game holds everybody\'s place (null until they post one), in an object that keeps its identity, and says when it changes', async () => {
  let state = server({ locations: { ben: { lat: 51.5, lon: -0.1 }, cleo: null, ada: { lat: 37.8, lon: -122.4 } } });
  const fetch = async () => reply(200, state);
  const game = await loadGame({ board: demoFixture(), me: 'ben', preview: true, fetch, storage: memory(), watch: false });
  assert.deepEqual(game.locations, { cleo: null, ben: { lat: 51.5, lon: -0.1 }, ada: { lat: 37.8, lon: -122.4 }, dev: null });
  const same = game.locations, seen = [];
  game.on('locations', (e) => seen.push(e));
  state = { ...state, version: 8, locations: { ...state.locations, cleo: { lat: 35.7, lon: 139.7 } } };
  assert.equal(await game.refresh(), true);
  assert.equal(game.locations, same);
  assert.deepEqual(game.locations.cleo, { lat: 35.7, lon: 139.7 });
  assert.equal(seen.length, 1);
  assert.equal(await game.refresh().then(() => seen.length), 1, 'nothing changed: nothing said');
  // an older server (no `locations`) means nobody has one
  const old = await loadGame({ board: demoFixture(), me: 'ben', preview: true, fetch: async () => reply(200, server()), storage: memory(), watch: false });
  assert.deepEqual(old.locations, { cleo: null, ben: null, ada: null, dev: null });
});

test('setLocation posts my place once as a "location" action and again only when it moved by more than half a degree', async () => {
  const posts = [];
  let state = server({ locations: {} });
  const fetch = async (url, init) => {
    if (init?.method !== 'POST') return reply(200, state);
    const body = JSON.parse(init.body); posts.push(body);
    state = { ...state, version: state.version + 1, locations: { ...state.locations, ben: { lat: body.payload.lat, lon: body.payload.lon } } };
    return reply(200, { ok: true, game: state });
  };
  const game = await loadGame({ board: board({ ben: [100] }), me: 'ben', fetch, storage: memory(), watch: false });
  const seen = []; game.on('locations', (e) => seen.push(e));
  assert.equal(await game.setLocation({ lat: 51.5074, lon: -0.1278 }, 'zone'), true);
  assert.equal(posts.length, 1);
  assert.deepEqual({ type: posts[0].type, v: posts[0].v, payload: posts[0].payload }, { type: 'location', v: 1, payload: { lat: 51.5, lon: -0.1, source: 'zone' } }, 'rounded, with where it came from');
  assert.equal(typeof posts[0].key, 'string');
  assert.deepEqual(game.locations.ben, { lat: 51.5, lon: -0.1 });
  assert.equal(seen.length, 1);
  assert.equal(await game.setLocation({ lat: 51.7, lon: 0.2 }, 'geo'), false, 'a third of a degree: not worth posting');
  assert.equal(await game.setLocation({ lat: 51.5, lon: -0.1 }, 'geo'), false, 'the same place');
  assert.equal(posts.length, 1);
  assert.equal(await game.setLocation({ lat: 48.86, lon: 2.35 }, 'geo'), true, 'Paris');
  assert.equal(posts.length, 2);
  assert.equal(posts[1].payload.source, 'geo');
  // nothing wrong is sent: a bad place or source, and never for someone else's game
  assert.equal(await game.setLocation({ lat: 99, lon: 0 }, 'geo'), false);
  assert.equal(await game.setLocation({ lat: 10, lon: 10 }, 'gps'), false);
  assert.equal(posts.length, 2);
  const guest = await loadGame({ board: board({ ben: [100] }), me: null, fetch, storage: memory(), watch: false });
  assert.equal(await guest.setLocation({ lat: 10, lon: 10 }, 'geo'), false);
  assert.equal(posts.length, 2);
});

test('setLocation never throws: a refusal (the weekly limit) or no network leaves the stage as the server has it', async () => {
  const state = server({ locations: { ben: { lat: 51.5, lon: -0.1 } } });
  const refuse = async (url, init) => (init?.method === 'POST' ? reply(429, { ok: false, code: 'limit', error: 'That can only be done 20 times a week', game: state }) : reply(200, state));
  const a = await loadGame({ board: board({ ben: [100] }), me: 'ben', fetch: refuse, storage: memory(), watch: false });
  assert.equal(await a.setLocation({ lat: 10, lon: 10 }, 'geo'), false);
  assert.deepEqual(a.locations.ben, { lat: 51.5, lon: -0.1 });
  const down = async (url, init) => { if (init?.method === 'POST') throw new Error('offline'); return reply(200, state); };
  const b = await loadGame({ board: board({ ben: [100] }), me: 'ben', fetch: down, storage: memory(), watch: false });
  assert.equal(await b.setLocation({ lat: 10, lon: 10 }, 'geo'), false);
  assert.deepEqual(b.locations.ben, { lat: 51.5, lon: -0.1 });
});

test('demo data posts nothing and shows the demo\'s places; local mode keeps only my own place, in memory', async () => {
  const posts = [];
  const fetch = async (url, init) => { if (init?.method === 'POST') posts.push(url); return reply(200, server({ locations: DEMO_LOCATIONS })); };
  const demo = await loadGame({ board: demoFixture(), me: 'ben', preview: true, fetch, storage: memory(), watch: false });
  assert.equal(await demo.setLocation({ lat: 10, lon: 10 }, 'geo'), false);
  assert.deepEqual(posts, []);
  assert.deepEqual(demo.locations, DEMO_LOCATIONS);
  // no server: the offline demo shows the demo's places, the live fallback knows only mine
  const noServer = async () => reply(404, {});
  const local = await loadGame({ board: demoFixture(), me: 'cleo', fetch: noServer, storage: memory(), watch: false });
  assert.equal(local.source, 'local');
  assert.deepEqual(local.locations, DEMO_LOCATIONS);
  const live = await loadGame({ board: board({ ben: [100], cleo: [90] }), me: 'cleo', fetch: noServer, storage: memory(), watch: false });
  assert.equal(live.source, 'local');
  assert.deepEqual(live.locations, { ben: null, cleo: null });
  await live.setLocation({ lat: 35.7, lon: 139.7 }, 'zone');
  assert.deepEqual(live.locations.cleo, { lat: 35.7, lon: 139.7 });
  assert.equal(live.locations.ben, null);
});

test('the sky clock says when the place changes (the browser answered, or refused and the time zone took over)', async () => {
  const timers = { setInterval: () => 0, clearInterval: () => {} };
  const noFetch = async () => reply(200, { weather: 'clear', intensity: 0 });
  // granted: the position replaces the time zone's city
  const geo = { getCurrentPosition: (ok) => ok({ coords: { latitude: 48.8566, longitude: 2.3522 } }) };
  const clock = createSkyClock({ search: '', fetchFn: noFetch, storage: memory(), geo, zone: 'Europe/London', timers });
  assert.equal(clock.location().source, 'zone');
  const places = [];
  clock.onLocation((p) => places.push(p));
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(places.length, 1);
  assert.deepEqual([places[0].lat, places[0].lon, places[0].source], [48.9, 2.4, 'browser']);
  clock.stop();
  // refused: the time zone's city stays (still announced, the viewer's place is known)
  const denied = { getCurrentPosition: (ok, err) => err({ code: 1 }) };
  const c2 = createSkyClock({ search: '', fetchFn: noFetch, storage: memory(), geo: denied, zone: 'America/Los_Angeles', timers });
  const got = []; c2.onLocation((p) => got.push(p));
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(c2.location().source, 'zone');
  assert.equal(got.length, 1);
  assert.ok(got[0].lon < -120, 'San Francisco');
  c2.stop();
});

test('parseLocs (?locs=): positional or named, cities or lat/lon, none and demo', () => {
  const ids = ['ben', 'cleo', 'ada'];
  assert.deepEqual(parseLocs('london,sf,tokyo', ids), { ben: DEV_CITIES.london, cleo: DEV_CITIES.sf, ada: DEV_CITIES.tokyo });
  assert.deepEqual(parseLocs('ada:sf,ben:51.5/-0.1', ids), { ben: { lat: 51.5, lon: -0.1 }, cleo: null, ada: DEV_CITIES.sf });
  assert.deepEqual(parseLocs('none', ids), { ben: null, cleo: null, ada: null });
  assert.deepEqual(parseLocs('', ids), { ben: null, cleo: null, ada: null });
  assert.deepEqual(parseLocs('demo', [...ids, 'dev']), DEMO_LOCATIONS);
  assert.deepEqual(parseLocs('london,nowhere,200/0', ids), { ben: DEV_CITIES.london, cleo: null, ada: null });
});

test('the scene is fed the places: rounded, null for nobody', () => {
  const s = derive(demoFixture(), {});
  const st = sceneState(s, { loadouts: {}, locations: DEMO_LOCATIONS }, { colorScheme: 'dark' });
  assert.deepEqual(st.locations, { ben: DEMO_LOCATIONS.ben, cleo: DEMO_LOCATIONS.cleo, ada: DEMO_LOCATIONS.ada, dev: DEMO_LOCATIONS.dev });
  assert.notEqual(st.locations.ben, DEMO_LOCATIONS.ben, 'a copy');
  assert.deepEqual(sceneState(s, null, {}).locations, { cleo: null, ben: null, ada: null, dev: null });
  const pinned = sceneState(s, { locations: DEMO_LOCATIONS }, { locations: { ben: { lat: 1, lon: 2 } } });
  assert.deepEqual(pinned.locations.ben, { lat: 1, lon: 2 });
  assert.equal(pinned.locations.ada, null);
});
