// Portraits: the 'portrait' action (own player only, a small plain PNG, idempotent), the table, the state's `portraits`,
// replay, and GET api/portraits/<player>.png (any signed-in user, ETag, 404 until posted, a placeholder for demo data).
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { deflateSync } from 'node:zlib';
import { testStore } from '../engine/helpers.js';
import { createHandler } from '../../src/engine/server.js';
import { readBoard } from '../../src/engine/view.js';
import { createGame, PgGameStore, MemoryGameStore, replay, ACTIONS } from '../../src/game/index.js';
import { parsePortrait, parseLook, placeholderPng, crc32, PORTRAIT_MAX_BYTES } from '../../src/game/portrait.js';
import { GAME_LAUNCH_WEEK } from '../../src/game/shared.js';

const SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const chunk = (type, body = Buffer.alloc(0), crc) => {
  const out = Buffer.alloc(12 + body.length);
  out.writeUInt32BE(body.length, 0); out.write(type, 4, 'latin1'); body.copy(out, 8);
  out.writeUInt32BE(crc ?? crc32(out.subarray(4, 8 + body.length)), 8 + body.length);
  return out;
};
// A flat w x h RGBA picture of one colour.
function png({ w = 64, h = w, shade = 120, extra = [], badCrc = false } = {}) {
  const header = Buffer.alloc(13); header.writeUInt32BE(w, 0); header.writeUInt32BE(h, 4); header[8] = 8; header[9] = 6;
  const rows = Buffer.alloc((w * 4 + 1) * h, shade);
  for (let y = 0; y < h; y++) rows[y * (w * 4 + 1)] = 0;
  return Buffer.concat([SIG, chunk('IHDR', header), ...extra, chunk('IDAT', deflateSync(rows), badCrc ? 1 : undefined), chunk('IEND')]);
}
const b64 = (buffer) => buffer.toString('base64');

test('parsePortrait accepts a small square PNG and refuses everything else', () => {
  const ok = parsePortrait(b64(png()));
  assert.deepEqual([ok.width, ok.height], [64, 64]);
  assert.equal(ok.sha.length, 16);
  assert.equal(parsePortrait(b64(placeholderPng())).width, 32, 'the placeholder is itself a valid portrait');
  const refused = (value, pattern) => assert.throws(() => parsePortrait(value), (error) => error.status === 400 && error.code === 'bad_portrait' && pattern.test(error.message));
  refused(undefined, /PNG/);
  refused('', /PNG/);
  refused('not base64!', /PNG/);
  refused(b64(Buffer.from('GIF89a plus some more bytes to be long enough to look like a file, yes')), /must be a PNG/);
  refused(b64(png({ badCrc: true })), /damaged/);
  refused(b64(png({ extra: [chunk('tEXt', Buffer.from('Comment\0hello'))] })), /tEXt/);
  refused(b64(png({ w: 64, h: 32 })), /square/);
  refused(b64(png({ w: 8 })), /square/);
  refused(b64(png({ w: 512 })), /at most|square/);
  refused(b64(png().subarray(0, 60)), /damaged/);
  refused(b64(Buffer.concat([png(), Buffer.from('trailing')])), /damaged/);
  assert.ok(Buffer.from(b64(png({ w: 240, shade: 0 })), 'base64').length < PORTRAIT_MAX_BYTES, 'a flat 240px picture is small');
  assert.throws(() => parseLook(''), /look/);
  assert.throws(() => parseLook('a\nb'), /look/);
  assert.throws(() => parseLook('x'.repeat(401)), /look/);
  assert.equal(parseLook('v1|head=iron-helm|hair=dark'), 'v1|head=iron-helm|hair=dark');
});

test('the portrait action: own player only, idempotent, a new look replaces it, the state says which look it shows', async (t) => {
  const { store, clock, db } = await testStore(t, '2026-12-08T12:00:00Z');
  const game = createGame({ db: new PgGameStore(store), board: () => readBoard(store, clock.at), now: () => clock.at, launchWeek: GAME_LAUNCH_WEEK });
  const one = png({ shade: 90 }), two = png({ shade: 200 });
  assert.deepEqual((await game.state('ben')).portraits, {});
  const first = await game.act('ben', { type: 'portrait', key: 'p1', payload: { look: 'look-a', png: b64(one) } });
  assert.equal(first.event.type, 'portrait');
  assert.equal(first.event.player, 'ben');
  const stored = await game.portrait('ben');
  assert.ok(stored.png.equals(one));
  assert.equal(stored.look, 'look-a');
  assert.equal((await game.state('cleo')).portraits.ben.look, 'look-a', 'every player sees which look it shows');
  assert.equal((await game.state('cleo')).portraits.cleo, undefined);
  // the same picture again: nothing changes, no new version (also under another key)
  const version = await game.version();
  assert.equal((await game.act('ben', { type: 'portrait', key: 'p2', payload: { look: 'look-a', png: b64(one) } })).noop, true);
  assert.equal((await game.act('ben', { type: 'portrait', key: 'p1', payload: { look: 'look-a', png: b64(one) } })).duplicate, true);
  assert.equal(await game.version(), version);
  // a key is used once: a retry with it never applies a second picture, and the key cannot be reused for another action
  assert.equal((await game.act('ben', { type: 'portrait', key: 'p1', payload: { look: 'look-b', png: b64(two) } })).duplicate, true);
  assert.equal((await game.portrait('ben')).look, 'look-a');
  await assert.rejects(game.act('ben', { type: 'seen', key: 'p1', payload: { items: ['rag-tunic'] } }), (e) => e.status === 409 && e.code === 'key_reused');
  // a new picture, or the same picture for a new look, replaces the old
  await game.act('ben', { type: 'portrait', payload: { look: 'look-b', png: b64(two) } });
  assert.ok((await game.portrait('ben')).png.equals(two));
  await game.act('ben', { type: 'portrait', payload: { look: 'look-c', png: b64(two) } });
  assert.equal((await game.portrait('ben')).look, 'look-c');
  assert.equal(Number((await db.query('SELECT count(*) AS c FROM game_portraits')).rows[0].c), 1, 'one row per player');
  // own player only, players only, PNG only
  await assert.rejects(game.act('ben', { type: 'portrait', payload: { player: 'cleo', look: 'x', png: b64(one) } }), (e) => e.status === 403 && e.code === 'not_yours');
  await assert.rejects(game.act('ben', { type: 'portrait', payload: { look: 'x', png: 'AAAA' } }), (e) => e.status === 400 && e.code === 'bad_portrait');
  await assert.rejects(game.act('ben', { type: 'portrait', payload: null }), (e) => e.status === 400);
  await assert.rejects(game.act('system', { type: 'portrait', payload: { look: 'x', png: b64(one) } }), (e) => e.status === 403);
  assert.equal(await game.portrait('cleo'), null);
  // it never moves the loadout's or the appearance's version, so a portrait never makes an equip stale
  const before = (await game.state('ben')).loadouts.ben;
  await game.act('ben', { type: 'equip', baseVersion: 0, payload: { slot: 'head', item: null } });
  await game.act('ben', { type: 'portrait', payload: { look: 'look-d', png: b64(png({ shade: 10 })) } });
  await game.act('ben', { type: 'equip', baseVersion: await game.db.loadoutVersion('ben'), payload: { slot: 'head', item: before.head } });
  // replay rebuilds the table from the log
  const rebuilt = createGame({ db: await replay(await game.db.events(), new MemoryGameStore(), ACTIONS), board: async () => ({}), launchWeek: GAME_LAUNCH_WEEK, freshMs: Infinity });
  assert.deepEqual(await rebuilt.state('ben'), await game.state('ben'));
  assert.ok((await rebuilt.portrait('ben')).png.equals((await game.portrait('ben')).png));
});

async function app(t, options) {
  const server = http.createServer(createHandler({ env: {}, log: () => {}, prefix: '/ranked', ...options }));
  await new Promise((done) => server.listen(0, done));
  t.after(() => new Promise((done) => server.close(done)));
  const base = `http://127.0.0.1:${server.address().port}`;
  return (path, init = {}) => fetch(`${base}${path}`, init);
}
const as = (email, init = {}) => ({ ...init, headers: { 'X-Forwarded-User': email, 'Content-Type': 'application/json', ...(init.headers ?? {}) } });
const post = (get, email, body) => get('/ranked/api/game/actions', as(email, { method: 'POST', body: JSON.stringify(body) }));

test('GET api/portraits/<player>.png: any signed-in user, ETag and 304, 404 until posted, and the events leave the picture out', async (t) => {
  const { store, clock } = await testStore(t, '2026-12-08T12:00:00Z');
  const get = await app(t, { store, now: () => clock.at });
  const file = png({ shade: 77 });
  assert.equal((await get('/ranked/api/portraits/ben.png', as('ben@northwind.example'))).status, 404, 'nothing posted yet');
  const posted = await post(get, 'ben@northwind.example', { type: 'portrait', v: 1, key: 'k1', payload: { look: 'look-a', png: b64(file) } });
  assert.equal(posted.status, 200);
  const body = await posted.json();
  assert.equal(body.game.portraits.ben.look, 'look-a');
  assert.equal(JSON.stringify(body).includes(b64(file)), false, 'the answer does not echo the picture');
  // anyone signed in reads it: another player, and a colleague who is not a player
  for (const email of ['ben@northwind.example', 'cleo@northwind.example', 'someone@northwind.example']) {
    const res = await get('/ranked/api/portraits/ben.png', as(email));
    assert.equal(res.status, 200, email);
    assert.equal(res.headers.get('content-type'), 'image/png');
    assert.equal(res.headers.get('cache-control'), 'private, no-cache');
    assert.ok(Buffer.from(await res.arrayBuffer()).equals(file));
  }
  const res = await get('/ranked/api/portraits/ben.png', as('cleo@northwind.example'));
  const tag = res.headers.get('etag');
  assert.match(tag, /^"p[0-9a-f]{16}"$/);
  assert.equal((await get('/ranked/api/portraits/ben.png', as('cleo@northwind.example', { headers: { 'If-None-Match': tag } }))).status, 304);
  assert.equal((await get('/ranked/api/portraits/ben.png', as('cleo@northwind.example', { headers: { 'If-None-Match': '"p0000000000000000"' } }))).status, 200);
  const head = await get('/ranked/api/portraits/ben.png', as('cleo@northwind.example', { method: 'HEAD' }));
  assert.equal(head.status, 200);
  assert.equal(head.headers.get('etag'), tag);
  // a new picture has a new tag
  await post(get, 'ben@northwind.example', { type: 'portrait', payload: { look: 'look-b', png: b64(png({ shade: 200 })) } });
  assert.notEqual((await get('/ranked/api/portraits/ben.png', as('cleo@northwind.example'))).headers.get('etag'), tag);
  // refusals
  assert.equal((await get('/ranked/api/portraits/ben.png')).status, 401, 'signed in only');
  assert.equal((await get('/ranked/api/portraits/cleo.png', as('ben@northwind.example'))).status, 404, 'cleo has none yet');
  assert.equal((await get('/ranked/api/portraits/nobody.png', as('ben@northwind.example'))).status, 404);
  assert.equal((await get('/ranked/api/portraits/ben.jpg', as('ben@northwind.example'))).status, 404);
  assert.equal((await get('/ranked/api/portraits/ben.png', as('ben@northwind.example', { method: 'POST', body: '{}' }))).status, 405);
  assert.equal((await post(get, 'someone@northwind.example', { type: 'portrait', payload: { look: 'x', png: b64(file) } })).status, 403, 'only players post');
  const bad = await post(get, 'ben@northwind.example', { type: 'portrait', payload: { look: 'x', png: b64(Buffer.from('<svg onload=alert(1)>'.repeat(4))) } });
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).code, 'bad_portrait');
  const cross = await get('/ranked/api/game/actions', as('ben@northwind.example', { method: 'POST', body: '{}', headers: { Origin: 'https://evil.example' } }));
  assert.equal(cross.status, 403);
  // the event log endpoint lists the portrait events without their pictures
  const events = (await (await get('/ranked/api/game/events?since=0', as('ben@northwind.example'))).json()).events.filter((e) => e.type === 'portrait');
  assert.equal(events.length, 2);
  assert.ok(events.every((e) => e.payload.png === undefined && e.payload.sha && e.payload.look));
});

test('demo data serves a placeholder portrait and never reads the database', async (t) => {
  const demoOnly = await app(t, { store: null });
  const res = await demoOnly('/ranked/api/portraits/ada.png', as('cleo@northwind.example'));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'image/png');
  assert.ok(Buffer.from(await res.arrayBuffer()).equals(placeholderPng()));
  assert.equal((await demoOnly('/ranked/api/portraits/ada.png', as('cleo@northwind.example', { headers: { 'If-None-Match': res.headers.get('etag') } }))).status, 304);
  assert.equal((await demoOnly('/ranked/api/portraits/who.png', as('cleo@northwind.example'))).status, 404);
  const { store } = await testStore(t, '2026-12-08T12:00:00Z');
  const live = await app(t, { store });
  assert.equal((await live('/ranked/api/portraits/ada.png?demo=1', as('someone@northwind.example'))).status, 200, '?demo=1 is the placeholder, for anyone signed in');
  assert.equal((await live('/ranked/api/portraits/ada.png', as('someone@northwind.example'))).status, 404, 'live data has none until posted');
});
