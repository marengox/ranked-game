// Appearance, homes and the guestbook on the game's action pipeline, on a real Postgres engine (PGlite) with the real
// schema: ownership, validation, versions, trophies auto-placed once, guestbook limits, replay, HTTP and demo.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { testStore } from '../engine/helpers.js';
import { createHandler, LAUNCH_WEEK } from './harness.js';
import { readBoard } from '../../src/engine/view.js';
import { createGame, PgGameStore, MemoryGameStore, ACTIONS, SYSTEM, runAction, replay } from '../../src/game/index.js';
import { defaultAppearance, DEFAULT_APPEARANCE } from '../../src/game/shared/appearance.js';
import { defaultHome, validateHome } from '../../src/game/shared/home.js';

const gameOf = (store, clock) => createGame({ db: new PgGameStore(store), board: () => readBoard(store, clock.at), now: () => clock.at, launchWeek: LAUNCH_WEEK, freshMs: Infinity });
const count = async (db, table) => Number((await db.query('SELECT count(*) AS c FROM ' + table)).rows[0].c);
const rejected = (status, code) => (e) => e.status === status && e.code === code;
// Two trophies' worth of boss drops, granted by the system as the grant pass would.
const grant = (game, player, item, week = '2026-11-20') => runAction(game.db, ACTIONS, { actor: SYSTEM, type: 'grant', key: 'grant:' + player + ':' + item, payload: { player, item, week, reason: 'test' } }, { now: new Date('2026-12-08T12:00:00Z') });
const trophyRefs = (home) => home.objects.filter((o) => o.kind === 'trophy').map((o) => o.ref).sort();
const setHome = (game, who, home, base) => game.act(who, { type: 'home.set', baseVersion: base, payload: { home } });

async function setup(t, at = '2026-12-08T12:00:00Z') {
  const { store, clock, db } = await testStore(t, at);
  return { store, clock, db, game: gameOf(store, clock) };
}
async function app(t, options) {
  const server = http.createServer(createHandler({ env: {}, log: () => {}, prefix: '/ranked', ...options }));
  await new Promise((done) => server.listen(0, done));
  t.after(() => new Promise((done) => server.close(done)));
  const base = 'http://127.0.0.1:' + server.address().port;
  return (path, init = {}) => fetch(base + path, init);
}
const as = (email, init = {}) => ({ ...init, headers: { 'X-Forwarded-User': email, 'Content-Type': 'application/json', ...(init.headers ?? {}) } });
const post = (get, email, body, path = '/ranked/api/game/actions') => get(path, as(email, { method: 'POST', body: JSON.stringify(body) }));

// ---- appearance ----
test('appearance: your own look only, validated and normalized, versioned, served for all three players', async (t) => {
  const { game, db } = await setup(t);
  const first = await game.state('ben');
  assert.deepEqual(first.appearances, { ben: DEFAULT_APPEARANCE.ben, cleo: DEFAULT_APPEARANCE.cleo, ada: DEFAULT_APPEARANCE.ada }, 'defaults until someone changes theirs');
  const look = { ...defaultAppearance('ben'), hair: 'curly', hairColor: 'teal', extras: ['freckles', 'freckles', 'blush'] };
  const done = await game.act('ben', { type: 'appearance', payload: { appearance: look } });
  assert.equal(done.event.type, 'appearance');
  const state = await game.state('cleo');
  assert.deepEqual(state.appearances.ben, { ...look, extras: ['freckles', 'blush'] }, 'normalized, and visible to everyone');
  assert.deepEqual(state.appearances.cleo, DEFAULT_APPEARANCE.cleo);
  assert.equal(await count(db, 'game_appearances'), 1);
  // the same look again: nothing to record
  assert.equal((await game.act('ben', { type: 'appearance', payload: { appearance: look } })).noop, true);
  assert.equal(await game.version(), done.version);
  // refusals
  await assert.rejects(game.act('ben', { type: 'appearance', payload: { appearance: { ...look, hairColor: 'neon' } } }), (e) => e.status === 400 && e.code === 'bad_appearance' && /Unknown hairColor/.test(e.message) && e.field === 'hairColor');
  await assert.rejects(game.act('ben', { type: 'appearance', payload: {} }), rejected(400, 'bad_appearance'));
  await assert.rejects(game.act('ben', { type: 'appearance', payload: { player: 'cleo', appearance: look } }), rejected(403, 'not_yours'));
  await assert.rejects(game.act('nobody', { type: 'appearance', payload: { appearance: look } }), (e) => e.status === 403);
  // optimistic concurrency, on the appearance only
  const v = await game.version();
  await game.act('ben', { type: 'appearance', baseVersion: v, payload: { appearance: { ...look, hair: 'bun' } } });
  await assert.rejects(game.act('ben', { type: 'appearance', baseVersion: v, payload: { appearance: { ...look, hair: 'bald' } } }), rejected(409, 'stale'));
  await game.act('cleo', { type: 'equip', payload: { slot: 'head', item: null } });
  await game.act('ben', { type: 'appearance', baseVersion: v + 1, payload: { appearance: { ...look, hair: 'bald' } } }); // others' changes never block
  assert.equal((await game.state('ben')).appearances.ben.hair, 'bald');
});

test('an appearance that is no longer valid in the catalog falls back to the default look', async (t) => {
  const { game, db } = await setup(t);
  await game.act('ada', { type: 'appearance', payload: { appearance: { ...defaultAppearance('ada'), hair: 'mop' } } });
  await db.query("UPDATE game_appearances SET appearance = jsonb_set(appearance, '{hair}', '\"removed-style\"')");
  assert.deepEqual((await game.state('ada')).appearances.ada, DEFAULT_APPEARANCE.ada);
});

// ---- homes ----
test('a home that was never saved is the default home, version 0, readable by anyone', async (t) => {
  const { game } = await setup(t);
  const view = await game.home('cleo', 'ben');
  assert.deepEqual(view.home, defaultHome());
  assert.equal(view.version, 0);
  assert.deepEqual(view.guestbook, []);
  assert.deepEqual(view.earned, []);
  assert.equal(view.me, 'ben');
});

test('home.set: the owner only, the whole document, validated with their items and trophies; unknown fields never stored', async (t) => {
  const { game, db } = await setup(t);
  const home = defaultHome();
  home.objects.push({ uid: 'sofa', kind: 'furniture', ref: 'sofa', space: 'main', at: [0, 4], rot: 0, junk: 'x'.repeat(5000) });
  home.spaces[0].secret = { huge: true };
  const done = await setHome(game, 'cleo', home, 0);
  assert.equal(done.event.type, 'home.set');
  const stored = await game.home('cleo', 'ada');
  assert.equal(stored.version, done.version);
  assert.ok(stored.home.objects.some((o) => o.uid === 'sofa'));
  assert.ok(!JSON.stringify(stored.home).includes('junk') && !JSON.stringify(stored.home).includes('secret'));
  assert.deepEqual((await game.home('ben')).home, defaultHome(), "nobody else's home changed");
  assert.equal(await count(db, 'game_homes'), 1);
  // not the owner / not a player / the owner field
  await assert.rejects(game.act('ben', { type: 'home.set', baseVersion: 0, payload: { owner: 'cleo', home } }), rejected(403, 'not_yours'));
  await assert.rejects(game.act('stranger', { type: 'home.set', baseVersion: 0, payload: { home } }), (e) => e.status === 403);
  // bad documents carry the validation errors
  const bad = structuredClone(stored.home);
  bad.objects.push({ uid: 'x', kind: 'furniture', ref: 'sofa', space: 'main', at: [0, 4], rot: 0 }, { uid: 'y', kind: 'furniture', ref: 'nope', space: 'main', at: [1, 1], rot: 0 });
  await assert.rejects(setHome(game, 'cleo', bad, stored.version), (e) => e.status === 400 && e.code === 'bad_home' && /Overlaps/.test(e.message) && e.errors.some((x) => /Unknown furniture/.test(x.message) && x.path === 'objects[' + (bad.objects.length - 1) + ']'));
  await assert.rejects(setHome(game, 'cleo', { v: 2 }, stored.version), rejected(400, 'bad_home'));
  await assert.rejects(game.act('cleo', { type: 'home.set', baseVersion: stored.version, payload: { home: 'no' } }), rejected(400, 'bad_home'));
  // armor stands only show what the owner owns
  const stand = structuredClone(stored.home);
  stand.objects.find((o) => o.kind === 'stand').data.loadout = { head: 'diamond-circlet' };
  await assert.rejects(setHome(game, 'cleo', stand, stored.version), (e) => e.code === 'bad_home' && /not owned/.test(e.message));
  await grant(game, 'cleo', 'diamond-circlet');
  const base = (await game.home('cleo')).version;
  await setHome(game, 'cleo', stand, base);
  assert.equal((await game.home('cleo')).home.objects.find((o) => o.kind === 'stand').data.loadout.head, 'diamond-circlet');
  // a trophy that is not earned
  const fake = structuredClone(stored.home);
  fake.objects.push({ uid: 't', kind: 'trophy', ref: 'trophy-echo', space: 'main', at: [5, 6], rot: 0 });
  await assert.rejects(setHome(game, 'cleo', fake, (await game.home('cleo')).version), (e) => e.code === 'bad_home' && /not earned/.test(e.message));
});

test('home.set: baseVersion is required, a stale one is refused with the latest home, the same document is a no-op, keys make it idempotent', async (t) => {
  const { game } = await setup(t);
  const home = defaultHome();
  await assert.rejects(game.act('ben', { type: 'home.set', payload: { home } }), rejected(400, 'bad_version'));
  // the default home saved unchanged: nothing to record
  assert.equal((await setHome(game, 'ben', home, 0)).noop, true);
  home.spaces[0].style.floor = 'straw';
  const a = await game.act('ben', { type: 'home.set', key: 'k1', baseVersion: 0, payload: { home } });
  assert.ok(a.version > 0);
  const again = await game.act('ben', { type: 'home.set', key: 'k1', baseVersion: 0, payload: { home } });
  assert.equal(again.duplicate, true);
  assert.equal(await game.version(), a.version);
  // another tab still at version 0
  home.spaces[0].style.walls = 'brick';
  await assert.rejects(setHome(game, 'ben', home, 0), (e) => e.status === 409 && e.code === 'stale' && /Your home changed/.test(e.message));
  const view = await game.home('ben');
  assert.equal(view.version, a.version);
  await setHome(game, 'ben', home, view.version);
  assert.equal((await game.home('ben')).home.spaces[0].style.walls, 'brick');
  // other players' homes, equips and guestbook entries never make my save stale
  const v = (await game.home('ben')).version;
  await game.act('cleo', { type: 'guestbook.sign', payload: { host: 'ben', text: 'hello' } });
  await setHome(game, 'cleo', (await game.home('cleo')).home, 0);
  home.spaces[0].name = 'Burrow';
  await setHome(game, 'ben', home, v);
  assert.equal((await game.home('ben')).home.spaces[0].name, 'Burrow');
});

// ---- trophies ----
test('earned trophies are placed in the home once; one the owner put away is never put back, and can be placed again', async (t) => {
  const { game } = await setup(t);
  await grant(game, 'ben', 'echo-shroud');
  assert.deepEqual((await game.home('ben')).earned, ['trophy-echo']);
  assert.deepEqual(trophyRefs((await game.home('ben')).home), [], 'read-only until a pass runs');
  assert.equal(await game.settle('ben').then((n) => n), 1);
  const placed = await game.home('ben', 'cleo');
  assert.deepEqual(trophyRefs(placed.home), ['trophy-echo'], 'every visitor sees it');
  assert.ok(placed.version > 0);
  assert.equal(validateHome(placed.home, { trophies: new Set(['trophy-echo']) }).ok, true);
  assert.equal(await game.settle('ben'), 0, 'a second pass places nothing');
  assert.equal(await game.version(), placed.version);
  assert.deepEqual(trophyRefs((await game.home('cleo')).home), [], "others' homes are theirs");
  // the owner moves it
  const moved = structuredClone(placed.home);
  const t1 = moved.objects.find((o) => o.kind === 'trophy');
  const spot = [5, 5]; t1.at = spot;
  await setHome(game, 'ben', moved, placed.version);
  assert.deepEqual((await game.home('ben')).home.objects.find((o) => o.kind === 'trophy').at, spot);
  // puts it away
  const away = structuredClone((await game.home('ben')).home);
  away.objects = away.objects.filter((o) => o.kind !== 'trophy');
  await setHome(game, 'ben', away, (await game.home('ben')).version);
  assert.deepEqual(trophyRefs((await game.home('ben')).home), []);
  assert.equal(await game.settle('ben'), 0, 'not auto-placed again');
  assert.equal(await game.refreshGrants().then((r) => r.granted >= 0), true);
  assert.deepEqual(trophyRefs((await game.home('ben')).home), []);
  // a trophy earned later is placed; the removed one still is not
  await grant(game, 'ben', 'sphinx-mask');
  await game.settle('ben');
  assert.deepEqual(trophyRefs((await game.home('ben')).home), ['trophy-sphinx']);
  // and the owner can place the removed one again from the edit catalog
  const back = structuredClone((await game.home('ben')).home);
  back.objects.push({ uid: 'trophy-echo-again', kind: 'trophy', ref: 'trophy-echo', space: 'main', at: [2, 6], rot: 0 });
  await setHome(game, 'ben', back, (await game.home('ben')).version);
  assert.deepEqual(trophyRefs((await game.home('ben')).home), ['trophy-echo', 'trophy-sphinx']);
});

test('a save is settled: a trophy earned since the owner last looked is added, a stale save is refused first', async (t) => {
  const { game } = await setup(t);
  const view = await game.home('ada');
  await grant(game, 'ada', 'echo-shroud');
  await game.settle('ada'); // placed while the owner was editing
  const mine = structuredClone(view.home);
  mine.spaces[0].style.floor = 'straw';
  await assert.rejects(setHome(game, 'ada', mine, view.version), rejected(409, 'stale'));
  // earned but no pass has run: the save places it, once
  await grant(game, 'ada', 'sphinx-mask');
  const fresh = await game.home('ada');
  const next = structuredClone(fresh.home);
  next.spaces[0].style.floor = 'straw';
  await setHome(game, 'ada', next, fresh.version);
  assert.deepEqual(trophyRefs((await game.home('ada')).home), ['trophy-echo', 'trophy-sphinx']);
});

test('the grant pass places the trophies of what it grants: a season won puts its champion trophy in the winning home', async (t) => {
  const { store, clock, game } = await setup(t, '2027-01-06T12:00:00Z');
  const WEEKS = ['2026-11-13', '2026-11-20', '2026-11-27', '2026-12-04', '2026-12-11', '2026-12-18', '2026-12-25'];
  const points = { ben: [150, 160, 40, 170, 150, 120, 175], cleo: [100, 90, 140, 100, 100, 100, 100], ada: [60, 60, 60, 60, 60, 60, 60] };
  // each week's points spread over its seven days (one event a day), so every day is a match against the median
  for (const [player, list] of Object.entries(points)) for (const [i, p] of list.entries()) for (let k = 0; k < 7; k++) {
    const at = new Date(Date.parse(WEEKS[i] + 'T12:00:00Z') - k * 86_400_000), saved = clock.at;
    clock.at = at;
    await store.award({ player, eventAt: at.toISOString(), points: p / 7, kind: 'test', ref: player + ':' + WEEKS[i] + ':' + k });
    clock.at = saved;
  }
  await game.refreshGrants();
  // the season is won on LP at its last close: ben's big weeks beat cleo's steady ones
  const ben = await game.home('ben', 'cleo');
  assert.deepEqual(ben.earned.filter((id) => id.startsWith('trophy-season-')).length, 1);
  assert.deepEqual(trophyRefs(ben.home), [...ben.earned].sort(), 'every earned trophy is in the room, placed by the pass');
  assert.deepEqual((await game.home('cleo')).earned.filter((id) => id.startsWith('trophy-season-')), []);
  assert.deepEqual(trophyRefs((await game.home('ada')).home), []);
  assert.equal(await game.refreshGrants().then((r) => r.granted), 0);
  assert.equal(await game.settle('ben'), 0);
});

// ---- guestbook ----
test('guestbook: any player on someone else\'s home, trimmed text of 1..280, 3 a day per host, newest first', async (t) => {
  const { game, clock } = await setup(t);
  await assert.rejects(game.act('ben', { type: 'guestbook.sign', payload: { host: 'ben', text: 'me' } }), rejected(409, 'own_home'));
  await assert.rejects(game.act('ben', { type: 'guestbook.sign', payload: { host: 'nobody', text: 'hi' } }), rejected(400, 'bad_host'));
  for (const text of ['', '   ', '\n\t', 7, null, 'x'.repeat(281)]) await assert.rejects(game.act('ben', { type: 'guestbook.sign', payload: { host: 'cleo', text } }), rejected(400, 'bad_text'));
  await assert.rejects(game.act('stranger', { type: 'guestbook.sign', payload: { host: 'cleo', text: 'hi' } }), (e) => e.status === 403);
  const a = await game.act('ben', { type: 'guestbook.sign', payload: { host: 'cleo', text: '  Lovely room!\u0007  ' } });
  await game.act('ada', { type: 'guestbook.sign', payload: { host: 'cleo', text: 'x'.repeat(280) } });
  let book = (await game.home('cleo', 'cleo')).guestbook;
  assert.deepEqual(book.map((e) => e.by), ['ada', 'ben'], 'newest first');
  assert.deepEqual(book[1], { id: a.version, by: 'ben', text: 'Lovely room!', at: clock.at.toISOString() });
  assert.equal(book[0].text.length, 280);
  await game.act('ben', { type: 'guestbook.sign', payload: { host: 'cleo', text: 'two' } });
  await game.act('ben', { type: 'guestbook.sign', payload: { host: 'cleo', text: 'three' } });
  await assert.rejects(game.act('ben', { type: 'guestbook.sign', payload: { host: 'cleo', text: 'four' } }), rejected(429, 'limit'));
  await game.act('ben', { type: 'guestbook.sign', payload: { host: 'ada', text: 'another host is another book' } });
  // deleting entries does not hand the visitor new signatures
  const mine = (await game.home('cleo')).guestbook.filter((e) => e.by === 'ben');
  for (const e of mine) await game.act('cleo', { type: 'guestbook.delete', payload: { entry: e.id } });
  await assert.rejects(game.act('ben', { type: 'guestbook.sign', payload: { host: 'cleo', text: 'five' } }), rejected(429, 'limit'));
  clock.at = new Date(clock.at.getTime() + 25 * 3600_000); // a day later
  await game.act('ben', { type: 'guestbook.sign', payload: { host: 'cleo', text: 'five' } });
  assert.equal((await game.home('cleo')).guestbook[0].text, 'five');
});

test('guestbook.delete: only the host, from their own book; a missing entry is a no-op', async (t) => {
  const { game, db } = await setup(t);
  const { event } = await game.act('ben', { type: 'guestbook.sign', payload: { host: 'cleo', text: 'rude' } });
  await assert.rejects(game.act('ben', { type: 'guestbook.delete', payload: { entry: event.version } }), rejected(403, 'not_yours'), 'the signer cannot delete it either');
  await assert.rejects(game.act('ada', { type: 'guestbook.delete', payload: { entry: event.version } }), rejected(403, 'not_yours'));
  await assert.rejects(game.act('cleo', { type: 'guestbook.delete', payload: { entry: 'x' } }), rejected(400, 'bad_entry'));
  assert.equal(await count(db, 'game_guestbook'), 1);
  await game.act('cleo', { type: 'guestbook.delete', payload: { entry: event.version } });
  assert.equal(await count(db, 'game_guestbook'), 0);
  assert.equal((await game.act('cleo', { type: 'guestbook.delete', payload: { entry: event.version } })).noop, true);
  assert.equal((await game.act('cleo', { type: 'guestbook.delete', payload: { entry: 9999 } })).noop, true);
  assert.deepEqual((await game.home('cleo')).guestbook, []);
});

// ---- pipeline ----
test('replaying the log rebuilds appearances, homes, trophy bookkeeping and guestbooks; no action touches the ledger', async (t) => {
  const { game, store } = await setup(t);
  const ledger = await store.weeklyScores();
  await grant(game, 'ben', 'echo-shroud');
  await game.act('ben', { type: 'appearance', payload: { appearance: { ...defaultAppearance('ben'), hair: 'bun' } } });
  await game.settle('ben');
  const home = structuredClone((await game.home('ben')).home);
  home.objects = home.objects.filter((o) => o.kind !== 'trophy');
  home.spaces[0].style.floor = 'straw';
  await setHome(game, 'ben', home, (await game.home('ben')).version);
  const sign = await game.act('cleo', { type: 'guestbook.sign', payload: { host: 'ben', text: 'hi' } });
  await game.act('ada', { type: 'guestbook.sign', payload: { host: 'ben', text: 'hello' } });
  await game.act('ben', { type: 'guestbook.delete', payload: { entry: sign.event.version } });
  const rebuilt = await replay(await game.db.events(), new MemoryGameStore());
  const fromLog = createGame({ db: rebuilt, board: async () => ({}), launchWeek: LAUNCH_WEEK, freshMs: Infinity });
  for (const me of ['ben', 'cleo']) assert.deepEqual(await fromLog.state(me), await game.state(me));
  for (const owner of ['ben', 'cleo']) assert.deepEqual(await fromLog.home(owner, 'ada'), await game.home(owner, 'ada'));
  assert.equal((await fromLog.home('ben')).guestbook.length, 1);
  assert.equal(await fromLog.settle('ben'), 0, 'the removed trophy is still not put back after a rebuild');
  assert.deepEqual(await store.weeklyScores(), ledger);
});

// ---- HTTP ----
test('GET api/home/<player>: players read any home, ETag and 304, trophies placed on read, readable refusals carry the home', async (t) => {
  const { store, clock, game } = await setup(t);
  const get = await app(t, { store, now: () => clock.at, game });
  assert.equal((await get('/ranked/api/home/cleo')).status, 401);
  assert.equal((await get('/ranked/api/home/cleo', as('stranger@northwind.example'))).status, 403);
  assert.equal((await get('/ranked/api/home/nobody', as('ben@northwind.example'))).status, 404);
  assert.equal((await get('/ranked/api/home/cleo', as('ben@northwind.example', { method: 'POST', body: '{}' }))).status, 405);
  await grant(game, 'cleo', 'echo-shroud');
  const res = await get('/ranked/api/home/cleo', as('ben@northwind.example'));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const body = await res.json();
  assert.equal(body.me, 'ben');
  assert.deepEqual(trophyRefs(body.home), ['trophy-echo'], 'placed by the read');
  assert.ok(body.version > 0);
  assert.deepEqual(body.guestbook, []);
  const tag = res.headers.get('etag');
  assert.equal((await get('/ranked/api/home/cleo', as('ben@northwind.example', { headers: { 'If-None-Match': tag } }))).status, 304);
  assert.equal((await get('/ranked/api/home/cleo', as('ada@northwind.example', { headers: { 'If-None-Match': tag } }))).status, 200, 'per player');

  // signing: the answer carries the host's home with the new entry
  const signed = await post(get, 'ben@northwind.example', { type: 'guestbook.sign', key: 's1', payload: { host: 'cleo', text: 'Nice stand' } });
  assert.equal(signed.status, 200);
  const done = await signed.json();
  assert.equal(done.home.guestbook[0].text, 'Nice stand');
  assert.equal(done.home.guestbook[0].by, 'ben');
  assert.equal((await get('/ranked/api/home/cleo', as('ben@northwind.example', { headers: { 'If-None-Match': tag } }))).status, 200, 'a new entry shows');
  const own = await post(get, 'ben@northwind.example', { type: 'guestbook.sign', payload: { host: 'ben', text: 'me' } });
  assert.equal(own.status, 409);
  assert.equal((await own.json()).code, 'own_home');

  // saving: a home bigger than 16 KB goes through, an invalid one is refused with its errors and the latest home
  const mine = (await (await get('/ranked/api/home/ada', as('ada@northwind.example'))).json());
  const bad = structuredClone(mine.home);
  bad.objects.push({ uid: 'z', kind: 'furniture', ref: 'nope', space: 'main', at: [1, 1], rot: 0 });
  const refused = await post(get, 'ada@northwind.example', { type: 'home.set', baseVersion: mine.version, payload: { home: bad } });
  assert.equal(refused.status, 400);
  const rb = await refused.json();
  assert.equal(rb.code, 'bad_home');
  assert.ok(rb.errors.some((e) => /Unknown furniture/.test(e.message)));
  assert.equal(rb.home.version, mine.version);
  assert.ok(rb.game.version >= 0);
  const big = structuredClone(mine.home);
  big.spaces[0].name = 'x'.repeat(10_000);
  big.objects[0].data = { padding: 'y'.repeat(30_000) };
  big.objects[0].junk = 'z'.repeat(30_000);
  big.spaces[0].style.floor = 'straw';
  const saved = await post(get, 'ada@northwind.example', { type: 'home.set', baseVersion: mine.version, payload: { home: big } });
  assert.equal(saved.status, 200);
  const sb = await saved.json();
  assert.equal(sb.home.home.spaces[0].style.floor, 'straw');
  assert.equal(sb.home.home.spaces[0].name.length, 40);
  assert.ok(sb.home.version > mine.version);
  const stale = await post(get, 'ada@northwind.example', { type: 'home.set', baseVersion: mine.version, payload: { home: big } });
  assert.equal(stale.status, 409);
  const st = await stale.json();
  assert.equal(st.code, 'stale');
  assert.equal(st.home.version, sb.home.version, 'the refusal carries the latest home');
  // appearance over HTTP, then in GET api/game for everyone
  assert.equal((await post(get, 'ada@northwind.example', { type: 'appearance', payload: { appearance: { ...defaultAppearance('ada'), hair: 'bun' } } })).status, 200);
  assert.equal((await (await get('/ranked/api/game', as('ben@northwind.example'))).json()).appearances.ada.hair, 'bun');
  assert.equal((await post(get, 'ada@northwind.example', { type: 'appearance', payload: { appearance: { hair: 'nope' } } })).status, 400);
  assert.equal((await post(get, 'ada@northwind.example', { type: 'home.set', baseVersion: 0, payload: { home: 'x' } }, '/ranked/api/game/actions?x=1')).status, 400);
  assert.equal((await post(get, 'ada@northwind.example', { type: 'home.trophies', payload: { player: 'ada', trophy: 'trophy-echo' } })).status, 400, 'the system action is not reachable from outside');
});

test('demo: homes, guestbooks and appearances work in memory, never touch the database, and only players write', async (t) => {
  const demoOnly = await app(t, { store: null });
  const view = await (await demoOnly('/ranked/api/home/cleo', as('cleo@northwind.example'))).json();
  assert.ok(view.home.objects.length > 5);
  assert.ok(view.earned.length > 0, 'the demo board earns trophies, placed by the read');
  assert.deepEqual(trophyRefs(view.home), [...view.earned].sort());
  assert.equal((await demoOnly('/ranked/api/home/cleo')).status, 200, 'anyone may look at demo data');
  const mine = structuredClone(view.home);
  mine.spaces[0].style.floor = 'straw';
  assert.equal((await post(demoOnly, 'cleo@northwind.example', { type: 'home.set', baseVersion: view.version, payload: { home: mine } })).status, 200);
  assert.equal((await (await demoOnly('/ranked/api/home/cleo', as('ben@northwind.example'))).json()).home.spaces[0].style.floor, 'straw');
  assert.equal((await post(demoOnly, 'ben@northwind.example', { type: 'guestbook.sign', payload: { host: 'cleo', text: 'hi' } })).status, 200);
  assert.equal((await (await demoOnly('/ranked/api/home/cleo')).json()).guestbook.length, 1);
  assert.equal((await post(demoOnly, 'cleo@northwind.example', { type: 'appearance', payload: { appearance: { ...defaultAppearance('cleo'), hair: 'bun' } } })).status, 200);
  assert.equal((await post(demoOnly, '', { type: 'guestbook.sign', payload: { host: 'cleo', text: 'hi' } })).status, 403);
  // with a database, ?demo=1 still uses the in-memory game
  const { store, clock, db } = await testStore(t, '2026-12-08T12:00:00Z');
  const live = await app(t, { store, now: () => clock.at });
  assert.equal((await post(live, 'ben@northwind.example', { type: 'guestbook.sign', payload: { host: 'cleo', text: 'hi' } }, '/ranked/api/game/actions?demo=1')).status, 200);
  assert.equal((await (await live('/ranked/api/home/cleo?demo=1', as('ben@northwind.example'))).json()).guestbook.length, 1);
  assert.equal((await (await live('/ranked/api/home/cleo', as('ben@northwind.example'))).json()).guestbook.length, 0);
  assert.equal(await count(db, 'game_guestbook'), 0);
});

test('only committed room changes publish a layout, including automatic trophies', async () => {
  const changes = [];
  const game = createGame({
    db: new MemoryGameStore(), playerIds: () => ['ben'],
    onHomeChanged: (owner, layout) => changes.push({ owner, ...layout }),
  });
  const home = defaultHome();
  const edit = { type: 'home.set', key: 'move-chair', baseVersion: 0, payload: { home } };
  home.objects.find(o => o.uid === 'armchair').at = [2, 3];
  const moved = await game.act('ben', edit);
  assert.deepEqual(changes, [{ owner: 'ben', version: moved.version, home: moved.event.payload.home }]);
  assert.equal((await setHome(game, 'ben', home, moved.version)).noop, true);
  await assert.rejects(setHome(game, 'ben', defaultHome(), 0), rejected(409, 'stale'));
  await grant(game, 'ben', 'echo-shroud');
  assert.equal(await game.settle('ben'), 1);
  assert.equal(await game.settle('ben'), 0);
  assert.equal((await game.act('ben', edit)).duplicate, true);
  const saved = await game.home('ben');
  assert.equal(changes.length, 2);
  assert.deepEqual(changes[1], { owner: 'ben', version: saved.version, home: saved.home });
});
