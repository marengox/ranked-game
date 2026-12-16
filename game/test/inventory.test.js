import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGame, bestLoadout, sanitizeLoadout, mergeInventories, newKey, STORAGE_PREFIX } from '../src/game/inventory.js';
import { computeInventory, launchWeekOf, GAME_LAUNCH_WEEK } from '../src/game/rewards.js';
import { defaultLoadout, SLOT_IDS, itemById } from '../src/game/catalog.js';
import { board, demoFixture, SEASON_2 } from './fixtures/boards.js';

const memory = (seed = {}) => {
  const map = new Map(Object.entries(seed));
  return { map, getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => void map.set(k, String(v)), removeItem: (k) => void map.delete(k) };
};
const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
const noServer = async () => reply(404, { error: 'not found' });
const demo = () => demoFixture();
const owned = (game, id) => game.inventory[id].map((g) => g.item);
const LK = `${STORAGE_PREFIX}demo:loadout:ben`;

test('without randomUUID, Web Crypto still supplies a full key for actions, Home pieces and journal events', (t) => {
  t.mock.getter(globalThis, 'crypto', () => ({
    getRandomValues(bytes) {
      for (let i = 0; i < bytes.length; i++) bytes[i] = i * 17;
      return bytes;
    },
  }));
  assert.equal(newKey(), '00112233445566778899aabbccddeeff');
});

// ---- server first, local fallback ----
test('uses the server when GET api/game answers, and asks with the preview query for demo data', async () => {
  const calls = [];
  const server = { launchWeek: '2026-11-13', inventory: { ben: [{ item: 'rag-tunic', week: null, reason: 'default' }, { item: 'gravelight-hood', week: '2026-11-20', reason: '1st place, Season 1 week 6' }] }, loadouts: { ben: { ...defaultLoadout(), head: 'gravelight-hood' } } };
  const fetch = async (url, init) => { calls.push([url, init?.method ?? 'GET']); return reply(200, server); };
  const game = await loadGame({ board: board({ ben: [100] }), me: 'ben', fetch, storage: memory() });
  assert.deepEqual(calls, [['api/game', 'GET']]);
  assert.equal(game.source, 'server');
  assert.equal(game.launchWeek, '2026-11-13');
  assert.equal(game.loadouts.ben.head, 'gravelight-hood');
  await loadGame({ board: board({ ben: [100] }), me: 'ben', preview: true, fetch, storage: memory() });
  assert.equal(calls[1][0], 'api/game?demo=1');
});

test('server mode: equip POSTs a typed action with the version, takes the state from the answer and emits change', async () => {
  const server = { launchWeek: '2026-11-13', version: 7, inventory: { ben: [{ item: 'rag-tunic', week: null, reason: 'default' }, { item: 'gravelight-hood', week: '2026-11-20', reason: 'x' }] }, loadouts: { ben: defaultLoadout() }, seen: [] };
  const posts = [];
  const fetch = async (url, init) => {
    if (init?.method === 'POST') {
      posts.push([url, JSON.parse(init.body)]);
      return reply(200, { ok: true, version: 8, game: { ...server, version: 8, loadouts: { ben: { ...defaultLoadout(), head: 'gravelight-hood' } } } });
    }
    return reply(200, server);
  };
  const game = await loadGame({ board: board({ ben: [100] }), me: 'ben', fetch, storage: memory() });
  assert.equal(game.version, 7);
  const loadouts = game.loadouts;
  const seen = [];
  game.on('change', (e) => seen.push(e));
  const loadout = await game.equip('ben', 'head', 'gravelight-hood');
  assert.equal(posts.length, 1);
  const [url, body] = posts[0];
  assert.equal(url, 'api/game/actions');
  assert.deepEqual({ type: body.type, v: body.v, baseVersion: body.baseVersion, payload: body.payload }, { type: 'equip', v: 1, baseVersion: 7, payload: { slot: 'head', item: 'gravelight-hood' } });
  assert.equal(typeof body.key, 'string');
  assert.equal(loadout.head, 'gravelight-hood');
  assert.equal(game.loadouts.ben.head, 'gravelight-hood');
  assert.equal(game.loadouts, loadouts, 'the loadouts object keeps its identity');
  assert.equal(game.version, 8);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].player, 'ben');
  // the client still refuses what it can tell is wrong, without calling the server
  await assert.rejects(game.equip('ben', 'aura', 'challenger-radiance'), /do not own/);
  assert.equal(posts.length, 1);
});

test('server mode: a refused action throws the server\'s message and adopts the state it sent (stale version)', async () => {
  const server = { launchWeek: '2026-11-13', version: 3, inventory: { ben: [{ item: 'gravelight-hood', week: 'w', reason: 'x' }] }, loadouts: { ben: defaultLoadout() } };
  const latest = { ...server, version: 5, loadouts: { ben: { ...defaultLoadout(), torso: null } } };
  const fetch = async (url, init) => (init?.method === 'POST' ? reply(409, { ok: false, code: 'stale', error: 'Your character changed somewhere else', game: latest }) : reply(200, server));
  const game = await loadGame({ board: board({ ben: [100] }), me: 'ben', fetch, storage: memory() });
  const changes = [];
  game.on('change', (e) => changes.push(e));
  await assert.rejects(game.equip('ben', 'head', 'gravelight-hood'), /changed somewhere else/);
  assert.equal(game.loadouts.ben.head, null);
  assert.equal(game.loadouts.ben.torso, null, 'the latest state from the refusal');
  assert.equal(game.version, 5);
  assert.deepEqual(changes.map((c) => c.player), ['ben']);
  // a refusal without state (an old server) changes nothing
  const plain = await loadGame({ board: board({ ben: [100] }), me: 'ben', fetch: async (url, init) => (init?.method === 'POST' ? reply(409, { error: 'Item not owned' }) : reply(200, server)), storage: memory() });
  await assert.rejects(plain.equip('ben', 'head', 'gravelight-hood'), /Item not owned/);
  assert.equal(plain.loadouts.ben.head, null);
});

test('server mode: a network failure is retried once with the same key, then reported', async () => {
  const server = { launchWeek: '2026-11-13', version: 1, inventory: { ben: [{ item: 'gravelight-hood', week: 'w', reason: 'x' }] }, loadouts: { ben: defaultLoadout() } };
  const keys = [];
  let fail = 1;
  const fetch = async (url, init) => {
    if (init?.method !== 'POST') return reply(200, server);
    keys.push(JSON.parse(init.body).key);
    if (fail-- > 0) throw new TypeError('Failed to fetch');
    return reply(200, { ok: true, game: { ...server, version: 2, loadouts: { ben: { ...defaultLoadout(), head: 'gravelight-hood' } } } });
  };
  const game = await loadGame({ board: board({ ben: [100] }), me: 'ben', fetch, storage: memory() });
  await game.equip('ben', 'head', 'gravelight-hood');
  assert.equal(keys.length, 2);
  assert.equal(keys[0], keys[1]);
  const down = await loadGame({ board: board({ ben: [100] }), me: 'ben', fetch: async (url, init) => { if (init?.method === 'POST') throw new TypeError('x'); return reply(200, server); }, storage: memory() });
  await assert.rejects(down.equip('ben', 'head', 'gravelight-hood'), /not reachable/);
});

test('server mode: unseen follows the server\'s seen markers; markSeen records them on the server', async () => {
  const inv = [{ item: 'rag-tunic', week: null, reason: 'default' }, { item: 'gravelight-hood', week: '2026-11-20', reason: 'x' }, { item: 'bronze-buckle', week: '2026-11-27', reason: 'y' }];
  const server = { launchWeek: '2026-11-13', version: 4, inventory: { ben: inv }, loadouts: { ben: defaultLoadout() }, seen: ['gravelight-hood'] };
  const posts = [];
  const fetch = async (url, init) => {
    if (init?.method === 'POST') { posts.push(JSON.parse(init.body)); return reply(200, { ok: true, game: { ...server, version: 5, seen: ['gravelight-hood', 'bronze-buckle'] } }); }
    return reply(200, server);
  };
  const storage = memory();
  const game = await loadGame({ board: board({ ben: [100] }), me: 'ben', fetch, storage });
  assert.deepEqual(game.unseen.map((g) => g.item), ['bronze-buckle']);
  game.markSeen();
  assert.deepEqual(game.unseen, []);
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(posts.map((p) => [p.type, p.payload]), [['seen', { items: ['bronze-buckle'] }]], 'only what the server does not know yet');
  assert.equal(game.version, 5);
  game.markSeen();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(posts.length, 1, 'nothing new to send');
  // a failing POST keeps the marker on this device
  const offline = await loadGame({ board: board({ ben: [100] }), me: 'ben', fetch: async (url, init) => (init?.method === 'POST' ? Promise.reject(new TypeError('x')) : reply(200, server)), storage: memory() });
  offline.markSeen();
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(offline.unseen, []);
});

test('server mode: refresh sends If-None-Match, takes a 304 as unchanged, and applies a new state in place', async () => {
  let state = { launchWeek: '2026-11-13', version: 1, inventory: { ben: [{ item: 'rag-tunic', week: null, reason: 'default' }], cleo: [] }, loadouts: { ben: defaultLoadout(), cleo: defaultLoadout() }, seen: [] };
  const sent = [];
  const fetch = async (url, init) => {
    sent.push(init?.headers?.['if-none-match'] ?? null);
    const tag = `"g${state.version}"`;
    if (init?.headers?.['if-none-match'] === tag) return { ok: false, status: 304, headers: { get: () => tag }, json: async () => { throw new Error('no body'); } };
    return { ...reply(200, state), headers: { get: (h) => (h.toLowerCase() === 'etag' ? tag : null) } };
  };
  const game = await loadGame({ board: board({ ben: [100], cleo: [100] }), me: 'ben', fetch, storage: memory() });
  const inventory = game.inventory;
  assert.equal(await game.refresh(), false);
  assert.deepEqual(sent, [null, '"g1"']);
  const events = [];
  game.on('change', (e) => events.push(e.player));
  game.on('refresh', (e) => events.push(`v${e.version}`));
  state = { ...state, version: 2, inventory: { ...state.inventory, cleo: [{ item: 'gravelight-hood', week: '2026-11-20', reason: 'x' }] }, loadouts: { ...state.loadouts, cleo: { ...defaultLoadout(), head: 'gravelight-hood' } } };
  assert.equal(await game.refresh(), true);
  assert.equal(game.inventory, inventory, 'same object, updated in place');
  assert.equal(game.loadouts.cleo.head, 'gravelight-hood');
  assert.deepEqual(events, ['cleo', 'v2']);
  // local mode has nothing to refresh
  const local = await loadGame({ board: demo(), me: 'ben', preview: true, fetch: noServer, storage: memory() });
  assert.equal(await local.refresh(), false);
  assert.equal(local.version, null);
});

test('server mode in a browser: refreshes on focus and while visible; stop() ends it', async () => {
  const handlers = {};
  const saved = { add: globalThis.addEventListener, remove: globalThis.removeEventListener, document: globalThis.document };
  globalThis.addEventListener = (type, fn) => { handlers[type] = fn; };
  globalThis.removeEventListener = (type) => { delete handlers[type]; };
  globalThis.document = { visibilityState: 'visible', addEventListener: (type, fn) => { handlers[type] = fn; }, removeEventListener: (type) => { delete handlers[type]; } };
  try {
    let gets = 0;
    const server = { launchWeek: '2026-11-13', version: 1, inventory: { ben: [] }, loadouts: { ben: defaultLoadout() } };
    const game = await loadGame({ board: board({ ben: [100] }), me: 'ben', fetch: async () => { gets += 1; return reply(200, server); }, storage: memory(), pollMs: 15 });
    handlers.focus();
    await new Promise((r) => setTimeout(r, 40));
    assert.ok(gets >= 3, `focus and polling (${gets})`);
    globalThis.document.visibilityState = 'hidden';
    const hidden = gets;
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(gets, hidden, 'no polling while hidden');
    game.stop();
    assert.equal(handlers.focus, undefined);
    assert.equal(handlers.visibilitychange, undefined);
  } finally {
    globalThis.addEventListener = saved.add; globalThis.removeEventListener = saved.remove;
    if (saved.document === undefined) delete globalThis.document; else globalThis.document = saved.document;
  }
});

test('falls back to local mode on 404, other HTTP errors, network errors, bad payloads and no fetch', async () => {
  const b = demo();
  const cases = {
    '404': noServer,
    '500': async () => reply(500, {}),
    network: async () => { throw new TypeError('Failed to fetch'); },
    'bad payload': async () => reply(200, { nope: true }),
    'bad json': async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('x'); } }),
  };
  for (const [name, fetch] of Object.entries(cases)) {
    const game = await loadGame({ board: b, me: 'ben', preview: true, fetch, storage: memory() });
    assert.equal(game.source, 'local', name);
    assert.ok(owned(game, 'ben').includes('gilded-aegis'), name);
  }
  assert.equal((await loadGame({ board: b, me: 'ben', preview: true, fetch: null, storage: memory() })).source, 'local');
});

test('falls back when the server does not answer in time', async () => {
  const hang = () => new Promise(() => {});
  const game = await loadGame({ board: demo(), me: 'ben', preview: true, fetch: hang, storage: memory(), timeoutMs: 20 });
  assert.equal(game.source, 'local');
});

// ---- local mode: inventory ----
test('local mode computes the inventory from the board with the right launch week', async () => {
  const live = await loadGame({ board: { ...demo(), demo: false }, me: 'ben', fetch: noServer, storage: memory() });
  assert.equal(live.launchWeek, GAME_LAUNCH_WEEK);
  assert.deepEqual(live.inventory, computeInventory({ ...demo(), demo: false }, { launchWeek: GAME_LAUNCH_WEEK }));
  const preview = await loadGame({ board: demo(), me: 'ben', preview: true, fetch: noServer, storage: memory() });
  assert.equal(preview.launchWeek, '2026-10-16');
  const viaFlag = await loadGame({ board: demo(), me: 'ben', fetch: noServer, storage: memory() }); // board.demo is enough
  assert.equal(viaFlag.launchWeek, launchWeekOf(demo()));
  assert.deepEqual(viaFlag.inventory, preview.inventory);
});

// ---- local mode: loadouts ----
test('other players get their best owned item per slot, by rarity then most recent; the result is deterministic', async () => {
  const a = await loadGame({ board: demo(), me: 'ben', preview: true, fetch: noServer, storage: memory() });
  const b = await loadGame({ board: demo(), me: 'ben', preview: true, fetch: noServer, storage: memory() });
  assert.deepEqual(a.loadouts, b.loadouts);
  // cleo owns the Rare Gravelight hood, but nobody wears a hat they did not choose; the Rare coat beats the rag tunic; platinum legs beat the rags
  assert.equal(a.loadouts.cleo.torso, 'gravelight-coat');
  assert.equal(a.loadouts.cleo.legs, 'platinum-tassets'); // cleo won two weekly pieces (hood, coat), not the breeches
  assert.equal(a.loadouts.cleo.head, null);
  assert.equal(a.loadouts.cleo.mainHand, 'gatekeeper-keyblade'); // Epic beats the walking stick
  assert.equal(a.loadouts.cleo.back, null); // December's boss is still being fought: no Echo drop yet
  assert.equal(a.loadouts.cleo.aura, null);
  assert.equal(a.loadouts.cleo.offHand, 'gilded-aegis');
  assert.equal(a.loadouts.cleo.hair, null);
  assert.deepEqual(Object.keys(a.loadouts.ada), SLOT_IDS);
  assert.equal(a.loadouts.ada.aura, 'challenger-radiance'); // only Ada reached Challenger
  assert.equal(a.loadouts.ada.torso, 'gravelight-coat'); // the Rare weekly coat (ada's second weekly win) beats the Iron rank vest
});

test('bestLoadout: rarity first, then the later grant, then catalog order', () => {
  const entries = [
    { item: 'gravelight-coat', week: '2026-11-01', reason: '' }, // rare torso
    { item: 'rimeguard-hauberk', week: '2026-12-01', reason: '' }, // rare torso, later
    { item: 'rag-tunic', week: null, reason: 'default' },
    { item: 'gilded-aegis', week: '2026-11-01', reason: '' },
  ];
  const l = bestLoadout(entries);
  assert.equal(l.torso, 'rimeguard-hauberk');
  assert.equal(l.offHand, 'gilded-aegis');
  assert.equal(l.head, null);
  const hats = bestLoadout([{ item: 'gravelight-hood', week: '2026-11-20', reason: '' }, { item: 'diamond-circlet', week: '2026-11-27', reason: '' }]);
  assert.equal(hats.head, null, 'a hat is never worn automatically: it hides the hair and the face');
  assert.equal(bestLoadout([{ item: 'not-an-item', week: null, reason: '' }]).torso, null);
  const same = [{ item: 'rimeguard-hauberk', week: '2026-12-01', reason: '' }, { item: 'gravelight-coat', week: '2026-12-01', reason: '' }];
  assert.equal(bestLoadout(same).torso, 'gravelight-coat'); // same rarity, same week: catalog order
  assert.equal(bestLoadout([...same].reverse()).torso, 'gravelight-coat');
});

test('my loadout comes from storage, validated against what I own', async () => {
  const stored = { ...defaultLoadout(), head: 'diamond-circlet', aura: 'challenger-radiance', torso: 'gravelight-coat', legs: 'platinum-tassets', mainHand: 'no-such-item', offHand: 'gravelight-hood', feet: null };
  const game = await loadGame({ board: demo(), me: 'cleo', preview: true, fetch: noServer, storage: memory({ [`${STORAGE_PREFIX}demo:loadout:cleo`]: JSON.stringify(stored) }) });
  const l = game.loadouts.cleo;
  assert.equal(l.head, 'diamond-circlet');          // owned, and chosen
  assert.equal(l.aura, null);                       // Challenger not owned -> nothing (Cleo has no aura)
  assert.equal(l.torso, 'gravelight-coat');         // owned
  assert.equal(l.legs, 'platinum-tassets');
  assert.equal(l.mainHand, 'gatekeeper-keyblade');  // unknown item -> my best main-hand item
  assert.equal(l.offHand, 'gilded-aegis');          // hood does not fit the off hand -> my best off-hand item
  assert.equal(l.feet, null);                       // an explicit null is kept
  assert.equal(l.belt, 'rag-rope-belt');            // an explicit choice is kept even when it is the default
});

test('without anything stored, my own character wears my best items, and a corrupt entry is ignored', async () => {
  const fresh = await loadGame({ board: demo(), me: 'ben', preview: true, fetch: noServer, storage: memory() });
  const best = sanitizeLoadout(bestLoadout(fresh.inventory.ben), new Set(fresh.inventory.ben.map((g) => g.item)));
  assert.deepEqual(fresh.loadouts.ben, best);
  assert.equal(fresh.loadouts.ben.torso, 'gravelight-coat');
  const corrupt = await loadGame({ board: demo(), me: 'ben', preview: true, fetch: noServer, storage: memory({ [LK]: '{not json' }) });
  assert.deepEqual(corrupt.loadouts.ben, best);
});

test('sanitizeLoadout falls back per slot', () => {
  const l = sanitizeLoadout({ torso: 'gravelight-coat', head: 5 }, new Set(['gravelight-coat']));
  assert.equal(l.torso, 'gravelight-coat');
  assert.equal(l.head, null);
  assert.deepEqual(sanitizeLoadout(undefined, new Set()), defaultLoadout());
});

// ---- equip ----
test('only my explicit choices are stored, so slots I never chose keep following my best item', async () => {
  const storage = memory();
  const game = await loadGame({ board: demo(), me: 'ben', preview: true, fetch: noServer, storage });
  await game.equip('ben', 'torso', 'rag-tunic');
  assert.deepEqual(JSON.parse(storage.getItem(LK)), { torso: 'rag-tunic' });
  assert.equal(game.loadouts.ben.torso, 'rag-tunic');
  assert.equal(game.loadouts.ben.mainHand, 'gatekeeper-keyblade'); // never chosen -> still my best
  assert.equal(game.loadouts.ben.head, null); // the head is only ever worn by choice
  await game.equip('ben', 'head', 'gravelight-hood');
  assert.equal(game.loadouts.ben.head, 'gravelight-hood');
});

test('equip validates slot, owner and ownership; canEdit is only my own character', async () => {
  const game = await loadGame({ board: demo(), me: 'ben', preview: true, fetch: noServer, storage: memory() });
  const before = { ...game.loadouts.ben };
  assert.equal(game.canEdit('ben'), true);
  assert.equal(game.canEdit('cleo'), false);
  await assert.rejects(game.equip('cleo', 'head', null), /own character/);
  await assert.rejects(game.equip('nobody', 'head', null), /Unknown player/);
  await assert.rejects(game.equip('ben', 'tail', null), /Unknown slot/);
  await assert.rejects(game.equip('ben', 'head', 'no-such-item'), /Unknown item/);
  await assert.rejects(game.equip('ben', 'head', 'gilded-aegis'), /does not go in the head slot/);
  await assert.rejects(game.equip('ben', 'aura', 'challenger-radiance'), /do not own/);
  await assert.rejects(game.equip('ben', 'head', 42), /Unknown item/);
  assert.deepEqual(game.loadouts.ben, before);
});

test('equip stores the loadout, emits change, can unequip, and the next load sees it', async () => {
  const storage = memory();
  const game = await loadGame({ board: demo(), me: 'ben', preview: true, fetch: noServer, storage });
  const events = [];
  const off = game.on('change', (e) => events.push(e));
  const loadout = await game.equip('ben', 'torso', 'gravelight-coat');
  assert.equal(loadout.torso, 'gravelight-coat');
  assert.deepEqual(events, [{ player: 'ben', slot: 'torso', item: 'gravelight-coat', loadout: game.loadouts.ben }]);
  await game.equip('ben', 'mainHand', null);
  assert.equal(game.loadouts.ben.mainHand, null);
  off();
  await game.equip('ben', 'offHand', 'gilded-aegis');
  assert.equal(events.length, 2);
  const again = await loadGame({ board: demo(), me: 'ben', preview: true, fetch: noServer, storage });
  assert.equal(again.loadouts.ben.torso, 'gravelight-coat');
  assert.equal(again.loadouts.ben.mainHand, null);
  assert.equal(again.loadouts.ben.offHand, 'gilded-aegis');
  assert.ok(storage.map.has(LK));
});

test('a failing listener does not break equip', async () => {
  const game = await loadGame({ board: demo(), me: 'ben', preview: true, fetch: noServer, storage: memory() });
  game.on('change', () => { throw new Error('boom'); });
  const log = console.error; console.error = () => {};
  try { await game.equip('ben', 'torso', 'gravelight-coat'); } finally { console.error = log; }
  assert.equal(game.loadouts.ben.torso, 'gravelight-coat');
});

test('a visitor who is not a player (me = null) can look but not dress anyone', async () => {
  const game = await loadGame({ board: demo(), me: null, preview: true, fetch: noServer, storage: memory() });
  assert.equal(game.canEdit('ben'), false);
  await assert.rejects(game.equip('ben', 'head', null), /own character/);
  assert.equal(game.loadouts.ben.torso, 'gravelight-coat'); // everyone is auto-equipped
  assert.deepEqual(game.unseen, []);
  assert.doesNotThrow(() => game.markSeen());
});

test('works without a localStorage (memory fallback)', async () => {
  const game = await loadGame({ board: demo(), me: 'ben', preview: true, fetch: noServer });
  await game.equip('ben', 'torso', 'gravelight-coat');
  assert.equal(game.loadouts.ben.torso, 'gravelight-coat');
});

test('a storage that throws does not break the game', async () => {
  const bad = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); }, removeItem() {} };
  const game = await loadGame({ board: demo(), me: 'ben', preview: true, fetch: noServer, storage: bad });
  await game.equip('ben', 'torso', 'gravelight-coat');
  assert.equal(game.loadouts.ben.torso, 'gravelight-coat');
});

// ---- unseen grants ----
test('unseen lists my earned items that I have not looked at; markSeen clears them and persists', async () => {
  const storage = memory();
  const game = await loadGame({ board: demo(), me: 'ada', preview: true, fetch: noServer, storage });
  // ada closes every week from 11-20 on the most LP, so the weekly pieces from then are his
  const all = ['riveted-vest', 'bronze-buckle', 'silver-greaves', 'gilded-aegis', 'platinum-tassets', 'gravelight-hood', 'gravelight-coat', 'gatekeeper-keyblade', 'gravelight-breeches', 'diamond-circlet', 'challenger-radiance', 'gravelight-boots'];
  assert.deepEqual(game.unseen.map((g) => g.item), all);
  assert.ok(game.unseen.every((g) => g.reason && g.week));
  const seen = [];
  game.on('seen', (e) => seen.push(e));
  game.markSeen(['gilded-aegis', 'rag-tunic', 'not-mine']);
  assert.deepEqual(game.unseen.map((g) => g.item), all.filter((i) => i !== 'gilded-aegis'));
  assert.deepEqual(seen, [{ items: ['gilded-aegis', 'rag-tunic'] }]);
  const reload = await loadGame({ board: demo(), me: 'ada', preview: true, fetch: noServer, storage });
  assert.deepEqual(reload.unseen.map((g) => g.item), all.filter((i) => i !== 'gilded-aegis'));
  reload.markSeen();
  assert.deepEqual(reload.unseen, []);
  assert.deepEqual((await loadGame({ board: demo(), me: 'ada', preview: true, fetch: noServer, storage })).unseen, []);
});

test('unseen is per player and per scope: demo and live do not share state', async () => {
  const storage = memory();
  const ada = await loadGame({ board: demo(), me: 'ada', preview: true, fetch: noServer, storage });
  ada.markSeen();
  const ben = await loadGame({ board: demo(), me: 'ben', preview: true, fetch: noServer, storage });
  assert.ok(ben.unseen.length > 0);
  const live = await loadGame({ board: { ...demo(), demo: false }, me: 'ada', fetch: noServer, storage });
  assert.ok(live.unseen.length > 0);
});

// A week that closes on this much LP (the weekly 1st place), kept at Wood so no rank items join in.
const closing = (lp) => ({ score: lp, lp, band: 0 });
const weeksAt = (...lps) => lps.map(closing);

test('a new grant after a reload shows up as unseen; defaults never do', async () => {
  const storage = memory();
  const before = board({ ben: weeksAt(80, 80, 80, 80, 80, 80), cleo: weeksAt(90, 90, 90, 90, 90, 90), ada: weeksAt(70, 70, 70, 70, 70, 70) });
  const g1 = await loadGame({ board: before, me: 'ben', fetch: noServer, storage }); // launch 11-13: ben has nothing yet
  assert.deepEqual(g1.unseen, []);
  const after = board({ ben: weeksAt(80, 80, 80, 80, 80, 80, 170), cleo: weeksAt(90, 90, 90, 90, 90, 90, 90), ada: weeksAt(70, 70, 70, 70, 70, 70, 70) });
  const g2 = await loadGame({ board: after, me: 'ben', fetch: noServer, storage });
  assert.deepEqual(g2.unseen.map((g) => g.item), ['gravelight-hood']);
});

// ---- grants ledger: items survive the board forgetting a finished season ----
test('grants earned in a season stay owned on this device after the board rolls over to the next season', async () => {
  const storage = memory();
  const season1 = board({ ben: weeksAt(100, 100, 100, 100, 150, 150), cleo: weeksAt(90, 90, 90, 90, 90, 90), ada: weeksAt(80, 80, 80, 80, 80, 80) });
  const g1 = await loadGame({ board: season1, me: 'ben', fetch: noServer, storage });
  assert.deepEqual(owned(g1, 'ben').filter((i) => i.startsWith('gravelight')), ['gravelight-hood', 'gravelight-coat']);
  // Season 2 board: no weekly rows of season 1, no season 1 bosses. Season 1 itself is finished and ben won it.
  const seasons = [
    { number: 1, name: 'Season 1', start: '2026-10-16', end: '2026-12-31', live: false, players: [{ id: 'ben', rank: 2, rating: 120 }, { id: 'cleo', rank: 2, rating: 90 }, { id: 'ada', rank: 2, rating: 80 }] },
    { number: 2, name: 'Season 2', start: '2027-01-01', end: '2027-03-31', live: true, players: [] },
  ];
  const season2 = board({ ben: [100], cleo: [90], ada: [80] }, { weeks: SEASON_2, season: 2, seasons });
  const g2 = await loadGame({ board: season2, me: 'ben', fetch: noServer, storage });
  const items = owned(g2, 'ben');
  assert.ok(items.includes('gravelight-hood') && items.includes('gravelight-coat'), 'kept from the ledger');
  assert.ok(items.includes('soulreaper'), 'new: Season 1 winner');
  assert.equal(new Set(items).size, items.length);
  // without the ledger the early items are gone
  const fresh = await loadGame({ board: season2, me: 'ben', fetch: noServer, storage: memory() });
  assert.ok(!owned(fresh, 'ben').includes('gravelight-hood'));
});

test('the ledger is ignored when the launch week changed, and never written for demo boards', async () => {
  const storage = memory({ [`${STORAGE_PREFIX}live:grants`]: JSON.stringify({ launchWeek: '2025-01-03', inventory: { ben: [{ item: 'soulreaper', week: '2025-12-26', reason: 'old' }] } }) });
  const g = await loadGame({ board: board({ ben: [100], cleo: [90], ada: [80] }), me: 'ben', fetch: noServer, storage });
  assert.ok(!owned(g, 'ben').includes('soulreaper'));
  const demoStorage = memory();
  await loadGame({ board: demo(), me: 'ben', preview: true, fetch: noServer, storage: demoStorage });
  assert.ok(![...demoStorage.map.keys()].some((k) => k.includes('grants')));
});

test('mergeInventories keeps each item once, earliest grant, in order; drops unknown items', () => {
  const a = { ben: [{ item: 'rag-tunic', week: null, reason: 'default' }, { item: 'gilded-aegis', week: '2026-11-20', reason: 'later' }] };
  const b = { ben: [{ item: 'gilded-aegis', week: '2026-11-06', reason: 'earlier' }, { item: 'gone-item', week: '2026-11-06', reason: '' }], cleo: [{ item: 'rag-stick', week: null, reason: 'default' }] };
  const m = mergeInventories(a, b);
  assert.deepEqual(m.ben.map((g) => [g.item, g.week]), [['rag-tunic', null], ['gilded-aegis', '2026-11-06']]);
  assert.equal(m.cleo.length, 1);
});

test('every item in a computed loadout exists and fits its slot', async () => {
  const game = await loadGame({ board: demo(), me: 'ben', preview: true, fetch: noServer, storage: memory() });
  for (const [id, l] of Object.entries(game.loadouts)) {
    for (const [slot, itemId] of Object.entries(l)) {
      if (itemId) { assert.equal(itemById(itemId).slot, slot, `${id} ${slot}`); assert.ok(game.owns(id, itemId)); }
    }
  }
});

test('strict refresh reports transient failures without clearing state; legacy refresh stays nonthrowing', async () => {
  const server = { launchWeek: '2026-11-13', version: 1, inventory: { ben: [{ item: 'rag-tunic', week: null, reason: 'default' }] }, loadouts: { ben: defaultLoadout() } };
  let broken = false, requests = 0;
  const game = await loadGame({ board: board({ ben: [100] }), me: 'ben', watch: false, storage: memory(),
    fetch: async () => { requests++; if (broken) throw Error('offline'); return reply(200, server); } });
  const inventory = game.inventory, before = structuredClone(inventory);
  broken = true;
  const strict = game.refresh({ strict: true }), legacy = game.refresh();
  await assert.rejects(strict, /could not refresh/); assert.equal(await legacy, false);
  assert.equal(requests, 2, 'strict and legacy callers share one request');
  assert.equal(game.inventory, inventory); assert.deepEqual(game.inventory, before); assert.equal(game.version, 1);
  broken = false; assert.equal(await game.refresh({ strict: true }), false);
  assert.equal(requests, 3); game.stop();
});

test('strict live refresh can recover an initial inventory fallback without replacing shared objects', async () => {
  let offline = true;
  const server = { launchWeek: '2026-11-13', version: 2, inventory: { ben: [{ item: 'rag-tunic', week: null, reason: 'default' }] }, loadouts: { ben: defaultLoadout() } };
  const game = await loadGame({ board: board({ ben: [100] }), me: 'ben', watch: false, storage: memory(),
    fetch: async () => { if (offline) throw Error('offline'); return reply(200, server); } });
  assert.equal(game.source, 'local'); const inventory = game.inventory;
  await assert.rejects(game.refresh({ strict: true }), /could not refresh/);
  offline = false; await game.refresh({ strict: true });
  assert.equal(game.source, 'server'); assert.equal(game.version, 2); assert.equal(game.inventory, inventory);
  game.stop();
});
