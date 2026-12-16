import test from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from '../helpers.js';
import { createSession, SESSION_COOKIE } from '../../src/core/sessions.js';
import { migrate } from '../../src/core/migrate.js';

async function setup(t) {
  const app = await startApp();
  t.after(() => app.close());
  const { db } = app;
  const { rows: [{ seed }] } = await db.query('SELECT seed FROM game_world');
  async function member(id, plays = true) {
    const { rows: [user] } = await db.query('INSERT INTO users (email, name) VALUES ($1, $2) RETURNING id', [id + '@example.test', id]);
    if (plays) await db.query('INSERT INTO players (id, name, user_id) VALUES ($1, $1, $2)', [id, user.id]);
    const client = app.client();
    client.jar.set(SESSION_COOKIE, await createSession(db, user.id));
    return client;
  }
  const path = (player, world = seed) => '/play/api/journal?' + new URLSearchParams({ player, seed: world });
  return { app, db, seed, path, member };
}

test('private journal belongs to the signed-in active player, never the submitted player or demo', async t => {
  const { app, db, member, path, seed } = await setup(t);
  const ada = await member('ada'), ben = await member('ben'), guest = await member('guest', false);
  const url = path('ada'), body = { id: 'tide-bell' };
  for (const [client, target, status] of [
    [app.client(), url, 401], [guest, url, 403], [ben, url, 409],
    [ada, url + '&demo=1', 403], [ada, path('ada', 'elsewhere'), 409],
  ]) {
    assert.equal((await client.get(target)).status, status);
    assert.equal((await client.post(target, body)).status, status);
  }
  assert.equal((await ada.request('POST', url, { body, headers: { Origin: 'https://other.example' } })).status, 403);
  assert.equal((await ada.post(url, body)).status, 200);
  assert.equal((await ada.post(url, { cells: ['0,0'] })).status, 200);
  const reply = await ada.get(url);
  assert.equal(reply.headers.get('cache-control'), 'no-store');
  assert.deepEqual(reply.data, { player: 'ada', seed, cells: ['0,0'], records: { 'tide-bell': { count: 1 } } });
  assert.deepEqual((await ben.get(path('ben'))).data, { player: 'ben', seed, cells: [], records: {} });
  await db.exec("UPDATE players SET active = false WHERE id = 'ada'");
  assert.equal((await ada.get(url)).status, 403);
  assert.equal((await ada.post(url, body)).status, 403);
});

test('sparse map union, discovery revisits and racing activity submissions survive reopening without publishing', async t => {
  const { db, member, path, seed } = await setup(t);
  const ada = await member('ada'), url = path('ada');
  const heads = async () => (await db.query('SELECT board_version, activity_version, version FROM processing_head CROSS JOIN game_head')).rows;
  const before = await heads();
  const race = (eventId, ms) => ({ id: 'race', detail: { eventId, ms } });
  const commands = [
    { cells: ['-256,-256', '0,0', '255,255'] }, { cells: ['0,0', '1,0', '-1,0', '0,0'] },
    { id: 'place-guild' }, { id: 'place-guild' },
    race('one', 3000), race('one', 3000), race('two', 1500), race('three', 2000),
    { id: 'music', detail: { eventId: 'one', score: 9 } }, { id: 'music', detail: { eventId: 'two', score: 0 } },
    { id: 'fishing', detail: { eventId: 'one' } },
  ];
  const answers = await Promise.all(commands.map(body => ada.post(url, body)));
  for (const answer of answers) assert.equal(answer.status, 200, JSON.stringify(answer.data));
  const duplicate = await ada.post(url, race('one', 1));
  assert.deepEqual(duplicate.data, { player: 'ada', seed, cells: [], records: { race: { count: 3, bestMs: 1500 } } });
  const delta = await ada.post(url, { cells: ['0,0'] });
  assert.deepEqual(delta.data, { player: 'ada', seed, cells: ['0,0'], records: {} });
  await migrate(db);
  const current = (await ada.get(url)).data;
  assert.deepEqual(current.cells.sort(), ['-256,-256', '-1,0', '0,0', '255,255', '1,0'].sort());
  assert.deepEqual(current.records, {
    'place-guild': { count: 1 }, race: { count: 3, bestMs: 1500 }, music: { count: 2, best: 9 }, fishing: { count: 1 },
  });
  assert.deepEqual(await heads(), before);
  await db.exec('UPDATE game_world SET seed = gen_random_uuid()');
  const { rows: [world] } = await db.query('SELECT seed FROM game_world');
  assert.equal((await ada.get(url)).status, 409);
  assert.deepEqual((await ada.get(path('ada', world.seed))).data, { player: 'ada', seed: world.seed, cells: [], records: {} });
});

test('rejects invalid batches and non-journal fields atomically', async t => {
  const { member, path, seed } = await setup(t);
  const ada = await member('ada'), url = path('ada');
  for (const body of [
    null, {}, [], { cells: [] }, { cells: Array(257).fill('1,1') }, { cells: ['1,1', '0,256'] },
    { cells: ['-257,0'] }, { cells: ['0,-0'] }, { cells: ['01,0'] }, { cells: ['0.5,1'] }, { cells: [[0, 1]] },
    { cells: ['0,0'], id: 'pass' }, { id: 'constructor' }, { id: 'a'.repeat(65) }, { id: ['pass'] },
    { id: 'bell', player: 'ben' }, { id: 'race', detail: {} }, { id: 'race', detail: { eventId: '', ms: 1 } },
    ...[{ ms: 0 }, { ms: '2' }, { score: -1 }, { score: 0.1 }, { lp: 4 }, { x: 1, z: 3 }].map(detail =>
      ({ id: 'race', detail: { eventId: 'round', ...detail } })),
  ]) {
    assert.equal((await ada.post(url, body)).status, 400, JSON.stringify(body));
  }
  assert.deepEqual((await ada.get(url)).data, { player: 'ada', seed, cells: [], records: {} });
});

test('storage limits reject new entries without losing receipts, discoveries or map updates', async t => {
  const { db, member, path, seed } = await setup(t);
  const ada = await member('ada'), url = path('ada');
  const activity = { id: 'race', detail: { eventId: 'once', ms: 30 } };
  assert.equal((await ada.post(url, activity)).status, 200);
  await db.query('UPDATE world_journal_records SET count = 65536 WHERE player = $1', ['ada']);
  await db.query(`
    INSERT INTO world_journal_records (player, seed, id, activity, count)
    SELECT 'ada', $1, 'place-' || n, false, 1 FROM generate_series(1, 511) n`, [seed]);
  const replay = await ada.post(url, activity);
  assert.deepEqual(replay.data.records.race, { count: 65536, bestMs: 30 });
  assert.equal((await ada.post(url, { id: 'race', detail: { eventId: 'more' } })).status, 409);
  assert.equal((await ada.post(url, { id: 'place-512' })).status, 409);
  assert.equal((await ada.post(url, { id: 'place-1' })).status, 200);
  assert.equal((await ada.post(url, { id: 'place-1', detail: { eventId: 'more' } })).status, 400);
  assert.equal((await ada.post(url, { cells: ['1,1'] })).status, 200);
});
