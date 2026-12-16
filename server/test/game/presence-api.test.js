import test from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from '../helpers.js';
import { createSession, SESSION_COOKIE } from '../../src/core/sessions.js';
import { engineFor } from '../../src/engine/service.js';

const path = '/play/api/presence';
const pose = { x: 2, z: 4, yaw: 0, mode: 'idle' };
const join = { type: 'join', place: 'village', pose };

async function setup(t) {
  const app = await startApp();
  const engine = engineFor(app);
  t.after(async () => { engine.close(); await app.close(); });
  async function member(id, plays = true) {
    const { rows: [user] } = await app.db.query('INSERT INTO users (email, name) VALUES ($1, $2) RETURNING id', [`${id}@example.test`, id]);
    if (plays) await app.db.query('INSERT INTO players (id, name, user_id) VALUES ($1, $1, $2)', [id, user.id]);
    const client = app.client();
    client.jar.set(SESSION_COOKIE, await createSession(app.db, user.id));
    return client;
  }
  return { app, engine, member };
}

test('two signed-in clients meet, move and switch places without touching the game head', async (t) => {
  const { app, engine, member } = await setup(t);
  const ada = await member('ada'), ben = await member('ben'), guest = await member('guest', false);
  const before = await engine.game.version();

  assert.equal((await app.client().post(path, join)).status, 401);
  assert.equal((await guest.post(path, join)).status, 403);
  assert.equal((await ada.post(`${path}?demo=1`, join)).status, 403);
  assert.equal((await ada.request('POST', path, { body: join, headers: { Origin: 'https://other.example' } })).status, 403);
  assert.equal((await ada.post(path, { ...join, place: 'home/guest' })).status, 404);

  const first = await ben.post(path, { ...join, id: 'ada', pose: { ...pose, draft: 'private' } });
  assert.equal(first.status, 200);
  assert.deepEqual(first.data.peers, []);
  const second = await ada.post(path, join);
  assert.equal(second.status, 200);
  assert.deepEqual(second.data.peers, [{ id: 'ben', ...pose }]);
  assert.equal('ownerOnline' in second.data, false);

  const move = { type: 'move', seq: 1, lease: first.data.lease, pose: { ...pose, x: 5, mode: 'walk' } };
  const stolen = await ada.post(path, move);
  assert.equal(stolen.status, 409);
  assert.equal(stolen.data.code, 'stale_lease');
  assert.equal((await ben.post(path, move)).status, 200);
  const watch = { type: 'move', seq: 1, lease: second.data.lease, pose };
  assert.deepEqual((await ada.post(path, watch)).data.peers, [{ id: 'ben', ...move.pose }]);
  assert.equal((await ben.post(path, move)).data.code, 'stale_move');

  const tab = app.client();
  tab.jar.set(SESSION_COOKIE, ben.jar.get(SESSION_COOKIE));
  const home = { ...join, place: 'home/ada' };
  const visit = await tab.post(path, home);
  assert.equal(visit.data.ownerOnline, true);
  assert.deepEqual(visit.data.peers, []);
  assert.equal((await ben.post(path, { ...move, seq: 2 })).data.code, 'stale_lease');
  assert.equal((await ben.post(path, { type: 'leave', lease: first.data.lease })).data.code, 'stale_lease');
  assert.deepEqual((await ada.post(path, { ...watch, seq: 2 })).data.peers, []);
  const owner = await ada.post(path, home);
  assert.deepEqual(owner.data.peers, [{ id: 'ben', ...pose }]);
  assert.deepEqual((await tab.post(path, { type: 'leave', lease: visit.data.lease })).data, { ok: true });
  assert.deepEqual((await ada.post(path, { ...watch, lease: owner.data.lease })).data.peers, []);

  await app.db.query("UPDATE players SET active = false WHERE id = 'ben'");
  assert.equal((await ben.post(path, join)).status, 403);
  assert.equal((await ada.post(path, { ...join, place: 'home/ben' })).status, 404);
  assert.equal(await engine.game.version(), before);
});

test('two visitors race through the door for slot twelve; the owner can still enter', async (t) => {
  const { member } = await setup(t);
  const owner = await member('ada');
  const place = 'home/ada';
  const inside = Array.from({ length: 11 }, (_, i) => 'guest' + i);
  for (const id of inside) {
    const client = await member(id);
    assert.equal((await client.post(path, { ...join, place })).status, 200);
  }

  const visitors = await Promise.all(['ben', 'cleo'].map(async (id) => {
    const client = await member(id);
    const start = await client.post(path, join);
    assert.equal(start.status, 200);
    const { lease } = start.data;
    return { id, post: (intent) => client.post(path, { lease, pose, ...intent }) };
  }));
  const race = await Promise.all(visitors.map(v => v.post({ type: 'transfer', seq: 1, place })));
  assert.deepEqual(race.map(r => r.status).sort(), [200, 409]);
  const winner = race.findIndex(r => r.status === 200);
  assert.equal(race[1 - winner].data.code, 'home_full');

  const arrived = await visitors[winner].post({ type: 'move', seq: 2, place });
  assert.equal(arrived.data.place, place);
  const outside = await visitors[1 - winner].post({ type: 'move', seq: 2 });
  assert.equal(outside.data.place, 'village');
  assert.deepEqual(outside.data.peers, []);

  const room = await owner.post(path, { ...join, place });
  assert.equal(room.status, 200);
  assert.deepEqual(room.data.peers.map(p => p.id).sort(), [...inside, visitors[winner].id].sort());
});

test('crowd HTTP replies compress moving poses and send only changes for quiet heartbeats', async (t) => {
  const { engine, member } = await setup(t);
  const visitor = await member('conference-host');
  const poses = Array.from({ length: 499 }, (_, i) => ({
    ...pose, x: Math.cos(i) * 20, z: Math.sin(i) * 20, yaw: i / 100, travel: 'mount',
  }));
  const id = i => `conference-team_member-${i}`;
  const leases = [];
  for (const [i, pose] of poses.entries()) {
    const reply = await engine.presence.update(id(i), { ...join, pose });
    leases.push(reply.lease);
  }
  const first = await visitor.post(path, join);
  assert.equal(first.headers.get('content-encoding'), 'gzip');
  assert.equal(first.data.peers.length, 499);
  const poll = (seq, since, encoding = 'gzip') => visitor.request('POST', path, {
    headers: { 'Accept-Encoding': encoding },
    body: { type: 'move', lease: first.data.lease, seq, pose, since },
  });
  const plain = await poll(1, undefined, 'gzip;q=0');
  assert.equal(plain.headers.get('content-encoding'), null);
  assert.deepEqual(plain.data, first.data);
  const quiet = await poll(2, first.data.revision);
  assert.deepEqual(quiet.data.changes, []);
  assert.ok(JSON.stringify(quiet.data).length < 160);

  await engine.presence.update(id(0), {
    type: 'move', lease: leases[0], seq: 1, pose: { ...poses[0], activity: 'bell-race' },
  });
  const sparse = await poll(3, quiet.data.revision);
  assert.equal(sparse.data.changes.length, 1);
  assert.ok(JSON.stringify(sparse.data).length < 240);
  for (const [i, p] of poses.entries()) await engine.presence.update(id(i), {
    type: 'move', lease: leases[i], seq: 2, pose: { ...p, x: p.x + 0.1, mode: 'walk' },
  });
  const moving = await poll(4, sparse.data.revision);
  assert.equal(moving.data.changes.length, 499);
  assert.equal(moving.headers.get('content-encoding'), 'gzip');
  assert.equal(moving.headers.get('cache-control'), 'no-store');
  const bytes = r => Number(r.headers.get('content-length')) || Buffer.byteLength(JSON.stringify(r.data));
  assert.ok(bytes(moving) < bytes(plain) / 3);
  t.diagnostic(`499 peers, response body bytes: full ${bytes(plain)}, gzip ${bytes(first)}, idle ${bytes(quiet)}, one change ${bytes(sparse)}, all moving ${bytes(moving)}`);
});
