// Interactive Chess tabletop view (2 seats: White seat 0, Black seat 1).
import { esc } from '../../hud/dom.js';

const FILES = 'abcdefgh';

export const CHESS_GLYPHS = Object.freeze({
  K: '♔', Q: '♕', R: '♖', B: '♗', N: '♘', P: '♙',
  k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟',
});

const PIECE_VALUES = Object.freeze({ p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 });

export function chessSqToAlg(sq) {
  const r = Math.floor(sq / 8);
  const c = sq % 8;
  return `${FILES[c]}${8 - r}`;
}

export function chessOrientation(mySeat) {
  return mySeat === 1 ? 'black' : 'white';
}

export function chessDisplaySquares(orientation = 'white') {
  const flipped = orientation === 'black';
  const list = [];
  for (let dr = 0; dr < 8; dr++) {
    for (let dc = 0; dc < 8; dc++) {
      const r = flipped ? 7 - dr : dr;
      const c = flipped ? 7 - dc : dc;
      const sq = r * 8 + c;
      list.push({
        sq,
        r,
        c,
        alg: `${FILES[c]}${8 - r}`,
        dark: (r + c) % 2 === 1,
        showRank: dc === 0 ? String(8 - r) : null,
        showFile: dr === 7 ? FILES[c] : null,
      });
    }
  }
  return list;
}

export function chessMaterialDiff(captured = { w: [], b: [] }) {
  const sum = (arr) => (arr ?? []).reduce((acc, p) => acc + (PIECE_VALUES[String(p).toLowerCase()] ?? 0), 0);
  const w = sum(captured.w);
  const b = sum(captured.b);
  return { w, b, lead: w - b };
}

export function formatChessResult(result, seats = []) {
  if (!result) return '';
  const winnerSeat = result.winner === 'w' ? seats[0] : result.winner === 'b' ? seats[1] : null;
  const winnerName = winnerSeat?.name || (result.winner === 'w' ? 'White' : result.winner === 'b' ? 'Black' : null);
  const reasons = {
    checkmate: winnerName ? `Checkmate — ${winnerName} wins!` : 'Checkmate!',
    stalemate: 'Draw by Stalemate',
    fifty_move: 'Draw by 50-Move Rule',
    insufficient_material: 'Draw by Insufficient Material',
    draw_agreement: 'Draw Agreed',
    resign: winnerName ? `${winnerName} wins by resignation` : 'Resignation',
    forfeit: winnerName ? `${winnerName} wins by forfeit` : 'Forfeit',
  };
  return reasons[result.reason] ?? (winnerName ? `${winnerName} wins` : 'Draw');
}

function findKingAlg(board, color) {
  const target = color === 'w' ? 'K' : 'k';
  const idx = (board ?? []).findIndex((p) => p === target);
  return idx >= 0 ? chessSqToAlg(idx) : null;
}

export function createChessView({ onAction } = {}) {
  let selectedFrom = null;
  let pendingPromo = null; // { from, to, color }
  let lastBoardVersion = null;
  let lastCtx = null;

  function render(container, ctx) {
    lastCtx = { container, ...ctx };
    const { table, me, busy = false, offline = false } = ctx;
    const state = table.state;
    const versionKey = `${table.id}:${table.version}:${state.turn}:${state.phase}`;
    if (versionKey !== lastBoardVersion) {
      lastBoardVersion = versionKey;
      selectedFrom = null;
      pendingPromo = null;
    }

    const legal = new Set(state.legalActions ?? []);
    const legalMoves = state.legalMoves ?? [];
    const mySeat = table.mySeat;
    const myColor = mySeat === 0 ? 'w' : mySeat === 1 ? 'b' : null;
    const isMyTurn = !offline && state.phase === 'playing' && myColor !== null && state.turn === myColor;

    // Validate selection still has legal moves
    if (selectedFrom && !legalMoves.some((m) => m.from === selectedFrom)) {
      selectedFrom = null;
    }

    const movesByFrom = new Map();
    for (const m of legalMoves) {
      let arr = movesByFrom.get(m.from);
      if (!arr) { arr = []; movesByFrom.set(m.from, arr); }
      arr.push(m);
    }

    const targetMap = new Map();
    if (selectedFrom) {
      for (const m of movesByFrom.get(selectedFrom) ?? []) {
        const existing = targetMap.get(m.to);
        if (!existing) targetMap.set(m.to, { capture: m.capture, promotion: Boolean(m.promotion) });
      }
    }

    const orientation = chessOrientation(mySeat);
    const squares = chessDisplaySquares(orientation);
    const topSeatIdx = orientation === 'black' ? 0 : 1;
    const botSeatIdx = orientation === 'black' ? 1 : 0;
    const checkedKingAlg = state.inCheck && state.phase === 'playing' ? findKingAlg(state.board, state.turn) : null;
    const mat = chessMaterialDiff(state.captured);

    function renderSeatStrip(seatIdx) {
      const s = state.seats[seatIdx];
      const color = seatIdx === 0 ? 'w' : 'b';
      const label = color === 'w' ? 'White' : 'Black';
      const isTurn = state.phase === 'playing' && state.turn === color;
      const isMe = s && s.id === me;
      const caps = (state.captured?.[color] ?? []).map((p) => CHESS_GLYPHS[p] ?? p).join('');
      const adv = color === 'w' ? mat.lead : -mat.lead;

      return `
        <div class="bd-player${isTurn ? ' active-turn' : ''}${isMe ? ' mine' : ''}">
          <div class="bd-player-id">
            <span class="ch-side-swatch ${color}" aria-hidden="true">${color === 'w' ? '♔' : '♚'}</span>
            <strong>${esc(s ? s.name : `Open (${label})`)}</strong>
            ${s?.isBot ? '<span class="tb-tag bot">BOT</span>' : ''}
            ${isMe ? '<span class="tb-tag you">YOU</span>' : ''}
            ${isTurn ? `<span class="bd-turn-pill">${isMe ? 'Your Turn' : 'Thinking…'}</span>` : ''}
          </div>
          <div class="bd-captured">
            <span class="ch-cap-pieces">${caps}</span>
            ${adv > 0 ? `<span class="bd-mat count">+${adv}</span>` : ''}
          </div>
        </div>
      `;
    }

    const boardHtml = squares.map((sq) => {
      const piece = state.board?.[sq.sq] ?? null;
      const pieceColor = piece ? (piece === piece.toUpperCase() ? 'w' : 'b') : null;
      const isLast = state.lastMove && (state.lastMove.from === sq.alg || state.lastMove.to === sq.alg);
      const isSel = selectedFrom === sq.alg;
      const target = targetMap.get(sq.alg);
      const isCheck = checkedKingAlg === sq.alg;
      const canSelect = isMyTurn && movesByFrom.has(sq.alg);

      const cls = [
        'ch-sq',
        sq.dark ? 'dark' : 'light',
        isLast ? 'last-move' : '',
        isSel ? 'selected' : '',
        target ? (target.capture ? 'legal-cap' : 'legal-move') : '',
        isCheck ? 'in-check' : '',
        (canSelect || target) && !busy ? 'clickable' : '',
      ].filter(Boolean).join(' ');

      return `
        <button type="button" class="${cls}" data-ch-sq="${sq.alg}" aria-label="${sq.alg}${piece ? ` ${piece}` : ''}" ${busy ? 'disabled' : ''}>
          ${sq.showRank ? `<span class="bd-coord rank">${sq.showRank}</span>` : ''}
          ${sq.showFile ? `<span class="bd-coord file">${sq.showFile}</span>` : ''}
          ${piece ? `<span class="ch-piece ${pieceColor}">${CHESS_GLYPHS[piece] ?? esc(piece)}</span>` : ''}
          ${target ? '<span class="bd-target-dot" aria-hidden="true"></span>' : ''}
        </button>
      `;
    }).join('');

    // Promotion picker overlay
    let promoHtml = '';
    if (pendingPromo) {
      const c = pendingPromo.color;
      const choices = [
        { code: 'q', name: 'Queen', glyph: CHESS_GLYPHS[c === 'w' ? 'Q' : 'q'] },
        { code: 'r', name: 'Rook', glyph: CHESS_GLYPHS[c === 'w' ? 'R' : 'r'] },
        { code: 'b', name: 'Bishop', glyph: CHESS_GLYPHS[c === 'w' ? 'B' : 'b'] },
        { code: 'n', name: 'Knight', glyph: CHESS_GLYPHS[c === 'w' ? 'N' : 'n'] },
      ];
      promoHtml = `
        <div class="ch-promo-overlay" role="dialog" aria-label="Choose pawn promotion">
          <div class="ch-promo-box">
            <div class="ch-promo-title">Promote Pawn</div>
            <div class="ch-promo-choices">
              ${choices.map((ch) => `
                <button type="button" class="ch-promo-btn" data-ch-promo="${ch.code}" title="${ch.name}">
                  <span class="ch-piece ${c}">${ch.glyph}</span>
                  <span>${ch.name}</span>
                </button>
              `).join('')}
            </div>
            <button type="button" class="tb-mini-btn" data-ch-promo-cancel>Cancel</button>
          </div>
        </div>
      `;
    }

    // Status / draw offer / result banner
    let bannerHtml = '';
    if (state.phase === 'finished' && state.result) {
      bannerHtml = `<div class="bd-banner finished" role="status"><strong>Game Over</strong><span>${esc(formatChessResult(state.result, state.seats))}</span></div>`;
    } else if (state.phase === 'waiting') {
      bannerHtml = '<div class="bd-banner waiting"><span>Waiting for two players — sit down or add a House Bot to begin.</span></div>';
    } else if (state.drawOffer && myColor && state.drawOffer !== myColor) {
      bannerHtml = `
        <div class="bd-banner offer" role="status">
          <span>Opponent offered a draw.</span>
          <div class="tb-btn-group">
            <button type="button" class="tb-btn primary" data-ch-act="accept_draw" ${busy ? 'disabled' : ''}>Accept Draw</button>
            <button type="button" class="tb-btn" data-ch-act="decline_draw" ${busy ? 'disabled' : ''}>Decline</button>
          </div>
        </div>
      `;
    } else if (state.inCheck) {
      bannerHtml = `<div class="bd-banner check" role="status"><strong>Check!</strong><span>${state.turn === 'w' ? 'White' : 'Black'} King is in check.</span></div>`;
    }

    // Action controls
    let controlsHtml = '';
    if (offline) {
      controlsHtml = '<div class="tb-hint-line">Preview table — live Chess moves require a live session.</div>';
    } else if (!table.seated) {
      controlsHtml = '<div class="tb-hint-line">Spectating — click Sit &amp; Play to join the board.</div>';
    } else {
      const btns = [];
      if (legal.has('offer_draw')) {
        btns.push(`<button type="button" class="tb-btn" data-ch-act="offer_draw" ${busy ? 'disabled' : ''}>Offer Draw</button>`);
      } else if (state.drawOffer && state.drawOffer === myColor) {
        btns.push('<span class="tb-wait-note">Draw offer sent…</span>');
      }
      if (legal.has('resign')) {
        btns.push(`<button type="button" class="tb-btn danger" data-ch-act="resign" ${busy ? 'disabled' : ''}>Resign</button>`);
      }
      if (legal.has('rematch')) {
        btns.push(`<button type="button" class="tb-btn primary" data-ch-act="rematch" ${busy ? 'disabled' : ''}>Rematch (Swap Sides)</button>`);
      }

      const botBtns = [];
      if (table.canAddBot) {
        botBtns.push(`<button type="button" class="tb-mini-btn" data-ch-bot="add" ${busy ? 'disabled' : ''}>+ Add House Bot</button>`);
      }
      if (table.hasBot) {
        botBtns.push(`<button type="button" class="tb-mini-btn" data-ch-bot="remove" ${busy ? 'disabled' : ''}>− Remove Bot</button>`);
      }

      controlsHtml = `
        <div class="tb-action-row">
          <div class="tb-btn-group">${btns.join('') || '<span class="tb-wait-note">Click any highlighted piece on your turn to move.</span>'}</div>
          ${botBtns.length ? `<div class="tb-bot-group">${botBtns.join('')}</div>` : ''}
        </div>
      `;
    }

    const logLines = (state.log ?? []).slice(-3);

    container.innerHTML = `
      <div class="bd-root ch-root">
        ${bannerHtml}
        <div class="bd-layout">
          <div class="bd-board-col">
            ${renderSeatStrip(topSeatIdx)}
            <div class="ch-board-wrap">
              <div class="ch-board" role="grid" aria-label="Chess board">${boardHtml}</div>
              ${promoHtml}
            </div>
            ${renderSeatStrip(botSeatIdx)}
          </div>
        </div>
        <div class="tb-controls">${controlsHtml}</div>
        ${logLines.length ? `<div class="tb-log">${logLines.map((l) => `<div>${esc(l)}</div>`).join('')}</div>` : ''}
      </div>
    `;

    // Events
    container.querySelectorAll('[data-ch-sq]').forEach((el) => {
      el.addEventListener('click', () => {
        if (busy || !isMyTurn) return;
        const alg = el.dataset.chSq;
        if (selectedFrom && targetMap.has(alg)) {
          const info = targetMap.get(alg);
          if (info.promotion) {
            pendingPromo = { from: selectedFrom, to: alg, color: myColor };
            render(container, ctx);
            return;
          }
          const from = selectedFrom;
          selectedFrom = null;
          onAction('move', { from, to: alg });
          return;
        }
        if (selectedFrom === alg) {
          selectedFrom = null;
          render(container, ctx);
          return;
        }
        if (movesByFrom.has(alg)) {
          selectedFrom = alg;
          render(container, ctx);
        }
      });
    });

    container.querySelectorAll('[data-ch-promo]').forEach((el) => {
      el.addEventListener('click', () => {
        if (!pendingPromo) return;
        const { from, to } = pendingPromo;
        const promotion = el.dataset.chPromo;
        pendingPromo = null;
        selectedFrom = null;
        onAction('move', { from, to, promotion });
      });
    });

    container.querySelector('[data-ch-promo-cancel]')?.addEventListener('click', () => {
      pendingPromo = null;
      render(container, ctx);
    });

    container.querySelectorAll('[data-ch-act]').forEach((el) => {
      el.addEventListener('click', () => onAction(el.dataset.chAct));
    });

    container.querySelectorAll('[data-ch-bot]').forEach((el) => {
      el.addEventListener('click', () => onAction(el.dataset.chBot === 'add' ? 'add_bot' : 'remove_bot'));
    });
  }

  return {
    render,
    updateTimer() {},
    reset() { selectedFrom = null; pendingPromo = null; lastBoardVersion = null; },
    hasPopup: () => Boolean(pendingPromo),
    dismissPopup() {
      if (!pendingPromo) return false;
      pendingPromo = null;
      if (lastCtx) render(lastCtx.container, lastCtx);
      return true;
    },
  };
}
