import test from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './helpers.js';
import { createSession, SESSION_COOKIE } from '../src/core/sessions.js';
import { engineFor } from '../src/engine/service.js';
import { hallTables } from '../src/game/shared/halls.js';

const PRESENCE_URL = '/play/api/presence';
const TABLES_URL = '/play/api/tables';
const ACTION_URL = '/play/api/tables/action';
const IDLE = { x: 7.5, z: 10.5, yaw: 0, mode: 'idle', level: 0 };

async function setup(t) {
  const app = await startApp();
  const engine = engineFor(app);
  t.after(async () => { engine.close(); await app.close(); });

  async function member(id) {
    const { rows: [user] } = await app.db.query(
      'INSERT INTO users (email, name) VALUES ($1, $2) RETURNING id',
      [`${id}@example.test`, id],
    );
    await app.db.query('INSERT INTO players (id, name, user_id) VALUES ($1, $1, $2)', [id, user.id]);
    const client = app.client();
    client.jar.set(SESSION_COOKIE, await createSession(app.db, user.id));
    return client;
  }

  return { app, engine, member };
}

test('service wires hallTables catalog 1:1 with 3D hall table IDs and metadata', async (t) => {
  const { member } = await setup(t);
  const alice = await member('alice');

  for (const venueId of ['tavern', 'tavern-1', 'guild', 'library']) {
    const expected = hallTables(venueId);
    const res = await alice.get(`${TABLES_URL}?place=hall/${venueId}`);
    assert.equal(res.status, 200, venueId);
    assert.equal(res.data.tables.length, expected.length, venueId);
    for (let i = 0; i < expected.length; i++) {
      const srv = res.data.tables[i];
      const def = expected[i];
      assert.equal(srv.id, def.tableId);
      assert.equal(srv.game, def.game);
      assert.equal(srv.label, def.label);
      assert.equal(srv.maxSeats, def.maxSeats);
      assert.deepEqual(srv.meta, { space: def.space, level: def.level, seatKeys: def.seatKeys });
    }
  }

  const unknown = await alice.get(`${TABLES_URL}?place=hall/market`);
  assert.equal(unknown.status, 404);
  assert.equal(unknown.data.code, 'invalid_place');
});

test('leaving hall/tavern via presence automatically folds and stands the player on tables', async (t) => {
  const { member } = await setup(t);
  const alice = await member('alice');
  const bob = await member('bob');
  const place = 'hall/tavern';
  const tableId = 'tavern:poker-1';

  // Both join hall/tavern via presence
  const aJoin = await alice.post(PRESENCE_URL, { type: 'join', place, pose: IDLE });
  const bJoin = await bob.post(PRESENCE_URL, { type: 'join', place, pose: IDLE });
  assert.equal(aJoin.status, 200);
  assert.equal(bJoin.status, 200);

  // Both sit at tavern:poker-1 -> hand deals automatically (preflop)
  assert.equal((await alice.post(ACTION_URL, { place, tableId, action: 'sit' })).status, 200);
  const bobSit = await bob.post(ACTION_URL, { place, tableId, action: 'sit' });
  assert.equal(bobSit.status, 200);
  assert.equal(bobSit.data.table.state.phase, 'preflop');
  assert.equal(bobSit.data.table.occupiedSeats, 2);

  // Alice leaves hall/tavern via presence -> presence onLeave invokes tables.onPlayerLeave
  const aLeave = await alice.post(PRESENCE_URL, { type: 'leave', lease: aJoin.data.lease });
  assert.equal(aLeave.status, 200);

  const bobAfter = await bob.get(`${TABLES_URL}?place=${place}`);
  const poker = bobAfter.data.tables.find((x) => x.id === tableId);
  assert.equal(poker.occupiedSeats, 1);
  assert.equal(poker.state.seats[0], null);
  assert.equal(poker.state.seats[1].id, 'bob');
  assert.equal(poker.state.phase, 'showdown');
  assert.equal(poker.state.seats[1].chips, 1010);
});

test('traveling from hall/tavern to village via presence forfeits and stands player from tavern table', async (t) => {
  const { member } = await setup(t);
  const alice = await member('alice');
  const bob = await member('bob');

  const aJoin = await alice.post(PRESENCE_URL, { type: 'join', place: 'hall/tavern', pose: IDLE });
  await bob.post(PRESENCE_URL, { type: 'join', place: 'hall/tavern', pose: IDLE });

  await alice.post(ACTION_URL, { place: 'hall/tavern', tableId: 'tavern:chess-1', action: 'sit' });
  const started = await bob.post(ACTION_URL, { place: 'hall/tavern', tableId: 'tavern:chess-1', action: 'sit' });
  assert.equal(started.data.table.state.phase, 'playing');

  // Alice transfers and moves back to village -> onLeave fires for hall/tavern
  const xfer = await alice.post(PRESENCE_URL, {
    type: 'transfer', lease: aJoin.data.lease, seq: 1, place: 'village', pose: { x: 0, z: 0, yaw: 0, mode: 'idle' },
  });
  assert.equal(xfer.status, 200);
  const moved = await alice.post(PRESENCE_URL, {
    type: 'move', lease: aJoin.data.lease, seq: 2, place: 'village', pose: { x: 0, z: 0, yaw: 0, mode: 'idle' },
  });
  assert.equal(moved.status, 200);

  const bobView = await bob.get(`${TABLES_URL}?place=hall/tavern`);
  const chess = bobView.data.tables.find((x) => x.id === 'tavern:chess-1');
  assert.equal(chess.occupiedSeats, 1);
  assert.equal(chess.state.phase, 'finished');
  assert.equal(chess.state.result.reason, 'forfeit');
  assert.equal(chess.state.result.winnerId, 'bob');
});
