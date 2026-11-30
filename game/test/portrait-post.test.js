// The game posts its own player's portrait (src/game/inventory.js, "Portraits"): after load and after a change, only in server mode, only
// for a real player on live data, once per look, and never at the cost of the game. Against the real Ranked server on its in-memory game
// (skipped when the server, ../server, is not there).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { loadGame, portraitLookKey, PORTRAIT_REV } from '../src/game/inventory.js';
import { defaultAppearance } from '../src/game/appearance.js';
import { itemById } from '../src/game/catalog.js';

// The server's /play/api routes (server/src/api/play.js) through the test harness that serves them like the original
// handler (mounted at /ranked, identity in X-Forwarded-User), on the demo company's in-memory game.
const ranked = await import('../../server/test/game/harness.js').catch(() => null);
const demo = await import('../../server/src/demo/demo.js').catch(() => null);
if (ranked && demo) (await import('../../server/src/engine/rules.js')).setPlayers(demo.DEMO_PLAYERS);
const skip = !ranked && 'the server is not installed next to the game';

async function serve(t) {
  const server = http.createServer(ranked.createHandler({ store: null, env: {}, log: () => {}, prefix: '/ranked' }));
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  t.after(() => new Promise((done) => server.close(done)));
  const base = `http://127.0.0.1:${server.address().port}/ranked/`;
  return (email) => (url, init = {}) => fetch(new URL(url, base), { ...init, headers: { ...(init.headers ?? {}), 'x-forwarded-user': email } });
}
const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, String(v)), removeItem: (k) => void m.delete(k) }; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// A real, valid PNG (the server's own placeholder), as the data URL the browser's canvas would give.
const url = async () => `data:image/png;base64,${(await import('../../server/src/game/portrait.js')).placeholderPng().toString('base64')}`;
// The board without its demo flag: the server's in-memory game answers, and the client treats it as live data.
const live = () => { const { demo: _demo, ...board } = demo.demoBoard(); return board; };
const stateOf = async (as, email) => (await as(email)('api/game')).json();

test('the look key follows gear and appearance, not the aura, and carries the revision', () => {
  const look = defaultAppearance('ben');
  const a = portraitLookKey({ head: 'iron-helm', torso: null }, look);
  assert.ok(a.startsWith(`p${PORTRAIT_REV}|`));
  assert.notEqual(a, portraitLookKey({ head: null, torso: null }, look));
  assert.notEqual(a, portraitLookKey({ head: 'iron-helm', torso: null }, { ...look, hair: 'other' }));
  assert.equal(portraitLookKey({ head: 'iron-helm', aura: 'x' }, look), portraitLookKey({ head: 'iron-helm', aura: null }, look));
  assert.match(a, /^[\x20-\x7e]{1,400}$/);
});

test('after load the game posts my portrait once, and posts again only when my look changes', { skip }, async (t) => {
  const as = await serve(t);
  const calls = [];
  const render = async (player, loadout, appearance) => { calls.push({ player, loadout, appearance }); return url(); };
  const game = await loadGame({ board: live(), me: 'ben', fetch: as('ben@northwind.example'), storage: memory(), watch: false, portrait: render });
  t.after(() => game.stop());
  assert.equal(game.source, 'server');
  assert.equal((await stateOf(as, 'cleo@northwind.example')).portraits.ben, undefined, 'nothing posted yet');
  await wait(1900);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].player, 'ben');
  const posted = (await stateOf(as, 'cleo@northwind.example')).portraits;
  assert.equal(posted.ben.look, game.portraitLook());
  assert.equal(posted.cleo, undefined, 'only my own');
  assert.equal((await as('cleo@northwind.example')('api/portraits/ben.png')).headers.get('content-type'), 'image/png');
  // a refresh and a second tab with the same look post nothing new
  const version = (await stateOf(as, 'ben@northwind.example')).version;
  await game.refresh();
  const tab = await loadGame({ board: live(), me: 'ben', fetch: as('ben@northwind.example'), storage: memory(), watch: false, portrait: render });
  t.after(() => tab.stop());
  await wait(1900);
  assert.equal(calls.length, 1, 'the server already holds this look: nothing is rendered');
  assert.equal((await stateOf(as, 'ben@northwind.example')).version, version);
  // a change of gear: a new picture a moment later (and two quick changes post once)
  const worn = game.loadouts.ben;
  const slot = Object.keys(worn).find((s) => s !== 'aura' && worn[s] && itemById(worn[s]));
  await game.equip('ben', slot, null);
  await game.setAppearance({ ...game.appearances.ben, hair: game.appearances.ben.hair });
  await wait(1200);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].loadout[slot], null);
  assert.equal((await stateOf(as, 'ben@northwind.example')).portraits.ben.look, game.portraitLook());
});

test('no portrait is posted for demo data, for anyone but a player, with no renderer, or when the rendering fails', { skip }, async (t) => {
  const as = await serve(t);
  let rendered = 0;
  const render = async () => { rendered += 1; return url(); };
  const games = [
    await loadGame({ board: demo.demoBoard(), me: 'ben', preview: true, fetch: as('ben@northwind.example'), storage: memory(), watch: false, portrait: render }),
    await loadGame({ board: live(), me: null, fetch: as('someone@northwind.example'), storage: memory(), watch: false, portrait: render }),
    await loadGame({ board: live(), me: 'cleo', fetch: as('cleo@northwind.example'), storage: memory(), watch: false, portrait: false }),
    await loadGame({ board: live(), me: 'ada', fetch: as('ada@northwind.example'), storage: memory(), watch: false, portrait: async () => null }),
    await loadGame({ board: live(), me: 'ben', fetch: async () => { throw new Error('offline'); }, storage: memory(), watch: false, portrait: render }),
  ];
  for (const g of games) t.after(() => g.stop());
  assert.equal(games[4].source, 'local');
  await wait(1900);
  assert.equal(rendered, 0);
  assert.deepEqual((await stateOf(as, 'ben@northwind.example')).portraits, {});
  // a renderer that throws, or an answer that is not a PNG, leaves the game working
  const broken = await loadGame({ board: live(), me: 'cleo', fetch: as('cleo@northwind.example'), storage: memory(), watch: false, portrait: async () => { throw new Error('no webgl'); } });
  const wrong = await loadGame({ board: live(), me: 'ada', fetch: as('ada@northwind.example'), storage: memory(), watch: false, portrait: async () => 'data:image/jpeg;base64,AAAA' });
  t.after(() => { broken.stop(); wrong.stop(); });
  await wait(1900);
  assert.deepEqual((await stateOf(as, 'ben@northwind.example')).portraits, {});
});
