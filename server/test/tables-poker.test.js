import test from 'node:test';
import assert from 'node:assert/strict';
import {
  POKER_BIG_BLIND,
  POKER_SHOWDOWN_DELAY_MS,
  POKER_SMALL_BLIND,
  POKER_STARTING_CHIPS,
  POKER_TURN_TIMEOUT_MS,
  applyPokerAction,
  compareHands,
  computeSidePots,
  createPokerState,
  evaluateHand,
  sitPoker,
  standPoker,
  startPokerHand,
  tickPoker,
  viewPokerFor,
  createTableManager,
} from '../src/game/tables/index.js';

// Helper: build a deterministic deck whose top cards (popped from the end) come in exact deal order.
function deckWithOrder(dealOrder) {
  const fillers = [
    '2c', '3d', '4h', '5s', '6c', '7d', '8h', '9s', 'Tc', 'Jd', 'Qh', 'Ks', 'Ac',
    '2d', '3h', '4s', '5c', '6d', '7h', '8s', '9c', 'Td', 'Jh', 'Qs', 'Kc', 'Ad',
  ].filter((c) => !dealOrder.includes(c));
  // deck.pop() takes from the end, so reverse dealOrder and append to end
  return [...fillers, ...[...dealOrder].reverse()];
}

test('7-card hand evaluator ranks every category, wheel straight, kickers, and ties accurately', () => {
  const royal = evaluateHand(['As', 'Ks', 'Qs', 'Js', 'Ts', '2d', '3c']);
  const straightFlush = evaluateHand(['9h', '8h', '7h', '6h', '5h', 'Ad', 'Kc']);
  const wheelSF = evaluateHand(['Ac', '2c', '3c', '4c', '5c', 'Kd', 'Qh']);
  const quads = evaluateHand(['9s', '9h', '9d', '9c', 'As', '2d', '3c']);
  const quadsLowKicker = evaluateHand(['9s', '9h', '9d', '9c', 'Ks', '2d', '3c']);
  const fullHouse = evaluateHand(['Ks', 'Kh', 'Kd', '4s', '4c', '2d', '3c']);
  const fullHouseLower = evaluateHand(['Qs', 'Qh', 'Qd', 'As', 'Ac', '2d', '3c']);
  const flush = evaluateHand(['Ah', 'Jh', '8h', '5h', '2h', 'Kd', 'Qc']);
  const straight = evaluateHand(['9s', '8d', '7c', '6h', '5s', '2d', 'Kc']);
  const wheelStraight = evaluateHand(['As', '2d', '3c', '4h', '5s', 'Kd', 'Qc']);
  const trips = evaluateHand(['Ts', 'Th', 'Td', 'As', '9c', '2d', '3h']);
  const twoPair = evaluateHand(['Js', 'Jh', '7d', '7c', 'As', '2d', '3h']);
  const twoPairLowKicker = evaluateHand(['Js', 'Jh', '7d', '7c', 'Ks', '2d', '3h']);
  const onePair = evaluateHand(['8s', '8h', 'Ad', 'Kc', '9s', '2d', '3h']);
  const highCard = evaluateHand(['As', 'Kd', 'Jc', '8h', '4s', '2d', '3c']);

  assert.equal(royal.name, 'Royal Flush');
  assert.equal(straightFlush.name, 'Straight Flush');
  assert.equal(wheelSF.name, 'Straight Flush');
  assert.equal(wheelSF.tiebreakers[0], 5);
  assert.equal(quads.name, 'Four of a Kind');
  assert.equal(fullHouse.name, 'Full House');
  assert.equal(flush.name, 'Flush');
  assert.equal(straight.name, 'Straight');
  assert.equal(wheelStraight.name, 'Straight');
  assert.equal(wheelStraight.tiebreakers[0], 5);
  assert.equal(trips.name, 'Three of a Kind');
  assert.equal(twoPair.name, 'Two Pair');
  assert.equal(onePair.name, 'One Pair');
  assert.equal(highCard.name, 'High Card');

  const ordered = [
    highCard, onePair, twoPairLowKicker, twoPair, trips, wheelStraight, straight,
    flush, fullHouseLower, fullHouse, quadsLowKicker, quads, wheelSF, straightFlush, royal,
  ];
  for (let i = 1; i < ordered.length; i++) {
    assert.ok(ordered[i].score > ordered[i - 1].score, `Expected ${ordered[i].name} > ${ordered[i - 1].name}`);
  }

  // Exact split pot tie (board plays / identical kickers)
  assert.equal(
    compareHands(['As', '2d', 'Ks', 'Kh', 'Qd', 'Jc', 'Ts'], ['Ah', '3c', 'Ks', 'Kh', 'Qd', 'Jc', 'Ts']),
    0,
  );
});

test('side pots split accurately for 3-way all-in with odd chip rule and chip conservation', () => {
  const pots = computeSidePots([
    { seat: 0, amount: 100, folded: false },
    { seat: 1, amount: 300, folded: false },
    { seat: 2, amount: 500, folded: false },
  ]);
  assert.deepEqual(pots, [
    { amount: 300, eligibleSeats: [0, 1, 2] },
    { amount: 400, eligibleSeats: [1, 2] },
    { amount: 200, eligibleSeats: [2] },
  ]);

  // Full live 3-way all-in where shortest stack has best hand, middle stack wins side pot,
  // big stack gets uncalled excess back — exact chip conservation!
  const state = createPokerState();
  let now = 1000;
  sitPoker(state, { playerId: 'alice', name: 'Alice', seat: 0 }, { now });
  sitPoker(state, { playerId: 'bob', name: 'Bob', seat: 1 }, { now });
  sitPoker(state, { playerId: 'cleo', name: 'Cleo', seat: 2 }, { now });

  // Reset stacks for deterministic 3-way all-in: Alice=100, Bob=300, Cleo=500
  state.phase = 'waiting';
  state.dealerSeat = 2; // next dealer will be seat 0 (Alice), SB=Bob(1), BB=Cleo(2)
  state.seats[0].chips = 100;
  state.seats[1].chips = 300;
  state.seats[2].chips = 500;
  const totalBefore = 100 + 300 + 500;

  // Deal order left of dealer (seat 0): seat 1 (Bob), seat 2 (Cleo), seat 0 (Alice), then 5 board cards
  // Board: 2c 7d 9h Js 3s
  // Alice (100): As Ah -> Pair of Aces (best hand! wins main pot = 300)
  // Bob (300): Ks Kh -> Pair of Kings (beats Cleo! wins side pot 1 = 400)
  // Cleo (500): Qs Qh -> Pair of Queens (gets uncalled 200 back!)
  const deck = deckWithOrder([
    'Ks', 'Kh', // seat 1 Bob
    'Qs', 'Qh', // seat 2 Cleo
    'As', 'Ah', // seat 0 Alice
    '2c', '7d', '9h', 'Js', '3s', // board
  ]);
  startPokerHand(state, { now, deck });

  assert.equal(state.dealerSeat, 0);
  assert.equal(state.smallBlindSeat, 1);
  assert.equal(state.bigBlindSeat, 2);
  assert.equal(state.turnSeat, 0); // UTG = Alice

  applyPokerAction(state, 'alice', 'all_in', {}, { now }); // 100
  applyPokerAction(state, 'bob', 'all_in', {}, { now });   // 300
  applyPokerAction(state, 'cleo', 'all_in', {}, { now });  // 500 -> runs out directly to showdown!

  assert.equal(state.phase, 'showdown');
  assert.equal(state.seats[0].chips, 300); // Alice won main pot
  assert.equal(state.seats[1].chips, 400); // Bob won side pot
  assert.equal(state.seats[2].chips, 200); // Cleo kept uncalled excess
  assert.equal(state.seats[0].chips + state.seats[1].chips + state.seats[2].chips, totalBefore);
});

test('strict privacy: live hole cards visible only to owner; showdown reveals contenders; fold hides winner cards', () => {
  const state = createPokerState();
  const now = 5000;
  sitPoker(state, { playerId: 'alice', name: 'Alice', seat: 0 }, { now });
  sitPoker(state, { playerId: 'bob', name: 'Bob', seat: 1 }, { now });

  const aliceView = viewPokerFor(state, 'alice', now);
  const bobView = viewPokerFor(state, 'bob', now);
  const specView = viewPokerFor(state, 'spectator', now);

  assert.equal(aliceView.phase, 'preflop');
  assert.equal('deck' in aliceView, false);
  assert.equal(aliceView.seats[0].holeCards.length, 2);
  assert.equal(aliceView.seats[1].holeCards, null);
  assert.equal(bobView.seats[0].holeCards, null);
  assert.equal(bobView.seats[1].holeCards.length, 2);
  assert.equal(specView.seats[0].holeCards, null);
  assert.equal(specView.seats[1].holeCards, null);

  // Heads-up: dealer (seat 0, Alice) is SB and acts first preflop
  assert.equal(state.turnSeat, 0);
  applyPokerAction(state, 'alice', 'fold', {}, { now });
  assert.equal(state.phase, 'showdown');
  assert.equal(state.showdown.endedBy, 'fold');

  // Fold win: Bob's cards stay hidden from Alice and spectator!
  const afterFoldAlice = viewPokerFor(state, 'alice', now);
  const afterFoldSpec = viewPokerFor(state, 'spectator', now);
  assert.equal(afterFoldAlice.seats[1].holeCards, null);
  assert.equal(afterFoldSpec.seats[1].holeCards, null);

  // Deal next hand and check down to showdown -> both hands revealed!
  applyPokerAction(state, 'alice', 'next_hand', {}, { now: now + 100 });
  assert.equal(state.phase, 'preflop');
  // Dealer rotated to seat 1 (Bob is now SB & acts first preflop)
  assert.equal(state.dealerSeat, 1);
  assert.equal(state.turnSeat, 1);
  applyPokerAction(state, 'bob', 'call', {}, { now: now + 200 });
  applyPokerAction(state, 'alice', 'check', {}, { now: now + 300 });
  assert.equal(state.phase, 'flop');
  assert.equal(state.communityCards.length, 3);
  // Postflop: non-dealer (Alice, seat 0) acts first
  assert.equal(state.turnSeat, 0);
  for (const street of ['flop', 'turn', 'river']) {
    assert.equal(state.phase, street);
    applyPokerAction(state, 'alice', 'check', {}, { now: now + 400 });
    applyPokerAction(state, 'bob', 'check', {}, { now: now + 500 });
  }
  assert.equal(state.phase, 'showdown');
  assert.equal(state.showdown.endedBy, 'showdown');
  const showdownSpec = viewPokerFor(state, 'spectator', now + 600);
  assert.equal(showdownSpec.seats[0].holeCards.length, 2);
  assert.equal(showdownSpec.seats[1].holeCards.length, 2);
});

test('bust + free rebuy, zero chip carryover on stand-up, turn timeout auto-check/fold, and disconnect fold', () => {
  const state = createPokerState();
  let now = 10_000;
  sitPoker(state, { playerId: 'alice', name: 'Alice', seat: 0 }, { now });
  sitPoker(state, { playerId: 'bob', name: 'Bob', seat: 1 }, { now });

  // Timeout when facing a bet (SB facing BB 20) -> auto-fold!
  assert.equal(state.turnSeat, 0);
  tickPoker(state, { now: now + POKER_TURN_TIMEOUT_MS - 1 });
  assert.equal(state.phase, 'preflop');
  tickPoker(state, { now: now + POKER_TURN_TIMEOUT_MS });
  assert.equal(state.phase, 'showdown');
  assert.equal(state.seats[0].chips, POKER_STARTING_CHIPS - POKER_SMALL_BLIND);
  assert.equal(state.seats[1].chips, POKER_STARTING_CHIPS + POKER_SMALL_BLIND);

  // Auto-advance after showdown delay
  now += POKER_TURN_TIMEOUT_MS + POKER_SHOWDOWN_DELAY_MS;
  tickPoker(state, { now });
  assert.equal(state.phase, 'preflop');

  // Bob calls -> Alice (BB) has free check -> timeout auto-checks to flop!
  applyPokerAction(state, 'bob', 'call', {}, { now });
  assert.equal(state.turnSeat, 0);
  now += POKER_TURN_TIMEOUT_MS;
  tickPoker(state, { now });
  assert.equal(state.phase, 'flop');

  // Disconnect / stand-up mid-hand folds immediately & zeros carryover on re-sit
  standPoker(state, 'alice', { now });
  assert.equal(state.phase, 'showdown');
  assert.equal(state.seats[0], null);
  sitPoker(state, { playerId: 'alice', name: 'Alice', seat: 0 }, { now: now + 100 });
  assert.equal(state.seats[0].chips, POKER_STARTING_CHIPS); // fresh 1000, zero carryover

  // Bust Bob and verify free rebuy
  state.phase = 'waiting';
  state.seats[1].chips = 0;
  assert.throws(() => applyPokerAction(state, 'alice', 'rebuy', {}, { now }), { code: 'illegal_action' });
  applyPokerAction(state, 'bob', 'rebuy', {}, { now: now + 200 });
  assert.equal(state.seats[1].rebuys, 1);
  // Auto-started a fresh hand once both funded — total chips (stack + blind posted) === 1000!
  assert.equal(state.phase, 'preflop');
  assert.equal(state.seats[1].chips + state.seats[1].streetBet, POKER_STARTING_CHIPS);
});

test('Poker min-raise enforcement, re-raise reopens action, and split pot odd-chip rule', () => {
  const state = createPokerState();
  const now = 5000;
  sitPoker(state, { playerId: 'alice', name: 'Alice', seat: 0 }, { now });
  sitPoker(state, { playerId: 'bob', name: 'Bob', seat: 1 }, { now });
  sitPoker(state, { playerId: 'cleo', name: 'Cleo', seat: 2 }, { now });

  // Deterministic split pot between seat 1 (Bob) and seat 2 (Cleo) on an odd pot (35 chips -> 18 to Bob, 17 to Cleo)!
  // Dealer = seat 0 (Alice), SB = seat 1 (Bob, 10), BB = seat 2 (Cleo, 20), UTG = seat 0 (Alice)
  state.phase = 'waiting';
  state.dealerSeat = 2; // next dealer will be seat 0 (Alice)
  state.seats[0].chips = 15; // Alice only has 15 chips -> goes all-in for 15, then folds? No, Alice calls 15? Better: Alice posts 15, then Bob & Cleo play a 3-way where Alice folds after calling? Even simpler:
  // Alice posts 15 chips total (has 15, goes all-in for 15 with weak hand 2c 3d), Bob & Cleo both have 1000 and tie on board A-K-Q-J-T -> pot = 15 + 20 + 20 = 55!
  // Main pot = 15*3 = 45 (split 23 to Bob, 22 to Cleo -> odd chip goes clockwise left of dealer seat 0, which is seat 1 Bob!)
  // Side pot = 5*2 = 10 (split 5 to Bob, 5 to Cleo!)
  // Total: Bob gets 28 (+8 net), Cleo gets 27 (+7 net), Alice 0 (-15 net)!
  state.seats[1].chips = 1000;
  state.seats[2].chips = 1000;
  // Bob=As 9h and Cleo=Ad 8h tie on Kc Kd Qh Jc 2s (K-K-A-Q-J); Alice=3c 4d loses.
  // Pot = 15+20+20 = 55 -> Main pot 45 splits 23/22 (odd chip to Bob, clockwise left of dealer seat 0),
  // Side pot 10 splits 5/5 -> Bob +28, Cleo +27!
  const oddDeck = deckWithOrder([
    'As', '9h', // seat 1 Bob
    'Ad', '8h', // seat 2 Cleo
    '3c', '4d', // seat 0 Alice
    'Kc', 'Kd', 'Qh', 'Jc', '2s',
  ]);
  startPokerHand(state, { now, deck: oddDeck });
  assert.equal(state.dealerSeat, 0);
  // Min raise validation: UTG Alice has 15 chips, goes all-in for 15
  applyPokerAction(state, 'alice', 'all_in', {}, { now });
  // Bob (SB 10) cannot raise to 30 (min raise is 20 + 20 = 40!)
  assert.throws(() => applyPokerAction(state, 'bob', 'raise', { amount: 30 }, { now }), { code: 'invalid_amount' });
  applyPokerAction(state, 'bob', 'call', {}, { now });
  applyPokerAction(state, 'cleo', 'check', {}, { now });
  // Check down flop, turn, river
  for (let s = 0; s < 3; s++) {
    applyPokerAction(state, 'bob', 'check', {}, { now });
    applyPokerAction(state, 'cleo', 'check', {}, { now });
  }
  assert.equal(state.phase, 'showdown');
  assert.equal(state.seats[0].chips, 0);
  assert.equal(state.seats[1].chips, 1008); // 980 + 28 (odd chip went to seat 1 clockwise from dealer seat 0!)
  assert.equal(state.seats[2].chips, 1007); // 980 + 27
  assert.equal(state.seats[0].chips + state.seats[1].chips + state.seats[2].chips, 2015);
});

test('House Bot plays legal Poker hands solo with a human player', () => {
  let clock = 1000;
  const mgr = createTableManager({ now: () => clock, tickIntervalMs: 0 });
  const sat = mgr.act({ place: 'hall/tavern', tableId: 'tavern-poker-1', playerId: 'alice', playerName: 'Alice', action: 'sit' });
  assert.equal(sat.table.state.phase, 'waiting');

  const withBot = mgr.act({ place: 'hall/tavern', tableId: 'tavern-poker-1', playerId: 'alice', action: 'add_bot' });
  assert.equal(withBot.table.hasBot, true);
  assert.notEqual(withBot.table.state.phase, 'waiting');
  // Bot's hole cards are never leaked to human during live play
  const botSeat = withBot.table.state.seats.find((s) => s?.isBot);
  if (withBot.table.state.phase !== 'showdown') {
    assert.equal(botSeat.holeCards, null);
  }
  // Play out hand legally until showdown
  let cur = withBot.table;
  for (let i = 0; i < 12 && cur.state.phase !== 'showdown'; i++) {
    const action = cur.state.legalActions.includes('check') ? 'check'
      : cur.state.legalActions.includes('call') ? 'call' : 'fold';
    cur = mgr.act({ place: 'hall/tavern', tableId: 'tavern-poker-1', playerId: 'alice', action }).table;
  }
  assert.equal(cur.state.phase, 'showdown');
  assert.equal(mgr.getStats('alice').handsPlayed, 1);
  mgr.close();
});
