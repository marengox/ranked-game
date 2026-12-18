import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LIARS_DICE_REVEAL_DELAY_MS,
  LIARS_DICE_STARTING_DICE,
  LIARS_DICE_TURN_TIMEOUT_MS,
  applyLiarsDiceAction,
  createLiarsDiceState,
  sitLiarsDice,
  standLiarsDice,
  startLiarsDiceRound,
  tickLiarsDice,
  viewLiarsDiceFor,
  createTableManager,
} from '../src/game/tables/index.js';

test('Liar\'s Dice strict privacy during bidding, wild 1s counting, reveal, and die loss', () => {
  const state = createLiarsDiceState();
  let now = 1000;
  sitLiarsDice(state, { playerId: 'alice', name: 'Alice', seat: 0 }, { now });
  sitLiarsDice(state, { playerId: 'bob', name: 'Bob', seat: 1 }, { now });

  // Override deterministic rolls for exact wild-1 verification:
  // Alice: [1, 1, 4, 5, 6] (2 wild 1s + 1 four = 3 fours)
  // Bob:   [2, 3, 4, 4, 6] (2 fours)
  // Total fours (with wild 1s) = 5!
  startLiarsDiceRound(state, { now, rolls: { 0: [1, 1, 4, 5, 6], 1: [2, 3, 4, 4, 6] } });
  assert.equal(state.phase, 'bidding');
  assert.equal(state.seats[0].diceCount, LIARS_DICE_STARTING_DICE);
  assert.equal(state.seats[1].diceCount, LIARS_DICE_STARTING_DICE);

  // Privacy check during active bidding
  const aView = viewLiarsDiceFor(state, 'alice', now);
  const bView = viewLiarsDiceFor(state, 'bob', now);
  const sView = viewLiarsDiceFor(state, 'spectator', now);
  assert.deepEqual(aView.seats[0].dice, [1, 1, 4, 5, 6]);
  assert.equal(aView.seats[1].dice, null);
  assert.equal(aView.seats[1].diceCount, 5);
  assert.equal(bView.seats[0].dice, null);
  assert.deepEqual(bView.seats[1].dice, [2, 3, 4, 4, 6]);
  assert.equal(sView.seats[0].dice, null);
  assert.equal(sView.seats[1].dice, null);

  // Cannot call liar before first bid, cannot bid on face 1
  assert.throws(() => applyLiarsDiceAction(state, 'alice', 'call_liar', {}, { now }), { code: 'illegal_action' });
  assert.throws(() => applyLiarsDiceAction(state, 'alice', 'bid', { quantity: 2, face: 1 }, { now }), { code: 'invalid_bid' });

  // Alice bids 5x 4s; Bob cannot bid 5x 3s (lower face) or 4x 6s (lower quantity)
  applyLiarsDiceAction(state, 'alice', 'bid', { quantity: 5, face: 4 }, { now });
  assert.throws(() => applyLiarsDiceAction(state, 'bob', 'bid', { quantity: 5, face: 3 }, { now }), { code: 'invalid_bid' });
  assert.throws(() => applyLiarsDiceAction(state, 'bob', 'bid', { quantity: 4, face: 6 }, { now }), { code: 'invalid_bid' });

  // Bob calls liar! Actual count is 3 exact 4s + 2 wild 1s = 5 >= 5 -> Bid GOOD, caller (Bob) loses 1 die!
  applyLiarsDiceAction(state, 'bob', 'call_liar', {}, { now });
  assert.equal(state.phase, 'reveal');
  assert.equal(state.reveal.exactFaceCount, 3);
  assert.equal(state.reveal.wildCount, 2);
  assert.equal(state.reveal.actualCount, 5);
  assert.equal(state.reveal.bidSucceeded, true);
  assert.equal(state.reveal.loserId, 'bob');
  assert.equal(state.seats[1].diceCount, 4);
  assert.equal(state.seats[0].diceCount, 5);

  // Reveal exposes all cups even to spectators!
  const revealSpec = viewLiarsDiceFor(state, 'spectator', now);
  assert.deepEqual(revealSpec.reveal.cups[0], [1, 1, 4, 5, 6]);
  assert.deepEqual(revealSpec.reveal.cups[1], [2, 3, 4, 4, 6]);
  assert.deepEqual(revealSpec.seats[0].dice, [1, 1, 4, 5, 6]);
  assert.deepEqual(revealSpec.seats[1].dice, [2, 3, 4, 4, 6]);

  // Auto-advance to next round after reveal delay
  now += LIARS_DICE_REVEAL_DELAY_MS;
  tickLiarsDice(state, { now });
  assert.equal(state.phase, 'bidding');
  assert.equal(state.turnSeat, 1); // Loser starts next round
});

test('Liar\'s Dice bidder loses die on bluff, elimination ends match, timeout auto-calls liar, and depart cleanup', () => {
  const state = createLiarsDiceState();
  let now = 2000;
  sitLiarsDice(state, { playerId: 'alice', name: 'Alice', seat: 0 }, { now });
  sitLiarsDice(state, { playerId: 'bob', name: 'Bob', seat: 1 }, { now });
  sitLiarsDice(state, { playerId: 'cleo', name: 'Cleo', seat: 2 }, { now });

  // Set Alice to 1 die left so losing eliminates her
  state.seats[0].diceCount = 1;
  state.seats[1].diceCount = 1;
  state.seats[2].diceCount = 2;
  startLiarsDiceRound(state, { now, rolls: { 0: [2], 1: [3], 2: [4, 5] } });

  // Opening bid timeout (no bid yet) auto-opens with 1x 2s so table never hangs
  now += LIARS_DICE_TURN_TIMEOUT_MS;
  tickLiarsDice(state, { now });
  assert.deepEqual({ q: state.currentBid.quantity, f: state.currentBid.face }, { q: 1, f: 2 });
  assert.equal(state.turnSeat, 1);

  // Reset round for bluff + call_liar timeout check
  startLiarsDiceRound(state, { now, rolls: { 0: [2], 1: [3], 2: [4, 5] } });
  // Alice bluffs 3x 6s (actual = 0)
  applyLiarsDiceAction(state, 'alice', 'bid', { quantity: 3, face: 6 }, { now });
  // Bob times out after 30s -> auto-calls liar! Alice loses her last die and is eliminated!
  now += LIARS_DICE_TURN_TIMEOUT_MS;
  tickLiarsDice(state, { now });
  assert.equal(state.phase, 'reveal');
  assert.equal(state.reveal.bidSucceeded, false);
  assert.equal(state.reveal.loserId, 'alice');
  assert.equal(state.reveal.eliminated, true);
  assert.equal(state.seats[0].eliminated, true);
  assert.equal(state.seats[0].diceCount, 0);

  // Next round starts without Alice; Bob bluffs and Cleo calls -> Bob eliminated -> Cleo wins match!
  applyLiarsDiceAction(state, 'bob', 'next_round', {}, { now });
  assert.equal(state.turnSeat, 1); // Next active seat clockwise after eliminated Alice
  startLiarsDiceRound(state, { now, rolls: { 1: [2], 2: [3, 4] } });
  applyLiarsDiceAction(state, 'bob', 'bid', { quantity: 3, face: 6 }, { now });
  applyLiarsDiceAction(state, 'cleo', 'call_liar', {}, { now });
  assert.equal(state.phase, 'finished');
  assert.equal(state.result.winnerId, 'cleo');

  // Rematch resets everyone to 5 dice
  applyLiarsDiceAction(state, 'alice', 'rematch', {}, { now });
  assert.equal(state.phase, 'bidding');
  assert.equal(state.seats[0].diceCount, 5);
  assert.equal(state.seats[1].diceCount, 5);
  assert.equal(state.seats[2].diceCount, 5);

  // Current bidder departs mid-round -> cleanly re-rolls for remaining players without hanging!
  applyLiarsDiceAction(state, 'alice', 'bid', { quantity: 2, face: 3 }, { now });
  standLiarsDice(state, 'alice', { now });
  assert.equal(state.phase, 'bidding');
  assert.equal(state.currentBid, null);
  assert.equal(state.seats[0], null);
  assert.notEqual(state.turnSeat, null);
});

test('House Bot plays legal Liar\'s Dice rounds solo with a human player', () => {
  const mgr = createTableManager({ tickIntervalMs: 0 });
  mgr.act({ place: 'hall/tavern', tableId: 'tavern-dice-1', playerId: 'alice', action: 'sit' });
  const started = mgr.act({ place: 'hall/tavern', tableId: 'tavern-dice-1', playerId: 'alice', action: 'add_bot' }).table;
  assert.equal(started.state.phase, 'bidding');
  // Bot cup hidden during bidding
  const botSeat = started.state.seats.find((s) => s?.isBot);
  assert.equal(botSeat.dice, null);
  assert.equal(botSeat.diceCount, 5);

  // Human bids aggressively (9x 6s out of 10 dice) -> bot should call liar and enter reveal!
  const after = mgr.act({
    place: 'hall/tavern', tableId: 'tavern-dice-1', playerId: 'alice',
    action: 'bid', payload: { quantity: 9, face: 6 },
  }).table;
  assert.equal(after.state.phase, 'reveal');
  assert.equal(after.state.reveal.callerId, botSeat.id);
  mgr.close();
});
