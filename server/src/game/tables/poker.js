// Server-authoritative Texas Hold'em Poker engine (2-6 seats, 1000 table-only play chips, free rebuy,
// 10/20 blinds, side pots, 7-card best-5 evaluator, strict hole-card privacy, 30s turn timer).
// ZERO LP and ZERO persistent currency — chips exist strictly while seated at the table.
import { randomInt } from 'node:crypto';

export const POKER_STARTING_CHIPS = 1000;
export const POKER_SMALL_BLIND = 10;
export const POKER_BIG_BLIND = 20;
export const POKER_MIN_SEATS = 2;
export const POKER_MAX_SEATS = 6;
export const POKER_TURN_TIMEOUT_MS = 30_000;
export const POKER_SHOWDOWN_DELAY_MS = 8_000;

const SUITS = ['s', 'h', 'd', 'c'];
const RANKS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];
const RANK_TO_CHAR = {
  2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9',
  10: 'T', 11: 'J', 12: 'Q', 13: 'K', 14: 'A',
};
const CHAR_TO_RANK = Object.fromEntries(Object.entries(RANK_TO_CHAR).map(([r, c]) => [c, Number(r)]));

export const HAND_CATEGORIES = [
  'High Card',
  'One Pair',
  'Two Pair',
  'Three of a Kind',
  'Straight',
  'Flush',
  'Full House',
  'Four of a Kind',
  'Straight Flush',
];

function fail(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

export function parseCard(card) {
  if (typeof card === 'object' && card !== null && Number.isInteger(card.rank) && typeof card.suit === 'string') {
    return { rank: card.rank, suit: card.suit, code: `${RANK_TO_CHAR[card.rank]}${card.suit}` };
  }
  if (typeof card !== 'string' || card.length !== 2) {
    throw new Error(`Invalid card: ${card}`);
  }
  const rank = CHAR_TO_RANK[card[0].toUpperCase()];
  const suit = card[1].toLowerCase();
  if (!rank || !SUITS.includes(suit)) {
    throw new Error(`Invalid card: ${card}`);
  }
  return { rank, suit, code: `${RANK_TO_CHAR[rank]}${suit}` };
}

export function createDeck() {
  const deck = [];
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      deck.push(`${RANK_TO_CHAR[rank]}${suit}`);
    }
  }
  return deck;
}

export function shuffleDeck(deck, rng = null) {
  const arr = [...deck];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = rng ? Math.floor(rng() * (i + 1)) : randomInt(i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function encodeScore(category, tiebreakers) {
  let score = category;
  for (let i = 0; i < 5; i++) {
    score = score * 15 + (tiebreakers[i] ?? 0);
  }
  return score;
}

function evaluateFive(five) {
  const sorted = [...five].sort((a, b) => b.rank - a.rank);
  const ranks = sorted.map((c) => c.rank);
  const isFlush = sorted.every((c) => c.suit === sorted[0].suit);

  const counts = new Map();
  for (const r of ranks) counts.set(r, (counts.get(r) ?? 0) + 1);
  const groups = [...counts.entries()].sort((a, b) => (b[1] - a[1]) || (b[0] - a[0]));

  let straightHigh = 0;
  if (groups.length === 5) {
    if (ranks[0] - ranks[4] === 4) {
      straightHigh = ranks[0];
    } else if (ranks[0] === 14 && ranks[1] === 5 && ranks[2] === 4 && ranks[3] === 3 && ranks[4] === 2) {
      straightHigh = 5;
    }
  }

  let category;
  let tiebreakers;
  let name;
  let orderedCards = sorted;

  if (isFlush && straightHigh > 0) {
    category = 8;
    tiebreakers = [straightHigh, 0, 0, 0, 0];
    name = straightHigh === 14 ? 'Royal Flush' : 'Straight Flush';
    if (straightHigh === 5) orderedCards = [...sorted.slice(1), sorted[0]];
  } else if (groups[0][1] === 4) {
    category = 7;
    tiebreakers = [groups[0][0], groups[1][0], 0, 0, 0];
    name = 'Four of a Kind';
  } else if (groups[0][1] === 3 && groups[1][1] === 2) {
    category = 6;
    tiebreakers = [groups[0][0], groups[1][0], 0, 0, 0];
    name = 'Full House';
  } else if (isFlush) {
    category = 5;
    tiebreakers = ranks;
    name = 'Flush';
  } else if (straightHigh > 0) {
    category = 4;
    tiebreakers = [straightHigh, 0, 0, 0, 0];
    name = 'Straight';
    if (straightHigh === 5) orderedCards = [...sorted.slice(1), sorted[0]];
  } else if (groups[0][1] === 3) {
    category = 3;
    tiebreakers = [groups[0][0], groups[1][0], groups[2][0], 0, 0];
    name = 'Three of a Kind';
  } else if (groups[0][1] === 2 && groups[1][1] === 2) {
    category = 2;
    tiebreakers = [groups[0][0], groups[1][0], groups[2][0], 0, 0];
    name = 'Two Pair';
  } else if (groups[0][1] === 2) {
    category = 1;
    tiebreakers = [groups[0][0], groups[1][0], groups[2][0], groups[3][0], 0];
    name = 'One Pair';
  } else {
    category = 0;
    tiebreakers = ranks;
    name = 'High Card';
  }

  return {
    category,
    name,
    tiebreakers,
    score: encodeScore(category, tiebreakers),
    bestFive: orderedCards.map((c) => c.code),
  };
}

export function evaluateHand(cards) {
  if (!Array.isArray(cards) || cards.length < 5 || cards.length > 7) {
    throw new Error(`evaluateHand requires 5 to 7 cards, got ${cards?.length}`);
  }
  const parsed = cards.map(parseCard);
  const n = parsed.length;
  let best = null;
  for (let a = 0; a < n - 4; a++) {
    for (let b = a + 1; b < n - 3; b++) {
      for (let c = b + 1; c < n - 2; c++) {
        for (let d = c + 1; d < n - 1; d++) {
          for (let e = d + 1; e < n; e++) {
            const ev = evaluateFive([parsed[a], parsed[b], parsed[c], parsed[d], parsed[e]]);
            if (!best || ev.score > best.score) best = ev;
          }
        }
      }
    }
  }
  return best;
}

export function compareHands(cardsA, cardsB) {
  const a = evaluateHand(cardsA);
  const b = evaluateHand(cardsB);
  return Math.sign(a.score - b.score);
}

// Computes main and side pots from per-seat total hand contributions.
// entries: Array<{ seat: number, amount: number, folded: boolean }>
export function computeSidePots(entries) {
  const positive = entries.filter((e) => e.amount > 0);
  if (positive.length === 0) return [];
  const levels = [...new Set(positive.map((e) => e.amount))].sort((a, b) => a - b);
  const activeContenders = positive.filter((e) => !e.folded);
  const maxActiveContrib = activeContenders.reduce((m, e) => Math.max(m, e.amount), 0);
  const fallbackEligible = activeContenders
    .filter((e) => e.amount === maxActiveContrib)
    .map((e) => e.seat)
    .sort((a, b) => a - b);

  const rawPots = [];
  let prev = 0;
  for (const level of levels) {
    const slice = level - prev;
    const contributors = positive.filter((e) => e.amount >= level);
    const amount = slice * contributors.length;
    let eligible = contributors.filter((e) => !e.folded).map((e) => e.seat).sort((a, b) => a - b);
    if (eligible.length === 0) eligible = [...fallbackEligible];
    rawPots.push({ amount, eligibleSeats: eligible });
    prev = level;
  }

  // Merge adjacent pots with identical eligible seat sets
  const merged = [];
  for (const pot of rawPots) {
    const last = merged[merged.length - 1];
    if (last && last.eligibleSeats.length === pot.eligibleSeats.length
      && last.eligibleSeats.every((s, i) => s === pot.eligibleSeats[i])) {
      last.amount += pot.amount;
    } else {
      merged.push(pot);
    }
  }
  return merged;
}

function pushLog(state, message) {
  state.log.push(message);
  if (state.log.length > 16) state.log.splice(0, state.log.length - 16);
}

export function createPokerState({ maxSeats = POKER_MAX_SEATS } = {}) {
  const cap = Math.max(POKER_MIN_SEATS, Math.min(POKER_MAX_SEATS, maxSeats));
  return {
    game: 'poker',
    maxSeats: cap,
    phase: 'waiting', // waiting | preflop | flop | turn | river | showdown
    handNumber: 0,
    seats: Array.from({ length: cap }, () => null),
    dealerSeat: null,
    smallBlindSeat: null,
    bigBlindSeat: null,
    deck: [],
    communityCards: [],
    pot: 0,
    pots: [],
    currentBet: 0,
    minRaise: POKER_BIG_BLIND,
    turnSeat: null,
    turnDeadline: null,
    nextHandAt: null,
    handContributions: {}, // seatIndex -> { seat, playerId, name, amount, folded, holeCards }
    showdown: null,
    lastAction: null,
    log: [],
  };
}

function seatedPlayers(state) {
  return state.seats.filter(Boolean);
}

function fundedSeats(state) {
  return state.seats.filter((s) => s && s.chips > 0);
}

function nextSeatMatching(state, fromSeat, predicate) {
  const n = state.maxSeats;
  for (let offset = 1; offset <= n; offset++) {
    const idx = (fromSeat + offset) % n;
    const s = state.seats[idx];
    if (s && predicate(s, idx)) return idx;
  }
  return null;
}

function nonFoldedInHand(state) {
  return state.seats.filter((s) => s && s.inHand && !s.folded);
}

function activeCanAct(state) {
  return state.seats.filter((s) => s && s.inHand && !s.folded && !s.allIn);
}

function resetTurnTimer(state, now) {
  if (state.turnSeat !== null && isLivePhase(state.phase)) {
    state.turnDeadline = now + POKER_TURN_TIMEOUT_MS;
  } else {
    state.turnDeadline = null;
  }
}

function isLivePhase(phase) {
  return phase === 'preflop' || phase === 'flop' || phase === 'turn' || phase === 'river';
}

function currentPots(state) {
  const hasAllIn = state.seats.some((s) => s && s.inHand && !s.folded && s.allIn);
  if (!hasAllIn) {
    if (state.pot <= 0) return [];
    const eligibleSeats = state.seats.filter((s) => s && s.inHand && !s.folded).map((s) => s.seat);
    return [{ amount: state.pot, eligibleSeats }];
  }
  return computeSidePots(Object.values(state.handContributions));
}

function recordContribution(state, seatObj, delta) {
  if (delta <= 0) return;
  seatObj.chips -= delta;
  seatObj.streetBet += delta;
  seatObj.totalBet += delta;
  state.pot += delta;
  const entry = state.handContributions[seatObj.seat];
  if (entry) entry.amount += delta;
  if (seatObj.chips === 0) seatObj.allIn = true;
}

export function startPokerHand(state, { now = Date.now(), rng = null, deck = null } = {}) {
  const funded = fundedSeats(state);
  if (funded.length < POKER_MIN_SEATS) {
    state.phase = 'waiting';
    state.turnSeat = null;
    state.turnDeadline = null;
    state.nextHandAt = null;
    return false;
  }

  state.handNumber += 1;
  state.phase = 'preflop';
  state.communityCards = [];
  state.pot = 0;
  state.pots = [];
  state.currentBet = 0;
  state.minRaise = POKER_BIG_BLIND;
  state.showdown = null;
  state.nextHandAt = null;
  state.handContributions = {};
  state.deck = deck ? [...deck] : shuffleDeck(createDeck(), rng);

  // Rotate dealer button clockwise to next funded seat
  if (state.dealerSeat === null) {
    state.dealerSeat = funded[0].seat;
  } else {
    state.dealerSeat = nextSeatMatching(state, state.dealerSeat, (s) => s.chips > 0);
  }

  for (const s of state.seats) {
    if (!s) continue;
    s.holeCards = null;
    s.streetBet = 0;
    s.totalBet = 0;
    s.folded = false;
    s.allIn = false;
    s.acted = false;
    s.inHand = s.chips > 0;
  }

  // Deal 2 hole cards clockwise starting left of dealer
  const dealtOrder = [];
  let cursor = state.dealerSeat;
  for (let i = 0; i < funded.length; i++) {
    cursor = nextSeatMatching(state, cursor, (s) => s.inHand);
    dealtOrder.push(cursor);
  }
  for (const idx of dealtOrder) {
    const s = state.seats[idx];
    s.holeCards = [state.deck.pop(), state.deck.pop()];
    state.handContributions[idx] = {
      seat: idx,
      playerId: s.id,
      name: s.name,
      amount: 0,
      folded: false,
      holeCards: [...s.holeCards],
    };
  }

  // Blinds (heads-up vs 3+ players)
  let sbSeat;
  let bbSeat;
  if (funded.length === 2) {
    sbSeat = state.dealerSeat;
    bbSeat = nextSeatMatching(state, sbSeat, (s) => s.inHand);
  } else {
    sbSeat = nextSeatMatching(state, state.dealerSeat, (s) => s.inHand);
    bbSeat = nextSeatMatching(state, sbSeat, (s) => s.inHand);
  }
  state.smallBlindSeat = sbSeat;
  state.bigBlindSeat = bbSeat;

  const sbObj = state.seats[sbSeat];
  const bbObj = state.seats[bbSeat];
  const sbAmt = Math.min(sbObj.chips, POKER_SMALL_BLIND);
  const bbAmt = Math.min(bbObj.chips, POKER_BIG_BLIND);
  recordContribution(state, sbObj, sbAmt);
  recordContribution(state, bbObj, bbAmt);
  state.currentBet = Math.max(sbObj.streetBet, bbObj.streetBet);
  state.minRaise = POKER_BIG_BLIND;
  state.pots = currentPots(state);

  pushLog(state, `Hand #${state.handNumber} dealt (${sbObj.name} SB ${sbAmt}, ${bbObj.name} BB ${bbAmt}).`);

  // Determine first player to act preflop
  const firstToAct = funded.length === 2
    ? (!sbObj.allIn ? sbSeat : (!bbObj.allIn ? bbSeat : null))
    : nextSeatMatching(state, bbSeat, (s) => s.inHand && !s.folded && !s.allIn);

  // If fewer than 2 players can still bet (everyone all-in from blinds), run out immediately
  const canBetCount = activeCanAct(state).length;
  const needToCallCount = activeCanAct(state).filter((s) => s.streetBet < state.currentBet).length;
  if (canBetCount === 0 || (canBetCount === 1 && needToCallCount === 0)) {
    runoutToShowdown(state, now);
    return true;
  }

  state.turnSeat = firstToAct;
  resetTurnTimer(state, now);
  return true;
}

function advanceStreetOrShowdown(state, now) {
  const contenders = nonFoldedInHand(state);
  if (contenders.length <= 1) {
    resolveFoldWin(state, contenders[0] ?? null, now);
    return;
  }

  // Reset per-street betting state
  for (const s of state.seats) {
    if (!s) continue;
    s.streetBet = 0;
    s.acted = false;
  }
  state.currentBet = 0;
  state.minRaise = POKER_BIG_BLIND;
  state.pots = currentPots(state);

  if (state.phase === 'preflop') {
    state.phase = 'flop';
    state.communityCards.push(state.deck.pop(), state.deck.pop(), state.deck.pop());
    pushLog(state, `Flop: ${state.communityCards.join(' ')}`);
  } else if (state.phase === 'flop') {
    state.phase = 'turn';
    state.communityCards.push(state.deck.pop());
    pushLog(state, `Turn: ${state.communityCards[3]}`);
  } else if (state.phase === 'turn') {
    state.phase = 'river';
    state.communityCards.push(state.deck.pop());
    pushLog(state, `River: ${state.communityCards[4]}`);
  } else if (state.phase === 'river') {
    resolveShowdown(state, now);
    return;
  }

  if (activeCanAct(state).length <= 1) {
    runoutToShowdown(state, now);
    return;
  }

  state.turnSeat = nextSeatMatching(state, state.dealerSeat, (s) => s.inHand && !s.folded && !s.allIn);
  resetTurnTimer(state, now);
}

function runoutToShowdown(state, now) {
  while (state.communityCards.length < 5 && state.deck.length > 0) {
    state.communityCards.push(state.deck.pop());
  }
  resolveShowdown(state, now);
}

function resolveFoldWin(state, winnerSeatObj, now) {
  state.phase = 'showdown';
  state.turnSeat = null;
  state.turnDeadline = null;
  state.nextHandAt = now + POKER_SHOWDOWN_DELAY_MS;

  const payouts = [];
  if (winnerSeatObj && state.pot > 0) {
    winnerSeatObj.chips += state.pot;
    payouts.push({
      seat: winnerSeatObj.seat,
      playerId: winnerSeatObj.id,
      name: winnerSeatObj.name,
      amount: state.pot,
      handName: null,
      bestFive: null,
    });
    pushLog(state, `${winnerSeatObj.name} wins ${state.pot} chips (all others folded).`);
  }

  state.pots = currentPots(state);
  state.showdown = {
    endedBy: 'fold',
    pots: state.pots.map((p, i) => ({
      index: i,
      amount: p.amount,
      eligibleSeats: [...p.eligibleSeats],
      winners: winnerSeatObj ? [winnerSeatObj.seat] : [],
    })),
    payouts,
    revealed: {},
    winnerIds: winnerSeatObj ? [winnerSeatObj.id] : [],
    participantIds: Object.values(state.handContributions).map((e) => e.playerId),
  };
  state.pot = 0;
}

function resolveShowdown(state, now) {
  state.phase = 'showdown';
  state.turnSeat = null;
  state.turnDeadline = null;
  state.nextHandAt = now + POKER_SHOWDOWN_DELAY_MS;

  const entries = Object.values(state.handContributions);
  const pots = computeSidePots(entries);
  const revealed = {};
  const evalBySeat = new Map();

  for (const entry of entries) {
    if (!entry.folded && entry.holeCards && state.communityCards.length === 5) {
      const ev = evaluateHand([...entry.holeCards, ...state.communityCards]);
      evalBySeat.set(entry.seat, ev);
      revealed[entry.seat] = {
        seat: entry.seat,
        playerId: entry.playerId,
        name: entry.name,
        holeCards: [...entry.holeCards],
        handName: ev.name,
        category: ev.category,
        bestFive: ev.bestFive,
        score: ev.score,
      };
    }
  }

  const payoutTotals = new Map();
  const potResults = [];
  const startSeat = state.dealerSeat ?? 0;

  for (let i = 0; i < pots.length; i++) {
    const pot = pots[i];
    let bestScore = -1;
    let winners = [];
    for (const seatIdx of pot.eligibleSeats) {
      const ev = evalBySeat.get(seatIdx);
      const score = ev ? ev.score : 0;
      if (score > bestScore) {
        bestScore = score;
        winners = [seatIdx];
      } else if (score === bestScore) {
        winners.push(seatIdx);
      }
    }

    // Order winners clockwise from left of dealer for odd-chip rule
    winners.sort((a, b) => ((a - startSeat - 1 + state.maxSeats) % state.maxSeats)
      - ((b - startSeat - 1 + state.maxSeats) % state.maxSeats));

    const share = winners.length > 0 ? Math.floor(pot.amount / winners.length) : 0;
    const remainder = winners.length > 0 ? pot.amount % winners.length : 0;

    winners.forEach((seatIdx, idx) => {
      const won = share + (idx < remainder ? 1 : 0);
      const seatObj = state.seats[seatIdx];
      if (seatObj) seatObj.chips += won;
      payoutTotals.set(seatIdx, (payoutTotals.get(seatIdx) ?? 0) + won);
    });

    potResults.push({
      index: i,
      amount: pot.amount,
      eligibleSeats: [...pot.eligibleSeats],
      winners,
    });
  }

  const payouts = [...payoutTotals.entries()].map(([seatIdx, amount]) => {
    const entry = state.handContributions[seatIdx];
    const ev = evalBySeat.get(seatIdx);
    return {
      seat: seatIdx,
      playerId: entry?.playerId ?? state.seats[seatIdx]?.id ?? null,
      name: entry?.name ?? state.seats[seatIdx]?.name ?? 'Player',
      amount,
      handName: ev?.name ?? null,
      bestFive: ev?.bestFive ?? null,
    };
  });

  for (const p of payouts) {
    pushLog(state, `${p.name} wins ${p.amount} chips${p.handName ? ` with ${p.handName}` : ''}.`);
  }

  state.pots = pots;
  state.showdown = {
    endedBy: 'showdown',
    pots: potResults,
    payouts,
    revealed,
    winnerIds: payouts.filter((p) => p.amount > 0 && p.playerId).map((p) => p.playerId),
    participantIds: entries.map((e) => e.playerId),
  };
  state.pot = 0;
}

function advanceTurn(state, actingSeat, now) {
  const contenders = nonFoldedInHand(state);
  if (contenders.length <= 1) {
    resolveFoldWin(state, contenders[0] ?? null, now);
    return;
  }

  const canAct = activeCanAct(state);
  const allMatchedAndActed = canAct.every((s) => s.acted && s.streetBet === state.currentBet);

  // If everyone left who can act has acted and matched currentBet -> street complete
  // Also if only 1 player is not all-in and they have matched currentBet -> street complete
  if (allMatchedAndActed || (canAct.length <= 1 && canAct.every((s) => s.streetBet === state.currentBet))) {
    advanceStreetOrShowdown(state, now);
    return;
  }

  const next = nextSeatMatching(state, actingSeat, (s) => s.inHand && !s.folded && !s.allIn);
  if (next === null) {
    advanceStreetOrShowdown(state, now);
    return;
  }
  state.turnSeat = next;
  resetTurnTimer(state, now);
}

export function sitPoker(state, { playerId, name, seat = null, isBot = false }, { now = Date.now(), rng = null } = {}) {
  if (state.seats.some((s) => s && s.id === playerId)) {
    throw fail(409, 'already_seated', 'You are already seated at this table');
  }
  let target = seat;
  if (target !== null && target !== undefined) {
    if (!Number.isInteger(target) || target < 0 || target >= state.maxSeats) {
      throw fail(400, 'invalid_seat', `Seat must be between 0 and ${state.maxSeats - 1}`);
    }
    if (state.seats[target]) throw fail(409, 'seat_taken', 'That seat is already occupied');
  } else {
    target = state.seats.findIndex((s) => s === null);
    if (target === -1) throw fail(409, 'table_full', 'Table is full');
  }

  state.seats[target] = {
    seat: target,
    id: playerId,
    name: name || playerId,
    isBot: Boolean(isBot),
    chips: POKER_STARTING_CHIPS,
    rebuys: 0,
    holeCards: null,
    streetBet: 0,
    totalBet: 0,
    folded: false,
    allIn: false,
    acted: false,
    inHand: false,
  };
  pushLog(state, `${state.seats[target].name} sat down with ${POKER_STARTING_CHIPS} chips.`);

  if (state.phase === 'waiting' && fundedSeats(state).length >= POKER_MIN_SEATS) {
    startPokerHand(state, { now, rng });
  }
  return target;
}

export function standPoker(state, playerId, { now = Date.now() } = {}) {
  const idx = state.seats.findIndex((s) => s && s.id === playerId);
  if (idx === -1) return false;
  const seatObj = state.seats[idx];
  const wasTurn = state.turnSeat === idx;
  const wasActiveInHand = isLivePhase(state.phase) && seatObj.inHand && !seatObj.folded;

  if (wasActiveInHand) {
    seatObj.folded = true;
    seatObj.acted = true;
    if (state.handContributions[idx]) state.handContributions[idx].folded = true;
    pushLog(state, `${seatObj.name} folded and left the table.`);
  } else {
    pushLog(state, `${seatObj.name} stood up.`);
  }

  state.seats[idx] = null;

  if (isLivePhase(state.phase)) {
    const contenders = nonFoldedInHand(state);
    if (seatedPlayers(state).length === 0) {
      state.phase = 'waiting';
      state.turnSeat = null;
      state.turnDeadline = null;
      state.nextHandAt = null;
      state.pot = 0;
    } else if (contenders.length <= 1) {
      resolveFoldWin(state, contenders[0] ?? null, now);
    } else if (wasTurn) {
      advanceTurn(state, idx, now);
    }
  } else if (seatedPlayers(state).length < POKER_MIN_SEATS) {
    state.phase = 'waiting';
    state.turnSeat = null;
    state.turnDeadline = null;
    state.nextHandAt = null;
  }
  return true;
}

export function legalPokerActionsForSeat(state, seatIdx) {
  if (seatIdx === null || seatIdx === undefined) return [];
  const seatObj = state.seats[seatIdx];
  if (!seatObj) return [];
  const actions = [];

  if (seatObj.chips === 0 && (!isLivePhase(state.phase) || !seatObj.inHand || seatObj.folded)) {
    actions.push('rebuy');
  }
  if (state.phase === 'showdown') {
    actions.push('next_hand');
    return actions;
  }
  if (!isLivePhase(state.phase) || state.turnSeat !== seatIdx) return actions;

  actions.push('fold');
  const toCall = Math.max(0, state.currentBet - seatObj.streetBet);
  if (toCall === 0) {
    actions.push('check');
  } else if (seatObj.chips > 0) {
    actions.push('call');
  }
  if (seatObj.chips > 0) {
    if (seatObj.chips > toCall) {
      actions.push('raise');
    }
    actions.push('all_in');
  }
  return actions;
}

export function applyPokerAction(state, playerId, action, payload = {}, { now = Date.now(), rng = null } = {}) {
  const idx = state.seats.findIndex((s) => s && s.id === playerId);
  if (idx === -1) throw fail(409, 'not_seated', 'You must sit at the table first');
  const seatObj = state.seats[idx];

  if (action === 'rebuy') {
    if (seatObj.chips > 0) {
      throw fail(409, 'illegal_action', 'Rebuy is only available when you have 0 chips');
    }
    if (isLivePhase(state.phase) && seatObj.inHand && !seatObj.folded) {
      throw fail(409, 'wrong_phase', 'Wait for the current hand to finish before rebuying');
    }
    seatObj.chips = POKER_STARTING_CHIPS;
    seatObj.rebuys += 1;
    state.lastAction = { seat: idx, playerId, action: 'rebuy', amount: POKER_STARTING_CHIPS, at: now };
    pushLog(state, `${seatObj.name} rebought to ${POKER_STARTING_CHIPS} chips.`);
    if (state.phase === 'waiting' && fundedSeats(state).length >= POKER_MIN_SEATS) {
      startPokerHand(state, { now, rng });
    }
    return { handCompleted: false };
  }

  if (action === 'next_hand') {
    if (state.phase !== 'showdown') {
      throw fail(409, 'wrong_phase', 'No completed hand to advance from');
    }
    state.lastAction = { seat: idx, playerId, action: 'next_hand', at: now };
    startPokerHand(state, { now, rng });
    return { handCompleted: false };
  }

  if (!isLivePhase(state.phase)) {
    throw fail(409, 'wrong_phase', 'No hand is currently in progress');
  }
  if (state.turnSeat !== idx) {
    throw fail(409, 'not_your_turn', 'It is not your turn');
  }

  const toCall = Math.max(0, state.currentBet - seatObj.streetBet);

  if (action === 'fold') {
    seatObj.folded = true;
    seatObj.acted = true;
    if (state.handContributions[idx]) state.handContributions[idx].folded = true;
    state.lastAction = { seat: idx, playerId, action: 'fold', at: now };
    pushLog(state, `${seatObj.name} folds.`);
  } else if (action === 'check') {
    if (toCall > 0) {
      throw fail(409, 'illegal_action', `Cannot check; must call ${toCall}, raise, or fold`);
    }
    seatObj.acted = true;
    state.lastAction = { seat: idx, playerId, action: 'check', at: now };
    pushLog(state, `${seatObj.name} checks.`);
  } else if (action === 'call') {
    if (toCall === 0) {
      throw fail(409, 'illegal_action', 'Nothing to call; use check');
    }
    const paid = Math.min(seatObj.chips, toCall);
    recordContribution(state, seatObj, paid);
    seatObj.acted = true;
    state.lastAction = { seat: idx, playerId, action: seatObj.allIn ? 'all_in' : 'call', amount: paid, at: now };
    pushLog(state, seatObj.allIn ? `${seatObj.name} calls all-in (${paid}).` : `${seatObj.name} calls ${paid}.`);
  } else if (action === 'raise') {
    const rawAmount = Number(payload?.amount);
    if (!Number.isInteger(rawAmount) || rawAmount <= 0) {
      throw fail(400, 'invalid_amount', 'Raise amount must be a positive integer (total street bet)');
    }
    const maxStreetBet = seatObj.streetBet + seatObj.chips;
    if (rawAmount > maxStreetBet) {
      throw fail(400, 'invalid_amount', `Raise exceeds your available chips (max total bet ${maxStreetBet})`);
    }
    const minTotalBet = state.currentBet === 0 ? state.minRaise : state.currentBet + state.minRaise;
    const isAllInRaise = rawAmount === maxStreetBet;
    if (rawAmount <= state.currentBet) {
      throw fail(400, 'invalid_amount', `Raise must exceed current bet of ${state.currentBet}`);
    }
    if (!isAllInRaise && rawAmount < minTotalBet) {
      throw fail(400, 'invalid_amount', `Minimum raise is to ${minTotalBet}`);
    }
    const raiseDelta = rawAmount - state.currentBet;
    const put = rawAmount - seatObj.streetBet;
    recordContribution(state, seatObj, put);
    if (raiseDelta >= state.minRaise) {
      state.minRaise = raiseDelta;
    }
    state.currentBet = seatObj.streetBet;
    for (const s of state.seats) {
      if (s && s.inHand && !s.folded && !s.allIn && s.seat !== idx) {
        s.acted = false;
      }
    }
    seatObj.acted = true;
    state.lastAction = { seat: idx, playerId, action: isAllInRaise ? 'all_in' : 'raise', amount: seatObj.streetBet, at: now };
    pushLog(state, isAllInRaise
      ? `${seatObj.name} goes all-in to ${seatObj.streetBet}.`
      : `${seatObj.name} raises to ${seatObj.streetBet}.`);
  } else if (action === 'all_in') {
    if (seatObj.chips <= 0) {
      throw fail(409, 'illegal_action', 'You have no chips left');
    }
    const put = seatObj.chips;
    recordContribution(state, seatObj, put);
    if (seatObj.streetBet > state.currentBet) {
      const raiseDelta = seatObj.streetBet - state.currentBet;
      if (raiseDelta >= state.minRaise) {
        state.minRaise = raiseDelta;
      }
      state.currentBet = seatObj.streetBet;
      for (const s of state.seats) {
        if (s && s.inHand && !s.folded && !s.allIn && s.seat !== idx) {
          s.acted = false;
        }
      }
    }
    seatObj.acted = true;
    state.lastAction = { seat: idx, playerId, action: 'all_in', amount: seatObj.streetBet, at: now };
    pushLog(state, `${seatObj.name} goes all-in (${seatObj.streetBet}).`);
  } else {
    throw fail(400, 'invalid_action', `Unknown poker action: ${action}`);
  }

  state.pots = currentPots(state);
  const wasLive = isLivePhase(state.phase);
  advanceTurn(state, idx, now);
  return { handCompleted: wasLive && state.phase === 'showdown' };
}

export function tickPoker(state, { now = Date.now(), rng = null } = {}) {
  if (isLivePhase(state.phase) && state.turnSeat !== null && state.turnDeadline !== null && now >= state.turnDeadline) {
    const seatObj = state.seats[state.turnSeat];
    if (!seatObj) {
      advanceTurn(state, state.turnSeat, now);
      return { changed: true, handCompleted: state.phase === 'showdown' };
    }
    const toCall = Math.max(0, state.currentBet - seatObj.streetBet);
    const autoAction = toCall === 0 ? 'check' : 'fold';
    pushLog(state, `${seatObj.name} timed out — auto-${autoAction}.`);
    const res = applyPokerAction(state, seatObj.id, autoAction, {}, { now, rng });
    return { changed: true, handCompleted: res.handCompleted };
  }

  if (state.phase === 'showdown' && state.nextHandAt !== null && now >= state.nextHandAt) {
    startPokerHand(state, { now, rng });
    return { changed: true, handCompleted: false };
  }

  return { changed: false, handCompleted: false };
}

export function viewPokerFor(state, viewerId, now = Date.now()) {
  const viewerSeat = state.seats.findIndex((s) => s && s.id === viewerId);
  const viewerSeatObj = viewerSeat >= 0 ? state.seats[viewerSeat] : null;
  const toCall = viewerSeatObj && isLivePhase(state.phase) && state.turnSeat === viewerSeat
    ? Math.max(0, state.currentBet - viewerSeatObj.streetBet)
    : 0;
  const minRaiseTo = state.currentBet === 0 ? state.minRaise : state.currentBet + state.minRaise;
  const maxBet = viewerSeatObj ? viewerSeatObj.streetBet + viewerSeatObj.chips : 0;

  const seats = state.seats.map((s) => {
    if (!s) return null;
    const isViewer = s.id === viewerId;
    const isRevealedAtShowdown = state.phase === 'showdown'
      && state.showdown?.endedBy === 'showdown'
      && Boolean(state.showdown.revealed?.[s.seat]);

    let holeCards = null;
    if (s.holeCards) {
      if (isViewer || isRevealedAtShowdown) {
        holeCards = [...s.holeCards];
      }
    }

    return {
      seat: s.seat,
      id: s.id,
      name: s.name,
      isBot: s.isBot,
      chips: s.chips,
      rebuys: s.rebuys,
      streetBet: s.streetBet,
      totalBet: s.totalBet,
      folded: s.folded,
      allIn: s.allIn,
      inHand: s.inHand,
      hasCards: Boolean(s.holeCards && !s.folded),
      holeCards,
      isDealer: state.dealerSeat === s.seat,
      isSmallBlind: state.smallBlindSeat === s.seat,
      isBigBlind: state.bigBlindSeat === s.seat,
    };
  });

  const turnPlayerId = state.turnSeat !== null ? (state.seats[state.turnSeat]?.id ?? null) : null;

  return {
    game: 'poker',
    phase: state.phase,
    handNumber: state.handNumber,
    blinds: { small: POKER_SMALL_BLIND, big: POKER_BIG_BLIND },
    startingChips: POKER_STARTING_CHIPS,
    seats,
    dealerSeat: state.dealerSeat,
    smallBlindSeat: state.smallBlindSeat,
    bigBlindSeat: state.bigBlindSeat,
    communityCards: [...state.communityCards],
    pot: state.pot,
    pots: state.pots.map((p) => ({ amount: p.amount, eligibleSeats: [...p.eligibleSeats] })),
    currentBet: state.currentBet,
    minRaise: state.minRaise,
    turnSeat: state.turnSeat,
    turnPlayerId,
    turnDeadline: state.turnDeadline,
    turnRemainingMs: state.turnDeadline !== null ? Math.max(0, state.turnDeadline - now) : null,
    nextHandAt: state.nextHandAt,
    legalActions: viewerSeat >= 0 ? legalPokerActionsForSeat(state, viewerSeat) : [],
    callAmount: toCall,
    minRaiseTo: Math.min(minRaiseTo, maxBet),
    maxBet,
    showdown: state.showdown ? structuredClone(state.showdown) : null,
    lastAction: state.lastAction ? { ...state.lastAction } : null,
    log: [...state.log],
  };
}
