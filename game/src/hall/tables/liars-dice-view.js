// Interactive Liar's Dice tabletop view (2–6 seats, wooden dice tray, wild 1s).
import { esc } from '../../hud/dom.js';

export const LIARS_DICE_TURN_MS = 30_000;

export const FACE_NAMES = Object.freeze({
  1: 'Ones (Wild)',
  2: 'Twos',
  3: 'Threes',
  4: 'Fours',
  5: 'Fives',
  6: 'Sixes',
});

// Pip coordinates on a 36x36 viewBox
const PIP_POS = Object.freeze({
  1: [[18, 18]],
  2: [[10, 10], [26, 26]],
  3: [[10, 10], [18, 18], [26, 26]],
  4: [[10, 10], [26, 10], [10, 26], [26, 26]],
  5: [[10, 10], [26, 10], [18, 18], [10, 26], [26, 26]],
  6: [[10, 9], [26, 9], [10, 18], [26, 18], [10, 27], [26, 27]],
});

export function formatBid(bid) {
  if (!bid) return 'No bid yet';
  return `${bid.quantity} × ${FACE_NAMES[bid.face] ?? `${bid.face}s`}`;
}

export function isBidHigher(currentBid, { quantity, face }, totalDice) {
  if (!Number.isInteger(quantity) || !Number.isInteger(face)) return false;
  if (quantity < 1 || quantity > Math.max(1, totalDice)) return false;
  if (face < 2 || face > 6) return false;
  if (!currentBid) return true;
  if (quantity > currentBid.quantity) return true;
  if (quantity === currentBid.quantity && face > currentBid.face) return true;
  return false;
}

export function minNextBid(currentBid, totalDice) {
  const maxQ = Math.max(1, Number(totalDice) || 1);
  if (!currentBid) return { quantity: 1, face: 2 };
  if (currentBid.face < 6) {
    return { quantity: currentBid.quantity, face: currentBid.face + 1 };
  }
  if (currentBid.quantity < maxQ) {
    return { quantity: currentBid.quantity + 1, face: 2 };
  }
  return null;
}

export function renderDieSvg(face, { wild = false, match = false, size = 'md' } = {}) {
  const f = Math.max(1, Math.min(6, Number(face) || 1));
  const pips = PIP_POS[f] ?? PIP_POS[1];
  const isWild = wild || f === 1;
  const cls = ['ld-die', size, isWild ? 'wild' : '', match ? 'match' : ''].filter(Boolean).join(' ');
  const circles = pips.map(([cx, cy]) => `<circle cx="${cx}" cy="${cy}" r="${f === 1 ? 4.4 : 3.2}"/>`).join('');
  return `
    <span class="${cls}" title="${isWild ? '1 (Wild!)' : String(f)}" aria-label="${isWild ? 'Die showing 1 (Wild)' : `Die showing ${f}`}">
      <svg viewBox="0 0 36 36" aria-hidden="true">
        <rect x="2" y="2" width="32" height="32" rx="6" ry="6"/>
        ${circles}
      </svg>
    </span>
  `;
}

function seatOrder(maxSeats, viewerSeat) {
  const count = Math.max(2, Math.min(6, Number(maxSeats) || 4));
  const start = Number.isInteger(viewerSeat) && viewerSeat >= 0 && viewerSeat < count ? viewerSeat : 0;
  const out = [];
  for (let i = 0; i < count; i++) out.push((start + i) % count);
  return out;
}

export function createLiarsDiceView({ onAction, getRemainingMs = () => null } = {}) {
  let draftQty = 1;
  let draftFace = 2;
  let draftBidKey = '';

  function syncDraft(state) {
    const bidKey = `${state.matchNumber}:${state.roundNumber}:${state.currentBid?.quantity ?? 0}:${state.currentBid?.face ?? 0}:${state.totalDice}`;
    const min = minNextBid(state.currentBid, state.totalDice);
    if (bidKey !== draftBidKey) {
      draftBidKey = bidKey;
      if (min) {
        draftQty = min.quantity;
        draftFace = min.face;
      }
    }
    if (min && !isBidHigher(state.currentBid, { quantity: draftQty, face: draftFace }, state.totalDice)) {
      draftQty = min.quantity;
      draftFace = min.face;
    }
  }

  function updateTimer(container, table) {
    const bar = container?.querySelector?.('[data-ld-timer]');
    if (!bar) return;
    const ms = getRemainingMs(table);
    if (ms === null) {
      bar.parentElement.hidden = true;
      return;
    }
    bar.parentElement.hidden = false;
    const pct = Math.max(0, Math.min(100, (ms / LIARS_DICE_TURN_MS) * 100));
    bar.style.width = `${pct.toFixed(1)}%`;
    bar.classList.toggle('urgent', ms <= 8000);
    const label = container.querySelector('[data-ld-timer-label]');
    if (label) label.textContent = `${Math.ceil(ms / 1000)}s`;
  }

  function render(container, ctx) {
    const { table, me, busy = false, offline = false } = ctx;
    const state = table.state;
    const legal = new Set(state.legalActions ?? []);
    const mySeatIdx = table.mySeat;
    const mySeatObj = mySeatIdx !== null ? state.seats[mySeatIdx] : null;
    const isMyTurn = !offline && state.phase === 'bidding' && mySeatIdx !== null && state.turnSeat === mySeatIdx;

    if (legal.has('bid')) syncDraft(state);

    const revealed = state.phase === 'reveal' || state.phase === 'finished';
    const revealBidFace = state.reveal?.bid?.face ?? null;
    const order = seatOrder(table.maxSeats, mySeatIdx);

    const seatsHtml = order.map((seatIdx) => {
      const s = state.seats[seatIdx];
      if (!s) {
        const canClaim = !offline && !table.seated && table.canSit;
        return `
          <div class="ld-seat empty">
            <div class="ld-seat-name">Seat ${seatIdx + 1}</div>
            ${canClaim
              ? `<button type="button" class="tb-mini-btn" data-ld-sit="${seatIdx}" ${busy ? 'disabled' : ''}>Take Seat</button>`
              : '<span class="ld-seat-sub">Open</span>'}
          </div>
        `;
      }

      const isMe = s.id === me;
      const isTurn = state.phase === 'bidding' && state.turnSeat === seatIdx;
      const isLoser = revealed && state.reveal?.loserSeat === seatIdx;
      const isWinner = state.phase === 'finished' && state.result?.winnerSeat === seatIdx;
      const isBidder = state.currentBid?.seat === seatIdx && state.phase === 'bidding';

      let diceDisplay = '';
      if (revealed && Array.isArray(s.dice) && s.dice.length) {
        diceDisplay = `<div class="ld-seat-dice">${s.dice.map((d) => renderDieSvg(d, {
          wild: d === 1,
          match: revealBidFace !== null && (d === revealBidFace || d === 1),
          size: 'sm',
        })).join('')}</div>`;
      } else if (s.eliminated || s.diceCount === 0) {
        diceDisplay = '<span class="ld-elim">Eliminated</span>';
      } else {
        const pips = Array.from({ length: s.diceCount }, () => '<span class="ld-pip-icon" aria-hidden="true"></span>').join('');
        diceDisplay = `<div class="ld-pip-row" title="${s.diceCount} dice left">${pips}<span class="ld-pip-num count">${s.diceCount}</span></div>`;
      }

      const cls = [
        'ld-seat',
        isMe ? 'mine' : '',
        isTurn ? 'active-turn' : '',
        s.eliminated ? 'eliminated' : '',
        isLoser ? 'loser' : '',
        isWinner ? 'winner' : '',
      ].filter(Boolean).join(' ');

      return `
        <div class="${cls}">
          <div class="ld-seat-head">
            <span class="ld-seat-name" title="${esc(s.name)}">${esc(s.name)}</span>
            <span class="ld-badges">
              ${s.isBot ? '<span class="tb-tag bot">BOT</span>' : ''}
              ${isMe ? '<span class="tb-tag you">YOU</span>' : ''}
              ${isBidder ? '<span class="tb-tag bid">BID</span>' : ''}
            </span>
          </div>
          ${diceDisplay}
          ${isTurn ? `<div class="ld-seat-sub">${isMe ? 'Your turn' : 'Deciding…'}</div>` : ''}
          ${isWinner ? '<div class="ld-seat-sub win-txt">★ Last Standing!</div>' : ''}
          ${isLoser && !isWinner ? '<div class="ld-seat-sub lose-txt">−1 die</div>' : ''}
        </div>
      `;
    }).join('');

    // Center tray banner (current bid or reveal)
    let trayMainHtml = '';
    if (state.phase === 'waiting') {
      trayMainHtml = `
        <div class="ld-bid-banner waiting">
          <strong>Waiting for Players</strong>
          <span>Sit down or add a House Bot to roll 5 dice each.</span>
        </div>
      `;
    } else if (revealed && state.reveal) {
      const rv = state.reveal;
      const verdict = rv.bidSucceeded
        ? `Bid held! ${rv.callerName} loses a die${rv.eliminated ? ' (eliminated!)' : ''}.`
        : `Caught bluffing! ${rv.loserName} loses a die${rv.eliminated ? ' (eliminated!)' : ''}.`;
      trayMainHtml = `
        <div class="ld-reveal-banner" role="status">
          <div class="ld-reveal-head">
            <strong>${esc(rv.callerName)} called LIAR on ${esc(formatBid(rv.bid))}!</strong>
          </div>
          <div class="ld-reveal-count">
            Found <strong class="count">${rv.actualCount}</strong>
            <span>(${rv.exactFaceCount}× ${FACE_NAMES[rv.bid.face] ?? rv.bid.face} + ${rv.wildCount} wild 1s)</span>
          </div>
          <div class="ld-reveal-verdict">${esc(verdict)}</div>
          ${state.phase === 'finished' && state.result?.winnerName
            ? `<div class="ld-match-winner">★ ${esc(state.result.winnerName)} wins Liar's Dice!</div>`
            : ''}
        </div>
      `;
    } else {
      trayMainHtml = `
        <div class="ld-bid-banner">
          <div class="ld-bid-label">CURRENT BID</div>
          ${state.currentBid
            ? `<div class="ld-bid-value">
                ${renderDieSvg(state.currentBid.face, { size: 'sm' })}
                <strong>${esc(formatBid(state.currentBid))}</strong>
                <span class="ld-bid-by">by ${esc(state.currentBid.name)}</span>
              </div>`
            : '<div class="ld-bid-value"><strong>Opening Bid</strong><span class="ld-bid-by">Make the first call!</span></div>'}
        </div>
      `;
    }

    const remMs = getRemainingMs(table);
    const timerPct = remMs !== null ? Math.max(0, Math.min(100, (remMs / LIARS_DICE_TURN_MS) * 100)) : 0;

    // My private dice cup
    let cupHtml = '';
    if (mySeatObj) {
      const myDice = Array.isArray(mySeatObj.dice) ? mySeatObj.dice : [];
      cupHtml = `
        <div class="ld-cup">
          <div class="ld-cup-head">
            <span>Your Dice Cup (${mySeatObj.diceCount} ${mySeatObj.diceCount === 1 ? 'die' : 'dice'})</span>
            <span class="ld-wild-note">1s glow gold (Wild)</span>
          </div>
          <div class="ld-cup-dice">
            ${myDice.length
              ? myDice.map((d) => renderDieSvg(d, { wild: d === 1, size: 'lg' })).join('')
              : `<span class="ld-cup-empty">${mySeatObj.eliminated ? 'Eliminated — watching remaining players' : 'Dice roll when round begins'}</span>`}
          </div>
        </div>
      `;
    }

    // Controls
    let controlsHtml = '';
    if (offline) {
      controlsHtml = '<div class="tb-hint-line">Preview table — live Liar\'s Dice requires a live session.</div>';
    } else if (!table.seated) {
      controlsHtml = '<div class="tb-hint-line">Spectating — click Sit &amp; Play or any open seat to join the tray.</div>';
    } else {
      const botBtns = [];
      if (table.canAddBot) {
        botBtns.push(`<button type="button" class="tb-mini-btn" data-ld-bot="add" ${busy ? 'disabled' : ''}>+ Add House Bot</button>`);
      }
      if (table.hasBot) {
        botBtns.push(`<button type="button" class="tb-mini-btn" data-ld-bot="remove" ${busy ? 'disabled' : ''}>− Remove Bot</button>`);
      }

      if (state.phase === 'reveal' && legal.has('next_round')) {
        controlsHtml = `
          <div class="tb-action-row">
            <div class="tb-btn-group">
              <button type="button" class="tb-btn primary" data-ld-act="next_round" ${busy ? 'disabled' : ''}>Next Round</button>
            </div>
            ${botBtns.length ? `<div class="tb-bot-group">${botBtns.join('')}</div>` : ''}
          </div>
        `;
      } else if (state.phase === 'finished' && legal.has('rematch')) {
        controlsHtml = `
          <div class="tb-action-row">
            <div class="tb-btn-group">
              <button type="button" class="tb-btn primary" data-ld-act="rematch" ${busy ? 'disabled' : ''}>Rematch</button>
            </div>
            ${botBtns.length ? `<div class="tb-bot-group">${botBtns.join('')}</div>` : ''}
          </div>
        `;
      } else if (isMyTurn) {
        const total = Math.max(1, state.totalDice || 1);
        const validDraft = isBidHigher(state.currentBid, { quantity: draftQty, face: draftFace }, total);
        const faceButtons = [2, 3, 4, 5, 6].map((f) => `
          <button type="button" class="ld-face-btn${draftFace === f ? ' on' : ''}" data-ld-face="${f}" ${busy ? 'disabled' : ''} title="${FACE_NAMES[f]}">
            ${renderDieSvg(f, { size: 'xs' })}
          </button>
        `).join('');

        controlsHtml = `
          <div class="ld-bid-controls">
            ${legal.has('bid') ? `
              <div class="ld-picker">
                <div class="ld-qty-box">
                  <button type="button" class="tb-mini-btn" data-ld-qty="-1" ${busy || draftQty <= 1 ? 'disabled' : ''} aria-label="Decrease quantity">−</button>
                  <span class="ld-qty-val count" data-ld-qty-val>${draftQty}</span>
                  <button type="button" class="tb-mini-btn" data-ld-qty="1" ${busy || draftQty >= total ? 'disabled' : ''} aria-label="Increase quantity">+</button>
                </div>
                <span class="ld-times">×</span>
                <div class="ld-faces">${faceButtons}</div>
                <button type="button" class="tb-btn primary" data-ld-place-bid ${busy || !validDraft ? 'disabled' : ''}>
                  Place Bid (<span data-ld-bid-preview>${esc(formatBid({ quantity: draftQty, face: draftFace }))}</span>)
                </button>
              </div>
            ` : ''}
            <div class="tb-action-row">
              <div class="tb-btn-group">
                ${legal.has('call_liar')
                  ? `<button type="button" class="tb-btn danger" data-ld-act="call_liar" ${busy ? 'disabled' : ''}>Call Liar!</button>`
                  : ''}
              </div>
              ${botBtns.length ? `<div class="tb-bot-group">${botBtns.join('')}</div>` : ''}
            </div>
          </div>
        `;
      } else {
        controlsHtml = `
          <div class="tb-action-row">
            <div class="tb-btn-group">
              <span class="tb-wait-note">${state.turnSeat !== null ? `Waiting for ${esc(state.seats[state.turnSeat]?.name ?? 'player')} to bid…` : 'Waiting for round…'}</span>
            </div>
            ${botBtns.length ? `<div class="tb-bot-group">${botBtns.join('')}</div>` : ''}
          </div>
        `;
      }
    }

    const logLines = (state.log ?? []).slice(-3);

    container.innerHTML = `
      <div class="ld-root">
        <div class="ld-top-strip">
          <span class="ld-rule-hint">1s are wild · raise quantity or face, or Call Liar!</span>
          <span class="ld-pool-pill count">Round ${state.roundNumber || 0} · ${state.totalDice || 0} dice in play</span>
        </div>

        <div class="ld-seats-grid">${seatsHtml}</div>

        <div class="ld-tray">
          ${trayMainHtml}
          <div class="pk-timer-wrap" ${remMs === null ? 'hidden' : ''}>
            <div class="pk-timer-track"><div class="pk-timer-fill${remMs !== null && remMs <= 8000 ? ' urgent' : ''}" data-ld-timer style="width:${timerPct.toFixed(1)}%"></div></div>
            <span class="pk-timer-label count" data-ld-timer-label>${remMs !== null ? `${Math.ceil(remMs / 1000)}s` : ''}</span>
          </div>
        </div>

        ${cupHtml}
        <div class="tb-controls">${controlsHtml}</div>
        ${logLines.length ? `<div class="tb-log">${logLines.map((l) => `<div>${esc(l)}</div>`).join('')}</div>` : ''}
      </div>
    `;

    // Bind events
    container.querySelectorAll('[data-ld-sit]').forEach((el) => {
      el.addEventListener('click', () => onAction('sit', { seat: Number(el.dataset.ldSit) }));
    });
    container.querySelectorAll('[data-ld-act]').forEach((el) => {
      el.addEventListener('click', () => onAction(el.dataset.ldAct));
    });
    container.querySelectorAll('[data-ld-bot]').forEach((el) => {
      el.addEventListener('click', () => onAction(el.dataset.ldBot === 'add' ? 'add_bot' : 'remove_bot'));
    });

    function refreshPicker() {
      const total = Math.max(1, state.totalDice || 1);
      draftQty = Math.max(1, Math.min(total, draftQty));
      const valid = isBidHigher(state.currentBid, { quantity: draftQty, face: draftFace }, total);
      const qEl = container.querySelector('[data-ld-qty-val]');
      const prevEl = container.querySelector('[data-ld-bid-preview]');
      const btn = container.querySelector('[data-ld-place-bid]');
      if (qEl) qEl.textContent = String(draftQty);
      if (prevEl) prevEl.textContent = formatBid({ quantity: draftQty, face: draftFace });
      if (btn) btn.disabled = busy || !valid;
      const dec = container.querySelector('[data-ld-qty="-1"]');
      const inc = container.querySelector('[data-ld-qty="1"]');
      if (dec) dec.disabled = busy || draftQty <= 1;
      if (inc) inc.disabled = busy || draftQty >= total;
      container.querySelectorAll('[data-ld-face]').forEach((b) => {
        b.classList.toggle('on', Number(b.dataset.ldFace) === draftFace);
      });
    }

    container.querySelectorAll('[data-ld-qty]').forEach((el) => {
      el.addEventListener('click', () => {
        draftQty += Number(el.dataset.ldQty);
        refreshPicker();
      });
    });
    container.querySelectorAll('[data-ld-face]').forEach((el) => {
      el.addEventListener('click', () => {
        draftFace = Number(el.dataset.ldFace);
        // If current qty is below current bid qty, bump qty automatically to stay valid
        if (state.currentBid && draftQty < state.currentBid.quantity) {
          draftQty = state.currentBid.quantity;
        }
        if (state.currentBid && draftQty === state.currentBid.quantity && draftFace <= state.currentBid.face) {
          draftQty = Math.min(state.totalDice, state.currentBid.quantity + 1);
        }
        refreshPicker();
      });
    });
    container.querySelector('[data-ld-place-bid]')?.addEventListener('click', () => {
      onAction('bid', { quantity: draftQty, face: draftFace });
    });
  }

  return {
    render,
    updateTimer,
    reset() { draftQty = 1; draftFace = 2; draftBidKey = ''; },
    hasPopup: () => false,
    dismissPopup: () => false,
  };
}
