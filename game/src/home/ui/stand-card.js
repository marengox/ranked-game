// The armor stand's outfit, read-only: what a visitor sees when they walk up to a stand. A live mannequin preview (drag to turn it) and the worn
// items, slot by slot: icon, name, rarity, and how the owner earned each. Browser only. OWNER: home-fixes.
//   openStandCard({ container, loadout, entries, ownerName, reducedMotion, opener, onClose() }) -> { close() }
//     entries: the owner's inventory entries ({ item, week, reason }) for the 'earned' lines
import { itemIconUrl } from '../../hud/equipment/icons.js';
import { rarityColor } from '../../hud/equipment/model.js';
import { esc } from '../../hud/dom.js';
import { wornCount } from '../edit/stand.js';
import { outfitLines } from '../edit/cards.js';
import { createStandView } from './stand-view.js';

export function openStandCard({ container, loadout, entries, ownerName = 'the owner', reducedMotion = false, opener = null, onClose }) {
  const lines = outfitLines(loadout, entries);
  let view = null, closed = false;
  const overlay = document.createElement('div');
  overlay.className = 'hm-modal';
  overlay.innerHTML = `<div class="hm-win hm-card-win" role="dialog" aria-modal="true" aria-labelledby="hm-sc-title">
    <header><h2 id="hm-sc-title">Armor stand</h2><button type="button" class="hm-btn" data-x aria-label="Close">X</button></header>
    <div class="hm-stand">
      <div class="hm-view"><div class="stage"></div><div class="turn"><button type="button" class="hm-btn" data-turn="-1" aria-label="Turn left">&lt; Turn</button><button type="button" class="hm-btn" data-turn="1" aria-label="Turn right">Turn &gt;</button></div></div>
      <div class="hm-pick"><p class="hm-sub">${esc(ownerName)}'s armor stand · ${wornCount(loadout)} of 9 slots dressed</p>
        ${lines.length ? `<ul class="hm-worn hm-scroll" aria-label="What the stand wears">${lines.map((l) => `<li style="--rc:${rarityColor(l.rarity)}"><img alt="" src="${itemIconUrl(l.id)}">
          <span><b>${esc(l.name)}</b><small>${esc(l.slotName)} · <i>${esc(l.rarityName)}</i></small><em>${l.owned ? `${esc(l.reason)}${l.when ? ` · ${esc(l.when)}` : ''}` : esc(l.reason)}</em></span></li>`).join('')}</ul>` : '<p class="hm-empty">This stand is empty. Nothing is on display yet.</p>'}
      </div>
    </div>
    <footer><span></span><button type="button" class="hm-btn primary" data-close>Close</button></footer>
  </div>`;
  container.appendChild(overlay);
  const stage = overlay.querySelector('.stage');
  try { view = createStandView({ loadout, reduced: reducedMotion }); stage.appendChild(view.canvas); }
  catch (err) { console.warn('home: no 3D preview for the stand', err); stage.innerHTML = '<p class="hm-empty">The 3D preview is not available here.</p>'; }

  function teardown() {
    if (closed) return;
    closed = true;
    view?.destroy(); overlay.remove();
    if (opener?.isConnected) opener.focus({ preventScroll: true });
    onClose?.();
  }
  overlay.addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t) { if (e.target === overlay) teardown(); return; }
    if (t.dataset.turn) view?.turn(Number(t.dataset.turn));
    else if ('close' in t.dataset || 'x' in t.dataset) teardown();
  });
  overlay.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); teardown(); return; }
    if (e.key === 'Tab') {
      const f = [...overlay.querySelectorAll('button:not(:disabled)')];
      const at = f.indexOf(document.activeElement);
      if (e.shiftKey && at <= 0) { e.preventDefault(); f.at(-1).focus(); } else if (!e.shiftKey && at === f.length - 1) { e.preventDefault(); f[0].focus(); }
    }
  });
  requestAnimationFrame(() => {
    if (closed) return;
    overlay.classList.add('in');
    if (view) { view.resize(stage.clientWidth, stage.clientHeight); view.start(); }
    overlay.querySelector('[data-close]')?.focus({ preventScroll: true });
  });
  if (typeof ResizeObserver === 'function' && view) new ResizeObserver(() => view.resize(stage.clientWidth, stage.clientHeight)).observe(stage);
  return { close: teardown };
}
