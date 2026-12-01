import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createLive } from '../../src/engine/live.js';
import { createProcessing } from '../../src/engine/processing.js';
import { createGame, PgGameStore } from '../../src/game/index.js';
import { testStore } from '../engine/helpers.js';

function viewer() {
  return Object.assign(new EventEmitter(), {
    frames: [], writeHead(status) { this.status = status; },
    write(text) { this.frames.push(text); return true; }, end() { this.emit('close'); },
  });
}

test('250 simultaneous viewers share an initial tuple and receive the latest coalesced broadcast', async (t) => {
  let time = 0, version = 0, reads = 0;
  const live = createLive({ versions: async () => { reads++; return { boardVersion: String(version) }; },
    now: () => time, minBroadcastMs: 100, pollMs: 60000 });
  t.after(() => live.close());
  const clients = Array.from({ length: 250 }, viewer);
  await Promise.all(clients.map((client) => live.attach({}, client)));
  assert.equal(live.size, 250);
  assert.equal(reads, 1);
  for (const c of clients) assert.equal(c.status, 200);
  version++; await live.poll();
  for (let i = 0; i < 5; i++) { time++; version++; await live.poll(); }
  for (const c of clients) assert.equal(c.frames.length, 2);
  time = 100; await live.poll();
  for (const c of clients) assert.match(c.frames[2], /"boardVersion":"6"/);
});

test('one processing revision per changed statement; no revision for empty or unchanged writes', async (t) => {
  const { store } = await testStore(t);
  const versions = async () => (await store.query('SELECT board_version, activity_version FROM processing_head')).rows
    .map((r) => [Number(r.board_version), Number(r.activity_version)])[0];
  const [b, a] = await versions();
  await store.query('UPDATE players SET position = position + 10');
  assert.deepEqual(await versions(), [b + 1, a + 1]);
  await store.query('UPDATE players SET position = position');
  await store.query('DELETE FROM players WHERE false');
  await store.query('INSERT INTO processing_jobs(key, payload) VALUES ($1, $3), ($2, $3)', ['test:a', 'test:b', '{}']);
  assert.deepEqual(await versions(), [b + 1, a + 2]);
  await store.query('INSERT INTO processing_jobs(key, payload) VALUES ($1, $2) ON CONFLICT DO NOTHING', ['test:a', '{}']);
  assert.deepEqual(await versions(), [b + 1, a + 2]);
  await store.query(`INSERT INTO processing_jobs(key, payload) VALUES ('test:c','{}'), ('test:b','{}')
    ON CONFLICT(key) DO UPDATE SET requested=processing_jobs.requested+1`);
  assert.deepEqual(await versions(), [b + 1, a + 3]);
});

test('publication captures one watermark; newer changes survive and coalesce on the next poll', async (t) => {
  const { store } = await testStore(t);
  let passes = 0;
  const processing = createProcessing({ store, game: { async refreshGrants() {
    if (++passes === 1) {
      await store.query('UPDATE players SET position = position + 10');
      await store.query('UPDATE players SET position = position + 10');
    }
  } } });
  t.after(() => processing.close());
  await Promise.all([processing.publish(), processing.publish()]);
  assert.equal(passes, 1);
  await processing.publish(); await processing.publish();
  assert.equal(passes, 2);
});

test('trophy discovery uses two bulk reads even for 250 players', async (t) => {
  const { store } = await testStore(t);
  const queries = [];
  const db = new PgGameStore({ query(sql, args) { queries.push(sql); return store.query(sql, args); } });
  const ids = Array.from({ length: 250 }, (_, i) => 'p' + i);
  const game = createGame({ db, playerIds: () => ids, board: async () => ({ players: ids.map((id) => ({ id })) }) });
  assert.deepEqual(await game.refreshGrants(), { granted: 0 });
  assert.equal(queries.length, 2);
  assert.match(queries[0], /FROM game_grants/);
  assert.match(queries[1], /FROM game_homes/);
});

test('cold readers with persisted grants proceed while one board refresh is still pending', async (t) => {
  const { store } = await testStore(t);
  const db = new PgGameStore(store);
  let release;
  const board = new Promise((resolve) => { release = resolve; });
  let reads = 0;
  const game = createGame({ db, board: () => { reads++; return board; } });
  await game.act('system', { type: 'grant', key: 'grant:ben:bronze-buckle',
    payload: { player: 'ben', item: 'bronze-buckle', week: '2026-11-20', reason: 'r' } });
  try {
    await Promise.all([game.ensureFresh(), game.ensureFresh()]);
    assert.equal(reads, 1);
    assert.ok((await game.state('ben')).inventory.ben.some(({ item }) => item === 'bronze-buckle'));
  } finally { release({ players: [] }); await game.settle('ben'); }
});
