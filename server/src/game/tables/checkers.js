// Server-authoritative 8x8 American Checkers / Draughts engine (2 seats: Dark seat 0, Light seat 1).
// Rules: diagonal moves on dark squares, mandatory captures (forced jumps), multi-jump chains,
// crowning to King on opposite back rank (ends turn upon crowning), win when opponent has no
// pieces or no legal moves, resign, rematch. ZERO LP / ZERO currency.

export const CHECKERS_MIN_SEATS = 2;
export const CHECKERS_MAX_SEATS = 2;

const FILES = 'abcdefgh';

function fail(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

export function checkersColor(piece) {
  if (!piece) return null;
  return piece.toLowerCase(); // 'd' or 'l'
}

export function isKing(piece) {
  return piece === 'D' || piece === 'L';
}

export function enemyColor(color) {
  return color === 'd' ? 'l' : 'd';
}

export function parseCheckersSquare(input) {
  if (Array.isArray(input) && input.length === 2 && Number.isInteger(input[0]) && Number.isInteger(input[1])) {
    const [r, c] = input;
    return r >= 0 && r < 8 && c >= 0 && c < 8 ? { r, c } : null;
  }
  if (typeof input === 'object' && input !== null && Number.isInteger(input.r) && Number.isInteger(input.c)) {
    const { r, c } = input;
    return r >= 0 && r < 8 && c >= 0 && c < 8 ? { r, c } : null;
  }
  if (Number.isInteger(input) && input >= 0 && input < 64) {
    return { r: Math.floor(input / 8), c: input % 8 };
  }
  if (typeof input === 'string' && input.length === 2) {
    const c = FILES.indexOf(input[0].toLowerCase());
    const rank = Number(input[1]);
    if (c >= 0 && Number.isInteger(rank) && rank >= 1 && rank <= 8) {
      return { r: 8 - rank, c };
    }
  }
  return null;
}

export function createInitialCheckersBoard() {
  const board = Array.from({ length: 8 }, () => Array(8).fill(null));
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      if ((r + c) % 2 !== 1) continue;
      if (r <= 2) board[r][c] = 'l'; // Light on top (rows 0..2), moves down (+1)
      else if (r >= 5) board[r][c] = 'd'; // Dark on bottom (rows 5..7), moves up (-1)
    }
  }
  return board;
}

function moveDirs(piece) {
  if (isKing(piece)) return [[-1, -1], [-1, 1], [1, -1], [1, 1]];
  return piece === 'd' ? [[-1, -1], [-1, 1]] : [[1, -1], [1, 1]];
}

function crownsOnRow(piece, row) {
  if (isKing(piece)) return false;
  return (piece === 'd' && row === 0) || (piece === 'l' && row === 7);
}

export function jumpsFromSquare(board, r, c) {
  const piece = board[r]?.[c];
  if (!piece) return [];
  const color = checkersColor(piece);
  const enemy = enemyColor(color);
  const jumps = [];
  for (const [dr, dc] of moveDirs(piece)) {
    const mr = r + dr;
    const mc = c + dc;
    const tr = r + dr * 2;
    const tc = c + dc * 2;
    if (tr < 0 || tr >= 8 || tc < 0 || tc >= 8) continue;
    const mid = board[mr][mc];
    if (mid && checkersColor(mid) === enemy && board[tr][tc] === null) {
      jumps.push({
        from: [r, c],
        to: [tr, tc],
        fromSq: r * 8 + c,
        toSq: tr * 8 + tc,
        capture: [mr, mc],
        crowns: crownsOnRow(piece, tr),
      });
    }
  }
  return jumps;
}

export function stepsFromSquare(board, r, c) {
  const piece = board[r]?.[c];
  if (!piece) return [];
  const steps = [];
  for (const [dr, dc] of moveDirs(piece)) {
    const tr = r + dr;
    const tc = c + dc;
    if (tr < 0 || tr >= 8 || tc < 0 || tc >= 8) continue;
    if (board[tr][tc] === null) {
      steps.push({
        from: [r, c],
        to: [tr, tc],
        fromSq: r * 8 + c,
        toSq: tr * 8 + tc,
        capture: null,
        crowns: crownsOnRow(piece, tr),
      });
    }
  }
  return steps;
}

export function generateCheckersLegalMoves(state, color = state.turn) {
  if (state.mustContinueFrom && color === state.turn) {
    const [r, c] = state.mustContinueFrom;
    return jumpsFromSquare(state.board, r, c);
  }
  const jumps = [];
  const steps = [];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const piece = state.board[r][c];
      if (!piece || checkersColor(piece) !== color) continue;
      jumps.push(...jumpsFromSquare(state.board, r, c));
      if (jumps.length === 0) {
        steps.push(...stepsFromSquare(state.board, r, c));
      }
    }
  }
  return jumps.length > 0 ? jumps : steps;
}

export function countPieces(board) {
  let d = 0;
  let l = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (!p) continue;
      if (checkersColor(p) === 'd') d += 1;
      else l += 1;
    }
  }
  return { d, l };
}

function pushLog(state, message) {
  state.log.push(message);
  if (state.log.length > 16) state.log.splice(0, state.log.length - 16);
}

function resetCheckersBoard(state) {
  state.board = createInitialCheckersBoard();
  state.turn = 'd'; // Dark moves first in American Checkers
  state.mustContinueFrom = null;
  state.noProgressPlies = 0;
  state.captured = { d: 0, l: 0 };
  state.moveHistory = [];
  state.lastMove = null;
  state.result = null;
}

export function createCheckersState() {
  const state = {
    game: 'checkers',
    maxSeats: CHECKERS_MAX_SEATS,
    phase: 'waiting', // waiting | playing | finished
    gameNumber: 0,
    seats: [null, null], // 0 = Dark ('d'), 1 = Light ('l')
    board: [],
    turn: 'd',
    mustContinueFrom: null,
    noProgressPlies: 0,
    captured: { d: 0, l: 0 },
    moveHistory: [],
    lastMove: null,
    result: null,
    lastAction: null,
    log: [],
  };
  resetCheckersBoard(state);
  return state;
}

function startCheckersMatch(state, now) {
  state.gameNumber += 1;
  state.phase = 'playing';
  resetCheckersBoard(state);
  state.lastAction = { seat: null, playerId: null, action: 'start', at: now };
  pushLog(state, `Game #${state.gameNumber}: ${state.seats[0].name} (Dark) vs ${state.seats[1].name} (Light).`);
}

export function sitCheckers(state, { playerId, name, seat = null, isBot = false }, { now = Date.now() } = {}) {
  if (state.seats.some((s) => s && s.id === playerId)) {
    throw fail(409, 'already_seated', 'You are already seated at this table');
  }
  let target = seat;
  if (target !== null && target !== undefined) {
    if (!Number.isInteger(target) || target < 0 || target >= CHECKERS_MAX_SEATS) {
      throw fail(400, 'invalid_seat', 'Seat must be 0 (Dark) or 1 (Light)');
    }
    if (state.seats[target]) throw fail(409, 'seat_taken', 'That seat is already occupied');
  } else {
    target = state.seats.findIndex((s) => s === null);
    if (target === -1) throw fail(409, 'table_full', 'Table is full');
  }

  state.seats[target] = {
    seat: target,
    color: target === 0 ? 'd' : 'l',
    id: playerId,
    name: name || playerId,
    isBot: Boolean(isBot),
  };
  pushLog(state, `${state.seats[target].name} joined as ${target === 0 ? 'Dark' : 'Light'}.`);

  if (state.seats[0] && state.seats[1] && state.phase !== 'playing') {
    startCheckersMatch(state, now);
  }
  return target;
}

export function standCheckers(state, playerId, { now = Date.now() } = {}) {
  const idx = state.seats.findIndex((s) => s && s.id === playerId);
  if (idx === -1) return false;
  const leaving = state.seats[idx];
  state.seats[idx] = null;
  pushLog(state, `${leaving.name} left the checkers table.`);

  const remaining = state.seats[1 - idx];
  if (state.phase === 'playing' && remaining) {
    state.phase = 'finished';
    state.mustContinueFrom = null;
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
    resetCheckersBoard(state);
  }
  return true;
}

function legalCheckersActionNames(state, seatIdx) {
  if (seatIdx === null || seatIdx === undefined || !state.seats[seatIdx]) return [];
  if (state.phase === 'finished') {
    return state.seats[0] && state.seats[1] ? ['rematch'] : [];
  }
  if (state.phase !== 'playing') return [];
  const actions = ['resign'];
  if (state.seats[seatIdx].color === state.turn) actions.push('move');
  return actions;
}

export function applyCheckersAction(state, playerId, action, payload = {}, { now = Date.now() } = {}) {
  const idx = state.seats.findIndex((s) => s && s.id === playerId);
  if (idx === -1) throw fail(409, 'not_seated', 'You must sit at the table first');
  const seatObj = state.seats[idx];
  const color = seatObj.color;
  const oppSeat = state.seats[1 - idx];

  if (action === 'rematch') {
    if (state.phase !== 'finished') throw fail(409, 'wrong_phase', 'Game is not finished');
    if (!state.seats[0] || !state.seats[1]) throw fail(409, 'wrong_phase', 'Need two players for a rematch');
    const prevDark = state.seats[0];
    const prevLight = state.seats[1];
    state.seats[0] = { ...prevLight, seat: 0, color: 'd' };
    state.seats[1] = { ...prevDark, seat: 1, color: 'l' };
    startCheckersMatch(state, now);
    return { gameCompleted: false };
  }

  if (state.phase !== 'playing') {
    throw fail(409, 'wrong_phase', 'No checkers game is currently in progress');
  }

  if (action === 'resign') {
    state.phase = 'finished';
    state.mustContinueFrom = null;
    state.result = {
      winner: oppSeat ? oppSeat.color : enemyColor(color),
      winnerSeat: oppSeat ? oppSeat.seat : (1 - idx),
      winnerId: oppSeat?.id ?? null,
      reason: 'resign',
      participantIds: state.seats.filter(Boolean).map((s) => s.id),
    };
    state.lastAction = { seat: idx, playerId, action: 'resign', at: now };
    pushLog(state, `${seatObj.name} resigned.`);
    return { gameCompleted: true };
  }

  if (action !== 'move') {
    throw fail(400, 'invalid_action', `Unknown checkers action: ${action}`);
  }

  if (state.turn !== color) {
    throw fail(409, 'not_your_turn', 'It is not your turn');
  }

  const from = parseCheckersSquare(payload?.from);
  const to = parseCheckersSquare(payload?.to);
  if (!from || !to) {
    throw fail(400, 'invalid_move', 'Move requires valid from and to coordinates');
  }

  const legal = generateCheckersLegalMoves(state, color);
  const chosen = legal.find((m) => m.from[0] === from.r && m.from[1] === from.c
    && m.to[0] === to.r && m.to[1] === to.c);
  if (!chosen) {
    const hasJumps = legal.some((m) => m.capture !== null);
    throw fail(400, 'invalid_move', hasJumps
      ? 'Illegal checkers move (mandatory capture or multi-jump continuation required)'
      : 'Illegal checkers move');
  }

  // Execute move
  const [fr, fc] = chosen.from;
  const [tr, tc] = chosen.to;
  const movingPiece = state.board[fr][fc];
  const wasKing = isKing(movingPiece);
  state.board[fr][fc] = null;

  let capturedPiece = null;
  if (chosen.capture) {
    const [cr, cc] = chosen.capture;
    capturedPiece = state.board[cr][cc];
    state.board[cr][cc] = null;
    state.captured[color] += 1;
  }

  const crowned = chosen.crowns;
  state.board[tr][tc] = crowned ? movingPiece.toUpperCase() : movingPiece;

  if (capturedPiece || !wasKing) state.noProgressPlies = 0;
  else state.noProgressPlies += 1;

  // Multi-jump chain check: if capture occurred and piece was NOT just crowned, check for another jump
  let continuedJump = false;
  if (chosen.capture && !crowned) {
    const followUps = jumpsFromSquare(state.board, tr, tc);
    if (followUps.length > 0) {
      state.mustContinueFrom = [tr, tc];
      continuedJump = true;
    }
  }

  const moveRecord = {
    color,
    from: [fr, fc],
    to: [tr, tc],
    capture: chosen.capture ? [...chosen.capture] : null,
    crowned,
    continuedJump,
  };
  state.lastMove = moveRecord;
  state.moveHistory.push(moveRecord);
  state.lastAction = { seat: idx, playerId, action: 'move', from: [fr, fc], to: [tr, tc], crowned, at: now };

  if (continuedJump) {
    pushLog(state, `${seatObj.name} jumped and must continue jumping.`);
    return { gameCompleted: false };
  }

  state.mustContinueFrom = null;
  state.turn = enemyColor(color);

  const counts = countPieces(state.board);
  const oppPieces = counts[state.turn];
  const oppMoves = oppPieces > 0 ? generateCheckersLegalMoves(state, state.turn) : [];

  let gameCompleted = false;
  if (oppPieces === 0 || oppMoves.length === 0) {
    state.phase = 'finished';
    gameCompleted = true;
    state.result = {
      winner: color,
      winnerSeat: idx,
      winnerId: playerId,
      reason: oppPieces === 0 ? 'no_pieces' : 'no_moves',
      participantIds: state.seats.filter(Boolean).map((s) => s.id),
    };
    pushLog(state, `${seatObj.name} wins (${oppPieces === 0 ? 'captured all pieces' : 'no legal moves'})!`);
  } else if (state.noProgressPlies >= 80) {
    state.phase = 'finished';
    gameCompleted = true;
    state.result = {
      winner: null,
      winnerSeat: null,
      winnerId: null,
      reason: 'forty_move',
      participantIds: state.seats.filter(Boolean).map((s) => s.id),
    };
    pushLog(state, 'Draw by 40-move rule.');
  } else {
    pushLog(state, `${seatObj.name} ${chosen.capture ? 'captured' : 'moved'}${crowned ? ' and crowned a King!' : '.'}`);
  }

  return { gameCompleted };
}

export function viewCheckersFor(state, viewerId) {
  const viewerSeat = state.seats.findIndex((s) => s && s.id === viewerId);
  const turnSeat = state.phase === 'playing' ? (state.turn === 'd' ? 0 : 1) : null;
  const turnPlayerId = turnSeat !== null ? (state.seats[turnSeat]?.id ?? null) : null;
  const activeMoves = state.phase === 'playing' ? generateCheckersLegalMoves(state, state.turn) : [];
  const mustJump = activeMoves.some((m) => m.capture !== null);

  return {
    game: 'checkers',
    phase: state.phase,
    gameNumber: state.gameNumber,
    seats: state.seats.map((s) => (s ? { ...s } : null)),
    turn: state.turn,
    turnSeat,
    turnPlayerId,
    turnDeadline: null,
    turnRemainingMs: null,
    board: state.board.map((row) => [...row]),
    mustContinueFrom: state.mustContinueFrom ? [...state.mustContinueFrom] : null,
    mustJump,
    counts: countPieces(state.board),
    captured: { ...state.captured },
    legalActions: legalCheckersActionNames(state, viewerSeat),
    legalMoves: (state.phase === 'playing' && viewerSeat !== -1 && viewerSeat === turnSeat) ? activeMoves : [],
    lastMove: state.lastMove ? structuredClone(state.lastMove) : null,
    moveCount: state.moveHistory.length,
    result: state.result ? structuredClone(state.result) : null,
    lastAction: state.lastAction ? { ...state.lastAction } : null,
    log: [...state.log],
  };
}
