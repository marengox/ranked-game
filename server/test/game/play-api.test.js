// The game API at /play/api/* through the real app: the signed-in session decides who you are (players.user_id), a
// seeded demo company (Northwind Labs) produces a board with LP and ranks, and writes need the same origin.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from '../helpers.js';
import { createSession, SESSION_COOKIE } from '../../src/core/sessions.js';
import { seedDemo } from '../../src/demo/seed.js';
import { engineFor } from '../../src/engine/service.js';

async function demoApp(t) {
  const app = await startApp();
  t.after(() => { engineFor({ db: app.db }).close(); return app.close(); });
  const seeded = await seedDemo(app.db, { now: new Date() });
  assert.equal(seeded.seeded, true);
  const signIn = async (email) => {
    const { rows } = await app.db.query('INSERT INTO users (email, name) VALUES ($1, $2) ON CONFLICT (email) DO UPDATE SET name = users.name RETURNING id', [email, email.split('@')[0]]);
    const client = app.client();
    client.jar.set(SESSION_COOKIE, await createSession(app.db, rows[0].id));
    return client;
  };
  return { app, signIn };
}

test('the World shares a fixed street and office sky, not the viewer location or the live company in preview', async (t) => {
  const { app, signIn } = await demoApp(t);
  const ada = await signIn('ada@northwind.example'), ben = await signIn('ben@northwind.example');
  const other = await signIn('other@northwind.example');
  const path = '/play/api/world';
  const region = { id: 'east', name: 'East', x: 28, z: 0, lat: 42.11, lon: 12.12 };
  for (const [key, value] of Object.entries({ 'company.office': { lat: 32.25, lon: -85.95 }, 'company.regions': [region] })) {
    await app.db.query('INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [key, JSON.stringify(value)]);
  }
  const response = await ada.get(path + '?lat=10&lon=20');
  assert.equal(response.status, 200);
  const { district, weather } = response.data;
  assert.equal(typeof district.seed, 'string');
  assert.deepEqual(district.addresses.map(a => a.id).sort(), ['ada', 'ben', 'cleo', 'dev']);
  assert.deepEqual(district.addresses.map(a => a.slot), [0, 1, 2, 3]);
  assert.deepEqual(weather.sun, { lat: 32, lon: -86 });
  assert.equal(weather.regions[0].id, 'east');
  assert.equal(weather.regions[0].x, 28);
  assert.ok(Number.isFinite(weather.at));
  assert.doesNotMatch(JSON.stringify(response.data), /42\.11|12\.12|32\.25|85\.95|email|user_id/);
  const second = await ben.get(path);
  assert.deepEqual(second.data.district, district);
  assert.deepEqual(second.data.weather.sun, weather.sun);
  assert.equal((await other.get(path)).status, 403);
  const demo = await other.get(path + '?demo=1');
  assert.equal(demo.status, 200);
  assert.notEqual(demo.data.district.seed, district.seed);
  assert.deepEqual(demo.data.weather.regions, []);
  assert.deepEqual(demo.data.weather.sun, { lat: 45, lon: 0 });
});

test('a signed-in player reads the seeded demo board with LP and ranks', async (t) => {
  const { signIn } = await demoApp(t);
  const ada = await signIn('ada@northwind.example');
  const me = await ada.get('/play/api/me');
  assert.equal(me.status, 200);
  assert.deepEqual({ email: me.data.email, player: me.data.player, name: me.data.name }, { email: 'ada@northwind.example', player: 'ada', name: 'Ada' });
  const board = await ada.get('/play/api/board');
  assert.equal(board.status, 200);
  assert.equal(board.data.demo, false);
  assert.equal(board.data.zone, 'Europe/London');
  assert.deepEqual(board.data.players.map((p) => p.id).sort(), ['ada', 'ben', 'cleo', 'dev']);
  for (const p of board.data.players) {
    assert.ok(Number.isFinite(p.rating) && p.rating > 0, `${p.id} has LP`);
    assert.ok(board.data.rules.ranks.includes(p.rankName), `${p.id} has a rank`);
    assert.ok(p.days.length > 0 && p.weeks.length > 0);
  }
  assert.deepEqual(board.data.players.map((p) => p.place), [1, 2, 3, 4]);
  assert.equal(board.data.season.name, 'Season 1');
  assert.ok(board.data.bosses.some((b) => b.state === 'done' && b.beaten === b.total && b.total > 0), 'last month\'s raid was beaten');
  // MMR, the rank target and form are never served
  assert.doesNotMatch(JSON.stringify(board.data), /"mmr"|"form"|rankTarget/);
  const week = await ada.get(`/play/api/players/ben/week?week=${board.data.lastClosed}`);
  assert.equal(week.status, 200);
  assert.ok(week.data.items.length > 0);
  assert.equal((await ada.get('/play/api/players/nobody/week?week=2026-01-02')).status, 404);
});

test('identity comes from the session: signed out is 401, a member who does not play gets 403 (the demo preview still works)', async (t) => {
  const { app, signIn } = await demoApp(t);
  const anonymous = app.client();
  assert.equal((await anonymous.get('/play/api/board')).status, 401);
  assert.equal((await anonymous.get('/play/api/board', { headers: { 'X-Forwarded-User': 'ada@northwind.example' } })).status, 401, 'a proxy header is not an identity');
  const guest = await signIn('guest@northwind.example');
  const me = await guest.get('/play/api/me');
  assert.equal(me.status, 200); assert.equal(me.data.player, null);
  const refused = await guest.get('/play/api/board');
  assert.equal(refused.status, 403); assert.deepEqual(refused.data, { ok: false, error: 'Ranked is only open to its players' });
  const preview = await guest.get('/play/api/board?demo=1');
  assert.equal(preview.status, 200); assert.equal(preview.data.demo, true);
  assert.deepEqual(preview.data.players.map((p) => p.id).sort(), ['ada', 'ben', 'cleo', 'dev']);
  assert.equal((await guest.get('/play/api/versions?demo=1')).data.boardVersion, 'demo');
});

test('the game through the app: state, an action with the same origin, cross-origin refused, versions and activity', async (t) => {
  const { app, signIn } = await demoApp(t);
  const ben = await signIn('ben@northwind.example');
  const game = await ben.get('/play/api/game');
  assert.equal(game.status, 200);
  assert.equal(game.data.me, 'ben');
  assert.deepEqual(Object.keys(game.data.inventory).sort(), ['ada', 'ben', 'cleo', 'dev']);
  const etag = game.headers.get('etag');
  assert.equal((await ben.request('GET', '/play/api/game', { headers: { 'If-None-Match': etag } })).status, 304);
  const action = await ben.post('/play/api/game/actions', { type: 'location', key: 'here', payload: { lat: 51.5, lon: -0.1, source: 'zone' } });
  assert.equal(action.status, 200); assert.equal(action.data.ok, true);
  assert.deepEqual(action.data.game.locations.ben, { lat: 51.5, lon: -0.1 });
  const cross = await ben.request('POST', '/play/api/game/actions', { body: { type: 'location', payload: {} }, headers: { Origin: 'https://evil.example' } });
  assert.equal(cross.status, 403);
  const bad = await ben.post('/play/api/game/actions', { type: 'nope' });
  assert.equal(bad.status, 400); assert.equal(bad.data.ok, false); assert.equal(bad.data.code, 'bad_action');
  const home = await ben.get('/play/api/home/ada');
  assert.equal(home.status, 200); assert.ok(home.data.home);
  assert.equal((await ben.get('/play/api/portraits/ada.png')).status, 404, 'no portrait posted yet');
  const versions = await ben.get('/play/api/versions');
  assert.match(versions.data.boardVersion, /^\d+:/);
  const activity = await ben.get('/play/api/activity');
  assert.deepEqual(Object.keys(activity.data.counts), ['detected', 'judging', 'delayed']);
  assert.equal((await ben.get('/play/api/sky')).data.weather, 'clear', 'no office location, no viewer location: a clear sky');
  assert.equal((await ben.get('/play/api/sky?lat=200&lon=0')).status, 400);
  assert.equal((await app.client().get('/play/api/live')).status, 401);
});
