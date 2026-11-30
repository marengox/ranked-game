// Locations: the 'location' action (own player only, rounded to one decimal, idempotent, 20 a week), the table, the state's `locations`
// (the rounded place or null for each of the three players), replay, the demo's fixed places, and GET api/game.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { testStore } from '../engine/helpers.js';
import { createHandler } from '../../src/engine/server.js';
import { readBoard } from '../../src/engine/view.js';
import { demoBoard } from '../../src/demo/demo.js';
import { createGame, createDemoGame, PgGameStore, MemoryGameStore, replay, ACTIONS } from '../../src/game/index.js';
import { GAME_LAUNCH_WEEK, DEMO_LOCATIONS } from '../../src/game/shared.js';
import { cleanLocation, movedEnough, locationsOf } from '../../src/game/shared/locations.js';

test('cleanLocation and movedEnough: one decimal, a place on Earth, a move is more than half a degree', () => {
  assert.deepEqual(cleanLocation({ lat: 51.5074, lon: -0.1278 }), { lat: 51.5, lon: -0.1 });
  assert.deepEqual(cleanLocation({ lat: '37.77', lon: '-122.42' }), { lat: 37.8, lon: -122.4 });
  assert.deepEqual(cleanLocation({ lat: -0.04, lon: 0.04 }), { lat: 0, lon: 0 }, 'never -0');
  for (const bad of [null, 5, {}, { lat: 91, lon: 0 }, { lat: 0, lon: 181 }, { lat: NaN, lon: 0 }, { lat: '', lon: 0 }, { lat: 'x', lon: 0 }]) assert.equal(cleanLocation(bad), null, JSON.stringify(bad));
  assert.equal(movedEnough(null, { lat: 1, lon: 1 }), true, 'no place before');
  assert.equal(movedEnough({ lat: 51.5, lon: -0.1 }, { lat: 51.8, lon: 0.2 }), false);
  assert.equal(movedEnough({ lat: 51.5, lon: -0.1 }, { lat: 52.1, lon: -0.1 }), true);
  assert.equal(movedEnough({ lat: 0, lon: 179.9 }, { lat: 0, lon: -179.9 }), false, 'across the date line it is 0.2 degrees');
  assert.equal(movedEnough({ lat: 1, lon: 1 }, null), false);
  assert.deepEqual(locationsOf(['a', 'b'], { a: { lat: 1.04, lon: 2 }, c: { lat: 3, lon: 3 } }), { a: { lat: 1, lon: 2 }, b: null });
});

test('the location action: own player only, rounded, idempotent, the latest wins, the state serves the rounded place, replay rebuilds it', async (t) => {
  const { store, clock, db } = await testStore(t, '2026-12-08T12:00:00Z');
  const game = createGame({ db: new PgGameStore(store), board: () => readBoard(store, clock.at), now: () => clock.at, launchWeek: GAME_LAUNCH_WEEK });
  assert.deepEqual((await game.state('ben')).locations, { cleo: null, ben: null, ada: null });
  const first = await game.act('ben', { type: 'location', key: 'l1', payload: { lat: 51.5074, lon: -0.1278, source: 'geo' } });
  assert.equal(first.event.type, 'location');
  assert.equal(first.event.player, 'ben');
  assert.deepEqual(first.event.payload, { lat: 51.5, lon: -0.1, source: 'geo' }, 'only the rounded place is kept, even in the log');
  const state = await game.state('cleo');
  assert.deepEqual(state.locations.ben, { lat: 51.5, lon: -0.1 }, 'every player sees it');
  assert.equal(state.locations.cleo, null);
  assert.equal(JSON.stringify(state.locations).includes('geo'), false, 'the source is not served');
  // the same place again: nothing changes, no new version (also under another key and when it rounds to the same cell)
  const version = await game.version();
  assert.equal((await game.act('ben', { type: 'location', key: 'l2', payload: { lat: 51.52, lon: -0.12, source: 'zone' } })).noop, true);
  assert.equal((await game.act('ben', { type: 'location', key: 'l1', payload: { lat: 10, lon: 10, source: 'zone' } })).duplicate, true, 'a key is used once');
  assert.equal(await game.version(), version);
  assert.deepEqual((await game.state('ben')).locations.ben, { lat: 51.5, lon: -0.1 });
  // a new place replaces it: one row per player
  await game.act('ben', { type: 'location', payload: { lat: 48.86, lon: 2.35, source: 'zone' } });
  assert.deepEqual((await game.state('ben')).locations.ben, { lat: 48.9, lon: 2.4 });
  assert.equal(Number((await db.query('SELECT count(*) AS c FROM game_locations')).rows[0].c), 1);
  await game.act('ada', { type: 'location', payload: { lat: 37.77, lon: -122.42, source: 'zone' } });
  assert.deepEqual((await game.state('ben')).locations, { cleo: null, ben: { lat: 48.9, lon: 2.4 }, ada: { lat: 37.8, lon: -122.4 } });
  // refusals: own player only, players only, a real place and a known source
  await assert.rejects(game.act('ben', { type: 'location', payload: { player: 'cleo', lat: 1, lon: 1, source: 'geo' } }), (e) => e.status === 403 && e.code === 'not_yours');
  await assert.rejects(game.act('system', { type: 'location', payload: { lat: 1, lon: 1, source: 'geo' } }), (e) => e.status === 403);
  for (const payload of [null, {}, { lat: 91, lon: 0, source: 'geo' }, { lat: 0, lon: 'x', source: 'geo' }, { lat: 1, lon: 1 }, { lat: 1, lon: 1, source: 'gps' }]) {
    await assert.rejects(game.act('ben', { type: 'location', payload }), (e) => e.status === 400 && e.code === 'bad_location', JSON.stringify(payload));
  }
  // it never moves the loadout's or the appearance's version
  const loadoutVersion = await game.db.loadoutVersion('ben'), looks = await game.db.appearanceVersion('ben');
  await game.act('ben', { type: 'location', payload: { lat: 40, lon: -74, source: 'geo' } });
  assert.equal(await game.db.loadoutVersion('ben'), loadoutVersion);
  assert.equal(await game.db.appearanceVersion('ben'), looks);
  // replay rebuilds the table from the log
  const rebuilt = createGame({ db: await replay(await game.db.events(), new MemoryGameStore(), ACTIONS), board: async () => ({}), launchWeek: GAME_LAUNCH_WEEK, freshMs: Infinity });
  assert.deepEqual(await rebuilt.state('ben'), await game.state('ben'));
});

test('the location action is limited to 20 a week per player (a week closes on Friday)', async (t) => {
  const { store, clock } = await testStore(t, '2026-12-08T12:00:00Z');
  const game = createGame({ db: new PgGameStore(store), board: () => readBoard(store, clock.at), now: () => clock.at, launchWeek: GAME_LAUNCH_WEEK });
  for (let i = 0; i < 20; i++) await game.act('ben', { type: 'location', payload: { lat: 10 + i, lon: 20, source: 'geo' } });
  await assert.rejects(game.act('ben', { type: 'location', payload: { lat: 60, lon: 20, source: 'geo' } }), (e) => e.status === 429 && e.code === 'limit');
  await game.act('cleo', { type: 'location', payload: { lat: 60, lon: 20, source: 'geo' } }); // per player
  clock.at = new Date('2026-12-12T12:00:00Z'); // next week
  await game.act('ben', { type: 'location', payload: { lat: 60, lon: 20, source: 'geo' } });
});

test('demo data has fixed places: Ben and Cleo in London, Ada in San Francisco', async () => {
  const game = createDemoGame({ demoBoard });
  const { locations } = await game.state('ben');
  assert.deepEqual(locations, DEMO_LOCATIONS);
  assert.deepEqual(locations.ben, locations.cleo, 'the same city');
  assert.ok(locations.ada.lon < -100, 'San Francisco, the other side of the boss');
  assert.deepEqual((await game.state(null)).locations, DEMO_LOCATIONS);
});

async function app(t, options) {
  const server = http.createServer(createHandler({ env: {}, log: () => {}, prefix: '/ranked', ...options }));
  await new Promise((done) => server.listen(0, done));
  t.after(() => new Promise((done) => server.close(done)));
  const base = `http://127.0.0.1:${server.address().port}`;
  return (path, init = {}) => fetch(`${base}${path}`, init);
}
const as = (email, init = {}) => ({ ...init, headers: { 'X-Forwarded-User': email, 'Content-Type': 'application/json', ...(init.headers ?? {}) } });

test('GET api/game carries locations; POST actions posts one; the ETag moves with it; the demo answers the fixed places', async (t) => {
  const { store, clock } = await testStore(t, '2026-12-08T12:00:00Z');
  const get = await app(t, { store, now: () => clock.at });
  const read = async (email, init) => get('/ranked/api/game', as(email, init));
  const before = await read('cleo@northwind.example');
  assert.deepEqual((await before.json()).locations, { cleo: null, ben: null, ada: null });
  const tag = before.headers.get('etag');
  const posted = await get('/ranked/api/game/actions', as('cleo@northwind.example', { method: 'POST', body: JSON.stringify({ type: 'location', v: 1, key: 'k1', payload: { lat: 51.5074, lon: -0.1278, source: 'zone' } }) }));
  assert.equal(posted.status, 200);
  const body = await posted.json();
  assert.deepEqual(body.game.locations.cleo, { lat: 51.5, lon: -0.1 });
  const after = await read('ben@northwind.example');
  assert.deepEqual((await after.json()).locations.cleo, { lat: 51.5, lon: -0.1 });
  assert.equal((await read('cleo@northwind.example', { headers: { 'If-None-Match': tag } })).status, 200, 'the old tag no longer matches');
  const bad = await get('/ranked/api/game/actions', as('cleo@northwind.example', { method: 'POST', body: JSON.stringify({ type: 'location', v: 1, payload: { lat: 99, lon: 0, source: 'geo' } }) }));
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).code, 'bad_location');
  // demo data: the fixed places, served without a login as a player
  const demo = await (await get('/ranked/api/game?demo=1', as('cleo@northwind.example'))).json();
  assert.deepEqual(demo.locations, DEMO_LOCATIONS);
});
