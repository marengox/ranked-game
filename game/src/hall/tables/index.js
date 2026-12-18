// Unified interactive tabletop overlay for shared halls (Poker, Chess, Checkers, Liar's Dice).
// Coordinates live polling via createTableClient, smooth timer updates, read-only offline/preview
// fallback, Sit/Watch/Stand synchronization with 3D hall seats, and a floating "Return to Table"
// pill whenever the player closes the overlay while still seated.
import { esc } from '../../hud/dom.js';
import { createPokerView } from './poker-view.js';
import { createChessView } from './chess-view.js';
import { createCheckersView } from './checkers-view.js';
import { createLiarsDiceView } from './liars-dice-view.js';

export const GAME_TITLES = Object.freeze({
  poker: 'Texas Hold\'em Poker',
  chess: 'Chess',
  checkers: 'Checkers',
  'liars-dice': 'Liar\'s Dice',
});

const INITIAL_CHESS_BOARD = [
  'r', 'n', 'b', 'q', 'k', 'b', 'n', 'r',
  'p', 'p', 'p', 'p', 'p', 'p', 'p', 'p',
  null, null, null, null, null, null, null, null,
  null, null, null, null, null, null, null, null,
  null, null, null, null, null, null, null, null,
  null, null, null, null, null, null, null, null,
  'P', 'P', 'P', 'P', 'P', 'P', 'P', 'P',
  'R', 'N', 'B', 'Q', 'K', 'B', 'N', 'R',
];

function initialCheckersBoard() {
  const board = Array.from({ length: 8 }, () => Array(8).fill(null));
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      if ((r + c) % 2 !== 1) continue;
      if (r <= 2) board[r][c] = 'l';
      else if (r >= 5) board[r][c] = 'd';
    }
  }
  return board;
}

export function buildOfflinePreviewTable(hallTable, seated3D = new Map(), me = null) {
  const maxSeats = hallTable.maxSeats ?? 2;
  const seats = Array.from({ length: maxSeats }, (_, idx) => {
    const key = hallTable.seatKeys?.[idx];
    const occ = key ? seated3D.get(key) : null;
    if (!occ) return null;
    if (hallTable.game === 'poker') {
      return {
        seat: idx, id: occ.id, name: occ.name, isBot: false, chips: 1000, rebuys: 0,
        streetBet: 0, totalBet: 0, folded: false, allIn: false, inHand: false,
        hasCards: false, holeCards: null, isDealer: idx === 0, isSmallBlind: false, isBigBlind: false,
      };
    }
    if (hallTable.game === 'chess') {
      return { seat: idx, color: idx === 0 ? 'w' : 'b', id: occ.id, name: occ.name, isBot: false };
    }
    if (hallTable.game === 'checkers') {
      return { seat: idx, color: idx === 0 ? 'd' : 'l', id: occ.id, name: occ.name, isBot: false };
    }
    return { seat: idx, id: occ.id, name: occ.name, isBot: false, diceCount: 5, eliminated: false, dice: null };
  });

  const occupied = seats.filter(Boolean).length;
  const mySeat = me ? seats.findIndex((s) => s && s.id === me) : -1;

  let state;
  if (hallTable.game === 'poker') {
    state = {
      game: 'poker', phase: 'waiting', handNumber: 0, blinds: { small: 10, big: 20 }, startingChips: 1000,
      seats, dealerSeat: null, smallBlindSeat: null, bigBlindSeat: null, communityCards: [],
      pot: 0, pots: [], currentBet: 0, minRaise: 20, turnSeat: null, turnPlayerId: null,
      turnDeadline: null, turnRemainingMs: null, nextHandAt: null, legalActions: [],
      callAmount: 0, minRaiseTo: 20, maxBet: 1000, showdown: null, lastAction: null, log: [],
    };
  } else if (hallTable.game === 'chess') {
    state = {
      game: 'chess', phase: 'waiting', gameNumber: 0, seats, turn: 'w', turnSeat: null,
      turnPlayerId: null, turnDeadline: null, turnRemainingMs: null, board: [...INITIAL_CHESS_BOARD],
      inCheck: false, captured: { w: [], b: [] }, drawOffer: null, legalActions: [], legalMoves: [],
      lastMove: null, moveCount: 0, result: null, lastAction: null, log: [],
    };
  } else if (hallTable.game === 'checkers') {
    state = {
      game: 'checkers', phase: 'waiting', gameNumber: 0, seats, turn: 'd', turnSeat: null,
      turnPlayerId: null, turnDeadline: null, turnRemainingMs: null, board: initialCheckersBoard(),
      mustContinueFrom: null, mustJump: false, counts: { d: 12, l: 12 }, captured: { d: 0, l: 0 },
      legalActions: [], legalMoves: [], lastMove: null, moveCount: 0, result: null, lastAction: null, log: [],
    };
  } else {
    state = {
      game: 'liars-dice', phase: 'waiting', matchNumber: 0, roundNumber: 0, wildFace: 1,
      validFaces: [2, 3, 4, 5, 6], seats, totalDice: occupied * 5, turnSeat: null,
      turnPlayerId: null, turnDeadline: null, turnRemainingMs: null, nextRoundAt: null,
      currentBid: null, bidHistory: [], legalActions: [], reveal: null, result: null, lastAction: null, log: [],
    };
  }

  return {
    id: hallTable.tableId,
    place: `hall/${hallTable.venueId}`,
    game: hallTable.game,
    label: hallTable.label,
    minSeats: 2,
    maxSeats,
    occupiedSeats: occupied,
    version: 0,
    updatedAt: 0,
    seated: mySeat !== -1,
    mySeat: mySeat === -1 ? null : mySeat,
    spectating: mySeat === -1,
    canSit: false,
    hasBot: false,
    botCount: 0,
    canAddBot: false,
    state,
  };
}

export function isMyTurnAtTable(table, me) {
  if (!table?.seated || !me || !table.state) return false;
  if (table.state.turnPlayerId === me) return true;
  if (table.mySeat !== null && table.state.turnSeat === table.mySeat) return true;
  return false;
}

export function createTableOverlay({
  root,
  client,
  hallTables = [],
  me = null,
  getSeated3D = () => new Map(),
  onSit3D = () => {},
  onStand3D = () => {},
  onOpenChange = () => {},
  toast = () => {},
} = {}) {
  const hallTableById = new Map(hallTables.map((t) => [t.tableId, t]));

  let disposed = false;
  let openTableId = null;
  let busy = false;
  let localError = null;
  let lastRenderSig = '';
  let timerInterval = null;

  const backdrop = document.createElement('div');
  backdrop.className = 'tb-backdrop';
  backdrop.hidden = true;
  backdrop.innerHTML = `
    <section class="box tb-modal" role="dialog" aria-modal="true" aria-label="Game Table">
      <header class="tb-head" data-tb-head></header>
      <div class="tb-banner-slot" data-tb-notice hidden></div>
      <div class="tb-body" data-tb-body></div>
    </section>
  `;
  root.append(backdrop);

  const returnPill = document.createElement('div');
  returnPill.className = 'box tb-return-pill';
  returnPill.hidden = true;
  root.append(returnPill);

  const headEl = backdrop.querySelector('[data-tb-head]');
  const noticeEl = backdrop.querySelector('[data-tb-notice]');
  const bodyEl = backdrop.querySelector('[data-tb-body]');

  async function runAction(action, payload = {}, tableIdOverride = null) {
    const tid = tableIdOverride ?? openTableId;
    if (!tid || busy) return null;
    busy = true;
    localError = null;
    lastRenderSig = '';
    renderAll();
    try {
      const res = await client.act(tid, action, payload);
      const hallTbl = hallTableById.get(tid);
      if (action === 'sit' && hallTbl) {
        const assignedSeat = res?.table?.mySeat ?? payload?.seat ?? null;
        onSit3D(hallTbl, assignedSeat);
      } else if ((action === 'stand' || action === 'leave') && hallTbl) {
        onStand3D(hallTbl);
      }
      return res;
    } catch (err) {
      localError = err?.message || 'Action failed.';
      toast(localError, 3200);
      return null;
    } finally {
      busy = false;
      lastRenderSig = '';
      renderAll();
    }
  }

  const views = {
    poker: createPokerView({
      onAction: (action, payload) => runAction(action, payload),
      getRemainingMs: (t) => client.remainingTurnMs(t),
    }),
    chess: createChessView({
      onAction: (action, payload) => runAction(action, payload),
    }),
    checkers: createCheckersView({
      onAction: (action, payload) => runAction(action, payload),
    }),
    'liars-dice': createLiarsDiceView({
      onAction: (action, payload) => runAction(action, payload),
      getRemainingMs: (t) => client.remainingTurnMs(t),
    }),
  };

  function resolveOpenTable() {
    if (!openTableId) return null;
    const snap = client.getSnapshot();
    const serverTable = client.getTable(openTableId);
    if (serverTable) return { table: serverTable, offline: snap.status === 'offline' };
    const hallTbl = hallTableById.get(openTableId);
    if (!hallTbl) return null;
    return {
      table: buildOfflinePreviewTable(hallTbl, getSeated3D(hallTbl), me),
      offline: snap.status !== 'live',
      loading: snap.status === 'loading',
    };
  }

  function renderReturnPill() {
    if (openTableId) {
      returnPill.hidden = true;
      return;
    }
    const seatedTable = client.mySeatedTable();
    if (!seatedTable) {
      returnPill.hidden = true;
      return;
    }
    const myTurn = isMyTurnAtTable(seatedTable, me);
    returnPill.classList.toggle('your-turn', myTurn);
    returnPill.innerHTML = `
      <span class="tb-pill-dot${myTurn ? ' pulse' : ''}" aria-hidden="true"></span>
      <span class="tb-pill-text">
        <strong>${esc(seatedTable.label)}</strong>
        <span>${myTurn ? 'Your turn!' : `Seated (${seatedTable.occupiedSeats}/${seatedTable.maxSeats})`}</span>
      </span>
      <button type="button" class="tb-btn primary sm" data-pill-return>Return to Table</button>
      <button type="button" class="tb-btn sm" data-pill-stand ${busy ? 'disabled' : ''}>Stand Up</button>
    `;
    returnPill.hidden = false;

    returnPill.querySelector('[data-pill-return]')?.addEventListener('click', () => {
      open(seatedTable.id);
    });
    returnPill.querySelector('[data-pill-stand]')?.addEventListener('click', () => {
      runAction('stand', {}, seatedTable.id);
    });
  }

  function renderModal(force = false) {
    if (!openTableId) {
      backdrop.hidden = true;
      return;
    }
    const resolved = resolveOpenTable();
    if (!resolved) {
      backdrop.hidden = true;
      return;
    }
    const { table, offline, loading } = resolved;
    const snap = client.getSnapshot();
    const view = views[table.game];
    const sig = [
      table.id,
      table.version,
      table.occupiedSeats,
      table.seated ? '1' : '0',
      table.mySeat ?? '-',
      snap.status,
      snap.stats?.wins ?? 0,
      snap.stats?.handsPlayed ?? 0,
      busy ? '1' : '0',
      localError ?? '',
      offline ? '1' : '0',
    ].join('|');

    backdrop.hidden = false;
    backdrop.dataset.game = table.game;

    if (!force && sig === lastRenderSig) {
      view?.updateTimer(bodyEl, table);
      return;
    }
    lastRenderSig = sig;

    const gameTitle = GAME_TITLES[table.game] ?? table.game;
    const wins = snap.stats?.wins ?? 0;
    const played = snap.stats?.handsPlayed ?? 0;
    const livePill = snap.status === 'live'
      ? '<span class="tb-status live"><i aria-hidden="true"></i>Live</span>'
      : loading
        ? '<span class="tb-status loading"><i aria-hidden="true"></i>Connecting…</span>'
        : '<span class="tb-status offline"><i aria-hidden="true"></i>Preview</span>';

    const statsBadge = snap.status === 'live'
      ? `<span class="tb-stats-badge count" title="Session wins at hall tables (no LP)">Session: ${wins}W · ${played}P</span>`
      : '';

    const seatActionBtn = offline || loading
      ? ''
      : table.seated
        ? `<button type="button" class="tb-btn danger sm" data-tb-stand ${busy ? 'disabled' : ''}>Stand Up</button>`
        : `<button type="button" class="tb-btn primary sm" data-tb-sit ${busy || !table.canSit ? 'disabled' : ''}>Sit &amp; Play</button>`;

    const modeBadge = table.seated
      ? '<span class="tb-mode-badge seated">Seated</span>'
      : '<span class="tb-mode-badge watching">Spectating</span>';

    headEl.innerHTML = `
      <div class="tb-head-left">
        <div class="tb-game-kicker">${esc(gameTitle)} · ${table.occupiedSeats}/${table.maxSeats} seated</div>
        <h2 class="tb-title">${esc(table.label)}</h2>
      </div>
      <div class="tb-head-right">
        ${livePill}
        ${statsBadge}
        ${modeBadge}
        ${seatActionBtn}
        <button type="button" class="tb-close-btn" data-tb-close title="${table.seated ? 'Minimize overlay (stay seated)' : 'Close (Esc)'}" aria-label="${table.seated ? 'Minimize table overlay' : 'Close table overlay'}">&times;</button>
      </div>
    `;

    headEl.querySelector('[data-tb-sit]')?.addEventListener('click', () => runAction('sit'));
    headEl.querySelector('[data-tb-stand]')?.addEventListener('click', () => runAction('stand'));
    headEl.querySelector('[data-tb-close]')?.addEventListener('click', close);

    // Offline / error notice banner
    const noticeMsg = localError
      || (snap.status === 'offline' ? snap.offlineReason : null)
      || (snap.status === 'error' ? `Reconnecting: ${snap.lastError || 'connection lost'}` : null);
    if (noticeMsg) {
      noticeEl.className = `tb-banner-slot ${localError || snap.status === 'error' ? 'error' : 'info'}`;
      noticeEl.textContent = noticeMsg;
      noticeEl.hidden = false;
    } else {
      noticeEl.hidden = true;
    }

    if (view) {
      view.render(bodyEl, { table, me, busy, offline: Boolean(offline || loading) });
    }
  }

  function renderAll(force = false) {
    if (disposed) return;
    renderModal(force);
    renderReturnPill();
  }

  function startTimerLoop() {
    if (timerInterval !== null) return;
    timerInterval = setInterval(() => {
      if (disposed || !openTableId) return;
      const resolved = resolveOpenTable();
      if (!resolved) return;
      views[resolved.table.game]?.updateTimer(bodyEl, resolved.table);
    }, 200);
  }

  function stopTimerLoop() {
    if (timerInterval !== null) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
  }

  function open(tableId) {
    if (disposed || !hallTableById.has(tableId)) return;
    if (openTableId !== tableId) {
      for (const v of Object.values(views)) v.reset();
    }
    openTableId = tableId;
    localError = null;
    lastRenderSig = '';
    client.setActiveTable(tableId);
    startTimerLoop();
    renderAll(true);
    onOpenChange(tableId);
  }

  function close() {
    if (!openTableId) return;
    const resolved = resolveOpenTable();
    const view = resolved ? views[resolved.table.game] : null;
    if (view?.hasPopup?.()) {
      view.dismissPopup();
      return;
    }
    openTableId = null;
    localError = null;
    lastRenderSig = '';
    stopTimerLoop();
    client.setActiveTable(null);
    renderAll(true);
    onOpenChange(null);
  }

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });

  const unsub = client.subscribe(() => renderAll(false));

  return {
    open,
    close,
    isOpen: () => openTableId !== null,
    activeTableId: () => openTableId,
    refreshView: () => renderAll(true),
    dispose() {
      if (disposed) return;
      disposed = true;
      stopTimerLoop();
      unsub();
      backdrop.remove();
      returnPill.remove();
    },
  };
}

export { createTableClient, postTableAction, fetchHallTables, TableActionError } from './client.js';
