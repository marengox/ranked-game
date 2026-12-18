// Texas Hold'em Poker tabletop view (2–6 seats, green-baize felt oval, play chips only).
import { esc } from '../../hud/dom.js';

const SUIT_META = Object.freeze({
  s: { symbol: '♠', red: false, name: 'Spades' },
  h: { symbol: '♥', red: true, name: 'Hearts' },
  d: { symbol: '♦', red: true, name: 'Diamonds' },
  c: { symbol: '♣', red: false, name: 'Clubs' },
});

const PHASE_LABELS = Object.freeze({
  waiting: 'Waiting for Players',
  preflop: 'Pre-Flop',
  flop: 'Flop',
  turn: 'Turn',
  river: 'River',
  showdown: 'Showdown',
});

export const POKER_TURN_MS = 30_000;

export function formatCard(code) {
  if (typeof code !== 'string' || code.length < 2) return null;
  const rawRank = code.slice(0, -1).toUpperCase();
  const suitKey = code.slice(-1).toLowerCase();
  const suit = SUIT_META[suitKey];
  if (!suit) return null;
  const rank = rawRank === 'T' ? '10' : rawRank;
  return {
    code,
    rank,
    suit: suitKey,
    symbol: suit.symbol,
    red: suit.red,
    label: `${rank}${suit.symbol}`,
  };
}

export function formatChips(n) {
  return Number(n || 0).toLocaleString('en-US');
}

// Rotate seat indices so the viewer (if seated) occupies bottom-center slot 0.
export function pokerSeatOrder(maxSeats, viewerSeat = null) {
  const count = Math.max(2, Math.min(6, Number(maxSeats) || 6));
  const start = Number.isInteger(viewerSeat) && viewerSeat >= 0 && viewerSeat < count ? viewerSeat : 0;
  const order = [];
  for (let i = 0; i < count; i++) order.push((start + i) % count);
  return order;
}

export function pokerRaisePresets(state) {
  const minTo = Math.max(1, Number(state?.minRaiseTo) || 0);
  const maxTo = Math.max(minTo, Number(state?.maxBet) || minTo);
  const pot = Number(state?.pot) || 0;
  const callAmt = Number(state?.callAmount) || 0;
  const currentBet = Number(state?.currentBet) || 0;
  const clamp = (v) => Math.max(minTo, Math.min(maxTo, Math.round(v)));

  const raw = [
    { id: 'min', label: 'Min', amount: minTo },
    { id: 'half', label: '½ Pot', amount: clamp(currentBet + Math.max(state?.minRaise || 20, (pot + callAmt) * 0.5)) },
    { id: 'pot', label: 'Pot', amount: clamp(currentBet + Math.max(state?.minRaise || 20, pot + callAmt)) },
  ];
  const seen = new Set();
  const presets = [];
  for (const item of raw) {
    if (seen.has(item.amount)) continue;
    seen.add(item.amount);
    presets.push(item);
  }
  return presets;
}

function renderCardHtml(code, { small = false, highlight = false } = {}) {
  const card = formatCard(code);
  if (!card) return `<span class="pk-card pk-card-empty${small ? ' sm' : ''}" aria-hidden="true"></span>`;
  return `
    <span class="pk-card${card.red ? ' red' : ' blk'}${small ? ' sm' : ''}${highlight ? ' win' : ''}" aria-label="${esc(card.label)}">
      <span class="pk-rank">${esc(card.rank)}</span>
      <span class="pk-suit">${card.symbol}</span>
    </span>
  `;
}

function renderCardBackHtml({ small = false } = {}) {
  return `<span class="pk-card back${small ? ' sm' : ''}" aria-label="Hidden card"><i></i></span>`;
}

function slotLayoutClass(maxSeats, visualIndex) {
  if (maxSeats <= 2) return visualIndex === 0 ? 'slot-b' : 'slot-t';
  if (maxSeats <= 4) return ['slot-b', 'slot-l', 'slot-t', 'slot-r'][visualIndex] ?? 'slot-t';
  return ['slot-b', 'slot-bl', 'slot-tl', 'slot-t', 'slot-tr', 'slot-br'][visualIndex] ?? 'slot-t';
}

export function createPokerView({ onAction, getRemainingMs = () => null } = {}) {
  let raiseDraft = null;
  let draftHandKey = '';

  function syncDraft(state) {
    const key = `${state.handNumber}:${state.phase}:${state.turnSeat}:${state.currentBet}:${state.minRaiseTo}:${state.maxBet}`;
    if (key !== draftHandKey || raiseDraft === null) {
      draftHandKey = key;
      raiseDraft = state.minRaiseTo;
    }
    const min = Math.max(1, state.minRaiseTo || 1);
    const max = Math.max(min, state.maxBet || min);
    raiseDraft = Math.max(min, Math.min(max, Math.round(raiseDraft)));
  }

  function updateTimer(container, table) {
    const bar = container?.querySelector?.('[data-pk-timer]');
    if (!bar) return;
    const ms = getRemainingMs(table);
    if (ms === null) {
      bar.parentElement.hidden = true;
      return;
    }
    bar.parentElement.hidden = false;
    const pct = Math.max(0, Math.min(100, (ms / POKER_TURN_MS) * 100));
    bar.style.width = `${pct.toFixed(1)}%`;
    bar.classList.toggle('urgent', ms <= 8000);
    const label = container.querySelector('[data-pk-timer-label]');
    if (label) label.textContent = `${Math.ceil(ms / 1000)}s`;
  }

  function render(container, { table, me, busy = false, offline = false } = {}) {
    const state = table.state;
    const legal = new Set(state.legalActions ?? []);
    const mySeat = table.mySeat;
    const isMyTurn = table.seated && state.turnSeat === mySeat && state.phase !== 'waiting' && state.phase !== 'showdown';
    if (legal.has('raise')) syncDraft(state);

    const winnerSeats = new Set((state.showdown?.payouts ?? []).map((p) => p.seat));
    const winningCards = new Set();
    for (const p of state.showdown?.payouts ?? []) {
      for (const c of p.bestFive ?? []) winningCards.add(c);
    }

    const order = pokerSeatOrder(table.maxSeats, mySeat);
    const seatsHtml = order.map((seatIdx, visualIdx) => {
      const s = state.seats[seatIdx];
      const posCls = slotLayoutClass(table.maxSeats, visualIdx);
      if (!s) {
        const canClaim = !offline && !table.seated && table.canSit;
        return `
          <div class="pk-seat empty ${posCls}">
            <div class="pk-seat-name">Seat ${seatIdx + 1}</div>
            ${canClaim
              ? `<button type="button" class="tb-mini-btn" data-pk-sit="${seatIdx}" ${busy ? 'disabled' : ''}>Take Seat</button>`
              : '<span class="pk-seat-meta">Open</span>'}
          </div>
        `;
      }

      const isMe = s.id === me;
      const isTurn = state.turnSeat === seatIdx;
      const isWinner = state.phase === 'showdown' && winnerSeats.has(seatIdx);
      const revealed = state.showdown?.revealed?.[seatIdx];
      let cardsHtml = '';
      if (s.holeCards && s.holeCards.length) {
        cardsHtml = s.holeCards.map((c) => renderCardHtml(c, { small: !isMe, highlight: isWinner && winningCards.has(c) })).join('');
      } else if (s.hasCards) {
        cardsHtml = renderCardBackHtml({ small: true }) + renderCardBackHtml({ small: true });
      }

      const badges = [];
      if (s.isDealer) badges.push('<span class="pk-puck dealer" title="Dealer">D</span>');
      if (s.isSmallBlind) badges.push('<span class="pk-puck blind" title="Small Blind">SB</span>');
      if (s.isBigBlind) badges.push('<span class="pk-puck blind" title="Big Blind">BB</span>');
      if (s.isBot) badges.push('<span class="tb-tag bot">BOT</span>');
      if (isMe) badges.push('<span class="tb-tag you">YOU</span>');

      let statusText = '';
      if (isWinner) statusText = revealed?.handName ? `★ ${revealed.handName}` : '★ Winner';
      else if (s.folded) statusText = 'Folded';
      else if (s.allIn) statusText = 'All-In';
      else if (isTurn) statusText = 'Acting…';
      else if (!s.inHand && state.phase !== 'waiting') statusText = s.chips === 0 ? 'Busted' : 'Sitting out';

      const cls = [
        'pk-seat',
        posCls,
        isMe ? 'mine' : '',
        isTurn ? 'active-turn' : '',
        s.folded ? 'folded' : '',
        s.allIn ? 'all-in' : '',
        isWinner ? 'winner' : '',
      ].filter(Boolean).join(' ');

      return `
        <div class="${cls}" data-seat="${seatIdx}">
          <div class="pk-seat-cards">${cardsHtml}</div>
          <div class="pk-seat-head">
            <span class="pk-seat-name" title="${esc(s.name)}">${esc(s.name)}</span>
            <span class="pk-pucks">${badges.join('')}</span>
          </div>
          <div class="pk-seat-row">
            <span class="pk-chips count">${formatChips(s.chips)}</span>
            ${s.streetBet > 0 ? `<span class="pk-bet count">Bet ${formatChips(s.streetBet)}</span>` : ''}
          </div>
          ${statusText ? `<div class="pk-seat-status">${esc(statusText)}</div>` : ''}
        </div>
      `;
    }).join('');

    // Community cards (5 slots)
    const commSlots = [];
    for (let i = 0; i < 5; i++) {
      const code = state.communityCards[i] ?? null;
      commSlots.push(renderCardHtml(code, { highlight: state.phase === 'showdown' && code && winningCards.has(code) }));
    }

    // Showdown banner
    let showdownHtml = '';
    if (state.phase === 'showdown' && state.showdown) {
      const lines = (state.showdown.payouts ?? []).map((p) => {
        const hand = p.handName ? ` with ${p.handName}` : ' (everyone else folded)';
        return `${p.name} won ${formatChips(p.amount)} chips${hand}`;
      });
      showdownHtml = `
        <div class="pk-banner showdown" role="status">
          <strong>Showdown</strong>
          <span>${esc(lines.join(' · ') || 'Hand complete')}</span>
        </div>
      `;
    } else if (state.phase === 'waiting') {
      const need = Math.max(0, 2 - state.seats.filter((s) => s && s.chips > 0).length);
      showdownHtml = `
        <div class="pk-banner waiting">
          <span>${need > 0 ? `Waiting for ${need} more player${need === 1 ? '' : 's'} — invite a friend or add a House Bot.` : 'Ready to deal!'}</span>
        </div>
      `;
    }

    // Pot & side pots
    const potTotal = state.pot > 0
      ? state.pot
      : (state.showdown?.payouts ?? []).reduce((sum, p) => sum + (p.amount || 0), 0);
    const hasAllIn = (state.seats ?? []).some((s) => s?.allIn);
    const sidePotsHtml = hasAllIn && state.pots?.length > 1
      ? `<div class="pk-side-pots">${state.pots.map((p, i) => `<span>${i === 0 ? 'Main' : `Side ${i}`}: ${formatChips(p.amount)}</span>`).join('')}</div>`
      : '';

    const remMs = getRemainingMs(table);
    const timerPct = remMs !== null ? Math.max(0, Math.min(100, (remMs / POKER_TURN_MS) * 100)) : 0;

    // Controls
    let controlsHtml = '';
    if (offline) {
      controlsHtml = '<div class="tb-hint-line">Preview table — live Hold\'em actions require a live session.</div>';
    } else if (!table.seated) {
      controlsHtml = '<div class="tb-hint-line">Spectating — click Sit &amp; Play or any open seat to join with 1,000 play chips.</div>';
    } else {
      const btns = [];
      if (legal.has('fold')) {
        btns.push(`<button type="button" class="tb-btn danger" data-pk-act="fold" ${busy ? 'disabled' : ''}>Fold</button>`);
      }
      if (legal.has('check')) {
        btns.push(`<button type="button" class="tb-btn primary" data-pk-act="check" ${busy ? 'disabled' : ''}>Check</button>`);
      }
      if (legal.has('call')) {
        btns.push(`<button type="button" class="tb-btn primary" data-pk-act="call" ${busy ? 'disabled' : ''}>Call ${formatChips(state.callAmount)}</button>`);
      }
      if (legal.has('all_in')) {
        btns.push(`<button type="button" class="tb-btn accent" data-pk-act="all_in" ${busy ? 'disabled' : ''}>All-In (${formatChips(state.maxBet)})</button>`);
      }
      if (legal.has('rebuy')) {
        btns.push(`<button type="button" class="tb-btn primary" data-pk-act="rebuy" ${busy ? 'disabled' : ''}>Rebuy (1,000 play chips)</button>`);
      }
      if (legal.has('next_hand')) {
        btns.push(`<button type="button" class="tb-btn primary" data-pk-act="next_hand" ${busy ? 'disabled' : ''}>Next Hand</button>`);
      }

      let raiseHtml = '';
      if (legal.has('raise')) {
        const presets = pokerRaisePresets(state);
        raiseHtml = `
          <div class="pk-raise-bar">
            <div class="pk-presets">
              ${presets.map((p) => `<button type="button" class="tb-mini-btn${raiseDraft === p.amount ? ' on' : ''}" data-pk-preset="${p.amount}" ${busy ? 'disabled' : ''}>${esc(p.label)} (${formatChips(p.amount)})</button>`).join('')}
            </div>
            <div class="pk-raise-controls">
              <input type="range" class="pk-slider" data-pk-slider min="${state.minRaiseTo}" max="${state.maxBet}" step="1" value="${raiseDraft}" ${busy ? 'disabled' : ''} aria-label="Raise amount" />
              <input type="number" class="pk-num" data-pk-num min="${state.minRaiseTo}" max="${state.maxBet}" step="1" value="${raiseDraft}" ${busy ? 'disabled' : ''} aria-label="Raise total bet" />
              <button type="button" class="tb-btn gold" data-pk-raise ${busy ? 'disabled' : ''}>Raise to <span data-pk-raise-val>${formatChips(raiseDraft)}</span></button>
            </div>
          </div>
        `;
      }

      const botBtns = [];
      if (table.canAddBot) {
        botBtns.push(`<button type="button" class="tb-mini-btn" data-pk-bot="add" ${busy ? 'disabled' : ''}>+ Add House Bot</button>`);
      }
      if (table.hasBot) {
        botBtns.push(`<button type="button" class="tb-mini-btn" data-pk-bot="remove" ${busy ? 'disabled' : ''}>− Remove Bot</button>`);
      }

      controlsHtml = `
        <div class="tb-action-row">
          <div class="tb-btn-group">
            ${btns.length ? btns.join('') : `<span class="tb-wait-note">${isMyTurn ? 'Choose an action…' : (state.turnSeat !== null ? `Waiting for ${esc(state.seats[state.turnSeat]?.name ?? 'player')}…` : 'Between hands')}</span>`}
          </div>
          ${botBtns.length ? `<div class="tb-bot-group">${botBtns.join('')}</div>` : ''}
        </div>
        ${raiseHtml}
      `;
    }

    const logLines = (state.log ?? []).slice(-3);

    container.innerHTML = `
      <div class="pk-root">
        <div class="pk-top-strip">
          <span class="tb-chip-notice">Play chips · table only · no LP</span>
          <span class="pk-blinds">Hand #${state.handNumber || 0} · Blinds ${state.blinds?.small ?? 10}/${state.blinds?.big ?? 20} · ${esc(PHASE_LABELS[state.phase] ?? state.phase)}</span>
        </div>

        <div class="pk-stage">
          <div class="pk-felt-rim">
            <div class="pk-felt">
              <div class="pk-center">
                <div class="pk-pot-box">
                  <span class="pk-pot-label">POT</span>
                  <strong class="pk-pot-amount count">${formatChips(potTotal)}</strong>
                </div>
                ${sidePotsHtml}
                <div class="pk-community" aria-label="Community cards">${commSlots.join('')}</div>
                <div class="pk-timer-wrap" ${remMs === null ? 'hidden' : ''}>
                  <div class="pk-timer-track"><div class="pk-timer-fill${remMs !== null && remMs <= 8000 ? ' urgent' : ''}" data-pk-timer style="width:${timerPct.toFixed(1)}%"></div></div>
                  <span class="pk-timer-label count" data-pk-timer-label>${remMs !== null ? `${Math.ceil(remMs / 1000)}s` : ''}</span>
                </div>
                ${showdownHtml}
              </div>
            </div>
          </div>
          <div class="pk-seats-ring">${seatsHtml}</div>
        </div>

        <div class="tb-controls">${controlsHtml}</div>
        ${logLines.length ? `<div class="tb-log">${logLines.map((l) => `<div>${esc(l)}</div>`).join('')}</div>` : ''}
      </div>
    `;

    // Bind events
    container.querySelectorAll('[data-pk-sit]').forEach((el) => {
      el.addEventListener('click', () => onAction('sit', { seat: Number(el.dataset.pkSit) }));
    });
    container.querySelectorAll('[data-pk-act]').forEach((el) => {
      el.addEventListener('click', () => onAction(el.dataset.pkAct));
    });
    container.querySelectorAll('[data-pk-bot]').forEach((el) => {
      el.addEventListener('click', () => onAction(el.dataset.pkBot === 'add' ? 'add_bot' : 'remove_bot'));
    });

    const slider = container.querySelector('[data-pk-slider]');
    const numInput = container.querySelector('[data-pk-num]');
    const valSpan = container.querySelector('[data-pk-raise-val]');
    const raiseBtn = container.querySelector('[data-pk-raise]');

    function setRaiseVal(v) {
      const clamped = Math.max(state.minRaiseTo, Math.min(state.maxBet, Math.round(Number(v) || state.minRaiseTo)));
      raiseDraft = clamped;
      if (slider) slider.value = String(clamped);
      if (numInput) numInput.value = String(clamped);
      if (valSpan) valSpan.textContent = formatChips(clamped);
      container.querySelectorAll('[data-pk-preset]').forEach((b) => {
        b.classList.toggle('on', Number(b.dataset.pkPreset) === clamped);
      });
    }

    slider?.addEventListener('input', (e) => setRaiseVal(e.target.value));
    numInput?.addEventListener('input', (e) => {
      const parsed = Number(e.target.value);
      if (Number.isFinite(parsed) && parsed >= state.minRaiseTo && parsed <= state.maxBet) {
        raiseDraft = Math.round(parsed);
        if (slider) slider.value = String(raiseDraft);
        if (valSpan) valSpan.textContent = formatChips(raiseDraft);
      }
    });
    numInput?.addEventListener('change', (e) => setRaiseVal(e.target.value));
    container.querySelectorAll('[data-pk-preset]').forEach((el) => {
      el.addEventListener('click', () => setRaiseVal(Number(el.dataset.pkPreset)));
    });
    raiseBtn?.addEventListener('click', () => {
      const clamped = Math.max(state.minRaiseTo, Math.min(state.maxBet, Math.round(Number(numInput?.value ?? raiseDraft) || state.minRaiseTo)));
      onAction('raise', { amount: clamped });
    });
  }

  return {
    render,
    updateTimer,
    reset() { raiseDraft = null; draftHandKey = ''; },
    hasPopup: () => false,
    dismissPopup: () => false,
  };
}
