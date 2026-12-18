// Interactive American Checkers tabletop view (2 seats: Dark seat 0, Light seat 1).
import { esc } from '../../hud/dom.js';

export function checkersOrientation(mySeat) {
  return mySeat === 1 ? 'light' : 'dark';
}

export function checkersDisplayCells(orientation = 'dark') {
  const flipped = orientation === 'light';
  const cells = [];
  for (let dr = 0; dr < 8; dr++) {
    for (let dc = 0; dc < 8; dc++) {
      const r = flipped ? 7 - dr : dr;
      const c = flipped ? 7 - dc : dc;
      cells.push({ r, c, key: `${r},${c}`, dark: (r + c) % 2 === 1 });
    }
  }
  return cells;
}

export function formatCheckersResult(result, seats = []) {
  if (!result) return '';
  const winnerSeat = result.winner === 'd' ? seats[0] : result.winner === 'l' ? seats[1] : null;
  const winnerName = winnerSeat?.name || (result.winner === 'd' ? 'Dark' : result.winner === 'l' ? 'Light' : null);
  const reasons = {
    no_pieces: winnerName ? `${winnerName} captured every piece!` : 'All pieces captured!',
    no_moves: winnerName ? `${winnerName} wins — opponent has no legal moves!` : 'No legal moves left!',
    forty_move: 'Draw by 40-Move Rule',
    resign: winnerName ? `${winnerName} wins by resignation` : 'Resignation',
    forfeit: winnerName ? `${winnerName} wins by forfeit` : 'Forfeit',
  };
  return reasons[result.reason] ?? (winnerName ? `${winnerName} wins` : 'Draw');
}

const keyOf = (rc) => (Array.isArray(rc) ? `${rc[0]},${rc[1]}` : null);

export function createCheckersView({ onAction } = {}) {
  let selectedKey = null;
  let lastVersion = null;

  function render(container, ctx) {
    const { table, me, busy = false, offline = false } = ctx;
    const state = table.state;
    const versionKey = `${table.id}:${table.version}:${state.turn}:${state.phase}:${keyOf(state.mustContinueFrom)}`;
    if (versionKey !== lastVersion) {
      lastVersion = versionKey;
      selectedKey = keyOf(state.mustContinueFrom);
    }

    const legal = new Set(state.legalActions ?? []);
    const legalMoves = state.legalMoves ?? [];
    const mySeat = table.mySeat;
    const myColor = mySeat === 0 ? 'd' : mySeat === 1 ? 'l' : null;
    const isMyTurn = !offline && state.phase === 'playing' && myColor !== null && state.turn === myColor;

    const movesByFrom = new Map();
    for (const m of legalMoves) {
      const fk = keyOf(m.from);
      let arr = movesByFrom.get(fk);
      if (!arr) { arr = []; movesByFrom.set(fk, arr); }
      arr.push(m);
    }

    // Auto-select forced continuation piece or single movable piece if forced
    const contKey = keyOf(state.mustContinueFrom);
    if (isMyTurn && contKey && movesByFrom.has(contKey)) {
      selectedKey = contKey;
    } else if (selectedKey && !movesByFrom.has(selectedKey)) {
      selectedKey = null;
    }

    const targetMap = new Map();
    if (selectedKey) {
      for (const m of movesByFrom.get(selectedKey) ?? []) {
        targetMap.set(keyOf(m.to), m);
      }
    }

    const orientation = checkersOrientation(mySeat);
    const cells = checkersDisplayCells(orientation);
    const topSeatIdx = orientation === 'light' ? 0 : 1;
    const botSeatIdx = orientation === 'light' ? 1 : 0;
    const lastFrom = keyOf(state.lastMove?.from);
    const lastTo = keyOf(state.lastMove?.to);

    function renderSeatStrip(seatIdx) {
      const s = state.seats[seatIdx];
      const color = seatIdx === 0 ? 'd' : 'l';
      const label = color === 'd' ? 'Dark' : 'Light';
      const isTurn = state.phase === 'playing' && state.turn === color;
      const isMe = s && s.id === me;
      const count = state.counts?.[color] ?? 0;
      const cap = state.captured?.[color] ?? 0;

      return `
        <div class="bd-player${isTurn ? ' active-turn' : ''}${isMe ? ' mine' : ''}">
          <div class="bd-player-id">
            <span class="ck-swatch ${color}" aria-hidden="true"></span>
            <strong>${esc(s ? s.name : `Open (${label})`)}</strong>
            ${s?.isBot ? '<span class="tb-tag bot">BOT</span>' : ''}
            ${isMe ? '<span class="tb-tag you">YOU</span>' : ''}
            ${isTurn ? `<span class="bd-turn-pill">${isMe ? (contKey ? 'Continue Jump!' : 'Your Turn') : 'Thinking…'}</span>` : ''}
          </div>
          <div class="bd-captured">
            <span class="ck-stat count">${count} left</span>
            ${cap > 0 ? `<span class="bd-mat count">+${cap} cap</span>` : ''}
          </div>
        </div>
      `;
    }

    const boardHtml = cells.map((cell) => {
      const piece = state.board?.[cell.r]?.[cell.c] ?? null;
      const pColor = piece ? piece.toLowerCase() : null;
      const isKing = piece === 'D' || piece === 'L';
      const isSel = selectedKey === cell.key;
      const targetMove = targetMap.get(cell.key);
      const isLast = cell.key === lastFrom || cell.key === lastTo;
      const canSelect = isMyTurn && movesByFrom.has(cell.key);
      const mustJumpHere = isMyTurn && state.mustJump && canSelect && !isSel;

      const cls = [
        'ck-sq',
        cell.dark ? 'dark' : 'light',
        isLast ? 'last-move' : '',
        isSel ? 'selected' : '',
        mustJumpHere ? 'must-jump' : '',
        targetMove ? (targetMove.capture ? 'legal-jump' : 'legal-move') : '',
        (canSelect || targetMove) && !busy ? 'clickable' : '',
      ].filter(Boolean).join(' ');

      const pieceHtml = piece
        ? `<span class="ck-disc ${pColor}${isKing ? ' king' : ''}" aria-label="${pColor === 'd' ? 'Dark' : 'Light'}${isKing ? ' King' : ' piece'}">${isKing ? '<span class="ck-crown" aria-hidden="true">♛</span>' : ''}</span>`
        : '';

      return `
        <button type="button" class="${cls}" data-ck-r="${cell.r}" data-ck-c="${cell.c}" ${busy || !cell.dark ? 'disabled' : ''}>
          ${pieceHtml}
          ${targetMove ? '<span class="bd-target-dot" aria-hidden="true"></span>' : ''}
        </button>
      `;
    }).join('');

    let bannerHtml = '';
    if (state.phase === 'finished' && state.result) {
      bannerHtml = `<div class="bd-banner finished" role="status"><strong>Game Over</strong><span>${esc(formatCheckersResult(state.result, state.seats))}</span></div>`;
    } else if (state.phase === 'waiting') {
      bannerHtml = '<div class="bd-banner waiting"><span>Waiting for two players — sit down or add a House Bot to begin.</span></div>';
    } else if (isMyTurn && contKey) {
      bannerHtml = '<div class="bd-banner jump" role="status"><strong>Continue jump!</strong><span>Complete your multi-jump chain with the highlighted piece.</span></div>';
    } else if (isMyTurn && state.mustJump) {
      bannerHtml = '<div class="bd-banner jump" role="status"><strong>Forced jump!</strong><span>Captures are mandatory — choose a glowing piece to jump.</span></div>';
    }

    let controlsHtml = '';
    if (offline) {
      controlsHtml = '<div class="tb-hint-line">Preview table — live Checkers moves require a live session.</div>';
    } else if (!table.seated) {
      controlsHtml = '<div class="tb-hint-line">Spectating — click Sit &amp; Play to claim a side.</div>';
    } else {
      const btns = [];
      if (legal.has('resign')) {
        btns.push(`<button type="button" class="tb-btn danger" data-ck-act="resign" ${busy ? 'disabled' : ''}>Resign</button>`);
      }
      if (legal.has('rematch')) {
        btns.push(`<button type="button" class="tb-btn primary" data-ck-act="rematch" ${busy ? 'disabled' : ''}>Rematch (Swap Sides)</button>`);
      }

      const botBtns = [];
      if (table.canAddBot) {
        botBtns.push(`<button type="button" class="tb-mini-btn" data-ck-bot="add" ${busy ? 'disabled' : ''}>+ Add House Bot</button>`);
      }
      if (table.hasBot) {
        botBtns.push(`<button type="button" class="tb-mini-btn" data-ck-bot="remove" ${busy ? 'disabled' : ''}>− Remove Bot</button>`);
      }

      controlsHtml = `
        <div class="tb-action-row">
          <div class="tb-btn-group">${btns.join('') || '<span class="tb-wait-note">Select a piece to highlight its diagonal moves.</span>'}</div>
          ${botBtns.length ? `<div class="tb-bot-group">${botBtns.join('')}</div>` : ''}
        </div>
      `;
    }

    const logLines = (state.log ?? []).slice(-3);

    container.innerHTML = `
      <div class="bd-root ck-root">
        ${bannerHtml}
        <div class="bd-layout">
          <div class="bd-board-col">
            ${renderSeatStrip(topSeatIdx)}
            <div class="ck-board-wrap">
              <div class="ck-board" role="grid" aria-label="Checkers board">${boardHtml}</div>
            </div>
            ${renderSeatStrip(botSeatIdx)}
          </div>
        </div>
        <div class="tb-controls">${controlsHtml}</div>
        ${logLines.length ? `<div class="tb-log">${logLines.map((l) => `<div>${esc(l)}</div>`).join('')}</div>` : ''}
      </div>
    `;

    container.querySelectorAll('[data-ck-r]').forEach((el) => {
      el.addEventListener('click', () => {
        if (busy || !isMyTurn) return;
        const r = Number(el.dataset.ckR);
        const c = Number(el.dataset.ckC);
        const key = `${r},${c}`;
        if (selectedKey && targetMap.has(key)) {
          const move = targetMap.get(key);
          selectedKey = null;
          onAction('move', { from: move.from, to: move.to });
          return;
        }
        if (contKey && key !== contKey) return; // locked during multi-jump
        if (selectedKey === key && !contKey) {
          selectedKey = null;
          render(container, ctx);
          return;
        }
        if (movesByFrom.has(key)) {
          selectedKey = key;
          render(container, ctx);
        }
      });
    });

    container.querySelectorAll('[data-ck-act]').forEach((el) => {
      el.addEventListener('click', () => onAction(el.dataset.ckAct));
    });

    container.querySelectorAll('[data-ck-bot]').forEach((el) => {
      el.addEventListener('click', () => onAction(el.dataset.ckBot === 'add' ? 'add_bot' : 'remove_bot'));
    });
  }

  return {
    render,
    updateTimer() {},
    reset() { selectedKey = null; lastVersion = null; },
    hasPopup: () => false,
    dismissPopup: () => false,
  };
}
