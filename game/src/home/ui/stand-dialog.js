// The armor stand outfit dialog: a live mannequin preview, the nine slots, and the owner's items for the chosen slot (owned items
// only, the wardrobe's slot rules). Edits a copy of the loadout; Done hands it back, Cancel and Escape discard. Browser only.
//   openStandDialog({ container, loadout, owned, reducedMotion, opener, onDone(loadout), onCancel(), onSave?(loadout) -> Promise, grantOf?(itemId) -> string }) -> { close() }
// onSave: used outside edit mode, where Done saves the home itself: the dialog stays open and busy until the promise settles, and a rejection is
// shown in the dialog (the edit is kept) instead of closing it. grantOf: how the owner earned an item, added to the item's note.
import { itemById, rarityOf } from '../../game/catalog.js';
import { STAND_SLOTS, slotLabel, choicesFor, withItem, previewLoadout, wornCount, missingItems } from '../edit/stand.js';
import { itemIconUrl, emptySlotUrl } from '../../hud/equipment/icons.js';
import { rarityColor, rarityName } from '../../hud/equipment/model.js';
import { esc } from '../../hud/dom.js';
import { createStandView } from './stand-view.js';

const SHORT = { mainHand: 'MAIN', offHand: 'OFF' };
const shortLabel = (s) => SHORT[s] ?? slotLabel(s).toUpperCase();

export function openStandDialog({ container, loadout, owned, reducedMotion = false, opener = null, onDone, onCancel, onSave = null, grantOf = null }) {
  let current = previewLoadout(loadout);
  let slot = STAND_SLOTS.find((s) => current[s]) ?? STAND_SLOTS[0];
  let view = null, closed = false, info = '', saving = false, problem = '';
  const lost = new Set(missingItems(current, owned));

  const overlay = document.createElement('div');
  overlay.className = 'hm-modal';
  overlay.innerHTML = `<div class="hm-win" role="dialog" aria-modal="true" aria-labelledby="hm-sd-title">
    <header><h2 id="hm-sd-title">Armor stand outfit</h2><button type="button" class="hm-btn" data-x aria-label="Close without saving the outfit">X</button></header>
    <div class="hm-stand">
      <div class="hm-view"><div class="stage"></div><div class="turn"><button type="button" class="hm-btn" data-turn="-1" aria-label="Turn left">&lt; Turn</button><button type="button" class="hm-btn" data-turn="1" aria-label="Turn right">Turn &gt;</button></div></div>
      <div class="hm-pick"><div class="hm-slots" role="tablist" aria-label="Slots"></div><div class="hm-items" role="group" aria-label="Your items for this slot"></div><div class="hm-note" aria-live="polite"></div></div>
    </div>
    <footer><span class="hm-sub" data-count></span><span style="display:flex;gap:8px"><button type="button" class="hm-btn" data-clear>Clear all</button><button type="button" class="hm-btn" data-cancel>Cancel</button><button type="button" class="hm-btn primary" data-done>Done</button></span></footer>
  </div>`;
  container.appendChild(overlay);
  const q = (s) => overlay.querySelector(s), qa = (s) => [...overlay.querySelectorAll(s)];
  const slotsEl = q('.hm-slots'), itemsEl = q('.hm-items'), noteEl = q('.hm-note'), stage = q('.stage');

  try {
    view = createStandView({ loadout: current, reduced: reducedMotion });
    stage.appendChild(view.canvas);
  } catch (err) {
    console.warn('home-edit: no 3D preview for the stand', err);
    stage.innerHTML = '<p class="hm-empty">The 3D preview is not available here. The outfit still saves.</p>';
  }

  function drawSlots() {
    slotsEl.innerHTML = STAND_SLOTS.map((s) => {
      const id = current[s], icon = id ? itemIconUrl(id) : emptySlotUrl(s);
      return `<button type="button" class="hm-slot${id ? '' : ' empty'}" role="tab" data-slot="${s}" aria-selected="${s === slot}" tabindex="${s === slot ? 0 : -1}" title="${esc(slotLabel(s))}: ${id ? esc(itemById(id)?.name ?? id) : 'nothing'}">
        <img alt="" src="${icon}"><span>${esc(shortLabel(s))}</span></button>`;
    }).join('');
  }
  function drawItems() {
    const list = choicesFor(slot, owned), id = current[slot];
    const none = `<button type="button" class="hm-item none" data-item="" aria-pressed="${!id}"><img alt="" src="${emptySlotUrl(slot)}"><b>Nothing</b></button>`;
    itemsEl.innerHTML = none + list.map((i) => `<button type="button" class="hm-item" style="--rc:${rarityColor(i.rarity)}" data-item="${esc(i.id)}" aria-pressed="${id === i.id}" title="${esc(i.name)}">
      <img alt="" src="${itemIconUrl(i.id)}"><b>${esc(i.name)}</b></button>`).join('');
  }
  function drawNote() {
    const id = current[slot];
    const have = choicesFor(slot, owned).length;
    const got = id && grantOf ? grantOf(id) : '';
    const base = info || (id ? `<b>${esc(itemById(id)?.name ?? id)}</b> (${esc(rarityName(itemById(id)?.rarity))}) on the stand's ${esc(slotLabel(slot).toLowerCase())}.${got ? ` Earned: ${esc(got)}.` : ''}` : have ? `Pick one of your ${esc(slotLabel(slot).toLowerCase())} items, or leave it empty.` : `You do not own any ${esc(slotLabel(slot).toLowerCase())} items yet. Earn them and they show up here.`);
    noteEl.innerHTML = (problem ? `<b class="bad" role="alert">${esc(problem)}</b> ` : '') + base + (lost.has(id) ? ' <b>You no longer own this item.</b>' : '');
    q('[data-count]').textContent = `${wornCount(current)} of ${STAND_SLOTS.length} slots dressed`;
  }
  const redraw = () => { drawSlots(); drawItems(); drawNote(); };
  const apply = (next) => { if (!next || saving) return; current = next; info = ''; problem = ''; view?.set(current); redraw(); };
  const busy = (on) => { saving = on; overlay.classList.toggle('saving', on); qa('footer button, header button').forEach((b) => { b.disabled = on; }); };

  overlay.addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t) { if (e.target === overlay) cancel(); return; }
    if (t.dataset.slot) { slot = t.dataset.slot; info = ''; redraw(); overlay.querySelector(`[data-slot="${slot}"]`)?.focus(); }
    else if ('item' in t.dataset) {
      const id = t.dataset.item || null;
      apply(withItem(current, slot, id, owned));
      overlay.querySelector(`[data-item="${id ?? ''}"]`)?.focus();
    }
    else if (t.dataset.turn) view?.turn(Number(t.dataset.turn));
    else if ('clear' in t.dataset) apply({});
    else if ('done' in t.dataset) done();
    else if ('cancel' in t.dataset || 'x' in t.dataset) cancel();
  });
  overlay.addEventListener('pointerover', (e) => {
    const t = e.target.closest?.('[data-item]');
    if (!t || !t.dataset.item) return;
    const i = itemById(t.dataset.item);
    info = i ? `<b>${esc(i.name)}</b> (${esc(rarityOf(i.rarity)?.name)}): ${esc(i.flavor ?? '')}` : '';
    drawNote();
  });
  overlay.addEventListener('pointerout', (e) => { if (e.target.closest?.('[data-item]') && info) { info = ''; drawNote(); } });
  overlay.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel(); return; }
    if (saving) { if (e.key === 'Tab') e.preventDefault(); return; }
    if (e.key === 'Tab') {
      const f = qa('button:not(:disabled)').filter((b) => b.tabIndex >= 0 && b.offsetParent !== null);
      if (!f.length) return;
      const at = f.indexOf(document.activeElement);
      if (e.shiftKey && at <= 0) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && at === f.length - 1) { e.preventDefault(); f[0].focus(); }
      return;
    }
    const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!arrows) return;
    const slotBtn = e.target.closest?.('[data-slot]'), itemBtn = e.target.closest?.('[data-item]');
    if (slotBtn && arrows[0]) {
      e.preventDefault();
      slot = STAND_SLOTS[(STAND_SLOTS.indexOf(slotBtn.dataset.slot) + arrows[0] + STAND_SLOTS.length) % STAND_SLOTS.length]; info = ''; redraw();
      overlay.querySelector(`[data-slot="${slot}"]`)?.focus();
    } else if (itemBtn) {
      e.preventDefault();
      const all = qa('[data-item]'), cols = Math.max(1, Math.round(itemsEl.clientWidth / (all[0]?.offsetWidth + 6 || 100)));
      const to = all[Math.max(0, Math.min(all.length - 1, all.indexOf(itemBtn) + arrows[0] + arrows[1] * cols))];
      to?.focus();
    }
  });

  function teardown() {
    if (closed) return false;
    closed = true;
    view?.destroy(); overlay.remove();
    if (opener?.isConnected) opener.focus({ preventScroll: true });
    return true;
  }
  const done = async () => {
    if (closed || saving) return;
    const l = current;
    if (!onSave) { if (teardown()) onDone?.(l); return; }
    busy(true); problem = ''; q('.hm-note').textContent = 'Saving...';
    try { await onSave(l); } catch (err) { busy(false); problem = err?.message ? String(err.message) : 'Could not save the outfit. Try again.'; drawNote(); return; }
    busy(false);
    if (teardown()) onDone?.(l);
  };
  const cancel = () => { if (saving) return; if (teardown()) onCancel?.(); };

  redraw();
  requestAnimationFrame(() => {
    if (closed) return;
    overlay.classList.add('in');
    if (view) { view.resize(stage.clientWidth, stage.clientHeight); view.start(); }
    overlay.querySelector('[data-slot][aria-selected=true]')?.focus({ preventScroll: true });
  });
  if (typeof ResizeObserver === 'function' && view) new ResizeObserver(() => view.resize(stage.clientWidth, stage.clientHeight)).observe(stage);
  return { close: cancel };
}
