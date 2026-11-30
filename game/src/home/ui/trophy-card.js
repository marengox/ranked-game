// A trophy's card: what it is, which boss or season it is for, when it was won and by whom. The owner can also swap the trophy that stands on
// this plinth for any other trophy they have earned that is not placed elsewhere, or put it away (it stays theirs: the edit catalog places it again).
// Browser only. OWNER: home-fixes.
//   openTrophyCard({ container, card, choices, canEdit, opener, onSwap(id) -> Promise, onPutAway() -> Promise, onClose() }) -> { close() }
//     card: trophyCard() of edit/cards.js; choices: [{ id, name }] (swapChoices(), the trophy now here first), only used when canEdit
//     onSwap / onPutAway save the home; while they run the card is busy, a rejection is shown in the card and the card stays open
import { esc } from '../../hud/dom.js';
import { thumbInto } from './thumbs.js';

export function openTrophyCard({ container, card, choices = [], canEdit = false, opener = null, onSwap, onPutAway, onClose }) {
  let closed = false, busy = false;
  const others = choices.filter((c) => c.id !== card.id);
  const swapCard = (c) => `<button type="button" class="hm-card" data-swap="${esc(c.id)}" title="Put the ${esc(c.name)} here"><img alt=""><b>${esc(c.name)}</b></button>`;
  const overlay = document.createElement('div');
  overlay.className = 'hm-modal';
  overlay.innerHTML = `<div class="hm-win hm-card-win hm-trophy-win" role="dialog" aria-modal="true" aria-labelledby="hm-tc-title">
    <header><h2 id="hm-tc-title">${esc(card.title)}</h2><button type="button" class="hm-btn" data-x aria-label="Close">X</button></header>
    <div class="hm-trophy">
      <div class="hm-tface"><img alt="" data-face><b>${esc(card.name)}</b></div>
      <dl class="hm-facts">${card.rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
    </div>
    ${canEdit ? `<section class="hm-swap" aria-label="Change the trophy on this plinth">
      <h3 class="hm-sub">${others.length ? 'Put another trophy here' : 'No other trophy to put here'}</h3>
      ${others.length ? `<div class="hm-swaps hm-scroll">${others.map(swapCard).join('')}</div>` : '<p class="hm-empty">Trophies you earn later, and ones you put away, can stand here.</p>'}
    </section>` : ''}
    <div class="hm-note" aria-live="polite"></div>
    <footer><span style="display:flex;gap:8px">${canEdit ? '<button type="button" class="hm-btn danger" data-away title="Take it off the plinth; it stays yours and can be placed again in edit mode">Put away</button>' : ''}</span><button type="button" class="hm-btn primary" data-close>Close</button></footer>
  </div>`;
  container.appendChild(overlay);
  const note = overlay.querySelector('.hm-note');
  thumbInto(overlay.querySelector('[data-face]'), { kind: 'trophy', ref: card.id, footprint: [1, 1], mount: 'floor', name: card.name });
  overlay.querySelectorAll('[data-swap]').forEach((b) => thumbInto(b.querySelector('img'), { kind: 'trophy', ref: b.dataset.swap, footprint: [1, 1], mount: 'floor' }));

  function teardown() {
    if (closed) return;
    closed = true;
    overlay.remove();
    if (opener?.isConnected) opener.focus({ preventScroll: true });
    onClose?.();
  }
  const setBusy = (on, text = '') => { busy = on; overlay.classList.toggle('saving', on); overlay.querySelectorAll('button').forEach((b) => { b.disabled = on; }); if (text) note.textContent = text; };
  async function run(fn, text) {
    if (busy) return;
    setBusy(true, text);
    try { await fn(); } catch (err) { setBusy(false); note.innerHTML = `<b class="bad" role="alert">${esc(err?.message ? String(err.message) : 'Could not save. Try again.')}</b>`; return; }
    setBusy(false); teardown();
  }
  overlay.addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t) { if (e.target === overlay && !busy) teardown(); return; }
    if (t.dataset.swap) run(() => onSwap?.(t.dataset.swap), 'Saving...');
    else if ('away' in t.dataset) run(() => onPutAway?.(), 'Saving...');
    else if (('close' in t.dataset || 'x' in t.dataset) && !busy) teardown();
  });
  overlay.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (!busy) teardown(); return; }
    if (e.key === 'Tab') {
      const f = [...overlay.querySelectorAll('button:not(:disabled)')];
      if (!f.length) { e.preventDefault(); return; }
      const at = f.indexOf(document.activeElement);
      if (e.shiftKey && at <= 0) { e.preventDefault(); f.at(-1).focus(); } else if (!e.shiftKey && at === f.length - 1) { e.preventDefault(); f[0].focus(); }
    }
  });
  requestAnimationFrame(() => { if (closed) return; overlay.classList.add('in'); overlay.querySelector('[data-close]')?.focus({ preventScroll: true }); });
  return { close: teardown };
}
