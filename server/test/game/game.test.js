// The game's server side on a real Postgres engine (PGlite) with the real schema: grants, the action pipeline,
// ownership, concurrency, the HTTP API, demo mode and the sync hook.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { testStore } from '../engine/helpers.js';
import { createHandler } from '../../src/engine/server.js';
import { readBoard } from '../../src/engine/view.js';
import { runSync } from '../../src/engine/sync.js';
import { demoBoard } from '../../src/demo/demo.js';
import { createGame, createDemoGame, launchWeekFrom, gameState, PgGameStore, MemoryGameStore, ACTIONS, SYSTEM, runAction, replay } from '../../src/game/index.js';
import { computeInventory, launchWeekOf, GAME_LAUNCH_WEEK } from '../../src/game/shared.js';
import { SLOT_IDS } from '../../src/game/shared/catalog.js';

// A week's points, landing in that week (the clock is set to the event, so the ledger keeps its real week).
async function score(store, clock, player, week, points) {
  const at = new Date(Date.parse(`${week}T12:00:00Z`) - 2 * 86_400_000);
  const saved = clock.at; clock.at = at;
  await store.award({ player, eventAt: at.toISOString(), points, kind: 'test', ref: `${player}:${week}:${points}:${Math.random()}` });
  clock.at = saved;
}
// Season 1 from the launch week on: ben wins most weeks, cleo some, ada scores a little.
const WEEKS = ['2026-11-13', '2026-11-20', '2026-11-27', '2026-12-04', '2026-12-11', '2026-12-18', '2026-12-25'];
async function season(store, clock, plan = { ben: [150, 160, 40, 170, 150, 120, 175], cleo: [100, 90, 140, 100, 100, 100, 100], ada: [60, 60, 60, 60, 60, 60, 60] }) {
  for (const [player, list] of Object.entries(plan)) for (const [i, points] of list.entries()) await score(store, clock, player, WEEKS[i], points);
}
const gameOf = (store, clock, extra = {}) => createGame({ db: new PgGameStore(store), board: () => readBoard(store, clock.at), now: () => clock.at, launchWeek: GAME_LAUNCH_WEEK, ...extra });
const nonDefault = (inventory) => Object.fromEntries(Object.entries(inventory).map(([id, list]) => [id, list.filter((g) => g.week !== null)]));
const count = async (db, table) => Number((await db.query(`SELECT count(*) AS c FROM ${table}`)).rows[0].c);

async function app(t, options) {
  const server = http.createServer(createHandler({ env: {}, log: () => {}, prefix: '/ranked', ...options }));
  await new Promise((done) => server.listen(0, done));
  t.after(() => new Promise((done) => server.close(done)));
  const base = `http://127.0.0.1:${server.address().port}`;
  return (path, init = {}) => fetch(`${base}${path}`, init);
}
const as = (email, init = {}) => ({ ...init, headers: { 'X-Forwarded-User': email, 'Content-Type': 'application/json', ...(init.headers ?? {}) } });
const post = (get, email, body, path = '/ranked/api/game/actions') => get(path, as(email, { method: 'POST', body: JSON.stringify(body) }));

// ---- grants ----
test('a grant pass stores exactly what computeInventory grants on the board, once, each as an event', async (t) => {
  const { store, clock, db } = await testStore(t, '2026-12-08T12:00:00Z');
  await season(store, clock);
  const game = gameOf(store, clock);
  const first = await game.refreshGrants();
  const expected = nonDefault(computeInventory(await readBoard(store, clock.at), { launchWeek: GAME_LAUNCH_WEEK }));
  const total = Object.values(expected).flat().length;
  assert.ok(total >= 4, 'the season grants something');
  assert.equal(first.granted, total);
  const state = await game.state('ben');
  assert.deepEqual(nonDefault(state.inventory), expected);
  assert.equal(await count(db, 'game_grants'), total);
  assert.equal(await count(db, 'game_events'), total);
  assert.equal(state.version, total);
  // idempotent: nothing new, no new event, no new version
  assert.deepEqual(await game.refreshGrants(), { granted: 0 });
  assert.equal(await count(db, 'game_events'), total);
  assert.equal(await game.version(), total);
  const events = await game.db.events();
  assert.ok(events.every((e) => e.actor === SYSTEM && e.type === 'grant' && e.key === `grant:${e.payload.player}:${e.payload.item}`));
});

test('the last week of a season and the season legendary are granted after the rollover (finished seasons carry their days, weeks and bosses)', async (t) => {
  const { store, clock } = await testStore(t, '2027-01-06T12:00:00Z');
  // ben only wins the season's last week
  await season(store, clock, { ben: [40, 40, 40, 40, 40, 40, 500], cleo: [100, 90, 140, 100, 100, 100, 100], ada: [60, 60, 60, 60, 60, 60, 60] });
  const board = await readBoard(store, clock.at);
  assert.equal(board.season.number, 2);
  assert.ok(board.players.find((p) => p.id === 'ben').weeks.every((w) => w.week >= '2027-01-01'), 'the live season shows only its own weeks');
  const s1 = board.seasons.find((s) => s.number === 1);
  assert.equal(s1.players.find((p) => p.id === 'ben').weeks.at(-1).week, '2026-12-25');
  assert.ok(Number.isInteger(s1.players[0].rank));
  assert.equal(s1.players.find((p) => p.id === 'ben').days.at(-1).day, '2026-12-25', 'a finished season carries its days');
  assert.ok(s1.bosses.some((b) => b.month === '2026-12-01'));
  assert.equal(board.seasons.find((s) => s.number === 2).bosses, undefined, 'only finished seasons carry their bosses');
  const game = gameOf(store, clock);
  await game.refreshGrants();
  const ben = (await game.state('ben')).inventory.ben;
  assert.ok(ben.some((g) => g.week === '2026-12-25' && /1st place, Season 1 week 11/.test(g.reason)), "the final week's win");
  const [top, ...rest] = [...s1.players].sort((a, b) => b.rating - a.rating);
  const state = await game.state(top.id);
  assert.ok(state.inventory[top.id].some((g) => g.reason === 'Season 1 winner'), 'the season legendary, on LP at the last close');
  for (const p of rest.filter((x) => x.rating < top.rating)) assert.ok(!state.inventory[p.id].some((g) => g.reason === 'Season 1 winner'), p.id);
});

test('a stored grant stays when the board changes underneath it (append-only), and survives a later launch week', async (t) => {
  const { store, clock, db } = await testStore(t, '2026-12-08T12:00:00Z');
  await score(store, clock, 'ben', '2026-12-04', 170);
  await score(store, clock, 'cleo', '2026-12-04', 50);
  const game = gameOf(store, clock);
  await game.refreshGrants();
  const win = (await game.state('ben')).inventory.ben.find((g) => g.week === '2026-12-04' && /1st place/.test(g.reason));
  assert.ok(win);
  await score(store, clock, 'cleo', '2026-12-04', 400); // cleo's week turns out bigger, so ben's win is gone from the board
  const now = nonDefault(computeInventory(await readBoard(store, clock.at), { launchWeek: GAME_LAUNCH_WEEK }));
  assert.ok(!now.ben.some((g) => g.item === win.item), 'the board no longer grants it');
  await game.refreshGrants();
  assert.ok((await game.state('ben')).inventory.ben.some((g) => g.item === win.item), 'the grant is still owned');
  // a launch week moved later grants nothing older, but removes nothing either
  const later = gameOf(store, clock, { launchWeek: '2027-01-01' });
  await later.refreshGrants();
  assert.ok((await later.state('ben')).inventory.ben.some((g) => g.item === win.item));
  assert.equal((await later.state()).launchWeek, '2027-01-01');
});

test('the hourly sync stores grants as its last step', async (t) => {
  const { store, clock } = await testStore(t, '2026-12-08T12:00:00Z');
  await season(store, clock);
  const game = gameOf(store, clock);
  const result = await runSync({ store, github: null, judge: null, source: null, game, now: () => clock.at });
  assert.ok(result.steps.game.granted > 0);
  assert.equal((await runSync({ store, github: null, judge: null, source: null, game, now: () => clock.at })).steps.game.granted, 0);
  // without a game, the sync does what it always did
  assert.equal((await runSync({ store, github: null, judge: null, source: null, now: () => clock.at })).steps.game, undefined);
});

test('RANKED_GAME_LAUNCH_WEEK: a Friday, else the client default; anything else refuses to boot', () => {
  assert.equal(launchWeekFrom({}), GAME_LAUNCH_WEEK);
  assert.equal(launchWeekFrom({ RANKED_GAME_LAUNCH_WEEK: '2026-11-20' }), '2026-11-20');
  for (const bad of ['2026-11-19', '2026-02-30', 'soon', '20261120']) assert.throws(() => launchWeekFrom({ RANKED_GAME_LAUNCH_WEEK: bad }), /Friday/, bad);
});

// ---- the action pipeline ----
test('equip: ownership, slot, own character only; an explicit choice sticks, other slots follow the best item', async (t) => {
  const { store, clock } = await testStore(t, '2026-12-08T12:00:00Z');
  await season(store, clock);
  const game = gameOf(store, clock);
  await game.refreshGrants();
  const state = await game.state('ben');
  const head = state.inventory.ben.find((g) => g.week && /hood|circlet|helm|crown/.test(g.item))?.item;
  const owned = new Set(state.inventory.ben.map((g) => g.item));
  const notOwned = (await import('../../src/game/shared/catalog.js')).ITEMS.find((i) => i.slot === 'head' && !owned.has(i.id)).id;
  await assert.rejects(game.act('ben', { type: 'equip', payload: { slot: 'head', item: notOwned } }), (e) => e.status === 409 && e.code === 'not_owned');
  await assert.rejects(game.act('ben', { type: 'equip', payload: { slot: 'feet', item: 'rag-tunic' } }), (e) => e.status === 400 && /does not go/.test(e.message));
  await assert.rejects(game.act('ben', { type: 'equip', payload: { slot: 'cape', item: null } }), (e) => e.status === 400 && /Unknown slot/.test(e.message));
  await assert.rejects(game.act('ben', { type: 'equip', payload: { slot: 'head', item: 'nope' } }), (e) => e.status === 400 && /Unknown item/.test(e.message));
  await assert.rejects(game.act('ben', { type: 'equip', payload: { player: 'cleo', slot: 'head', item: null } }), (e) => e.status === 403);
  await assert.rejects(game.act('someone', { type: 'equip', payload: { slot: 'head', item: null } }), (e) => e.status === 403);
  await assert.rejects(game.act('ben', { type: 'grant', payload: { player: 'ben', item: notOwned, week: '2026-12-04' } }), (e) => e.status === 400, 'players cannot grant');
  await assert.rejects(game.act('ben', { type: 'equip', v: 2, payload: { slot: 'head', item: null } }), (e) => e.code === 'bad_version');
  assert.equal(state.loadouts.ben.head, null, 'no choice: no hat, so hair and face show');
  if (head) {
    await game.act('ben', { type: 'equip', payload: { slot: 'head', item: head } });
    assert.equal((await game.state('ben')).loadouts.ben.head, head, 'a chosen hat is worn');
  }
  await game.act('ben', { type: 'equip', payload: { slot: 'head', item: null } });
  const after = await game.state('ben');
  assert.equal(after.loadouts.ben.head, null, 'an explicit "nothing" sticks');
  assert.equal(after.loadouts.ben.torso, state.loadouts.ben.torso, 'other slots unchanged');
  assert.deepEqual(after.loadouts.cleo, state.loadouts.cleo);
  // the same choice again changes nothing: no event, no version
  const again = await game.act('ben', { type: 'equip', payload: { slot: 'head', item: null } });
  assert.equal(again.noop, true);
  assert.equal(await game.version(), after.version);
});

test("optimistic concurrency: a write based on an old version is refused; others' changes and seen markers do not block mine", async (t) => {
  const { store, clock } = await testStore(t, '2026-12-08T12:00:00Z');
  await season(store, clock);
  const game = gameOf(store, clock);
  await game.refreshGrants();
  const v0 = await game.version();
  // two tabs at v0: the first wins, the second is stale
  await game.act('ben', { type: 'equip', baseVersion: v0, payload: { slot: 'head', item: null } });
  await assert.rejects(game.act('ben', { type: 'equip', baseVersion: v0, payload: { slot: 'torso', item: null } }), (e) => e.status === 409 && e.code === 'stale');
  // cleo's equip and a seen marker do not make ben's version stale
  const v1 = await game.version();
  await game.act('cleo', { type: 'equip', baseVersion: v0, payload: { slot: 'head', item: null } });
  const gadItem = (await game.state('ben')).inventory.ben.find((g) => g.week).item;
  await game.act('ben', { type: 'seen', payload: { items: [gadItem] } });
  await game.act('ben', { type: 'equip', baseVersion: v1, payload: { slot: 'torso', item: null } });
  // without a baseVersion (the PUT alias of older clients) the last write wins
  await game.act('ben', { type: 'equip', payload: { slot: 'torso', item: 'rag-tunic' } });
  // racing writes from one stale view: exactly one lands
  const v2 = await game.version();
  const race = await Promise.allSettled(SLOT_IDS.filter((s) => s !== 'head' && s !== 'torso').slice(0, 5).map((slot) => game.act('ben', { type: 'equip', baseVersion: v2, payload: { slot, item: null } })));
  assert.equal(race.filter((r) => r.status === 'fulfilled').length, 1);
  assert.ok(race.filter((r) => r.status === 'rejected').every((r) => r.reason.code === 'stale'));
});

test('idempotency keys: a retried action applies once; a key cannot be reused for something else; keys are per player', async (t) => {
  const { store, clock, db } = await testStore(t, '2026-12-08T12:00:00Z');
  const game = gameOf(store, clock);
  const first = await game.act('ben', { type: 'equip', key: 'tab-1:1', payload: { slot: 'head', item: null } });
  const retry = await game.act('ben', { type: 'equip', key: 'tab-1:1', payload: { slot: 'head', item: null } });
  assert.equal(retry.duplicate, true);
  assert.equal(retry.event.version, first.event.version);
  assert.equal(await count(db, 'game_events'), 1);
  await assert.rejects(game.act('ben', { type: 'seen', key: 'tab-1:1', payload: { items: ['rag-tunic'] } }), (e) => e.code === 'key_reused');
  const cleo = await game.act('cleo', { type: 'equip', key: 'tab-1:1', payload: { slot: 'head', item: null } });
  assert.equal(cleo.duplicate, undefined);
  assert.equal(cleo.event.key, 'cleo:tab-1:1');
  await assert.rejects(game.act('ben', { type: 'equip', key: 'has spaces', payload: { slot: 'head', item: null } }), (e) => e.code === 'bad_key');
  // a player cannot reach the system's keys: theirs are prefixed with their id
  const sneaky = await game.act('ben', { type: 'equip', key: 'grant:ben:diamond-circlet', payload: { slot: 'torso', item: null } });
  assert.equal(sneaky.event.key, 'ben:grant:ben:diamond-circlet');
});

test('seen: only owned, non-default, new items are recorded; the markers are mine', async (t) => {
  const { store, clock } = await testStore(t, '2026-12-08T12:00:00Z');
  await season(store, clock);
  const game = gameOf(store, clock);
  await game.refreshGrants();
  const ben = (await game.state('ben')).inventory.ben.filter((g) => g.week).map((g) => g.item);
  const zenoOnly = (await game.state()).inventory.cleo.filter((g) => g.week && !ben.includes(g.item)).map((g) => g.item);
  const r = await game.act('ben', { type: 'seen', payload: { items: [ben[0], 'rag-tunic', ...zenoOnly] } });
  assert.deepEqual(r.event.payload.items, [ben[0]]);
  assert.equal((await game.act('ben', { type: 'seen', payload: { items: [ben[0]] } })).noop, true);
  await assert.rejects(game.act('ben', { type: 'seen', payload: { items: ['nope'] } }), (e) => e.status === 400);
  await assert.rejects(game.act('ben', { type: 'seen', payload: { items: [] } }), (e) => e.status === 400);
  assert.deepEqual((await game.state('ben')).seen, [ben[0]]);
  assert.deepEqual((await game.state('cleo')).seen, []);
  assert.deepEqual((await game.state()).seen, []);
});

test('the pipeline: weekly limits, rollback of a failed apply, replay rebuilds the tables, and nothing touches the ledger', async (t) => {
  const { store, clock, db } = await testStore(t, '2026-12-08T12:00:00Z');
  await season(store, clock);
  const ledgerBefore = await store.weeklyScores();
  // a new action type plugs in as one registry entry
  const registry = new Map([...ACTIONS,
    ['cheer', { type: 'cheer', versions: [1], by: 'player', perWeek: 2, parse: (p) => ({ to: String(p?.to ?? '') }), subject: (p) => p.to, plan: async (_db, p) => p, apply: async () => {} }],
    ['broken', { type: 'broken', versions: [1], by: 'player', parse: () => ({}), subject: (_p, c) => c.actor, plan: async (_db, p) => p, apply: async () => { throw new Error('boom'); } }],
  ]);
  const game = gameOf(store, clock, { registry });
  await game.refreshGrants();
  await game.act('ben', { type: 'cheer', payload: { to: 'cleo' } });
  await game.act('ben', { type: 'cheer', payload: { to: 'ada' } });
  await assert.rejects(game.act('ben', { type: 'cheer', payload: { to: 'cleo' } }), (e) => e.status === 429 && e.code === 'limit');
  await game.act('cleo', { type: 'cheer', payload: { to: 'ben' } }); // the limit is per actor
  clock.at = new Date('2026-12-12T12:00:00Z'); // next week: the limit resets
  await game.act('ben', { type: 'cheer', payload: { to: 'cleo' } });
  const before = { version: await game.version(), events: await count(db, 'game_events') };
  await assert.rejects(game.act('ben', { type: 'broken', payload: {} }), /boom/);
  assert.deepEqual({ version: await game.version(), events: await count(db, 'game_events') }, before, 'a failed action leaves no trace');
  await game.act('ben', { type: 'equip', payload: { slot: 'head', item: null } });
  await game.act('ben', { type: 'seen', payload: { items: [(await game.state('ben')).inventory.ben.find((g) => g.week).item] } });
  // replaying the log into an empty store gives the same state as the tables
  const rebuilt = await replay(await game.db.events(), new MemoryGameStore(), registry);
  const fromLog = createGame({ db: rebuilt, board: async () => ({}), launchWeek: GAME_LAUNCH_WEEK, freshMs: Infinity });
  for (const me of ['ben', 'cleo', 'ada']) assert.deepEqual(await fromLog.state(me), await game.state(me));
  assert.deepEqual(await store.weeklyScores(), ledgerBefore, 'no action changes LP');
  // versions are gap-free
  const versions = (await game.db.events()).map((e) => e.version);
  assert.deepEqual(versions, versions.map((_, i) => i + 1));
});

test('gameState is the GET payload: defaults first, grants by week, unknown items dropped, seen only for me', () => {
  const s = gameState({ launchWeek: 'w', version: 3, me: 'ben', grants: [
    { player: 'ben', item: 'gilded-aegis', week: '2026-12-04', reason: 'b' }, { player: 'ben', item: 'bronze-buckle', week: '2026-11-20', reason: 'a' },
    { player: 'ben', item: 'gone-from-catalog', week: '2026-11-13', reason: 'x' }], choices: [{ player: 'ben', slot: 'offHand', item: null }], seen: ['bronze-buckle', 'gone'] });
  assert.deepEqual(s.inventory.ben.filter((g) => g.week).map((g) => g.item), ['bronze-buckle', 'gilded-aegis']);
  assert.equal(s.inventory.ben[0].week, null);
  assert.equal(s.loadouts.ben.offHand, null, 'explicitly nothing, even though the aegis is owned');
  assert.equal(s.loadouts.ben.belt, 'bronze-buckle', 'best owned');
  assert.deepEqual(s.seen, ['bronze-buckle']);
  assert.deepEqual(Object.keys(s.loadouts), ['cleo', 'ben', 'ada']);
});

// ---- HTTP ----
test('GET api/game: players only, the whole state with an ETag, 304 while nothing changed', async (t) => {
  const { store, clock } = await testStore(t, '2026-12-08T12:00:00Z');
  await season(store, clock);
  const get = await app(t, { store, now: () => clock.at });
  assert.equal((await get('/ranked/api/game')).status, 401);
  assert.equal((await get('/ranked/api/game', as('someone@northwind.example'))).status, 403);
  const res = await get('/ranked/api/game', as('ben@northwind.example'));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const body = await res.json();
  assert.equal(body.launchWeek, GAME_LAUNCH_WEEK);
  assert.equal(body.me, 'ben');
  assert.deepEqual(Object.keys(body.inventory).sort(), ['ada', 'ben', 'cleo']);
  assert.ok(body.inventory.ben.some((g) => g.week), 'the first read ran the grant pass');
  assert.ok(body.version > 0);
  const tag = res.headers.get('etag');
  assert.equal((await get('/ranked/api/game', as('ben@northwind.example', { headers: { 'If-None-Match': tag } }))).status, 304);
  assert.equal((await get('/ranked/api/game', as('cleo@northwind.example', { headers: { 'If-None-Match': tag } }))).status, 200, 'the tag is per player (seen is mine)');
  await post(get, 'cleo@northwind.example', { type: 'equip', payload: { slot: 'head', item: null } });
  assert.equal((await get('/ranked/api/game', as('ben@northwind.example', { headers: { 'If-None-Match': tag } }))).status, 200, 'a change elsewhere shows');
  const events = await (await get(`/ranked/api/game/events?since=${body.version}`, as('ben@northwind.example'))).json();
  assert.deepEqual(events.events.map((e) => e.type), ['equip']);
});

test('POST api/game/actions and PUT api/game/loadout: readable refusals with the fresh state, same-site, players only', async (t) => {
  const { store, clock } = await testStore(t, '2026-12-08T12:00:00Z');
  await season(store, clock);
  const get = await app(t, { store, now: () => clock.at });
  const { version } = await (await get('/ranked/api/game', as('ben@northwind.example'))).json();
  const ok = await post(get, 'ben@northwind.example', { type: 'equip', v: 1, key: 'a1', baseVersion: version, payload: { slot: 'head', item: null } });
  assert.equal(ok.status, 200);
  const done = await ok.json();
  assert.equal(done.version, version + 1);
  assert.equal(done.game.loadouts.ben.head, null);
  assert.equal(done.event.type, 'equip');
  const stale = await post(get, 'ben@northwind.example', { type: 'equip', key: 'a2', baseVersion: version, payload: { slot: 'torso', item: null } });
  assert.equal(stale.status, 409);
  const body = await stale.json();
  assert.equal(body.code, 'stale');
  assert.equal(body.game.version, version + 1, 'the refusal carries the latest state');
  assert.equal((await post(get, 'ben@northwind.example', { type: 'equip', payload: { slot: 'offHand', item: 'lich-phylactery' } })).status, 409); // nobody beat the Lich
  assert.equal((await post(get, 'ben@northwind.example', { type: 'fly', payload: {} })).status, 400);
  assert.equal((await post(get, 'someone@northwind.example', { type: 'equip', payload: { slot: 'head', item: null } })).status, 403);
  const cross = await get('/ranked/api/game/actions', as('ben@northwind.example', { method: 'POST', body: '{}', headers: { Origin: 'https://evil.example' } }));
  assert.equal(cross.status, 403);
  const put = await get('/ranked/api/game/loadout', as('ben@northwind.example', { method: 'PUT', body: JSON.stringify({ slot: 'head', item: 'rag-tunic' }) }));
  assert.equal(put.status, 400);
  assert.match((await put.json()).error, /does not go in this slot/);
  const put2 = await get('/ranked/api/game/loadout', as('ben@northwind.example', { method: 'PUT', body: JSON.stringify({ slot: 'offHand', item: null }) }));
  assert.equal(put2.status, 200);
  assert.equal((await put2.json()).loadout.offHand, null);
  assert.equal((await get('/ranked/api/game/actions', as('ben@northwind.example', { method: 'PUT', body: '{}' }))).status, 405);
  assert.equal((await get('/ranked/api/game/nope', as('ben@northwind.example'))).status, 404);
});

// ---- demo ----
test('demo: no database and ?demo=1 use an in-memory game seeded from the demo board, and never touch the database', async (t) => {
  const board = demoBoard();
  const expected = computeInventory(board, { launchWeek: launchWeekOf(board, { preview: true }) });
  const demoOnly = await app(t, { store: null });
  const res = await demoOnly('/ranked/api/game', as('cleo@northwind.example'));
  const body = await res.json();
  assert.equal(body.launchWeek, launchWeekOf(board, { preview: true }));
  assert.deepEqual(body.inventory, expected);
  assert.equal((await post(demoOnly, 'cleo@northwind.example', { type: 'equip', payload: { slot: 'head', item: null } })).status, 200, 'writable, in memory');
  assert.equal((await (await demoOnly('/ranked/api/game', as('cleo@northwind.example'))).json()).loadouts.cleo.head, null);
  assert.equal((await demoOnly('/ranked/api/game')).status, 200, 'anyone may look at demo data');
  assert.equal((await post(demoOnly, '', { type: 'equip', payload: { slot: 'head', item: null } })).status, 403, 'but only players change it');

  const { store, clock, db } = await testStore(t, '2026-12-08T12:00:00Z');
  const live = await app(t, { store, now: () => clock.at });
  assert.deepEqual((await (await live('/ranked/api/game?demo=1', as('ben@northwind.example'))).json()).inventory, expected);
  assert.equal((await post(live, 'ben@northwind.example', { type: 'equip', payload: { slot: 'head', item: null } }, '/ranked/api/game/actions?demo=1')).status, 200);
  assert.equal(await count(db, 'game_events'), 0);
  assert.equal(await count(db, 'game_loadouts'), 0);
});

test('the demo game caps its event log but keeps its state', async () => {
  const db = new MemoryGameStore({ maxEvents: 3 });
  const game = createGame({ db, board: async () => demoBoard(), launchWeek: launchWeekOf(demoBoard(), { preview: true }), freshMs: Infinity });
  for (const slot of SLOT_IDS.slice(0, 6)) await game.act('ben', { type: 'equip', payload: { slot, item: null } });
  assert.equal((await db.events()).length, 3);
  assert.equal(await db.head(), 6);
  const state = await game.state('ben');
  assert.ok(SLOT_IDS.slice(0, 6).every((slot) => state.loadouts.ben[slot] === null));
  const demo = createDemoGame({ demoBoard });
  await demo.ensureFresh();
  assert.ok((await demo.version()) > 0);
});

test('runAction checks the actor before anything else', async () => {
  const db = new MemoryGameStore();
  await assert.rejects(runAction(db, ACTIONS, { actor: SYSTEM, type: 'equip', payload: { slot: 'head', item: null } }), (e) => e.status === 403);
  await assert.rejects(runAction(db, ACTIONS, { actor: 'ben', type: 'grant', payload: {} }), (e) => e.status === 400);
  const r = await runAction(db, ACTIONS, { actor: SYSTEM, type: 'grant', key: 'grant:ben:bronze-buckle', payload: { player: 'ben', item: 'bronze-buckle', week: '2026-11-20', reason: 'r' } });
  assert.equal(r.version, 1);
  await assert.rejects(runAction(db, ACTIONS, { actor: SYSTEM, type: 'grant', payload: { player: 'ben', item: 'rag-tunic', week: '2026-11-20' } }), /Unknown item/, 'defaults are never stored');
});
