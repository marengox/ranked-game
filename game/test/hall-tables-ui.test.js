import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createTableClient,
  postTableAction,
  TableActionError,
} from '../src/hall/tables/client.js';
import {
  formatCard,
  formatChips,
  pokerSeatOrder,
  pokerRaisePresets,
} from '../src/hall/tables/poker-view.js';
import {
  CHESS_GLYPHS,
  chessSqToAlg,
  chessOrientation,
  chessDisplaySquares,
  chessMaterialDiff,
  formatChessResult,
} from '../src/hall/tables/chess-view.js';
import {
  checkersOrientation,
  checkersDisplayCells,
  formatCheckersResult,
} from '../src/hall/tables/checkers-view.js';
import {
  FACE_NAMES,
  formatBid,
  isBidHigher,
  minNextBid,
  renderDieSvg,
} from '../src/hall/tables/liars-dice-view.js';
import {
  buildOfflinePreviewTable,
  isMyTurnAtTable,
} from '../src/hall/tables/index.js';
import { hallTables } from '../src/game/halls.js';

function fakeDoc(hidden = false) {
  const listeners = new Map();
  return {
    hidden,
    addEventListener(ev, fn) { listeners.set(ev, fn); },
    removeEventListener(ev) { listeners.delete(ev); },
    setHidden(v) {
      this.hidden = v;
      listeners.get('visibilitychange')?.();
    },
  };
}

test('table client handles offline/preview mode gracefully without network traffic', async () => {
  let called = 0;
  const fetchFn = async () => { called += 1; return { ok: true, json: async () => ({}) }; };

  const previewClient = createTableClient({
    place: 'hall/tavern', live: true, preview: true, me: 'ada', fetchFn, doc: fakeDoc(),
  });
  assert.equal(previewClient.getSnapshot().status, 'offline');
  assert.match(previewClient.getSnapshot().offlineReason, /Preview mode/i);
  assert.equal(called, 0);
  await assert.rejects(() => previewClient.sit('tavern:poker-1'), TableActionError);
  previewClient.dispose();

  const offlineClient = createTableClient({
    place: 'hall/tavern', live: false, preview: false, me: 'ada', fetchFn, doc: fakeDoc(),
  });
  assert.equal(offlineClient.getSnapshot().status, 'offline');
  assert.equal(called, 0);
  offlineClient.dispose();
});

test('table client polls live tables, sends same-origin POST actions, pauses when hidden, and tracks turn timer', async () => {
  const doc = fakeDoc(false);
  const requests = [];
  let clock = 10_000;

  const sampleTable = {
    id: 'tavern:poker-1',
    place: 'hall/tavern',
    game: 'poker',
    label: 'Taproom Poker I',
    maxSeats: 6,
    occupiedSeats: 1,
    version: 1,
    seated: false,
    mySeat: null,
    canSit: true,
    state: {
      game: 'poker',
      phase: 'waiting',
      turnSeat: null,
      turnPlayerId: null,
      turnRemainingMs: null,
    },
  };

  const seatedTable = {
    ...sampleTable,
    occupiedSeats: 2,
    version: 2,
    seated: true,
    mySeat: 0,
    canSit: false,
    state: {
      game: 'poker',
      phase: 'preflop',
      turnSeat: 0,
      turnPlayerId: 'ada',
      turnRemainingMs: 25_000,
    },
  };

  const fetchFn = async (url, init = {}) => {
    requests.push({ url, init });
    if (url.startsWith('api/tables?')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          place: 'hall/tavern',
          now: clock,
          tables: [sampleTable],
          stats: { wins: 2, handsPlayed: 5, byGame: {} },
        }),
      };
    }
    if (url === 'api/tables/action') {
      const body = JSON.parse(init.body);
      if (body.action === 'illegal') {
        return {
          ok: false,
          status: 409,
          json: async () => ({ ok: false, code: 'illegal_action', error: 'Cannot do that right now' }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true, place: 'hall/tavern', now: clock, table: seatedTable }),
      };
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const client = createTableClient({
    place: 'hall/tavern',
    live: true,
    preview: false,
    me: 'ada',
    fetchFn,
    pollOpenMs: 5000,
    pollIdleMs: 5000,
    doc,
    now: () => clock,
  });

  await client.refresh();
  assert.equal(client.getSnapshot().status, 'live');
  assert.equal(client.getTable('tavern:poker-1').occupiedSeats, 1);
  assert.equal(client.getSnapshot().stats.wins, 2);

  // Action sends same-origin POST and immediately updates local table cache
  await client.sit('tavern:poker-1', 0);
  const postReq = requests.find((r) => r.url === 'api/tables/action');
  assert.equal(postReq.init.method, 'POST');
  assert.equal(postReq.init.mode, 'same-origin');
  assert.equal(postReq.init.credentials, 'same-origin');
  assert.deepEqual(JSON.parse(postReq.init.body), {
    place: 'hall/tavern', tableId: 'tavern:poker-1', action: 'sit', seat: 0,
  });
  assert.equal(client.mySeatedTable().id, 'tavern:poker-1');
  assert.equal(isMyTurnAtTable(client.mySeatedTable(), 'ada'), true);

  // Client-side countdown smoothly decrements remainingTurnMs between polls
  clock += 3500;
  assert.equal(client.remainingTurnMs(client.mySeatedTable()), 21_500);

  // Structured server refusal throws TableActionError with code
  await assert.rejects(
    () => client.act('tavern:poker-1', 'illegal'),
    (err) => err instanceof TableActionError && err.code === 'illegal_action' && err.status === 409,
  );

  // Visibility change pauses when hidden and refreshes when visible again
  const beforeVis = requests.length;
  doc.setHidden(true);
  assert.equal(requests.length, beforeVis);
  doc.setHidden(false);
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(requests.length > beforeVis, 'resuming visibility refreshes tables');

  client.dispose();
});

test('postTableAction surfaces network failures cleanly as TableActionError', async () => {
  await assert.rejects(
    () => postTableAction({ place: 'hall/tavern', tableId: 'x', action: 'sit' }, async () => { throw new Error('offline'); }),
    (err) => err instanceof TableActionError && err.code === 'offline',
  );
});

test('Poker view helpers format cards, rotate seats around viewer, and compute clamped raise presets', () => {
  assert.deepEqual(formatCard('Ah'), { code: 'Ah', rank: 'A', suit: 'h', symbol: '♥', red: true, label: 'A♥' });
  assert.deepEqual(formatCard('Td'), { code: 'Td', rank: '10', suit: 'd', symbol: '♦', red: true, label: '10♦' });
  assert.deepEqual(formatCard('Ks'), { code: 'Ks', rank: 'K', suit: 's', symbol: '♠', red: false, label: 'K♠' });
  assert.equal(formatCard('??'), null);
  assert.equal(formatChips(1250), '1,250');

  assert.deepEqual(pokerSeatOrder(6, 2), [2, 3, 4, 5, 0, 1]);
  assert.deepEqual(pokerSeatOrder(6, null), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(pokerSeatOrder(2, 1), [1, 0]);

  const presets = pokerRaisePresets({ minRaiseTo: 40, maxBet: 1000, pot: 100, callAmount: 20, currentBet: 20, minRaise: 20 });
  assert.deepEqual(presets.map((p) => p.label), ['Min', '½ Pot', 'Pot']);
  assert.equal(presets[0].amount, 40);
  assert.equal(presets[1].amount, 80);
  assert.equal(presets[2].amount, 140);

  // Short-stacked player clamps & deduplicates presets
  const shortPresets = pokerRaisePresets({ minRaiseTo: 50, maxBet: 50, pot: 200, callAmount: 20, currentBet: 20, minRaise: 20 });
  assert.deepEqual(shortPresets, [{ id: 'min', label: 'Min', amount: 50 }]);
});

test('Chess view helpers orient board by seat, compute material diff, and format results', () => {
  assert.equal(CHESS_GLYPHS.K, '♔');
  assert.equal(CHESS_GLYPHS.q, '♛');
  assert.equal(chessSqToAlg(0), 'a8');
  assert.equal(chessSqToAlg(63), 'h1');

  assert.equal(chessOrientation(null), 'white');
  assert.equal(chessOrientation(0), 'white');
  assert.equal(chessOrientation(1), 'black');

  const whiteSquares = chessDisplaySquares('white');
  assert.equal(whiteSquares.length, 64);
  assert.equal(whiteSquares[0].alg, 'a8');
  assert.equal(whiteSquares[63].alg, 'h1');

  const blackSquares = chessDisplaySquares('black');
  assert.equal(blackSquares[0].alg, 'h1');
  assert.equal(blackSquares[63].alg, 'a8');

  assert.deepEqual(chessMaterialDiff({ w: ['q', 'p'], b: ['R'] }), { w: 10, b: 5, lead: 5 });
  assert.equal(
    formatChessResult({ winner: 'w', reason: 'checkmate' }, [{ name: 'Ada' }, { name: 'Ben' }]),
    'Checkmate — Ada wins!',
  );
  assert.equal(formatChessResult({ winner: null, reason: 'stalemate' }, []), 'Draw by Stalemate');
});

test('Checkers view helpers orient board by seat and format game results', () => {
  assert.equal(checkersOrientation(null), 'dark');
  assert.equal(checkersOrientation(0), 'dark');
  assert.equal(checkersOrientation(1), 'light');

  const darkCells = checkersDisplayCells('dark');
  assert.equal(darkCells.length, 64);
  assert.equal(darkCells[0].key, '0,0');
  assert.equal(darkCells[63].key, '7,7');

  const lightCells = checkersDisplayCells('light');
  assert.equal(lightCells[0].key, '7,7');
  assert.equal(lightCells[63].key, '0,0');

  assert.equal(
    formatCheckersResult({ winner: 'l', reason: 'no_pieces' }, [{ name: 'Ada' }, { name: 'Ben' }]),
    'Ben captured every piece!',
  );
});

test('Liar\'s Dice helpers validate bids with wild 1s, compute minimum raise, and render pip SVGs', () => {
  assert.equal(FACE_NAMES[4], 'Fours');
  assert.equal(formatBid({ quantity: 3, face: 4 }), '3 × Fours');
  assert.equal(formatBid(null), 'No bid yet');

  assert.deepEqual(minNextBid(null, 10), { quantity: 1, face: 2 });
  assert.deepEqual(minNextBid({ quantity: 3, face: 4 }, 10), { quantity: 3, face: 5 });
  assert.deepEqual(minNextBid({ quantity: 3, face: 6 }, 10), { quantity: 4, face: 2 });
  assert.equal(minNextBid({ quantity: 10, face: 6 }, 10), null);

  assert.equal(isBidHigher(null, { quantity: 1, face: 1 }, 10), false); // 1s are wild, cannot bid face 1
  assert.equal(isBidHigher(null, { quantity: 1, face: 2 }, 10), true);
  assert.equal(isBidHigher({ quantity: 3, face: 4 }, { quantity: 3, face: 4 }, 10), false);
  assert.equal(isBidHigher({ quantity: 3, face: 4 }, { quantity: 3, face: 5 }, 10), true);
  assert.equal(isBidHigher({ quantity: 3, face: 4 }, { quantity: 4, face: 2 }, 10), true);
  assert.equal(isBidHigher({ quantity: 3, face: 4 }, { quantity: 11, face: 2 }, 10), false);

  const wildSvg = renderDieSvg(1, { size: 'lg' });
  assert.match(wildSvg, /class="ld-die lg wild"/);
  assert.equal((wildSvg.match(/<circle /g) ?? []).length, 1);

  const sixSvg = renderDieSvg(6, { match: true, size: 'sm' });
  assert.match(sixSvg, /class="ld-die sm match"/);
  assert.equal((sixSvg.match(/<circle /g) ?? []).length, 6);
});

test('buildOfflinePreviewTable synthesizes valid read-only views for every table in all halls', () => {
  for (const venueId of ['tavern', 'guild', 'library']) {
    for (const ht of hallTables(venueId)) {
      const seated3D = new Map([[ht.seatKeys[0], { id: 'ada', name: 'Ada', mine: true }]]);
      const preview = buildOfflinePreviewTable(ht, seated3D, 'ada');
      assert.equal(preview.id, ht.tableId);
      assert.equal(preview.game, ht.game);
      assert.equal(preview.occupiedSeats, 1);
      assert.equal(preview.seated, true);
      assert.equal(preview.mySeat, 0);
      assert.equal(preview.state.game, ht.game);
      assert.equal(preview.state.seats.length, ht.maxSeats);
    }
  }
});
