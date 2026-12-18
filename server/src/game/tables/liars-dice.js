// Server-authoritative Liar's Dice engine (2-6 seats, 5 dice each, 1s always wild for faces 2..6).
// Crystal-clear rules:
// - Bid faces are 2..6; 1s are wild and count toward ANY bid face 2..6.
// - Each new bid must either increase quantity (with any face 2..6) or keep quantity and increase face.
// - Strict privacy: during 'bidding', viewFor reveals ONLY viewerId's own dice; others see diceCount only.
// - On 'call_liar', enters 'reveal' exposing all cups, exact count, wild count, loser, and eliminations.
// - 30s turn timer auto-calls liar on timeout (or opens with 1x2 if no bid exists yet).
// ZERO LP / ZERO persistent currency.
import { randomInt } from 'node:crypto';

export const LIARS_DICE_MIN_SEATS = 2;
export const LIARS_DICE_MAX_SEATS = 6;
export const LIARS_DICE_STARTING_DICE = 5;
export const LIARS_DICE_TURN_TIMEOUT_MS = 30_000;
export const LIARS_DICE_REVEAL_DELAY_MS = 6_000;

function fail(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

function rollDie(rng = null) {
  return rng ? (Math.floor(rng() * 6) + 1) : randomInt(1, 7);
}

function rollCup(count, rng = null) {
  const dice = [];
  for (let i = 0; i < count; i++) dice.push(rollDie(rng));
  dice.sort((a, b) => a - b);
  return dice;
}

function pushLog(state, message) {
  state.log.push(message);
  if (state.log.length > 16) state.log.splice(0, state.log.length - 16);
}

function seatedPlayers(state) {
  return state.seats.filter(Boolean);
}

function activePlayers(state) {
  return state.seats.filter((s) => s && s.diceCount > 0);
}

function nextActiveSeat(state, fromSeat) {
  const n = state.maxSeats;
  for (let offset = 1; offset <= n; offset++) {
    const idx = (fromSeat + offset) % n;
    const s = state.seats[idx];
    if (s && s.diceCount > 0) return idx;
  }
  return null;
}

export function totalDiceInPlay(state) {
  return state.seats.reduce((sum, s) => sum + (s ? s.diceCount : 0), 0);
}

export function isValidLiarsDiceBid(currentBid, { quantity, face }, totalDice) {
  if (!Number.isInteger(quantity) || !Number.isInteger(face)) return false;
  if (face < 2 || face > 6) return false;
  if (quantity < 1 || quantity > totalDice) return false;
  if (!currentBid) return true;
  if (quantity > currentBid.quantity) return true;
  if (quantity === currentBid.quantity && face > currentBid.face) return true;
  return false;
}

export function createLiarsDiceState({ maxSeats = LIARS_DICE_MAX_SEATS } = {}) {
  const cap = Math.max(LIARS_DICE_MIN_SEATS, Math.min(LIARS_DICE_MAX_SEATS, maxSeats));
  return {
    game: 'liars-dice',
    maxSeats: cap,
    phase: 'waiting', // waiting | bidding | reveal | finished
    matchNumber: 0,
    roundNumber: 0,
    seats: Array.from({ length: cap }, () => null),
    turnSeat: null,
    starterSeat: null,
    turnDeadline: null,
    nextRoundAt: null,
    currentBid: null, // { seat, playerId, name, quantity, face }
    bidHistory: [],
    reveal: null,
    result: null,
    lastAction: null,
    log: [],
  };
}

export function startLiarsDiceMatch(state, { now = Date.now(), rng = null, rolls = null } = {}) {
  const seated = seatedPlayers(state);
  if (seated.length < LIARS_DICE_MIN_SEATS) {
    state.phase = 'waiting';
    state.turnSeat = null;
    state.turnDeadline = null;
    state.nextRoundAt = null;
    return false;
  }

  state.matchNumber += 1;
  state.roundNumber = 0;
  state.result = null;
  state.reveal = null;
  for (const s of state.seats) {
    if (!s) continue;
    s.diceCount = LIARS_DICE_STARTING_DICE;
    s.dice = [];
    s.lastRoll = null;
    s.eliminated = false;
  }
  state.starterSeat = seated[0].seat;
  pushLog(state, `Match #${state.matchNumber} started (${seated.length} players, ${LIARS_DICE_STARTING_DICE} dice each; 1s are wild).`);
  return startLiarsDiceRound(state, { now, rng, rolls });
}

export function startLiarsDiceRound(state, { now = Date.now(), rng = null, rolls = null } = {}) {
  const active = activePlayers(state);
  if (active.length < LIARS_DICE_MIN_SEATS) {
    state.phase = 'waiting';
    state.turnSeat = null;
    state.turnDeadline = null;
    state.nextRoundAt = null;
    return false;
  }

  state.roundNumber += 1;
  state.phase = 'bidding';
  state.currentBid = null;
  state.bidHistory = [];
  state.reveal = null;
  state.nextRoundAt = null;

  for (const s of state.seats) {
    if (!s) continue;
    if (s.diceCount > 0) {
      const override = rolls?.[s.seat] ?? rolls?.[s.id] ?? null;
      s.dice = override ? [...override].slice(0, s.diceCount).sort((a, b) => a - b) : rollCup(s.diceCount, rng);
      s.lastRoll = null;
      s.eliminated = false;
    } else {
      s.dice = [];
      s.lastRoll = null;
      s.eliminated = true;
    }
  }

  let starter = state.starterSeat;
  if (starter === null || !state.seats[starter] || state.seats[starter].diceCount <= 0) {
    starter = starter !== null ? nextActiveSeat(state, starter) : active[0].seat;
  }
  state.starterSeat = starter;
  state.turnSeat = starter;
  state.turnDeadline = now + LIARS_DICE_TURN_TIMEOUT_MS;
  pushLog(state, `Round #${state.roundNumber} rolled (${totalDiceInPlay(state)} dice in play).`);
  return true;
}

export function sitLiarsDice(state, { playerId, name, seat = null, isBot = false }, { now = Date.now(), rng = null } = {}) {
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

  const joiningMidMatch = state.phase === 'bidding' || state.phase === 'reveal';
  state.seats[target] = {
    seat: target,
    id: playerId,
    name: name || playerId,
    isBot: Boolean(isBot),
    diceCount: joiningMidMatch ? 0 : LIARS_DICE_STARTING_DICE,
    dice: [],
    lastRoll: null,
    eliminated: joiningMidMatch,
  };
  pushLog(state, `${state.seats[target].name} sat down${joiningMidMatch ? ' (waiting for next match)' : ''}.`);

  if ((state.phase === 'waiting' || state.phase === 'finished') && seatedPlayers(state).length >= LIARS_DICE_MIN_SEATS) {
    startLiarsDiceMatch(state, { now, rng });
  }
  return target;
}

export function standLiarsDice(state, playerId, { now = Date.now(), rng = null } = {}) {
  const idx = state.seats.findIndex((s) => s && s.id === playerId);
  if (idx === -1) return false;
  const leaving = state.seats[idx];
  const wasTurn = state.turnSeat === idx;
  const wasCurrentBidder = state.currentBid?.seat === idx;
  state.seats[idx] = null;
  pushLog(state, `${leaving.name} left the dice table.`);

  if (state.phase === 'bidding') {
    const remaining = activePlayers(state);
    if (remaining.length <= 1) {
      if (remaining.length === 1 && seatedPlayers(state).length >= 1) {
        const winner = remaining[0];
        state.phase = seatedPlayers(state).length >= LIARS_DICE_MIN_SEATS ? 'finished' : 'waiting';
        state.turnSeat = null;
        state.turnDeadline = null;
        state.nextRoundAt = null;
        if (state.phase === 'finished') {
          state.result = {
            winnerSeat: winner.seat,
            winnerId: winner.id,
            winnerName: winner.name,
            reason: 'opponent_left',
            participantIds: [leaving.id, winner.id],
          };
          pushLog(state, `${winner.name} wins the match!`);
        }
      } else {
        state.phase = 'waiting';
        state.turnSeat = null;
        state.turnDeadline = null;
      }
      return true;
    }

    if (wasCurrentBidder) {
      // Cleanly restart round for remaining players so no one calls liar on a ghost seat
      state.starterSeat = nextActiveSeat(state, idx);
      pushLog(state, 'Current bidder departed — re-rolling round cleanly.');
      startLiarsDiceRound(state, { now, rng });
    } else if (wasTurn) {
      state.turnSeat = nextActiveSeat(state, idx);
      state.turnDeadline = now + LIARS_DICE_TURN_TIMEOUT_MS;
    }
  } else if (seatedPlayers(state).length < LIARS_DICE_MIN_SEATS) {
    state.phase = 'waiting';
    state.turnSeat = null;
    state.turnDeadline = null;
    state.nextRoundAt = null;
  }
  return true;
}

export function legalLiarsDiceActionsForSeat(state, seatIdx) {
  if (seatIdx === null || seatIdx === undefined || !state.seats[seatIdx]) return [];
  if (state.phase === 'reveal') return ['next_round'];
  if (state.phase === 'finished') return seatedPlayers(state).length >= LIARS_DICE_MIN_SEATS ? ['next_round', 'rematch'] : [];
  if (state.phase !== 'bidding' || state.turnSeat !== seatIdx) return [];

  const actions = [];
  const total = totalDiceInPlay(state);
  const canRaise = !state.currentBid || state.currentBid.quantity < total || state.currentBid.face < 6;
  if (canRaise) actions.push('bid');
  if (state.currentBid !== null) actions.push('call_liar');
  return actions;
}

export function applyLiarsDiceAction(state, playerId, action, payload = {}, { now = Date.now(), rng = null } = {}) {
  const idx = state.seats.findIndex((s) => s && s.id === playerId);
  if (idx === -1) throw fail(409, 'not_seated', 'You must sit at the table first');
  const seatObj = state.seats[idx];

  if (action === 'next_round' || action === 'rematch') {
    if (state.phase === 'reveal') {
      state.lastAction = { seat: idx, playerId, action: 'next_round', at: now };
      startLiarsDiceRound(state, { now, rng });
      return { roundCompleted: false, matchCompleted: false };
    }
    if (state.phase === 'finished') {
      if (seatedPlayers(state).length < LIARS_DICE_MIN_SEATS) {
        throw fail(409, 'wrong_phase', 'Need at least 2 players to start a new match');
      }
      state.lastAction = { seat: idx, playerId, action: 'rematch', at: now };
      startLiarsDiceMatch(state, { now, rng });
      return { roundCompleted: false, matchCompleted: false };
    }
    throw fail(409, 'wrong_phase', 'Cannot start next round right now');
  }

  if (state.phase !== 'bidding') {
    throw fail(409, 'wrong_phase', 'No Liar\'s Dice round is currently in bidding phase');
  }
  if (state.turnSeat !== idx) {
    throw fail(409, 'not_your_turn', 'It is not your turn');
  }

  if (action === 'bid') {
    const quantity = Number(payload?.quantity);
    const face = Number(payload?.face);
    const total = totalDiceInPlay(state);
    if (!isValidLiarsDiceBid(state.currentBid, { quantity, face }, total)) {
      throw fail(400, 'invalid_bid', state.currentBid
        ? `Bid must raise above ${state.currentBid.quantity}x${state.currentBid.face} (face 2..6, quantity 1..${total})`
        : `Bid must have quantity 1..${total} and face 2..6 (1s are wild)`);
    }
    state.currentBid = { seat: idx, playerId, name: seatObj.name, quantity, face };
    state.bidHistory.push({ ...state.currentBid, at: now });
    state.lastAction = { seat: idx, playerId, action: 'bid', quantity, face, at: now };
    pushLog(state, `${seatObj.name} bids ${quantity}x ${face}s.`);
    state.turnSeat = nextActiveSeat(state, idx);
    state.turnDeadline = now + LIARS_DICE_TURN_TIMEOUT_MS;
    return { roundCompleted: false, matchCompleted: false };
  }

  if (action === 'call_liar') {
    if (!state.currentBid) {
      throw fail(409, 'illegal_action', 'Cannot call liar before any bid has been placed');
    }
    const bid = state.currentBid;
    const cups = {};
    let exactFaceCount = 0;
    let wildCount = 0;
    const roundParticipants = [];

    for (const s of state.seats) {
      if (!s || s.diceCount <= 0) continue;
      cups[s.seat] = [...s.dice];
      s.lastRoll = [...s.dice];
      roundParticipants.push(s.id);
      for (const d of s.dice) {
        if (d === bid.face) exactFaceCount += 1;
        else if (d === 1) wildCount += 1;
      }
    }

    const actualCount = exactFaceCount + wildCount;
    const bidSucceeded = actualCount >= bid.quantity;
    const loserSeat = bidSucceeded ? idx : bid.seat;
    const loserObj = state.seats[loserSeat];
    if (loserObj && loserObj.diceCount > 0) {
      loserObj.diceCount -= 1;
      loserObj.dice = [];
      if (loserObj.diceCount === 0) loserObj.eliminated = true;
    }

    const eliminated = Boolean(loserObj && loserObj.diceCount === 0);
    state.reveal = {
      bid: { ...bid },
      callerSeat: idx,
      callerId: playerId,
      callerName: seatObj.name,
      cups,
      exactFaceCount,
      wildCount,
      actualCount,
      bidSucceeded,
      loserSeat,
      loserId: loserObj?.id ?? null,
      loserName: loserObj?.name ?? 'Player',
      eliminated,
    };

    state.lastAction = { seat: idx, playerId, action: 'call_liar', at: now };
    pushLog(state, `${seatObj.name} calls LIAR! Found ${actualCount} (${exactFaceCount}x ${bid.face}s + ${wildCount} wild 1s) vs ${bid.quantity} — ${loserObj?.name ?? 'Player'} loses a die${eliminated ? ' and is eliminated!' : '.'}`);

    state.turnSeat = null;
    state.turnDeadline = null;

    const survivors = activePlayers(state);
    if (survivors.length <= 1) {
      const winner = survivors[0] ?? null;
      state.phase = 'finished';
      state.nextRoundAt = null;
      state.result = {
        winnerSeat: winner?.seat ?? null,
        winnerId: winner?.id ?? null,
        winnerName: winner?.name ?? null,
        reason: 'last_standing',
        participantIds: seatedPlayers(state).map((s) => s.id),
      };
      if (winner) pushLog(state, `${winner.name} wins Liar's Dice!`);
      return { roundCompleted: true, matchCompleted: true };
    }

    state.phase = 'reveal';
    state.starterSeat = loserObj && loserObj.diceCount > 0 ? loserSeat : nextActiveSeat(state, loserSeat);
    state.nextRoundAt = now + LIARS_DICE_REVEAL_DELAY_MS;
    return { roundCompleted: true, matchCompleted: false };
  }

  throw fail(400, 'invalid_action', `Unknown Liar's Dice action: ${action}`);
}

export function tickLiarsDice(state, { now = Date.now(), rng = null } = {}) {
  if (state.phase === 'bidding' && state.turnSeat !== null && state.turnDeadline !== null && now >= state.turnDeadline) {
    const seatObj = state.seats[state.turnSeat];
    if (!seatObj) {
      state.turnSeat = nextActiveSeat(state, state.turnSeat);
      state.turnDeadline = state.turnSeat !== null ? now + LIARS_DICE_TURN_TIMEOUT_MS : null;
      return { changed: true, matchCompleted: false };
    }
    if (state.currentBid !== null) {
      pushLog(state, `${seatObj.name} timed out — auto-calls LIAR!`);
      const res = applyLiarsDiceAction(state, seatObj.id, 'call_liar', {}, { now, rng });
      return { changed: true, matchCompleted: res.matchCompleted };
    }
    pushLog(state, `${seatObj.name} timed out — auto-bids 1x 2s.`);
    applyLiarsDiceAction(state, seatObj.id, 'bid', { quantity: 1, face: 2 }, { now, rng });
    return { changed: true, matchCompleted: false };
  }

  if (state.phase === 'reveal' && state.nextRoundAt !== null && now >= state.nextRoundAt) {
    startLiarsDiceRound(state, { now, rng });
    return { changed: true, matchCompleted: false };
  }

  return { changed: false, matchCompleted: false };
}

export function viewLiarsDiceFor(state, viewerId, now = Date.now()) {
  const viewerSeat = state.seats.findIndex((s) => s && s.id === viewerId);
  const revealed = state.phase === 'reveal' || state.phase === 'finished';

  const seats = state.seats.map((s) => {
    if (!s) return null;
    const isViewer = s.id === viewerId;
    let dice = null;
    if (revealed && s.lastRoll) {
      dice = [...s.lastRoll];
    } else if (state.phase === 'bidding' && isViewer) {
      dice = [...s.dice];
    }
    return {
      seat: s.seat,
      id: s.id,
      name: s.name,
      isBot: s.isBot,
      diceCount: s.diceCount,
      eliminated: s.eliminated,
      dice,
    };
  });

  const turnPlayerId = state.turnSeat !== null ? (state.seats[state.turnSeat]?.id ?? null) : null;

  return {
    game: 'liars-dice',
    phase: state.phase,
    matchNumber: state.matchNumber,
    roundNumber: state.roundNumber,
    wildFace: 1,
    validFaces: [2, 3, 4, 5, 6],
    seats,
    totalDice: totalDiceInPlay(state),
    turnSeat: state.turnSeat,
    turnPlayerId,
    turnDeadline: state.turnDeadline,
    turnRemainingMs: state.turnDeadline !== null ? Math.max(0, state.turnDeadline - now) : null,
    nextRoundAt: state.nextRoundAt,
    currentBid: state.currentBid ? { ...state.currentBid } : null,
    bidHistory: state.bidHistory.map((b) => ({ ...b })),
    legalActions: viewerSeat >= 0 ? legalLiarsDiceActionsForSeat(state, viewerSeat) : [],
    reveal: state.reveal ? structuredClone(state.reveal) : null,
    result: state.result ? structuredClone(state.result) : null,
    lastAction: state.lastAction ? { ...state.lastAction } : null,
    log: [...state.log],
  };
}
