// Server-authoritative Chess engine (2 seats: White seat 0, Black seat 1).
// Full standard rules: legal moves with pin/check validation, castling (K/Q), en passant,
// pawn promotion (q|r|b|n), checkmate, stalemate, 50-move rule, insufficient material,
// draw offers, resign, rematch. ZERO LP / ZERO currency.

export const CHESS_MIN_SEATS = 2;
export const CHESS_MAX_SEATS = 2;
export const INITIAL_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const FILES = 'abcdefgh';
const PROMO_TYPES = new Set(['q', 'r', 'b', 'n']);

function fail(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

export function sqToAlg(sq) {
  const r = Math.floor(sq / 8);
  const c = sq % 8;
  return `${FILES[c]}${8 - r}`;
}

export function algToSq(alg) {
  if (Number.isInteger(alg) && alg >= 0 && alg < 64) return alg;
  if (typeof alg !== 'string' || alg.length !== 2) return -1;
  const c = FILES.indexOf(alg[0].toLowerCase());
  const rank = Number(alg[1]);
  if (c < 0 || !Number.isInteger(rank) || rank < 1 || rank > 8) return -1;
  return (8 - rank) * 8 + c;
}

export function pieceColor(piece) {
  if (!piece) return null;
  return piece === piece.toUpperCase() ? 'w' : 'b';
}

export function pieceType(piece) {
  if (!piece) return null;
  return piece.toLowerCase();
}

export function enemyOf(color) {
  return color === 'w' ? 'b' : 'w';
}

function makePiece(color, type) {
  return color === 'w' ? type.toUpperCase() : type.toLowerCase();
}

export function parseFen(fen) {
  const parts = String(fen).trim().split(/\s+/);
  if (parts.length < 4) throw new Error(`Invalid FEN: ${fen}`);
  const rows = parts[0].split('/');
  if (rows.length !== 8) throw new Error(`Invalid FEN board: ${fen}`);
  const board = new Array(64).fill(null);
  for (let r = 0; r < 8; r++) {
    let c = 0;
    for (const ch of rows[r]) {
      if (ch >= '1' && ch <= '8') {
        c += Number(ch);
      } else if ('pnbrqkPNBRQK'.includes(ch)) {
        if (c >= 8) throw new Error(`Invalid FEN row ${r}: ${fen}`);
        board[r * 8 + c] = ch;
        c += 1;
      } else {
        throw new Error(`Invalid FEN char '${ch}'`);
      }
    }
    if (c !== 8) throw new Error(`Incomplete FEN row ${r}: ${fen}`);
  }
  const turn = parts[1] === 'b' ? 'b' : 'w';
  const castleStr = parts[2] || '-';
  const castling = {
    wK: castleStr.includes('K'),
    wQ: castleStr.includes('Q'),
    bK: castleStr.includes('k'),
    bQ: castleStr.includes('q'),
  };
  const ep = parts[3] === '-' ? null : algToSq(parts[3]);
  const halfmoveClock = Number.isInteger(Number(parts[4])) ? Number(parts[4]) : 0;
  const fullmoveNumber = Number.isInteger(Number(parts[5])) && Number(parts[5]) >= 1 ? Number(parts[5]) : 1;
  return { board, turn, castling, enPassant: ep >= 0 ? ep : null, halfmoveClock, fullmoveNumber };
}

export function toFen({ board, turn, castling, enPassant, halfmoveClock, fullmoveNumber }) {
  const rows = [];
  for (let r = 0; r < 8; r++) {
    let row = '';
    let empty = 0;
    for (let c = 0; c < 8; c++) {
      const p = board[r * 8 + c];
      if (!p) {
        empty += 1;
      } else {
        if (empty > 0) { row += String(empty); empty = 0; }
        row += p;
      }
    }
    if (empty > 0) row += String(empty);
    rows.push(row);
  }
  const castleStr = `${castling.wK ? 'K' : ''}${castling.wQ ? 'Q' : ''}${castling.bK ? 'k' : ''}${castling.bQ ? 'q' : ''}` || '-';
  const epStr = enPassant !== null ? sqToAlg(enPassant) : '-';
  return `${rows.join('/')} ${turn} ${castleStr} ${epStr} ${halfmoveClock} ${fullmoveNumber}`;
}

export function isSquareAttacked(board, sq, byColor) {
  const r = Math.floor(sq / 8);
  const c = sq % 8;

  // Pawns
  const pawnDir = byColor === 'w' ? 1 : -1; // white pawns attack upward (from r+1 to r)
  const pawnChar = byColor === 'w' ? 'P' : 'p';
  const pr = r + pawnDir;
  if (pr >= 0 && pr < 8) {
    if (c > 0 && board[pr * 8 + (c - 1)] === pawnChar) return true;
    if (c < 7 && board[pr * 8 + (c + 1)] === pawnChar) return true;
  }

  // Knights
  const knightChar = byColor === 'w' ? 'N' : 'n';
  const knightOffsets = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
  for (const [dr, dc] of knightOffsets) {
    const nr = r + dr;
    const nc = c + dc;
    if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8 && board[nr * 8 + nc] === knightChar) return true;
  }

  // King
  const kingChar = byColor === 'w' ? 'K' : 'k';
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (dr === 0 && dc === 0) continue;
      const nr = r + dr;
      const nc = c + dc;
      if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8 && board[nr * 8 + nc] === kingChar) return true;
    }
  }

  // Bishops / Queens (diagonals)
  const bishopChar = byColor === 'w' ? 'B' : 'b';
  const queenChar = byColor === 'w' ? 'Q' : 'q';
  for (const [dr, dc] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
    let nr = r + dr;
    let nc = c + dc;
    while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
      const p = board[nr * 8 + nc];
      if (p) {
        if (p === bishopChar || p === queenChar) return true;
        break;
      }
      nr += dr;
      nc += dc;
    }
  }

  // Rooks / Queens (orthogonals)
  const rookChar = byColor === 'w' ? 'R' : 'r';
  for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
    let nr = r + dr;
    let nc = c + dc;
    while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
      const p = board[nr * 8 + nc];
      if (p) {
        if (p === rookChar || p === queenChar) return true;
        break;
      }
      nr += dr;
      nc += dc;
    }
  }

  return false;
}

export function findKing(board, color) {
  const k = color === 'w' ? 'K' : 'k';
  return board.indexOf(k);
}

export function isInCheck(board, color) {
  const kSq = findKing(board, color);
  if (kSq < 0) return false;
  return isSquareAttacked(board, kSq, enemyOf(color));
}

export function applyMoveToBoard(board, move) {
  const next = [...board];
  const piece = next[move.fromSq];
  const color = pieceColor(piece);
  next[move.fromSq] = null;

  if (move.enPassant) {
    const fromR = Math.floor(move.fromSq / 8);
    const toC = move.toSq % 8;
    next[fromR * 8 + toC] = null;
  }

  if (move.castling === 'K') {
    const rankBase = color === 'w' ? 56 : 0;
    next[rankBase + 7] = null;
    next[rankBase + 5] = makePiece(color, 'r');
  } else if (move.castling === 'Q') {
    const rankBase = color === 'w' ? 56 : 0;
    next[rankBase + 0] = null;
    next[rankBase + 3] = makePiece(color, 'r');
  }

  next[move.toSq] = move.promotion ? makePiece(color, move.promotion) : piece;
  return next;
}

export function generateLegalMoves(state, color = state.turn) {
  const { board, castling, enPassant } = state;
  const enemy = enemyOf(color);
  const pseudo = [];

  for (let sq = 0; sq < 64; sq++) {
    const piece = board[sq];
    if (!piece || pieceColor(piece) !== color) continue;
    const type = pieceType(piece);
    const r = Math.floor(sq / 8);
    const c = sq % 8;

    if (type === 'p') {
      const dir = color === 'w' ? -1 : 1;
      const startRow = color === 'w' ? 6 : 1;
      const promoRow = color === 'w' ? 0 : 7;
      const pushR = r + dir;

      // Single push
      if (pushR >= 0 && pushR < 8 && board[pushR * 8 + c] === null) {
        const toSq = pushR * 8 + c;
        if (pushR === promoRow) {
          for (const promotion of ['q', 'r', 'b', 'n']) {
            pseudo.push({ fromSq: sq, toSq, piece, captured: null, promotion });
          }
        } else {
          pseudo.push({ fromSq: sq, toSq, piece, captured: null });
          // Double push
          const dblR = r + dir * 2;
          if (r === startRow && board[dblR * 8 + c] === null) {
            pseudo.push({ fromSq: sq, toSq: dblR * 8 + c, piece, captured: null, doublePush: true });
          }
        }
      }

      // Captures & En Passant
      for (const dc of [-1, 1]) {
        const nc = c + dc;
        if (nc < 0 || nc > 7 || pushR < 0 || pushR > 7) continue;
        const toSq = pushR * 8 + nc;
        const target = board[toSq];
        if (target && pieceColor(target) === enemy) {
          if (pushR === promoRow) {
            for (const promotion of ['q', 'r', 'b', 'n']) {
              pseudo.push({ fromSq: sq, toSq, piece, captured: target, promotion });
            }
          } else {
            pseudo.push({ fromSq: sq, toSq, piece, captured: target });
          }
        } else if (enPassant !== null && toSq === enPassant) {
          const capSq = r * 8 + nc;
          const capPiece = board[capSq];
          if (capPiece && pieceColor(capPiece) === enemy && pieceType(capPiece) === 'p') {
            pseudo.push({ fromSq: sq, toSq, piece, captured: capPiece, enPassant: true });
          }
        }
      }
    } else if (type === 'n') {
      for (const [dr, dc] of [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]]) {
        const nr = r + dr;
        const nc = c + dc;
        if (nr < 0 || nr > 7 || nc < 0 || nc > 7) continue;
        const toSq = nr * 8 + nc;
        const target = board[toSq];
        if (!target || pieceColor(target) === enemy) {
          pseudo.push({ fromSq: sq, toSq, piece, captured: target || null });
        }
      }
    } else if (type === 'b' || type === 'r' || type === 'q') {
      const dirs = [];
      if (type === 'b' || type === 'q') dirs.push([-1, -1], [-1, 1], [1, -1], [1, 1]);
      if (type === 'r' || type === 'q') dirs.push([-1, 0], [1, 0], [0, -1], [0, 1]);
      for (const [dr, dc] of dirs) {
        let nr = r + dr;
        let nc = c + dc;
        while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
          const toSq = nr * 8 + nc;
          const target = board[toSq];
          if (!target) {
            pseudo.push({ fromSq: sq, toSq, piece, captured: null });
          } else {
            if (pieceColor(target) === enemy) {
              pseudo.push({ fromSq: sq, toSq, piece, captured: target });
            }
            break;
          }
          nr += dr;
          nc += dc;
        }
      }
    } else if (type === 'k') {
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (dr === 0 && dc === 0) continue;
          const nr = r + dr;
          const nc = c + dc;
          if (nr < 0 || nr > 7 || nc < 0 || nc > 7) continue;
          const toSq = nr * 8 + nc;
          const target = board[toSq];
          if (!target || pieceColor(target) === enemy) {
            pseudo.push({ fromSq: sq, toSq, piece, captured: target || null });
          }
        }
      }

      // Castling
      const homeBase = color === 'w' ? 56 : 0;
      const kingHome = homeBase + 4;
      const rookChar = makePiece(color, 'r');
      if (sq === kingHome && !isSquareAttacked(board, kingHome, enemy)) {
        const canK = color === 'w' ? castling.wK : castling.bK;
        if (canK && board[homeBase + 7] === rookChar
          && board[homeBase + 5] === null && board[homeBase + 6] === null
          && !isSquareAttacked(board, homeBase + 5, enemy)
          && !isSquareAttacked(board, homeBase + 6, enemy)) {
          pseudo.push({ fromSq: kingHome, toSq: homeBase + 6, piece, captured: null, castling: 'K' });
        }
        const canQ = color === 'w' ? castling.wQ : castling.bQ;
        if (canQ && board[homeBase + 0] === rookChar
          && board[homeBase + 1] === null && board[homeBase + 2] === null && board[homeBase + 3] === null
          && !isSquareAttacked(board, homeBase + 3, enemy)
          && !isSquareAttacked(board, homeBase + 2, enemy)) {
          pseudo.push({ fromSq: kingHome, toSq: homeBase + 2, piece, captured: null, castling: 'Q' });
        }
      }
    }
  }

  const legal = [];
  for (const m of pseudo) {
    const nextBoard = applyMoveToBoard(board, m);
    if (!isInCheck(nextBoard, color)) {
      legal.push({
        from: sqToAlg(m.fromSq),
        to: sqToAlg(m.toSq),
        fromSq: m.fromSq,
        toSq: m.toSq,
        piece: m.piece,
        captured: m.captured,
        promotion: m.promotion || null,
        castling: m.castling || null,
        enPassant: Boolean(m.enPassant),
        doublePush: Boolean(m.doublePush),
      });
    }
  }
  return legal;
}

export function isInsufficientMaterial(board) {
  const pieces = [];
  for (let sq = 0; sq < 64; sq++) {
    const p = board[sq];
    if (!p) continue;
    const t = pieceType(p);
    if (t === 'k') continue;
    pieces.push({ color: pieceColor(p), type: t, sq, sqColor: (Math.floor(sq / 8) + (sq % 8)) % 2 });
  }
  if (pieces.length === 0) return true; // K vs K
  if (pieces.length === 1 && (pieces[0].type === 'n' || pieces[0].type === 'b')) return true; // K+minor vs K
  if (pieces.length === 2 && pieces[0].type === 'b' && pieces[1].type === 'b'
    && pieces[0].color !== pieces[1].color && pieces[0].sqColor === pieces[1].sqColor) {
    return true; // K+B vs K+B same color
  }
  return false;
}

function pushLog(state, message) {
  state.log.push(message);
  if (state.log.length > 16) state.log.splice(0, state.log.length - 16);
}

function resetBoardState(state, fen = INITIAL_FEN) {
  const parsed = parseFen(fen);
  state.board = parsed.board;
  state.turn = parsed.turn;
  state.castling = parsed.castling;
  state.enPassant = parsed.enPassant;
  state.halfmoveClock = parsed.halfmoveClock;
  state.fullmoveNumber = parsed.fullmoveNumber;
  state.inCheck = isInCheck(state.board, state.turn);
  state.captured = { w: [], b: [] };
  state.moveHistory = [];
  state.drawOffer = null;
  state.result = null;
  state.lastMove = null;
}

export function createChessState() {
  const state = {
    game: 'chess',
    maxSeats: CHESS_MAX_SEATS,
    phase: 'waiting', // waiting | playing | finished
    gameNumber: 0,
    seats: [null, null], // 0 = white, 1 = black
    board: [],
    turn: 'w',
    castling: { wK: true, wQ: true, bK: true, bQ: true },
    enPassant: null,
    halfmoveClock: 0,
    fullmoveNumber: 1,
    inCheck: false,
    captured: { w: [], b: [] },
    moveHistory: [],
    drawOffer: null,
    result: null,
    lastMove: null,
    lastAction: null,
    log: [],
  };
  resetBoardState(state);
  return state;
}

export function loadChessFen(state, fen) {
  resetBoardState(state, fen);
}

function startChessMatch(state, now) {
  state.gameNumber += 1;
  state.phase = 'playing';
  resetBoardState(state);
  state.lastAction = { seat: null, playerId: null, action: 'start', at: now };
  pushLog(state, `Game #${state.gameNumber}: ${state.seats[0].name} (White) vs ${state.seats[1].name} (Black).`);
}

export function sitChess(state, { playerId, name, seat = null, isBot = false }, { now = Date.now() } = {}) {
  if (state.seats.some((s) => s && s.id === playerId)) {
    throw fail(409, 'already_seated', 'You are already seated at this table');
  }
  let target = seat;
  if (target !== null && target !== undefined) {
    if (!Number.isInteger(target) || target < 0 || target >= CHESS_MAX_SEATS) {
      throw fail(400, 'invalid_seat', 'Seat must be 0 (White) or 1 (Black)');
    }
    if (state.seats[target]) throw fail(409, 'seat_taken', 'That seat is already occupied');
  } else {
    target = state.seats.findIndex((s) => s === null);
    if (target === -1) throw fail(409, 'table_full', 'Table is full');
  }

  state.seats[target] = {
    seat: target,
    color: target === 0 ? 'w' : 'b',
    id: playerId,
    name: name || playerId,
    isBot: Boolean(isBot),
  };
  pushLog(state, `${state.seats[target].name} joined as ${target === 0 ? 'White' : 'Black'}.`);

  if (state.seats[0] && state.seats[1] && state.phase !== 'playing') {
    startChessMatch(state, now);
  }
  return target;
}

export function standChess(state, playerId, { now = Date.now() } = {}) {
  const idx = state.seats.findIndex((s) => s && s.id === playerId);
  if (idx === -1) return false;
  const leaving = state.seats[idx];
  state.seats[idx] = null;
  pushLog(state, `${leaving.name} left the chess table.`);

  const remaining = state.seats[1 - idx];
  if (state.phase === 'playing' && remaining) {
    state.phase = 'finished';
    state.drawOffer = null;
    state.result = {
      winner: remaining.color,
      winnerSeat: remaining.seat,
      winnerId: remaining.id,
      reason: 'forfeit',
      participantIds: [leaving.id, remaining.id],
    };
    state.lastAction = { seat: idx, playerId, action: 'forfeit', at: now };
    pushLog(state, `${remaining.name} wins by forfeit.`);
  } else if (!remaining) {
    state.phase = 'waiting';
    resetBoardState(state);
  }
  return true;
}

function legalChessActionNames(state, seatIdx) {
  if (seatIdx === null || seatIdx === undefined || !state.seats[seatIdx]) return [];
  if (state.phase === 'finished') {
    return state.seats[0] && state.seats[1] ? ['rematch'] : [];
  }
  if (state.phase !== 'playing') return [];
  const color = state.seats[seatIdx].color;
  const actions = ['resign'];
  if (state.turn === color) actions.push('move');
  if (state.drawOffer && state.drawOffer !== color) {
    actions.push('accept_draw', 'decline_draw');
  } else if (state.drawOffer !== color) {
    actions.push('offer_draw');
  }
  return actions;
}

export function applyChessAction(state, playerId, action, payload = {}, { now = Date.now() } = {}) {
  const idx = state.seats.findIndex((s) => s && s.id === playerId);
  if (idx === -1) throw fail(409, 'not_seated', 'You must sit at the table first');
  const seatObj = state.seats[idx];
  const color = seatObj.color;
  const oppSeat = state.seats[1 - idx];

  if (action === 'rematch') {
    if (state.phase !== 'finished') throw fail(409, 'wrong_phase', 'Game is not finished');
    if (!state.seats[0] || !state.seats[1]) throw fail(409, 'wrong_phase', 'Need two players for a rematch');
    // Swap colors for fairness
    const prevWhite = state.seats[0];
    const prevBlack = state.seats[1];
    state.seats[0] = { ...prevBlack, seat: 0, color: 'w' };
    state.seats[1] = { ...prevWhite, seat: 1, color: 'b' };
    startChessMatch(state, now);
    return { gameCompleted: false };
  }

  if (state.phase !== 'playing') {
    throw fail(409, 'wrong_phase', 'No chess game is currently in progress');
  }

  if (action === 'resign') {
    state.phase = 'finished';
    state.drawOffer = null;
    state.result = {
      winner: oppSeat ? oppSeat.color : enemyOf(color),
      winnerSeat: oppSeat ? oppSeat.seat : (1 - idx),
      winnerId: oppSeat?.id ?? null,
      reason: 'resign',
      participantIds: state.seats.filter(Boolean).map((s) => s.id),
    };
    state.lastAction = { seat: idx, playerId, action: 'resign', at: now };
    pushLog(state, `${seatObj.name} resigned. ${oppSeat ? `${oppSeat.name} wins.` : ''}`);
    return { gameCompleted: true };
  }

  if (action === 'offer_draw') {
    if (state.drawOffer === enemyOf(color)) {
      state.phase = 'finished';
      state.drawOffer = null;
      state.result = {
        winner: null,
        winnerSeat: null,
        winnerId: null,
        reason: 'draw_agreement',
        participantIds: state.seats.filter(Boolean).map((s) => s.id),
      };
      state.lastAction = { seat: idx, playerId, action: 'accept_draw', at: now };
      pushLog(state, 'Draw agreed.');
      return { gameCompleted: true };
    }
    state.drawOffer = color;
    state.lastAction = { seat: idx, playerId, action: 'offer_draw', at: now };
    pushLog(state, `${seatObj.name} offered a draw.`);
    return { gameCompleted: false };
  }

  if (action === 'accept_draw') {
    if (state.drawOffer !== enemyOf(color)) {
      throw fail(409, 'illegal_action', 'No draw offer to accept');
    }
    state.phase = 'finished';
    state.drawOffer = null;
    state.result = {
      winner: null,
      winnerSeat: null,
      winnerId: null,
      reason: 'draw_agreement',
      participantIds: state.seats.filter(Boolean).map((s) => s.id),
    };
    state.lastAction = { seat: idx, playerId, action: 'accept_draw', at: now };
    pushLog(state, `${seatObj.name} accepted the draw.`);
    return { gameCompleted: true };
  }

  if (action === 'decline_draw') {
    if (state.drawOffer !== enemyOf(color)) {
      throw fail(409, 'illegal_action', 'No draw offer to decline');
    }
    state.drawOffer = null;
    state.lastAction = { seat: idx, playerId, action: 'decline_draw', at: now };
    pushLog(state, `${seatObj.name} declined the draw offer.`);
    return { gameCompleted: false };
  }

  if (action !== 'move') {
    throw fail(400, 'invalid_action', `Unknown chess action: ${action}`);
  }

  if (state.turn !== color) {
    throw fail(409, 'not_your_turn', 'It is not your turn');
  }

  const fromSq = algToSq(payload?.from);
  const toSq = algToSq(payload?.to);
  if (fromSq < 0 || toSq < 0) {
    throw fail(400, 'invalid_move', 'Move requires valid from and to squares (e.g. e2, e4)');
  }
  const reqPromo = payload?.promotion ? String(payload.promotion).toLowerCase() : null;
  if (reqPromo !== null && !PROMO_TYPES.has(reqPromo)) {
    throw fail(400, 'invalid_move', 'Promotion must be one of q, r, b, n');
  }

  const legal = generateLegalMoves(state, color);
  const candidates = legal.filter((m) => m.fromSq === fromSq && m.toSq === toSq);
  if (candidates.length === 0) {
    throw fail(400, 'invalid_move', `Illegal chess move: ${sqToAlg(fromSq)} to ${sqToAlg(toSq)}`);
  }

  let chosen;
  if (candidates[0].promotion) {
    const want = reqPromo ?? 'q';
    chosen = candidates.find((m) => m.promotion === want);
    if (!chosen) throw fail(400, 'invalid_move', 'Invalid pawn promotion piece');
  } else {
    chosen = candidates[0];
  }

  // Apply move
  state.board = applyMoveToBoard(state.board, chosen);
  if (chosen.captured) {
    state.captured[color].push(chosen.captured);
  }

  // Update castling rights (king move, rook move, or rook captured on home corner)
  const movedType = pieceType(chosen.piece);
  if (movedType === 'k') {
    if (color === 'w') { state.castling.wK = false; state.castling.wQ = false; }
    else { state.castling.bK = false; state.castling.bQ = false; }
  }
  if (chosen.fromSq === 63 || chosen.toSq === 63) state.castling.wK = false;
  if (chosen.fromSq === 56 || chosen.toSq === 56) state.castling.wQ = false;
  if (chosen.fromSq === 7 || chosen.toSq === 7) state.castling.bK = false;
  if (chosen.fromSq === 0 || chosen.toSq === 0) state.castling.bQ = false;

  // En passant target
  if (chosen.doublePush) {
    state.enPassant = (chosen.fromSq + chosen.toSq) / 2;
  } else {
    state.enPassant = null;
  }

  // Clocks
  if (movedType === 'p' || chosen.captured) state.halfmoveClock = 0;
  else state.halfmoveClock += 1;
  if (color === 'b') state.fullmoveNumber += 1;

  // Switch turn & clear draw offer
  state.turn = enemyOf(color);
  state.drawOffer = null;
  state.inCheck = isInCheck(state.board, state.turn);

  const notation = chosen.castling === 'K' ? 'O-O'
    : chosen.castling === 'Q' ? 'O-O-O'
      : `${chosen.from}${chosen.captured ? 'x' : '-'}${chosen.to}${chosen.promotion ? `=${chosen.promotion.toUpperCase()}` : ''}`;

  const moveRecord = {
    from: chosen.from,
    to: chosen.to,
    piece: chosen.piece,
    captured: chosen.captured,
    promotion: chosen.promotion,
    castling: chosen.castling,
    enPassant: chosen.enPassant,
    notation,
    fen: toFen(state),
  };
  state.lastMove = moveRecord;
  state.moveHistory.push(moveRecord);
  state.lastAction = { seat: idx, playerId, action: 'move', from: chosen.from, to: chosen.to, promotion: chosen.promotion, at: now };

  // Check game end conditions
  const oppMoves = generateLegalMoves(state, state.turn);
  let gameCompleted = false;
  if (oppMoves.length === 0) {
    state.phase = 'finished';
    gameCompleted = true;
    if (state.inCheck) {
      state.result = {
        winner: color,
        winnerSeat: idx,
        winnerId: playerId,
        reason: 'checkmate',
        participantIds: state.seats.filter(Boolean).map((s) => s.id),
      };
      pushLog(state, `${seatObj.name} played ${notation} — Checkmate!`);
    } else {
      state.result = {
        winner: null,
        winnerSeat: null,
        winnerId: null,
        reason: 'stalemate',
        participantIds: state.seats.filter(Boolean).map((s) => s.id),
      };
      pushLog(state, `${seatObj.name} played ${notation} — Stalemate!`);
    }
  } else if (state.halfmoveClock >= 100) {
    state.phase = 'finished';
    gameCompleted = true;
    state.result = {
      winner: null,
      winnerSeat: null,
      winnerId: null,
      reason: 'fifty_move',
      participantIds: state.seats.filter(Boolean).map((s) => s.id),
    };
    pushLog(state, 'Draw by 50-move rule.');
  } else if (isInsufficientMaterial(state.board)) {
    state.phase = 'finished';
    gameCompleted = true;
    state.result = {
      winner: null,
      winnerSeat: null,
      winnerId: null,
      reason: 'insufficient_material',
      participantIds: state.seats.filter(Boolean).map((s) => s.id),
    };
    pushLog(state, 'Draw by insufficient material.');
  } else {
    pushLog(state, `${seatObj.name} played ${notation}${state.inCheck ? '+' : ''}.`);
  }

  return { gameCompleted };
}

export function viewChessFor(state, viewerId) {
  const viewerSeat = state.seats.findIndex((s) => s && s.id === viewerId);
  const turnSeat = state.phase === 'playing' ? (state.turn === 'w' ? 0 : 1) : null;
  const turnPlayerId = turnSeat !== null ? (state.seats[turnSeat]?.id ?? null) : null;

  const legalMoves = (state.phase === 'playing' && viewerSeat !== -1 && viewerSeat === turnSeat)
    ? generateLegalMoves(state, state.turn).map(({ from, to, promotion, captured, castling, enPassant }) => ({
      from, to, promotion, capture: Boolean(captured), castling, enPassant,
    }))
    : [];

  return {
    game: 'chess',
    phase: state.phase,
    gameNumber: state.gameNumber,
    seats: state.seats.map((s) => (s ? { ...s } : null)),
    turn: state.turn,
    turnSeat,
    turnPlayerId,
    turnDeadline: null,
    turnRemainingMs: null,
    board: [...state.board],
    fen: toFen(state),
    castling: { ...state.castling },
    enPassant: state.enPassant !== null ? sqToAlg(state.enPassant) : null,
    halfmoveClock: state.halfmoveClock,
    fullmoveNumber: state.fullmoveNumber,
    inCheck: state.inCheck,
    captured: { w: [...state.captured.w], b: [...state.captured.b] },
    drawOffer: state.drawOffer,
    legalActions: legalChessActionNames(state, viewerSeat),
    legalMoves,
    lastMove: state.lastMove ? { ...state.lastMove } : null,
    moveCount: state.moveHistory.length,
    result: state.result ? structuredClone(state.result) : null,
    lastAction: state.lastAction ? { ...state.lastAction } : null,
    log: [...state.log],
  };
}
