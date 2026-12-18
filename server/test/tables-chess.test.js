import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyChessAction,
  createChessState,
  generateLegalMoves,
  loadChessFen,
  sitChess,
  standChess,
  viewChessFor,
  createTableManager,
} from '../src/game/tables/index.js';

function twoPlayerChess(fen = null) {
  const state = createChessState();
  sitChess(state, { playerId: 'white', name: 'White', seat: 0 });
  sitChess(state, { playerId: 'black', name: 'Black', seat: 1 });
  if (fen) loadChessFen(state, fen);
  return state;
}

test('Chess starting position has 20 legal moves, enforces turns, and exposes legalMoves only to active player', () => {
  const state = twoPlayerChess();
  assert.equal(state.phase, 'playing');
  const wView = viewChessFor(state, 'white');
  const bView = viewChessFor(state, 'black');
  const sView = viewChessFor(state, 'spectator');

  assert.equal(wView.legalMoves.length, 20);
  assert.equal(bView.legalMoves.length, 0);
  assert.equal(sView.legalMoves.length, 0);

  assert.throws(() => applyChessAction(state, 'black', 'move', { from: 'e7', to: 'e5' }), { code: 'not_your_turn' });
  applyChessAction(state, 'white', 'move', { from: 'e2', to: 'e4' });
  assert.equal(state.turn, 'b');
  assert.equal(viewChessFor(state, 'black').legalMoves.length, 20);
});

test('Chess castling kingside & queenside, blocked by occupancy, check, or through-check', () => {
  // Open castling both sides
  const s1 = twoPlayerChess('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
  const legal1 = generateLegalMoves(s1, 'w').filter((m) => m.castling);
  assert.deepEqual(legal1.map((m) => m.castling).sort(), ['K', 'Q']);

  applyChessAction(s1, 'white', 'move', { from: 'e1', to: 'g1' });
  assert.equal(s1.board[62], 'K'); // g1
  assert.equal(s1.board[61], 'R'); // f1
  assert.equal(s1.castling.wK, false);
  assert.equal(s1.castling.wQ, false);

  // Black castles queenside
  applyChessAction(s1, 'black', 'move', { from: 'e8', to: 'c8' });
  assert.equal(s1.board[2], 'k'); // c8
  assert.equal(s1.board[3], 'r'); // d8

  // Through-check: black rook on f8 attacks f1 -> kingside castling illegal, queenside still legal
  const s2 = twoPlayerChess('4kr2/8/8/8/8/8/8/R3K2R w KQ - 0 1');
  const legal2 = generateLegalMoves(s2, 'w').filter((m) => m.castling);
  assert.deepEqual(legal2.map((m) => m.castling), ['Q']);
  assert.throws(() => applyChessAction(s2, 'white', 'move', { from: 'e1', to: 'g1' }), { code: 'invalid_move' });

  // Currently in check -> neither castling allowed
  const s3 = twoPlayerChess('4r2k/8/8/8/8/8/8/R3K2R w KQ - 0 1');
  assert.equal(generateLegalMoves(s3, 'w').filter((m) => m.castling).length, 0);
});

test('Chess en passant works normally and is rejected when horizontally pinned', () => {
  const state = twoPlayerChess();
  applyChessAction(state, 'white', 'move', { from: 'e2', to: 'e4' });
  applyChessAction(state, 'black', 'move', { from: 'a7', to: 'a6' });
  applyChessAction(state, 'white', 'move', { from: 'e4', to: 'e5' });
  applyChessAction(state, 'black', 'move', { from: 'd7', to: 'd5' });
  assert.equal(viewChessFor(state, 'white').enPassant, 'd6');

  applyChessAction(state, 'white', 'move', { from: 'e5', to: 'd6' });
  // Captured black pawn at d5 (row 3, col 3 -> sq 27) must be removed!
  assert.equal(state.board[3 * 8 + 3], null);
  assert.equal(state.board[2 * 8 + 3], 'P');

  // Horizontal pin edge case: White King on a5, White pawn on d5, Black pawn on e5 (just double-pushed), Black Rook on h5!
  // Capturing en passant d5xe6 removes both d5 and e5, exposing Ka5 to Rh5 -> MUST be illegal!
  const pinned = twoPlayerChess('7k/8/8/K2Pp2r/8/8/8/8 w - e6 0 1');
  assert.throws(() => applyChessAction(pinned, 'white', 'move', { from: 'd5', to: 'e6' }), { code: 'invalid_move' });
});

test('Chess pin legality, pawn promotion (q|r|b|n), checkmate, stalemate, 50-move, and insufficient material', () => {
  // Pinned rook on e2 cannot leave e-file with black rook on e8 and white king on e1
  const pinState = twoPlayerChess('4r2k/8/8/8/8/8/4R3/4K3 w - - 0 1');
  const rookMoves = generateLegalMoves(pinState, 'w').filter((m) => m.from === 'e2');
  assert.ok(rookMoves.length > 0);
  assert.ok(rookMoves.every((m) => m.to[0] === 'e'));
  assert.throws(() => applyChessAction(pinState, 'white', 'move', { from: 'e2', to: 'd2' }), { code: 'invalid_move' });

  // Underpromotion to Knight & default Queen promotion when omitted
  const promo = twoPlayerChess('7k/4P3/8/8/8/8/8/4K3 w - - 0 1');
  applyChessAction(promo, 'white', 'move', { from: 'e7', to: 'e8', promotion: 'n' });
  assert.equal(promo.board[4], 'N');
  const defaultQ = twoPlayerChess('7k/4P3/8/8/8/8/8/4K3 w - - 0 1');
  applyChessAction(defaultQ, 'white', 'move', { from: 'e7', to: 'e8' });
  assert.equal(defaultQ.board[4], 'Q');

  // Capturing a rook on its home corner revokes that side's castling right
  const rookCap = twoPlayerChess('r3k2r/6B1/8/8/8/8/8/4K3 w kq - 0 1');
  applyChessAction(rookCap, 'white', 'move', { from: 'g7', to: 'h8' });
  assert.equal(rookCap.castling.bK, false);
  assert.equal(rookCap.castling.bQ, true);

  // Fool's Mate (Checkmate)
  const mate = twoPlayerChess();
  applyChessAction(mate, 'white', 'move', { from: 'f2', to: 'f3' });
  applyChessAction(mate, 'black', 'move', { from: 'e7', to: 'e5' });
  applyChessAction(mate, 'white', 'move', { from: 'g2', to: 'g4' });
  applyChessAction(mate, 'black', 'move', { from: 'd8', to: 'h4' });
  assert.equal(mate.phase, 'finished');
  assert.equal(mate.result.winner, 'b');
  assert.equal(mate.result.reason, 'checkmate');

  // Stalemate: Black king h8, White queen f7 + king f6 -> Qf7-g6 leaves black no moves and not in check? Wait: Qg6 checks? No: g6 attacks g7,g8,h7,h6; king on h8 only squares are g8,g7,h7 -> all attacked, h8 NOT attacked!
  const stale = twoPlayerChess('7k/5Q2/5K2/8/8/8/8/8 w - - 0 1');
  applyChessAction(stale, 'white', 'move', { from: 'f7', to: 'g6' });
  assert.equal(stale.phase, 'finished');
  assert.equal(stale.result.winner, null);
  assert.equal(stale.result.reason, 'stalemate');

  // 50-move draw (halfmoveClock = 99 -> 100 after quiet move)
  const fifty = twoPlayerChess('7k/8/8/8/8/8/R7/4K3 w - - 99 60');
  applyChessAction(fifty, 'white', 'move', { from: 'a2', to: 'b2' });
  assert.equal(fifty.phase, 'finished');
  assert.equal(fifty.result.reason, 'fifty_move');

  // Insufficient material after capturing last rook -> K+B vs K
  const insuff = twoPlayerChess('7k/8/8/8/8/8/1r6/B3K3 w - - 0 1');
  applyChessAction(insuff, 'white', 'move', { from: 'a1', to: 'b2' });
  assert.equal(insuff.phase, 'finished');
  assert.equal(insuff.result.reason, 'insufficient_material');
});

test('Chess draw offer/accept, resign, rematch color swap, disconnect forfeit, and House Bot', () => {
  const state = twoPlayerChess();
  applyChessAction(state, 'white', 'offer_draw');
  assert.equal(state.drawOffer, 'w');
  applyChessAction(state, 'black', 'accept_draw');
  assert.equal(state.phase, 'finished');
  assert.equal(state.result.reason, 'draw_agreement');

  // Rematch swaps colors!
  applyChessAction(state, 'white', 'rematch');
  assert.equal(state.phase, 'playing');
  assert.equal(state.seats[0].id, 'black');
  assert.equal(state.seats[1].id, 'white');

  // Resign
  applyChessAction(state, 'black', 'resign');
  assert.equal(state.phase, 'finished');
  assert.equal(state.result.winnerId, 'white');
  assert.equal(state.result.reason, 'resign');

  // Disconnect forfeit
  applyChessAction(state, 'white', 'rematch');
  standChess(state, 'white');
  assert.equal(state.phase, 'finished');
  assert.equal(state.result.reason, 'forfeit');

  // Solo vs House Bot
  const mgr = createTableManager({ tickIntervalMs: 0 });
  mgr.act({ place: 'hall/guild', tableId: 'guild-chess-1', playerId: 'alice', action: 'sit' });
  const started = mgr.act({ place: 'hall/guild', tableId: 'guild-chess-1', playerId: 'alice', action: 'add_bot' }).table;
  assert.equal(started.state.phase, 'playing');
  assert.equal(started.state.turn, 'w');
  const afterMove = mgr.act({
    place: 'hall/guild', tableId: 'guild-chess-1', playerId: 'alice',
    action: 'move', payload: { from: 'e2', to: 'e4' },
  }).table;
  // Bot immediately replied as Black -> back to White's turn!
  assert.equal(afterMove.state.moveCount, 2);
  assert.equal(afterMove.state.turn, 'w');
  mgr.close();
});
