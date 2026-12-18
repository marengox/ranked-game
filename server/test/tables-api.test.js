import test from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './helpers.js';
import { createSession, SESSION_COOKIE } from '../src/core/sessions.js';
import { engineFor } from '../src/engine/service.js';

const TABLES_URL = '/play/api/tables';
const ACTION_URL = '/play/api/tables/action';

async function setup(t) {
  const app = await startApp();
  const engine = engineFor(app);
  t.after(async () => { engine.close(); await app.close(); });

  async function member(id, plays = true) {
    const { rows: [user] } = await app.db.query(
      'INSERT INTO users (email, name) VALUES ($1, $2) RETURNING id',
      [`${id}@example.test`, id],
    );
    if (plays) {
      await app.db.query('INSERT INTO players (id, name, user_id) VALUES ($1, $1, $2)', [id, user.id]);
    }
    const client = app.client();
    client.jar.set(SESSION_COOKIE, await createSession(app.db, user.id));
    return client;
  }

  return { app, engine, member };
}

test('HTTP /play/api/tables enforces auth, player check, demo guard, origin check, and validates hall place', async (t) => {
  const { app, member } = await setup(t);
  const ada = await member('ada');
  const guest = await member('guest', false);

  // Auth & player & demo checks
  assert.equal((await app.client().get(`${TABLES_URL}?place=hall/tavern`)).status, 401);
  assert.equal((await guest.get(`${TABLES_URL}?place=hall/tavern`)).status, 403);
  assert.equal((await ada.get(`${TABLES_URL}?place=hall/tavern&demo=1`)).status, 403);
  assert.equal((await ada.post(`${ACTION_URL}?demo=1`, { place: 'hall/tavern', tableId: 'tavern:poker-1', action: 'sit' })).status, 403);
  assert.equal(
    (await ada.request('POST', ACTION_URL, {
      body: { place: 'hall/tavern', tableId: 'tavern:poker-1', action: 'sit' },
      headers: { Origin: 'https://evil.example' },
    })).status,
    403,
  );

  // Invalid place & unknown table return structured { ok: false, code, error }
  const badPlace = await ada.get(`${TABLES_URL}?place=village`);
  assert.equal(badPlace.status, 400);
  assert.equal(badPlace.data.ok, false);
  assert.equal(badPlace.data.code, 'invalid_place');

  const badTable = await ada.post(ACTION_URL, { place: 'hall/tavern', tableId: 'nope', action: 'sit' });
  assert.equal(badTable.status, 404);
  assert.equal(badTable.data.ok, false);
  assert.equal(badTable.data.code, 'table_not_found');

  // Valid hall returns all 4 game types from hallTables catalog
  const res = await ada.get(`${TABLES_URL}?place=hall/tavern`);
  assert.equal(res.status, 200);
  assert.equal(res.data.ok, true);
  assert.equal(res.data.place, 'hall/tavern');
  assert.deepEqual([...new Set(res.data.tables.map((x) => x.game))].sort(), ['checkers', 'chess', 'liars-dice', 'poker']);
});

test('multi-user HTTP privacy: Poker hole cards and Liar\'s Dice cups never leak to opponents or spectators', async (t) => {
  const { engine, member } = await setup(t);
  const alice = await member('alice');
  const bob = await member('bob');
  const spectator = await member('cleo');
  const place = 'hall/tavern';
  const beforeVersion = await engine.game.version();

  // --- POKER PRIVACY ---
  assert.equal((await alice.post(ACTION_URL, { place, tableId: 'tavern:poker-1', action: 'sit' })).status, 200);
  const bobSit = await bob.post(ACTION_URL, { place, tableId: 'tavern:poker-1', action: 'sit' });
  assert.equal(bobSit.status, 200);
  assert.equal(bobSit.data.table.state.phase, 'preflop');

  const [aPoll, bPoll, sPoll] = await Promise.all([
    alice.get(`${TABLES_URL}?place=${place}`),
    bob.get(`${TABLES_URL}?place=${place}`),
    spectator.get(`${TABLES_URL}?place=${place}`),
  ]);
  const aPoker = aPoll.data.tables.find((x) => x.id === 'tavern:poker-1').state;
  const bPoker = bPoll.data.tables.find((x) => x.id === 'tavern:poker-1').state;
  const sPoker = sPoll.data.tables.find((x) => x.id === 'tavern:poker-1').state;

  assert.equal(aPoker.seats[0].holeCards.length, 2);
  assert.equal(aPoker.seats[1].holeCards, null);
  assert.equal(bPoker.seats[0].holeCards, null);
  assert.equal(bPoker.seats[1].holeCards.length, 2);
  assert.equal(sPoker.seats[0].holeCards, null);
  assert.equal(sPoker.seats[1].holeCards, null);
  assert.equal('deck' in sPoker, false);

  // --- LIAR'S DICE PRIVACY ---
  // Sitting at dice auto-stands players from poker cleanly!
  await alice.post(ACTION_URL, { place, tableId: 'tavern:dice-1', action: 'sit' });
  await bob.post(ACTION_URL, { place, tableId: 'tavern:dice-1', action: 'sit' });

  const [aPoll2, bPoll2, sPoll2] = await Promise.all([
    alice.get(`${TABLES_URL}?place=${place}`),
    bob.get(`${TABLES_URL}?place=${place}`),
    spectator.get(`${TABLES_URL}?place=${place}`),
  ]);
  const aDice = aPoll2.data.tables.find((x) => x.id === 'tavern:dice-1').state;
  const bDice = bPoll2.data.tables.find((x) => x.id === 'tavern:dice-1').state;
  const sDice = sPoll2.data.tables.find((x) => x.id === 'tavern:dice-1').state;

  assert.equal(aDice.phase, 'bidding');
  assert.equal(aDice.seats[0].dice.length, 5);
  assert.equal(aDice.seats[1].dice, null);
  assert.equal(bDice.seats[0].dice, null);
  assert.equal(bDice.seats[1].dice.length, 5);
  assert.equal(sDice.seats[0].dice, null);
  assert.equal(sDice.seats[1].dice, null);

  // Verify ZERO LP / ZERO persistent game mutation
  assert.equal(await engine.game.version(), beforeVersion);
});

test('presence leave cleanup (onPlayerLeave) folds active poker hand & removes player without hanging', async (t) => {
  const { engine, member } = await setup(t);
  const alice = await member('alice');
  const bob = await member('bob');
  const place = 'hall/tavern-1';

  await alice.post(ACTION_URL, { place, tableId: 'tavern-1:poker-1', action: 'sit' });
  const started = await bob.post(ACTION_URL, { place, tableId: 'tavern-1:poker-1', action: 'sit' });
  assert.equal(started.data.table.state.phase, 'preflop');

  // Alice disconnects / leaves the hall -> immediately folds & frees seat!
  const cleaned = engine.tables.onPlayerLeave('alice', place);
  assert.equal(cleaned, true);

  const bobView = await bob.get(`${TABLES_URL}?place=${place}`);
  const poker = bobView.data.tables.find((x) => x.id === 'tavern-1:poker-1');
  assert.equal(poker.state.phase, 'showdown');
  assert.equal(poker.state.seats[0], null);
  assert.equal(poker.state.seats[1].chips, 1010); // Bob won Alice's 10 SB!
  assert.equal(bobView.data.stats.wins, 1);
  assert.equal(bobView.data.stats.handsPlayed, 1);
});

test('House Bot works via HTTP for all 4 games and clears when last human leaves; custom catalog injection works', async (t) => {
  const { engine, member } = await setup(t);
  const alice = await member('alice');
  const place = 'hall/tavern';

  // Play all 4 games solo with add_bot + remove_bot
  for (const [tableId, playAction] of [
    ['tavern:poker-1', { action: 'fold' }],
    ['tavern:chess-1', { action: 'move', from: 'e2', to: 'e4' }],
    ['tavern:checkers-1', { action: 'move', from: [5, 0], to: [4, 1] }],
    ['tavern:dice-1', { action: 'bid', quantity: 1, face: 2 }],
  ]) {
    const sit = await alice.post(ACTION_URL, { place, tableId, action: 'sit' });
    assert.equal(sit.status, 200);
    const bot = await alice.post(ACTION_URL, { place, tableId, action: 'add_bot' });
    assert.equal(bot.status, 200);
    assert.equal(bot.data.table.hasBot, true);

    const moved = await alice.post(ACTION_URL, { place, tableId, ...playAction });
    assert.equal(moved.status, 200);

    const removed = await alice.post(ACTION_URL, { place, tableId, action: 'remove_bot' });
    assert.equal(removed.status, 200);
    assert.equal(removed.data.table.hasBot, false);

    // Re-add bot then stand -> bot auto-cleared so empty table has 0 seats occupied
    await alice.post(ACTION_URL, { place, tableId, action: 'add_bot' });
    const stood = await alice.post(ACTION_URL, { place, tableId, action: 'stand' });
    assert.equal(stood.status, 200);
    assert.equal(stood.data.table.occupiedSeats, 0);
  }

  // Verify injected catalog (for PR 2 hallTables integration)
  engine.tables.setCatalog((p) => (p === 'hall/custom-parlour'
    ? [{ id: 'parlour-chess', game: 'chess', label: 'Royal Parlour Chess' }]
    : null));
  const custom = await alice.get(`${TABLES_URL}?place=hall/custom-parlour`);
  assert.equal(custom.status, 200);
  assert.equal(custom.data.tables.length, 1);
  assert.equal(custom.data.tables[0].id, 'parlour-chess');

  const unknown = await alice.get(`${TABLES_URL}?place=hall/does-not-exist`);
  assert.equal(unknown.status, 404);
});

test('joining a full table with a House Bot in waiting/finished evicts the bot for the human; guild & library halls have default tables', async (t) => {
  const { member } = await setup(t);
  const alice = await member('alice');
  const bob = await member('bob');

  const guild = await alice.get(`${TABLES_URL}?place=hall/guild`);
  const library = await alice.get(`${TABLES_URL}?place=hall/library`);
  assert.equal(guild.status, 200);
  assert.equal(library.status, 200);
  assert.equal(guild.data.tables.length, 5);
  assert.equal(library.data.tables.length, 5);

  // Alice sits at chess, adds bot, resigns (phase = finished), then Bob sits -> bot evicted cleanly & new match starts!
  await alice.post(ACTION_URL, { place: 'hall/guild', tableId: 'guild:chess-1', action: 'sit' });
  await alice.post(ACTION_URL, { place: 'hall/guild', tableId: 'guild:chess-1', action: 'add_bot' });
  await alice.post(ACTION_URL, { place: 'hall/guild', tableId: 'guild:chess-1', action: 'resign' });

  const bobSit = await bob.post(ACTION_URL, { place: 'hall/guild', tableId: 'guild:chess-1', action: 'sit' });
  assert.equal(bobSit.status, 200);
  assert.equal(bobSit.data.table.hasBot, false);
  assert.equal(bobSit.data.table.state.phase, 'playing');
  assert.deepEqual(bobSit.data.table.state.seats.map((s) => s.id).sort(), ['alice', 'bob']);
});
