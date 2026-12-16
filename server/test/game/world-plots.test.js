import test from 'node:test';
import assert from 'node:assert/strict';
import { createSession, SESSION_COOKIE } from '../../src/core/sessions.js';
import { migrate } from '../../src/core/migrate.js';
import { readDistrict, readPlotRevision } from '../../src/game/addresses.js';
import { startApp } from '../helpers.js';

const path = '/play/api/plots';

async function setup(t) {
  const app = await startApp();
  t.after(() => app.close());
  const { db } = app;
  async function member(id, plays = true) {
    const { rows: [user] } = await db.query('INSERT INTO users (email, name) VALUES ($1, $2) RETURNING id', [`${id}@example.test`, id]);
    if (plays) await db.query('INSERT INTO players (id, name, user_id) VALUES ($1, $1, $2)', [id, user.id]);
    const client = app.client();
    client.jar.set(SESSION_COOKIE, await createSession(db, user.id));
    return client;
  }
  return { app, db, member };
}

test('only a signed-in active owner can choose; demos never reach live addresses', async t => {
  const { db, app, member } = await setup(t);
  const ada = await member('ada'), ben = await member('ben'), guest = await member('guest', false);
  await db.exec("UPDATE players SET active = false WHERE id = 'ben'");
  const before = await readDistrict(db);
  const move = { from: 0, slot: 5 };
  for (const client of [app.client(), guest, ben]) {
    const status = client.jar.size ? 403 : 401;
    assert.equal((await client.get(path)).status, status);
    assert.equal((await client.post(path, move)).status, status);
  }
  assert.equal((await ada.get(path + '?demo=1')).status, 403);
  assert.equal((await ada.post(path + '?demo=1', move)).status, 403);
  const { data } = await ada.get(path);
  assert.deepEqual(data.district, before);
  assert.equal(data.owner, 'ada');
  assert.equal(data.slot, 0);
  assert.equal(JSON.stringify(data).includes('ben'), false);
  assert.ok(!data.available.includes(1));
  assert.ok(!data.available.includes(0));
  assert.equal((await ada.post(path, { from: 0, slot: 1 })).status, 409);
  for (const body of [null, {}, { slot: 5 }, { from: '0', slot: 5 }, { from: 0, slot: '2' },
    { from: 0, slot: -1 }, { from: 0, slot: 2.5 }, { from: 0, slot: 0 }, { from: 0, slot: data.available.at(-1) + 1 }]) {
    assert.equal((await ada.post(path, body)).status, 400, JSON.stringify(body));
  }
  assert.equal(await readPlotRevision(db), 0);
  assert.deepEqual(await readDistrict(db), before);
});

test('a future slot survives new automatic reservations; the released site stays selectable', async t => {
  const { db, member } = await setup(t);
  const ada = await member('ada'), ben = await member('ben');
  const { data: before } = await ada.get(path);
  const heads = async () => (await db.query('SELECT board_version, activity_version, version FROM processing_head CROSS JOIN game_head')).rows;
  const original = await heads();
  const move = await ada.post(path, { owner: 'ben', from: 0, slot: 2 });
  assert.equal(move.status, 200);
  assert.equal(move.data.slot, 2);
  assert.equal(move.data.owner, 'ada');
  assert.ok(move.data.available.includes(0));
  assert.ok(!move.data.available.includes(2));
  assert.deepEqual(move.data.district, { seed: before.district.seed, addresses: [{ id: 'ben', slot: 1 }, { id: 'ada', slot: 2 }] });
  assert.deepEqual(await heads(), original);
  await member('cleo');
  await migrate(db);
  const { data: after } = await ben.get(path);
  assert.deepEqual(after.district, await readDistrict(db));
  assert.deepEqual(after.district.addresses, [...move.data.district.addresses, { id: 'cleo', slot: 3 }]);
  assert.equal(await readPlotRevision(db), 1);
  const { data: back } = await ben.post(path, { from: 1, slot: 0 });
  assert.equal(back.slot, 0);
  assert.ok(back.available.includes(1));
  assert.equal(await readPlotRevision(db), 2);
});

test('one address wins a race; stale tabs cannot move it twice or grow the pool', async t => {
  const { db, member } = await setup(t);
  const players = [await member('ada'), await member('ben')];
  const { data } = await players[0].get(path);
  const slot = data.available.at(-1);
  const race = await Promise.all(players.map((client, from) => client.post(path, { from, slot })));
  assert.deepEqual(race.map(r => r.status).sort(), [200, 409]);
  const winner = race.findIndex(r => r.status === 200);
  const moved = race[winner].data;
  assert.deepEqual(moved.district, await readDistrict(db));
  assert.equal(moved.district.addresses[0].slot, 1 - winner);
  assert.equal(moved.district.addresses[1].slot, slot);
  assert.equal((await players[winner].post(path, { from: winner, slot: 4 })).status, 409);
  assert.equal((await players[winner].post(path, { from: slot, slot: slot + 1 })).status, 400);
  assert.equal(await readPlotRevision(db), 1);
  const { data: released } = await players[winner].post(path, { from: slot, slot: winner });
  assert.deepEqual(released.available, data.available);
  assert.deepEqual(released.district, data.district);
});

test('a 500-player district still offers future plots and keeps every neighbour in place', async t => {
  const { db, member } = await setup(t);
  const ada = await member('ada');
  await db.exec(`INSERT INTO players (id, name)
    SELECT 'resident-' || n, 'Resident ' || n FROM generate_series(1, 499) n`);
  const { data: before } = await ada.get(path);
  assert.equal(before.district.addresses.length, 500);
  assert.equal(before.available[0], 500);
  assert.equal(before.available.length, 64);
  const slot = before.available.at(-1);
  const { data: after } = await ada.post(path, { from: before.slot, slot });
  assert.deepEqual(after.district.addresses, [...before.district.addresses.slice(1), { id: 'ada', slot }]);
  assert.deepEqual((await ada.get(path)).data, after);
});
