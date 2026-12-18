// House Bot heuristic decision makers for all 4 tabletop games (Poker, Chess, Checkers, Liar's Dice).
// Bots always pick strictly legal moves using each game's authoritative move/action generator.
import {
  POKER_BIG_BLIND,
  evaluateHand,
  legalPokerActionsForSeat,
  parseCard,
} from './poker.js';
import {
  applyMoveToBoard,
  enemyOf,
  generateLegalMoves as generateChessMoves,
  isInCheck,
  isSquareAttacked,
  pieceColor,
  pieceType,
} from './chess.js';
import {
  checkersColor,
  enemyColor as checkersEnemy,
  generateCheckersLegalMoves,
  jumpsFromSquare,
} from './checkers.js';
import {
  isValidLiarsDiceBid,
  totalDiceInPlay,
} from './liars-dice.js';

export const BOT_ROSTER = [
  { slug: 'house-regular', name: 'House Regular' },
  { slug: 'guild-automaton', name: 'Guild Automaton' },
  { slug: 'tavern-scholar', name: 'Tavern Scholar' },
  { slug: 'brass-rook', name: 'Brass Rook' },
  { slug: 'amber-knave', name: 'Amber Knave' },
];

export function nextBotIdentity(existingSeats) {
  const usedIds = new Set(existingSeats.filter(Boolean).map((s) => s.id));
  for (const entry of BOT_ROSTER) {
    const id = `bot:${entry.slug}`;
    if (!usedIds.has(id)) return { id, name: entry.name };
  }
  let n = 1;
  while (usedIds.has(`bot:regular-${n}`)) n += 1;
  return { id: `bot:regular-${n}`, name: `House Regular #${n}` };
}

function preflopStrength(holeCards) {
  const [c1, c2] = holeCards.map(parseCard);
  const hi = Math.max(c1.rank, c2.rank);
  const lo = Math.min(c1.rank, c2.rank);
  if (hi === lo) return Math.min(0.96, 0.55 + (hi / 32));
  let score = 0.16 + ((hi + lo) / 56);
  if (c1.suit === c2.suit) score += 0.06;
  if (hi - lo <= 2) score += 0.05;
  if (hi === 14 && lo >= 10) score += 0.14;
  return Math.min(0.88, score);
}

function pokerStrength(holeCards, communityCards) {
  if (!holeCards || holeCards.length < 2) return 0.2;
  if (!communityCards || communityCards.length < 3) return preflopStrength(holeCards);
  const ev = evaluateHand([...holeCards, ...communityCards]);
  const baseByCat = [0.24, 0.52, 0.74, 0.83, 0.88, 0.91, 0.95, 0.98, 0.99];
  const bonus = (ev.tiebreakers[0] ?? 0) / 140;
  return Math.min(0.99, (baseByCat[ev.category] ?? 0.24) + bonus);
}

export function choosePokerBotAction(state, seatIdx, rng = Math.random) {
  const seatObj = state.seats[seatIdx];
  if (!seatObj) return null;
  const legal = legalPokerActionsForSeat(state, seatIdx);
  if (legal.includes('rebuy')) return { action: 'rebuy', payload: {} };
  if (state.turnSeat !== seatIdx || legal.length === 0) return null;

  const strength = pokerStrength(seatObj.holeCards, state.communityCards);
  const toCall = Math.max(0, state.currentBet - seatObj.streetBet);
  const minRaiseTo = state.currentBet === 0 ? state.minRaise : state.currentBet + state.minRaise;
  const maxBet = seatObj.streetBet + seatObj.chips;
  const jitter = (rng() - 0.5) * 0.08;
  const eff = strength + jitter;

  if (toCall === 0) {
    if (eff >= 0.70 && legal.includes('raise') && maxBet >= minRaiseTo) {
      const target = Math.min(maxBet, Math.max(minRaiseTo, state.currentBet + POKER_BIG_BLIND * 2));
      return { action: 'raise', payload: { amount: target } };
    }
    return { action: 'check', payload: {} };
  }

  const commitRatio = toCall / Math.max(1, seatObj.chips + toCall);
  if (eff >= 0.80 && legal.includes('raise') && maxBet >= minRaiseTo && state.currentBet < POKER_BIG_BLIND * 8) {
    const target = Math.min(maxBet, Math.max(minRaiseTo, state.currentBet + state.minRaise));
    return { action: 'raise', payload: { amount: target } };
  }
  if (eff >= 0.58 || (eff >= 0.34 && commitRatio <= 0.45) || toCall <= POKER_BIG_BLIND) {
    if (legal.includes('call')) return { action: 'call', payload: {} };
    if (legal.includes('all_in')) return { action: 'all_in', payload: {} };
  }
  return { action: 'fold', payload: {} };
}

const CHESS_VALUES = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 20000 };

function materialDiff(board, color) {
  let diff = 0;
  for (const p of board) {
    if (!p) continue;
    const v = CHESS_VALUES[pieceType(p)] ?? 0;
    if (pieceType(p) === 'k') continue;
    diff += pieceColor(p) === color ? v : -v;
  }
  return diff;
}

export function chooseChessBotAction(state, seatIdx, rng = Math.random) {
  const seatObj = state.seats[seatIdx];
  if (!seatObj || state.phase !== 'playing') return null;
  const color = seatObj.color;
  const enemy = enemyOf(color);

  if (state.drawOffer === enemy) {
    const diff = materialDiff(state.board, color);
    return { action: diff <= -300 ? 'accept_draw' : 'decline_draw', payload: {} };
  }
  if (state.turn !== color) return null;

  const legal = generateChessMoves(state, color);
  if (legal.length === 0) return null;

  let best = legal[0];
  let bestScore = -Infinity;

  for (const move of legal) {
    let score = rng() * 6;
    const movedVal = CHESS_VALUES[pieceType(move.piece)] ?? 100;
    if (move.captured) {
      const capVal = CHESS_VALUES[pieceType(move.captured)] ?? 100;
      score += capVal * 10 - movedVal * 0.4;
    }
    if (move.promotion) {
      score += (CHESS_VALUES[move.promotion] ?? 0) * 6;
    }
    if (move.castling) score += 45;

    const tr = Math.floor(move.toSq / 8);
    const tc = move.toSq % 8;
    if ((tr === 3 || tr === 4) && (tc === 3 || tc === 4)) score += 28;
    else if (tr >= 2 && tr <= 5 && tc >= 2 && tc <= 5) score += 10;

    const nextBoard = applyMoveToBoard(state.board, move);
    const givesCheck = isInCheck(nextBoard, enemy);
    if (givesCheck) score += 35;

    if (isSquareAttacked(nextBoard, move.toSq, enemy)) {
      const defended = isSquareAttacked(nextBoard, move.toSq, color);
      score -= defended ? Math.max(0, movedVal - 120) * 0.35 : movedVal * 0.85;
    }

    if (score > bestScore) {
      bestScore = score;
      best = move;
    }
  }

  return {
    action: 'move',
    payload: {
      from: best.from,
      to: best.to,
      ...(best.promotion ? { promotion: best.promotion } : {}),
    },
  };
}

export function chooseCheckersBotAction(state, seatIdx, rng = Math.random) {
  const seatObj = state.seats[seatIdx];
  if (!seatObj || state.phase !== 'playing') return null;
  const color = seatObj.color;
  if (state.turn !== color) return null;

  const legal = generateCheckersLegalMoves(state, color);
  if (legal.length === 0) return null;

  const enemy = checkersEnemy(color);
  let best = legal[0];
  let bestScore = -Infinity;

  for (const move of legal) {
    let score = rng() * 6;
    if (move.capture) score += 120;
    if (move.crowns) score += 90;
    const [fr, fc] = move.from;
    const [tr, tc] = move.to;
    if (tc >= 2 && tc <= 5) score += 14;
    // Slight forward progress preference
    score += color === 'd' ? (7 - tr) * 3 : tr * 3;

    // 1-ply safety: check if opponent can immediately jump our landed piece
    const nextBoard = state.board.map((row) => [...row]);
    const piece = nextBoard[fr][fc];
    nextBoard[fr][fc] = null;
    if (move.capture) nextBoard[move.capture[0]][move.capture[1]] = null;
    nextBoard[tr][tc] = move.crowns ? piece.toUpperCase() : piece;

    let vulnerable = false;
    for (let r = 0; r < 8 && !vulnerable; r++) {
      for (let c = 0; c < 8 && !vulnerable; c++) {
        if (!nextBoard[r][c] || checkersColor(nextBoard[r][c]) !== enemy) continue;
        const oppJumps = jumpsFromSquare(nextBoard, r, c);
        if (oppJumps.some((j) => j.capture[0] === tr && j.capture[1] === tc)) {
          vulnerable = true;
        }
      }
    }
    if (vulnerable) score -= 75;

    if (score > bestScore) {
      bestScore = score;
      best = move;
    }
  }

  return { action: 'move', payload: { from: best.from, to: best.to } };
}

export function chooseLiarsDiceBotAction(state, seatIdx, rng = Math.random) {
  const seatObj = state.seats[seatIdx];
  if (!seatObj || state.phase !== 'bidding' || state.turnSeat !== seatIdx) return null;

  const total = totalDiceInPlay(state);
  const ownDice = seatObj.dice ?? [];
  const otherDice = Math.max(0, total - ownDice.length);

  const countFor = (face) => ownDice.filter((d) => d === face || d === 1).length;

  let bestFace = 2;
  let bestCount = -1;
  for (let f = 2; f <= 6; f++) {
    const c = countFor(f);
    if (c > bestCount || (c === bestCount && f > bestFace)) {
      bestCount = c;
      bestFace = f;
    }
  }

  if (!state.currentBid) {
    const qty = Math.max(1, Math.min(total, Math.max(1, bestCount + Math.floor(otherDice * 0.2))));
    return { action: 'bid', payload: { quantity: qty, face: bestFace } };
  }

  const cur = state.currentBid;
  const expectedCur = countFor(cur.face) + otherDice * (1 / 3);
  const skepticism = 0.85 + (rng() - 0.5) * 0.4;

  if (cur.quantity > expectedCur + skepticism || cur.quantity >= total) {
    return { action: 'call_liar', payload: {} };
  }

  // Try raising face at same quantity if bot holds a stronger higher face
  for (let f = cur.face + 1; f <= 6; f++) {
    const exp = countFor(f) + otherDice * (1 / 3);
    if (cur.quantity <= exp + 0.5 && isValidLiarsDiceBid(cur, { quantity: cur.quantity, face: f }, total)) {
      return { action: 'bid', payload: { quantity: cur.quantity, face: f } };
    }
  }

  // Otherwise try quantity + 1 on best face
  const nextQty = cur.quantity + 1;
  const expNext = bestCount + otherDice * (1 / 3);
  if (nextQty <= expNext + 0.6 && isValidLiarsDiceBid(cur, { quantity: nextQty, face: bestFace }, total)) {
    return { action: 'bid', payload: { quantity: nextQty, face: bestFace } };
  }

  return { action: 'call_liar', payload: {} };
}

export function chooseBotAction(game, state, seatIdx, rng = Math.random) {
  if (game === 'poker') return choosePokerBotAction(state, seatIdx, rng);
  if (game === 'chess') return chooseChessBotAction(state, seatIdx, rng);
  if (game === 'checkers') return chooseCheckersBotAction(state, seatIdx, rng);
  if (game === 'liars-dice') return chooseLiarsDiceBotAction(state, seatIdx, rng);
  return null;
}
