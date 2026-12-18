import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyCheckersAction,
  createCheckersState,
  generateCheckersLegalMoves,
  sitCheckers,
  standCheckers,
  viewCheckersFor,
  createTableManager,
} from '../src/game/tables/index.js';

function twoPlayerCheckers() {
  const state = createCheckersState();
  sitCheckers(state, { playerId: 'dark', name: 'Dark', seat: 0 });
  sitCheckers(state, { playerId: 'light', name: 'Light', seat: 1 });
  return state;
}

function emptyBoard() {
  return Array.from({ length: 8 }, () => Array(8).fill(null));
}

test('Checkers starts with 12 pieces each on dark squares and enforces diagonal turns', () => {
  const state = twoPlayerCheckers();
  assert.equal(state.phase, 'playing');
  assert.equal(state.turn, 'd');
  const dView = viewCheckersFor(state, 'dark');
  assert.deepEqual(dView.counts, { d: 12, l: 12 });
  assert.equal(dView.legalMoves.length, 7);
  assert.equal(viewCheckersFor(state, 'light').legalMoves.length, 0);

  // Dark moves (5,0) -> (4,1) using algebraic notation ('a3' -> 'b4')
  applyCheckersAction(state, 'dark', 'move', { from: 'a3', to: 'b4' });
  assert.equal(state.board[5][0], null);
  assert.equal(state.board[4][1], 'd');
  assert.equal(state.turn, 'l');

  // Backward move by Light man must fail
  assert.throws(() => applyCheckersAction(state, 'light', 'move', { from: [2, 1], to: [1, 0] }), { code: 'invalid_move' });
});

test('Checkers enforces mandatory captures (forced jumps) and multi-jump chains', () => {
  const state = twoPlayerCheckers();
  const board = emptyBoard();
  // Dark man at (5,2) can jump Light at (4,3) -> (3,4), then MUST continue jumping Light at (2,5) -> (1,6)!
  // Also place another Dark man at (5,0) that has a simple step (4,1) -> MUST be rejected because jump is mandatory!
  board[5][2] = 'd';
  board[5][0] = 'd';
  board[4][3] = 'l';
  board[2][5] = 'l';
  board[0][1] = 'l'; // extra piece so game doesn't end after double jump
  state.board = board;
  state.turn = 'd';

  const v1 = viewCheckersFor(state, 'dark');
  assert.equal(v1.mustJump, true);
  assert.equal(v1.legalMoves.length, 1);
  assert.deepEqual(v1.legalMoves[0].from, [5, 2]);
  assert.deepEqual(v1.legalMoves[0].to, [3, 4]);

  // Non-capture step MUST be rejected
  assert.throws(() => applyCheckersAction(state, 'dark', 'move', { from: [5, 0], to: [4, 1] }), { code: 'invalid_move' });

  // Execute first jump -> mustContinueFrom becomes [3,4], turn STAYS Dark!
  applyCheckersAction(state, 'dark', 'move', { from: [5, 2], to: [3, 4] });
  assert.equal(state.turn, 'd');
  assert.deepEqual(state.mustContinueFrom, [3, 4]);
  assert.equal(state.board[4][3], null);

  // Second jump completes the chain -> turn switches to Light
  applyCheckersAction(state, 'dark', 'move', { from: [3, 4], to: [1, 6] });
  assert.equal(state.board[2][5], null);
  assert.equal(state.board[1][6], 'd');
  assert.equal(state.mustContinueFrom, null);
  assert.equal(state.turn, 'l');
});

test('Checkers crowning to King ends turn immediately and enables 4-way diagonal movement', () => {
  const state = twoPlayerCheckers();
  const board = emptyBoard();
  // Dark man at (2,3) jumps Light at (1,4) -> lands on (0,5) and crowns to 'D'.
  // Even though another Light piece sits at (1,6) (jumpable backward by a King), crowning MUST end the turn!
  board[2][3] = 'd';
  board[1][4] = 'l';
  board[1][6] = 'l';
  board[0][1] = 'l';
  state.board = board;
  state.turn = 'd';

  applyCheckersAction(state, 'dark', 'move', { from: [2, 3], to: [0, 5] });
  assert.equal(state.board[0][5], 'D');
  assert.equal(state.mustContinueFrom, null);
  assert.equal(state.turn, 'l'); // Turn ended upon crowning!

  // Light makes a step, then Dark King jumps backward (0,5) -> (2,7) over (1,6)!
  applyCheckersAction(state, 'light', 'move', { from: [0, 1], to: [1, 0] });
  const kingMoves = generateCheckersLegalMoves(state, 'd');
  assert.equal(kingMoves.length, 1);
  assert.deepEqual(kingMoves[0].from, [0, 5]);
  assert.deepEqual(kingMoves[0].to, [2, 7]);
  applyCheckersAction(state, 'dark', 'move', { from: [0, 5], to: [2, 7] });
  assert.equal(state.board[1][6], null);
  assert.equal(state.board[2][7], 'D');
});

test('Checkers win by capturing last piece, resign, rematch, forfeit, and House Bot', () => {
  const state = twoPlayerCheckers();
  const board = emptyBoard();
  board[4][3] = 'd';
  board[3][4] = 'l';
  state.board = board;
  state.turn = 'd';

  applyCheckersAction(state, 'dark', 'move', { from: [4, 3], to: [2, 5] });
  assert.equal(state.phase, 'finished');
  assert.equal(state.result.winner, 'd');
  assert.equal(state.result.reason, 'no_pieces');

  // Win by no legal moves (Light man trapped at (0,7) behind Dark pieces at (1,6) and (2,5))
  const trapped = twoPlayerCheckers();
  const tBoard = emptyBoard();
  tBoard[0][7] = 'l';
  tBoard[1][6] = 'd';
  tBoard[3][4] = 'd';
  trapped.board = tBoard;
  trapped.turn = 'd';
  applyCheckersAction(trapped, 'dark', 'move', { from: [3, 4], to: [2, 5] });
  assert.equal(trapped.phase, 'finished');
  assert.equal(trapped.result.winner, 'd');
  assert.equal(trapped.result.reason, 'no_moves');

  applyCheckersAction(state, 'dark', 'rematch');
  assert.equal(state.phase, 'playing');
  assert.equal(state.seats[0].id, 'light'); // swapped colors

  standCheckers(state, 'light');
  assert.equal(state.phase, 'finished');
  assert.equal(state.result.reason, 'forfeit');

  // Solo vs House Bot
  const mgr = createTableManager({ tickIntervalMs: 0 });
  mgr.act({ place: 'hall/tavern', tableId: 'tavern-checkers-1', playerId: 'alice', action: 'sit' });
  const withBot = mgr.act({ place: 'hall/tavern', tableId: 'tavern-checkers-1', playerId: 'alice', action: 'add_bot' }).table;
  assert.equal(withBot.state.phase, 'playing');
  const firstLegal = withBot.state.legalMoves[0];
  const after = mgr.act({
    place: 'hall/tavern', tableId: 'tavern-checkers-1', playerId: 'alice',
    action: 'move', payload: { from: firstLegal.from, to: firstLegal.to },
  }).table;
  assert.equal(after.state.moveCount, 2); // human + bot reply
  assert.equal(after.state.turn, 'd');
  mgr.close();
});
