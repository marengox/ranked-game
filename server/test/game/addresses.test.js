import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { openDatabase } from '../../src/core/db.js';
import { migrate } from '../../src/core/migrate.js';
import { addPlayer, removePlayer, reorderPlayers, updatePlayer } from '../../src/api/players.js';
import { readBoard } from '../../src/engine/view.js';
import { readDistrict } from '../../src/game/addresses.js';
import { freshEngineDb, testStore } from '../engine/helpers.js';

test('upgrading reserves gates in creation order, including inactive players, without publishing changes', async (t) => {
  const db = await openDatabase('pglite://memory');
  t.after(() => db.close());
  const dir = new URL('../../migrations/', import.meta.url);
  const upgrade = '105_world_addresses.sql';
  for (const file of (await readdir(dir)).sort()) {
    if (file.endsWith('.sql') && file < upgrade) await db.exec(await readFile(new URL(file, dir), 'utf8'));
  }
  await db.exec(`INSERT INTO players (id, name, active, created_at) VALUES
    ('ben', 'Ben', true, '2026-02-01'), ('ada', 'Ada', false, '2026-02-01'), ('cleo', 'Cleo', true, '2026-01-01')`);
  const revisions = async () => (await db.query('SELECT board_version, activity_version, version FROM processing_head CROSS JOIN game_head')).rows;
  const before = await revisions();
  await db.exec(await readFile(new URL(upgrade, dir), 'utf8'));
  const { seed, addresses } = await readDistrict(db);
  assert.deepEqual(addresses, [{ id: 'cleo', slot: 0 }, { id: 'ben', slot: 2 }]);
  assert.deepEqual(await revisions(), before);
  await db.exec(await readFile(new URL('106_world_plots.sql', dir), 'utf8'));
  assert.deepEqual(await readDistrict(db), { seed, addresses });
  assert.deepEqual(await revisions(), before);
  await addPlayer(db, { name: 'Abe' });
  await updatePlayer(db, 'ada', { active: true });
  assert.deepEqual(await readDistrict(db), { seed, addresses: [
    { id: 'cleo', slot: 0 }, { id: 'ada', slot: 1 }, { id: 'ben', slot: 2 }, { id: 'abe', slot: 3 },
  ] });
});

test('roster edits, rank changes and absence never reassign an address', async (t) => {
  const { db, store, clock } = await testStore(t, '2026-12-08T12:00:00Z');
  // The first visit must already work in a read-only transaction.
  const district = await db.tx(async (q) => {
    await q.exec('SET TRANSACTION READ ONLY');
    return readDistrict(q);
  });
  const [cleo, ben, ada] = district.addresses;
  assert.deepEqual(district.addresses, [{ id: 'cleo', slot: 0 }, { id: 'ben', slot: 1 }, { id: 'ada', slot: 2 }]);
  await store.award({ player: 'ada', eventAt: clock.at, points: 30, kind: 'social', ref: 'post' });
  assert.equal((await readBoard(store, clock.at)).players[0].id, 'ada');
  await reorderPlayers(db, ['ada', 'ben', 'cleo']);
  await updatePlayer(db, 'cleo', { name: 'New name' });
  assert.deepEqual(await readDistrict(db), district);
  await updatePlayer(db, 'cleo', { active: false });
  await db.exec("INSERT INTO players (id, name) VALUES ('ada', 'Ada') ON CONFLICT (id) DO NOTHING");
  await addPlayer(db, { name: 'Ali' });
  const ali = { id: 'ali', slot: 3 };
  assert.deepEqual(await readDistrict(db), { seed: district.seed, addresses: [ben, ada, ali] });
  await updatePlayer(db, 'cleo', { active: true });
  assert.deepEqual(await readDistrict(db), { seed: district.seed, addresses: [cleo, ben, ada, ali] });
});

test('each installation keeps its own seed, even with no active players', async (t) => {
  const { db } = await freshEngineDb({ players: [] });
  t.after(() => db.close());
  const { seed } = await readDistrict(db);
  assert.equal(typeof seed, 'string');
  assert.ok(seed.length);
  await addPlayer(db, { name: 'Ada', active: false });
  await migrate(db);
  assert.deepEqual(await readDistrict(db), { seed, addresses: [] });
  await removePlayer(db, 'ada', undefined, { purge: true });
  await addPlayer(db, { name: 'Ada' });
  assert.deepEqual(await readDistrict(db), { seed, addresses: [{ id: 'ada', slot: 1 }] });
  const { db: other } = await freshEngineDb({ players: [] });
  t.after(() => other.close());
  assert.notEqual((await readDistrict(other)).seed, seed);
});
