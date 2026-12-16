// The home client (src/game/home-client.js) and the appearance API of the game client (src/game/inventory.js):
// local mode with injected storage, server mode against stubbed responses, and end to end against the real Ranked
// server on demo data (skipped when the server, ../server, is not there).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { loadHome } from '../src/game/home-client.js';
import { loadGame } from '../src/game/inventory.js';
import { defaultHome, validateHome, GUESTBOOK } from '../src/game/home.js';
import { defaultAppearance, DEFAULT_APPEARANCE } from '../src/game/appearance.js';

// The server's /play/api routes (server/src/api/play.js) through the test harness that serves them like the original
// handler (mounted at /ranked, identity in X-Forwarded-User), on the demo company's in-memory game.
const ranked = await import('../../server/test/game/harness.js').catch(() => null);
const demo = await import('../../server/src/demo/demo.js').catch(() => null);
if (ranked && demo) (await import('../../server/src/engine/rules.js')).setPlayers(demo.DEMO_PLAYERS);
const skip = !ranked && 'the server is not installed next to the game';

const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, String(v)), removeItem: (k) => void m.delete(k) }; };
const offline = () => Promise.reject(new Error('offline'));
const trophyRefs = (home) => home.objects.filter((o) => o.kind === 'trophy').map((o) => o.ref).sort();
const rejects = (code) => (e) => e.code === code && typeof e.message === 'string' && e.message.length > 3;
// A fake game: only what the offline fallback reads.
const fakeGame = (owner, items) => ({ inventory: { [owner]: items.map((item) => ({ item, week: '2026-11-20', reason: 'test' })) } });
const json = (status, body, headers = {}) => ({ ok: status < 400, status, headers: { get: (k) => headers[k.toLowerCase()] ?? null }, json: async () => body });

// ---- local mode ----
test('local fallback: the default home, saves with versions, validation errors with paths, the same document is a no-op', async () => {
  const storage = memory();
  const cleo = await loadHome({ owner: 'cleo', me: 'cleo', fetch: offline, storage, preview: true });
  assert.equal(cleo.source, 'local');
  assert.equal(cleo.canEdit, true);
  assert.deepEqual(cleo.home, defaultHome());
  assert.equal(cleo.version, 0);
  assert.deepEqual(cleo.guestbook, []);
  const changes = [];
  cleo.on('change', (c) => changes.push(c.kind));
  const home = structuredClone(cleo.home);
  home.spaces[0].style.floor = 'straw';
  const saved = await cleo.save(home);
  assert.equal(saved.version, 1);
  assert.equal(cleo.home.spaces[0].style.floor, 'straw');
  assert.deepEqual(changes, ['home']);
  assert.equal((await cleo.save(home)).version, 1, 'the same document: nothing new');
  const bad = structuredClone(cleo.home);
  bad.objects.push({ uid: 'x', kind: 'furniture', ref: 'sofa', space: 'main', at: [0, 0], rot: 0 }, { uid: 'y', kind: 'furniture', ref: 'nope', space: 'main', at: [3, 3], rot: 0 });
  await assert.rejects(cleo.save(bad), (e) => e.code === 'invalid' && /Overlaps/.test(e.message) && e.errors.some((x) => x.path === 'objects[' + (bad.objects.length - 1) + ']' && /Unknown furniture/.test(x.message)));
  assert.equal(cleo.version, 1, 'a refused save changes nothing');
  // it survives a reload on the same device; other scopes and owners are separate
  assert.equal((await loadHome({ owner: 'cleo', me: 'cleo', fetch: offline, storage, preview: true })).home.spaces[0].style.floor, 'straw');
  assert.equal((await loadHome({ owner: 'ben', me: 'cleo', fetch: offline, storage, preview: true })).home.spaces[0].style.floor, 'oak-planks');
  assert.equal((await loadHome({ owner: 'cleo', me: 'cleo', fetch: offline, storage })).home.spaces[0].style.floor, 'oak-planks', 'live and demo do not mix');
  // fetch errors of every kind fall back
  for (const f of [() => json(500, {}), () => json(200, { nope: 1 }), () => json(404, {}), undefined]) {
    assert.equal((await loadHome({ owner: 'cleo', me: 'cleo', fetch: f && (async () => f()), storage: memory() })).source, 'local');
  }
  await assert.rejects(loadHome({ owner: 'nobody', me: 'cleo', fetch: offline, storage }), /no home/);
});

test('local fallback: only the owner edits; a stale copy is a conflict that brings the latest', async () => {
  const storage = memory();
  const tabA = await loadHome({ owner: 'ben', me: 'ben', fetch: offline, storage });
  const tabB = await loadHome({ owner: 'ben', me: 'ben', fetch: offline, storage });
  const visitor = await loadHome({ owner: 'ben', me: 'cleo', fetch: offline, storage });
  assert.equal(visitor.canEdit, false);
  await assert.rejects(visitor.save(visitor.home), rejects('not_yours'));
  const a = structuredClone(tabA.home); a.spaces[0].style.floor = 'straw';
  await tabA.save(a);
  const b = structuredClone(tabB.home); b.spaces[0].style.walls = 'brick';
  const seen = [];
  tabB.on('change', (c) => seen.push(c.kind));
  await assert.rejects(tabB.save(b), rejects('conflict'));
  assert.equal(tabB.home.spaces[0].style.floor, 'straw', 'the copy is now the latest');
  assert.equal(tabB.version, tabA.version);
  assert.deepEqual(seen, ['home']);
  b.spaces[0].style.floor = 'straw';
  await tabB.save(b); // applied to the new home
  assert.equal((await tabA.refresh()), true);
  assert.equal(tabA.home.spaces[0].style.walls, 'brick');
  assert.equal(await tabA.refresh(), false);
});

test('local fallback: earned trophies are placed once; a trophy put away stays away and can be placed again', async () => {
  const storage = memory();
  const game = fakeGame('ada', ['rag-tunic', 'echo-shroud']);
  const ada = await loadHome({ owner: 'ada', me: 'ada', fetch: offline, storage, game });
  assert.deepEqual(ada.earned, ['trophy-echo']);
  assert.deepEqual(trophyRefs(ada.home), ['trophy-echo'], 'visitors see it too');
  assert.ok(ada.version > 0);
  assert.equal(validateHome(ada.home, { trophies: new Set(['trophy-echo']) }).ok, true);
  const visitor = await loadHome({ owner: 'ada', me: 'ben', fetch: offline, storage, game });
  assert.deepEqual(trophyRefs(visitor.home), ['trophy-echo']);
  const away = structuredClone(ada.home);
  away.objects = away.objects.filter((o) => o.kind !== 'trophy');
  await ada.save(away);
  assert.deepEqual(trophyRefs(ada.home), []);
  assert.deepEqual(trophyRefs((await loadHome({ owner: 'ada', me: 'ada', fetch: offline, storage, game })).home), [], 'not auto-placed again');
  const back = structuredClone(ada.home);
  back.objects.push({ uid: 'again', kind: 'trophy', ref: 'trophy-echo', space: 'main', at: [2, 6], rot: 0 });
  await ada.save(back);
  assert.deepEqual(trophyRefs(ada.home), ['trophy-echo']);
  // a trophy that was not earned, and a stand showing an item the owner does not own
  const fake = structuredClone(ada.home);
  fake.objects.push({ uid: 'fake', kind: 'trophy', ref: 'trophy-lich', space: 'main', at: [3, 6], rot: 0 });
  await assert.rejects(ada.save(fake), (e) => e.code === 'invalid' && /not earned/.test(e.message));
  const stand = structuredClone(ada.home);
  stand.objects.find((o) => o.kind === 'stand').data.loadout = { head: 'diamond-circlet' };
  await assert.rejects(ada.save(stand), (e) => e.code === 'invalid' && /not owned/.test(e.message));
});

test('local fallback: the guestbook (text rules, 3 a day per host, own home, delete by the host)', async () => {
  const storage = memory();
  const host = await loadHome({ owner: 'cleo', me: 'cleo', fetch: offline, storage });
  const ben = await loadHome({ owner: 'cleo', me: 'ben', fetch: offline, storage });
  const stranger = await loadHome({ owner: 'cleo', me: null, fetch: offline, storage });
  await assert.rejects(host.sign('mine'), rejects('own_home'));
  await assert.rejects(stranger.sign('hi'), rejects('not_a_player'));
  for (const text of ['', '   ', 'x'.repeat(GUESTBOOK.maxText + 1), 12]) await assert.rejects(ben.sign(text), rejects('bad_text'));
  const entry = await ben.sign('  Lovely room!  ');
  assert.equal(entry.text, 'Lovely room!');
  assert.equal(entry.by, 'ben');
  assert.ok(Number.isInteger(entry.id) && !Number.isNaN(Date.parse(entry.at)));
  await ben.sign('two'); await ben.sign('three');
  await assert.rejects(ben.sign('four'), rejects('limit'));
  assert.deepEqual(ben.guestbook.map((e) => e.text), ['three', 'two', 'Lovely room!'], 'newest first');
  const ada = await loadHome({ owner: 'cleo', me: 'ada', fetch: offline, storage });
  await ada.sign('hello');
  await assert.rejects(ben.removeEntry(entry), rejects('not_yours'));
  await host.refresh();
  assert.equal(host.guestbook.length, 4);
  await host.removeEntry(host.guestbook.find((e) => e.text === 'Lovely room!')); // an entry object
  await host.removeEntry(host.guestbook[0].id); // or its id
  await assert.rejects(host.removeEntry({ by: 'ben', text: 'never signed', at: 'x' }), /not in the book/);
  assert.deepEqual(host.guestbook.map((e) => e.text), ['three', 'two']);
  await assert.rejects(ben.sign('five'), rejects('limit'), 'deleting does not give signatures back');
});

// ---- server mode, stubbed ----
test('server mode: saves send the home version as baseVersion, adopt the answer, and turn refusals into readable errors', async () => {
  const calls = [];
  let serverHome = { home: defaultHome(), version: 0, guestbook: [], earned: ['trophy-echo'], me: 'cleo', gameVersion: 5 };
  const respond = async (url, init = {}) => {
    calls.push({ url, init });
    if (url.startsWith('api/home/cleo')) return json(200, serverHome, { etag: '"h5"' });
    const body = JSON.parse(init.body);
    if (body.type === 'home.set' && body.baseVersion === 0 && body.payload.home.spaces[0].style.floor === 'straw') {
      serverHome = { ...serverHome, home: body.payload.home, version: 7, gameVersion: 7 };
      return json(200, { ok: true, home: serverHome });
    }
    if (body.type === 'home.set' && body.baseVersion === 0) return json(409, { ok: false, code: 'stale', error: 'Your home changed somewhere else', home: { ...serverHome, version: 9, gameVersion: 9 } });
    if (body.type === 'home.set') return json(400, { ok: false, code: 'bad_home', error: 'Overlaps bed (objects[3])', errors: [{ path: 'objects[3]', message: 'Overlaps bed' }], home: serverHome });
    return json(429, { ok: false, code: 'limit', error: 'You can sign the same guestbook 3 times a day' });
  };
  const home = await loadHome({ owner: 'cleo', me: 'cleo', fetch: respond, storage: memory(), preview: true });
  assert.equal(home.source, 'server');
  assert.equal(calls[0].url, 'api/home/cleo?demo=1');
  assert.deepEqual(home.earned, ['trophy-echo']);
  const mine = structuredClone(home.home); mine.spaces[0].style.floor = 'straw';
  assert.deepEqual(await home.save(mine), { home: mine, version: 7 });
  const post = JSON.parse(calls.at(-1).init.body);
  assert.deepEqual([post.type, post.v, post.baseVersion, typeof post.key], ['home.set', 1, 0, 'string']);
  assert.ok(calls.at(-1).url.endsWith('api/game/actions?demo=1'));
  // a stale save: the latest home is adopted, the error says conflict
  const stale = await loadHome({ owner: 'cleo', me: 'cleo', fetch: async (url, init) => (url.startsWith('api/home') ? json(200, { ...serverHome, version: 0 }) : respond(url, init)), storage: memory() });
  const other = structuredClone(stale.home); other.spaces[0].style.floor = 'stone-tiles';
  const kinds = []; stale.on('change', (c) => kinds.push(c.kind));
  await assert.rejects(stale.save(other), (e) => e.code === 'conflict' && /changed somewhere else/.test(e.message));
  assert.equal(stale.version, 9);
  assert.deepEqual(kinds, ['home']);
  // an invalid document is caught before the server sees it
  const calls0 = calls.length;
  const nope = structuredClone(home.home); nope.objects.push({ uid: 'q', kind: 'furniture', ref: 'nope', space: 'main', at: [1, 1], rot: 0 });
  await assert.rejects(home.save(nope), (e) => e.code === 'invalid' && e.errors.length > 0);
  assert.equal(calls.length, calls0, 'no request');
  // the server's own validation errors come through too
  await assert.rejects(loadHome({ owner: 'cleo', me: 'cleo', fetch: respond, storage: memory() }).then((h) => h.save({ ...structuredClone(h.home), objects: h.home.objects.slice(0, 5) })), (e) => e.code === 'invalid' && e.errors[0].path === 'objects[3]');
  // limits
  const visitor = await loadHome({ owner: 'cleo', me: 'ben', fetch: respond, storage: memory() });
  await assert.rejects(visitor.sign('hi'), rejects('limit'));
});

test('server mode: a network failure is retried once with the same key, then an offline error; nothing is faked', async () => {
  const keys = [];
  let fail = 2;
  const fetchStub = async (url, init = {}) => {
    if (url.startsWith('api/home')) return json(200, { home: defaultHome(), version: 0, guestbook: [], earned: [], me: 'ben', gameVersion: 1 });
    keys.push(JSON.parse(init.body).key);
    if (fail-- > 0) throw new Error('network');
    return json(200, { ok: true, home: { home: defaultHome(), version: 3, guestbook: [], earned: [], me: 'ben', gameVersion: 2 } });
  };
  const home = await loadHome({ owner: 'ben', me: 'ben', fetch: fetchStub, storage: memory() });
  const h = structuredClone(home.home); h.spaces[0].style.floor = 'straw';
  await assert.rejects(home.save(h), rejects('offline'));
  assert.equal(keys.length, 2);
  assert.equal(keys[0], keys[1], 'the retry reuses the key');
  assert.equal(home.version, 0);
  fail = 1;
  assert.equal((await home.save(h)).version, 3, 'one retry is enough');
});

test('a shared visit never substitutes device storage, and failed invalidations remain retryable', async () => {
  const storage = memory();
  const options = { owner: 'cleo', me: 'ben', storage, strict: true };
  await assert.rejects(loadHome({ ...options, fetch: offline }), rejects('offline'));
  const copy = (version, gameVersion) => ({ home: defaultHome(), version, guestbook: [], gameVersion });
  const replies = [json(200, copy(2, 5)), json(503), json(304), json(200, copy(1, 6)), json(200, copy(3, 7))];
  replies.at(-1).json = async () => {
    const next = copy(3, 7);
    next.home.spaces[0].style.floor = 'stone-tiles';
    return next;
  };
  const client = await loadHome({ ...options, fetch: async () => replies.shift() });
  const events = [];
  client.on('change', e => events.push(e.version));
  const casual = client.refresh();
  await assert.rejects(client.refresh({ strict: true }), rejects('offline'));
  assert.equal(await casual, false, 'a coalesced manual refresh is best effort');
  assert.equal(await client.refresh({ strict: true }), false, '304 is a successful read');
  await assert.rejects(client.refresh({ strict: true, minVersion: '6' }), rejects('offline'));
  assert.equal(client.version, 2, 'a stale room cannot replace a newer one');
  assert.equal(await client.refresh({ strict: true, minVersion: '6' }), true);
  assert.equal(client.home.spaces[0].style.floor, 'stone-tiles');
  assert.deepEqual(events, [3]);
});

test('a coalesced read older than a pending game notification cannot acknowledge it', async () => {
  const reply = (version, gameVersion) => json(200, { home: defaultHome(), version, guestbook: [], gameVersion });
  const replies = [reply(0, 0), reply(1, 1), reply(2, 2)];
  const visit = await loadHome({ owner: 'ada', me: 'ben', storage: memory(), fetch: async () => replies.shift() });
  const first = visit.refresh();
  await assert.rejects(visit.refresh({ strict: true, minVersion: '2' }), rejects('offline'));
  assert.equal(await first, true);
  assert.equal(await visit.refresh({ strict: true, minVersion: '2' }), true);
  assert.equal(visit.version, 2);
});


// ---- end to end ----
async function serve(t) {
  const server = http.createServer(ranked.createHandler({ store: null, env: {}, log: () => {}, prefix: '/ranked' }));
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  t.after(() => new Promise((done) => server.close(done)));
  const base = 'http://127.0.0.1:' + server.address().port + '/ranked/';
  return (email) => (url, init = {}) => fetch(new URL(url, base), { ...init, headers: { ...(init.headers ?? {}), 'x-forwarded-user': email } });
}

test('end to end: homes, trophies, saves with versions and the guestbook, as three players on the demo server', { skip }, async (t) => {
  const as = await serve(t);
  const cleoA = await loadHome({ owner: 'cleo', me: 'cleo', preview: true, fetch: as('cleo@northwind.example'), storage: memory() });
  const cleoB = await loadHome({ owner: 'cleo', me: 'cleo', preview: true, fetch: as('cleo@northwind.example'), storage: memory() });
  assert.equal(cleoA.source, 'server');
  assert.ok(cleoA.earned.length > 0, 'the demo player has earned trophies');
  assert.deepEqual(trophyRefs(cleoA.home), [...cleoA.earned].sort(), 'placed by the server, for everyone');
  const ben = await loadHome({ owner: 'cleo', me: 'ben', preview: true, fetch: as('ben@northwind.example'), storage: memory() });
  assert.equal(ben.canEdit, false);
  assert.deepEqual(ben.home, cleoA.home);
  await assert.rejects(ben.save(ben.home), rejects('not_yours'));

  const edit = structuredClone(cleoA.home); edit.spaces[0].style.floor = 'straw';
  const away = edit.objects.find((o) => o.kind === 'trophy');
  edit.objects = edit.objects.filter((o) => o !== away); // put one away
  await cleoA.save(edit);
  assert.ok(cleoA.version > 0);
  assert.equal(trophyRefs(cleoA.home).includes(away.ref), false);
  const other = structuredClone(cleoB.home); other.spaces[0].style.walls = 'brick';
  await assert.rejects(cleoB.save(other), rejects('conflict'));
  assert.equal(cleoB.home.spaces[0].style.floor, 'straw');
  assert.equal((await loadHome({ owner: 'cleo', me: 'cleo', preview: true, fetch: as('cleo@northwind.example'), storage: memory() })).home.objects.some((o) => o.ref === away.ref), false, 'the removed trophy is not put back');
  // the server refuses what the client could not know
  const sneaky = structuredClone(cleoA.home);
  sneaky.objects.find((o) => o.kind === 'stand').data.loadout = { back: 'echo-shroud' }; // the Echo (December) is still to come on the demo board
  await assert.rejects(cleoA.save(sneaky), (e) => e.code === 'invalid' && /not owned/.test(e.message) && e.errors.length === 1);

  // guestbook
  const entry = await ben.sign('Great trophies!');
  assert.equal(entry.by, 'ben');
  assert.equal(ben.guestbook[0].text, 'Great trophies!');
  assert.equal(await cleoA.refresh(), true);
  assert.equal(cleoA.guestbook[0].text, 'Great trophies!');
  assert.equal(await cleoA.refresh(), false, 'unchanged: 304');
  await assert.rejects(cleoA.sign('mine'), rejects('own_home'));
  await assert.rejects(ben.removeEntry(entry), rejects('not_yours'));
  await cleoA.removeEntry(entry);
  assert.deepEqual(cleoA.guestbook.filter((e) => e.text === 'Great trophies!'), []);
  await ben.sign('two'); await ben.sign('three');
  await assert.rejects(ben.sign('four'), rejects('limit'));
});

test('appearances: everyone sees everyone, I change my own, a stale tab is told, local mode keeps it on the device', { skip }, async (t) => {
  const as = await serve(t);
  const board = demo.demoBoard();
  const open = (who, storage = memory()) => loadGame({ board, me: who, preview: true, fetch: as(who + '@northwind.example'), storage, watch: false });
  const [cleoA, cleoB, ben] = [await open('cleo'), await open('cleo'), await open('ben')];
  assert.deepEqual(cleoA.appearances, { ben: DEFAULT_APPEARANCE.ben, cleo: DEFAULT_APPEARANCE.cleo, ada: DEFAULT_APPEARANCE.ada, dev: DEFAULT_APPEARANCE.dev });
  const changes = [];
  cleoA.on('change', (c) => changes.push(c));
  const look = await cleoA.setAppearance({ hair: 'curly', hairColor: 'teal', extras: ['freckles'] });
  assert.equal(look.hair, 'curly');
  assert.equal(look.eyes, DEFAULT_APPEARANCE.cleo.eyes, 'missing fields keep the current look');
  assert.equal(cleoA.appearances.cleo, look);
  assert.equal(changes.at(-1).player, 'cleo');
  assert.deepEqual(changes.at(-1).appearance, look);
  await assert.rejects(cleoA.setAppearance({ hairColor: 'neon' }), (e) => /Unknown hairColor/.test(e.message) && e.field === 'hairColor');
  // another tab of mine is stale; the refusal brings the new look
  await assert.rejects(cleoB.setAppearance({ hair: 'bun' }), /changed somewhere else/);
  assert.equal(cleoB.appearances.cleo.hair, 'curly');
  await cleoB.setAppearance({ hair: 'bun' });
  assert.equal(await ben.refresh(), true);
  assert.equal(ben.appearances.cleo.hair, 'bun', 'others see it');
  assert.equal(ben.appearances.ben.hair, DEFAULT_APPEARANCE.ben.hair);
  // I cannot change anyone else's (there is only setAppearance for me), and a visitor cannot change anything
  const nobody = await loadGame({ board, me: null, preview: true, fetch: as('ben@northwind.example'), storage: memory(), watch: false });
  await assert.rejects(nobody.setAppearance({ hair: 'bun' }), /Only players/);

  // local mode: the device keeps mine, the others show their defaults
  const storage = memory();
  const offlineGame = () => loadGame({ board, me: 'ada', preview: true, fetch: offline, storage, watch: false });
  const local = await offlineGame();
  assert.equal(local.source, 'local');
  assert.deepEqual(local.appearances.ada, DEFAULT_APPEARANCE.ada);
  await local.setAppearance({ hair: 'mohawk', skin: 's8' });
  assert.equal((await offlineGame()).appearances.ada.skin, 's8');
  assert.deepEqual((await offlineGame()).appearances.ben, DEFAULT_APPEARANCE.ben);
  await assert.rejects(local.setAppearance({ skin: 'green' }), /Unknown skin/);
  assert.deepEqual(defaultAppearance('ada'), DEFAULT_APPEARANCE.ada);
});
