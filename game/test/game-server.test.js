// The game client (src/game/inventory.js) against the real server on demo data: the
// in-memory game, real HTTP, two tabs of the same player. Skipped when the app's dependencies are not installed
// (skipped when the server, ../server, is not there).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { loadGame, resolveLoadout } from '../src/game/inventory.js';
import { computeInventory, launchWeekOf } from '../src/game/rewards.js';
import { defaultLoadout, itemById } from '../src/game/catalog.js';

// The server's /play/api routes (server/src/api/play.js) through the test harness that serves them like the original
// handler (mounted at /ranked, identity in X-Forwarded-User), on the demo company's in-memory game.
const ranked = await import('../../server/test/game/harness.js').catch(() => null);
const demo = await import('../../server/src/demo/demo.js').catch(() => null);
if (ranked && demo) (await import('../../server/src/engine/rules.js')).setPlayers(demo.DEMO_PLAYERS);

async function serve(t) {
  const server = http.createServer(ranked.createHandler({ store: null, env: {}, log: () => {}, prefix: '/ranked' }));
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  t.after(() => new Promise((done) => server.close(done)));
  const base = `http://127.0.0.1:${server.address().port}/ranked/`;
  // The page's relative fetches, as a player behind Cloudflare Access.
  return (email) => (url, init = {}) => fetch(new URL(url, base), { ...init, headers: { ...(init.headers ?? {}), 'x-forwarded-user': email } });
}
const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, String(v)), removeItem: (k) => void m.delete(k) }; };

test("end to end: the server's game is what the client would compute, and changes go through it", { skip: !ranked && 'the server is not installed next to the game' }, async (t) => {
  const as = await serve(t);
  const board = demo.demoBoard();
  const tabA = await loadGame({ board, me: 'cleo', preview: true, fetch: as('cleo@northwind.example'), storage: memory(), watch: false });
  const tabB = await loadGame({ board, me: 'cleo', preview: true, fetch: as('cleo@northwind.example'), storage: memory(), watch: false });
  assert.equal(tabA.source, 'server');
  assert.equal(tabA.launchWeek, launchWeekOf(board, { preview: true }));
  assert.deepEqual(tabA.inventory, computeInventory(board, { launchWeek: tabA.launchWeek }), 'one set of rules on both sides');
  const owned = tabA.inventory.cleo.find((g) => g.week && itemById(g.item)?.slot === 'head')?.item;
  assert.ok(owned, 'cleo owns an earned head item');
  assert.equal(tabA.loadouts.cleo.head, null, 'but wears no hat until he chooses one');
  assert.ok(tabA.loadouts.cleo.torso && tabA.loadouts.cleo.torso !== 'rag-tunic', 'every other slot wears his best item');

  await tabA.equip('cleo', 'head', owned);
  assert.equal(tabA.loadouts.cleo.head, owned);
  await tabA.equip('cleo', 'head', null);
  assert.equal(tabA.loadouts.cleo.head, null);
  // tab B still thinks it is at the old version: refused, and brought up to date
  await assert.rejects(tabB.equip('cleo', 'torso', null), /changed somewhere else/);
  assert.equal(tabB.loadouts.cleo.head, null);
  assert.equal(tabB.version, tabA.version);
  await tabB.equip('cleo', 'torso', null); // now it can
  assert.equal(await tabA.refresh(), true);
  assert.equal(tabA.loadouts.cleo.torso, null);
  assert.equal(await tabA.refresh(), false, 'unchanged: 304');

  // seen markers live on the server: a new device sees them
  assert.ok(tabA.unseen.length > 0);
  tabA.markSeen();
  await new Promise((r) => setTimeout(r, 50));
  const phone = await loadGame({ board, me: 'cleo', preview: true, fetch: as('cleo@northwind.example'), storage: memory(), watch: false });
  assert.deepEqual(phone.unseen, []);
  // someone else sees cleo's choice, and cannot change it
  const ben = await loadGame({ board, me: 'ben', preview: true, fetch: as('ben@northwind.example'), storage: memory(), watch: false });
  assert.equal(ben.loadouts.cleo.head, null);
  await assert.rejects(ben.equip('cleo', 'head', owned), /own character/);
});

test('resolveLoadout: explicit choices win while owned, the rest is the best owned item', () => {
  const entries = [{ item: 'rag-tunic', week: null }, { item: 'rag-stick', week: null }, { item: 'gilded-aegis', week: '2026-11-20' }];
  assert.equal(resolveLoadout({}, entries).offHand, 'gilded-aegis');
  assert.equal(resolveLoadout({ offHand: null }, entries).offHand, null);
  assert.equal(resolveLoadout({ head: 'diamond-circlet' }, entries).head, null, 'not owned: back to the best (nothing)');
  const hats = [...entries, { item: 'diamond-circlet', week: '2026-11-27' }];
  assert.equal(resolveLoadout({}, hats).head, null, 'a hat is never worn unless chosen');
  assert.equal(resolveLoadout({ head: 'diamond-circlet' }, hats).head, 'diamond-circlet');
  assert.deepEqual(resolveLoadout(null, []), { ...defaultLoadout(), torso: null, belt: null, legs: null, feet: null, mainHand: null });
});
