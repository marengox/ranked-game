// The equipment block of the player panel: what the player wears (slot icons in rarity frames), how many of the 43 items
// they own, and the button that opens the wardrobe ("Dress up" on your own character, "Gear" on the others).
// Preview parameters (read once, for the first panel that opens): ?wardrobe=1 opens the wardrobe at once, with
// &view=collection|appearance  &slot=<slot id>  &hover=<item id>  &dir=<S|SE|E|NE|N|NW|W|SW>; with &view=appearance also
// &group=<hair|eyes|facial|eyewear|skin|extras> and &look=<JSON, a partial appearance the draft starts from>.
import { SLOTS, itemById } from '../../game/catalog.js';
import { esc } from '../dom.js';
import * as M from './model.js';
import { itemIconUrl, emptySlotUrl, slotGlyphUrl } from './icons.js';
import { openWardrobe } from './wardrobe.js';

let autoOpened = false;
// The wardrobe outlives a live-redrawn equipment block. Share its handle per game/player,
// while only mounted blocks own close listeners (never retain a detached block in onClose).
const activeWardrobes = new WeakMap();
const parseLook = (raw) => { try { return raw ? JSON.parse(raw) : undefined; } catch { return undefined; } };

export function mountEquipment(host, ctx) {
  const { player, game, canEdit, s } = ctx;
  if (!game) { host.innerHTML = ''; return undefined; }
  const id = player.id;
  const ranks = s?.ranks;
  const label = M.wardrobeTitle(canEdit);
  let wardrobes = activeWardrobes.get(game);
  if (!wardrobes) { wardrobes = new Map(); activeWardrobes.set(game, wardrobes); }
  let wardrobe = wardrobes.get(id);
  if (!wardrobe) { wardrobe = { handle: null, listeners: new Set() }; wardrobes.set(id, wardrobe); }
  let mounted = true;

  host.innerHTML = `<div class="eq">
    <div class="eq-head"><h3>GEAR</h3><span class="eq-n" data-n></span></div>
    <div class="eq-slots" role="list" aria-label="Worn items" data-slots></div>
    <button type="button" class="eq-open" data-open><span>${esc(label)}</span><i class="eq-new" data-new hidden></i></button>
  </div>`;
  const slotsEl = host.querySelector('[data-slots]');
  const button = host.querySelector('[data-open]');

  function paint() {
    const count = host.querySelector('[data-n]'), badge = host.querySelector('[data-new]');
    if (!mounted || !count || !badge || !host.querySelector('[data-slots]')) return;
    const loadout = game.loadouts[id] ?? {};
    const have = M.ownedCount(game.inventory[id]);
    count.innerHTML = `<b>${have}</b>/${M.TOTAL_ITEMS} items`;
    slotsEl.innerHTML = SLOTS.map(({ id: slot, name }) => {
      const item = loadout[slot] ? itemById(loadout[slot]) : null;
      const own = M.isOwnHairSlot(slot);
      const text = `${name}: ${own ? 'own hair' : item ? item.name : 'nothing'}`;
      const src = item ? itemIconUrl(item.id) : own ? slotGlyphUrl('hair', '#c9a36a') : emptySlotUrl(slot);
      return `<span class="eq-s${item ? '' : ' empty'}" role="listitem" style="--rc:${item ? M.rarityColor(item.rarity) : 'transparent'};--g:${item ? M.glowPercent(item.rarity) : 0}%" title="${esc(text)}" aria-label="${esc(text)}"><img alt="" src="${src}" draggable="false"></span>`;
    }).join('');
    const fresh = canEdit ? game.unseen.length : 0;
    badge.hidden = !fresh;
    badge.textContent = fresh ? `${fresh} NEW` : '';
    button.setAttribute('aria-label', `${label} ${player.name}${fresh ? `, ${fresh} new item${fresh === 1 ? '' : 's'}` : ''}`);
  }
  paint();

  const onWardrobeClose = () => {
    paint();
    if (mounted && button.isConnected && document.activeElement === document.body) button.focus({ preventScroll: true });
  };
  wardrobe.listeners.add(onWardrobeClose);
  function open(initial = {}) {
    if (!mounted || (wardrobe.handle && !wardrobe.handle.closed)) return;
    wardrobe.handle = openWardrobe({
      player, game, canEdit, ranks, initial,
      onClose: () => {
        wardrobe.handle = null;
        for (const listener of wardrobe.listeners) listener();
        if (!wardrobe.listeners.size) wardrobes.delete(id);
      },
    });
  }
  button.addEventListener('click', () => open());

  const offs = [game.on('change', (e) => { if (e?.player === id) paint(); }), game.on('seen', paint)];

  if (!autoOpened) {
    const q = new URLSearchParams(location.search);
    if (q.has('wardrobe')) {
      autoOpened = true;
      requestAnimationFrame(() => open({ tab: q.get('view'), slot: q.get('slot'), hover: q.get('hover'), dir: q.get('dir'), group: q.get('group'), look: parseLook(q.get('look')) }));
    }
  }

  // A board redraw must not close the independent wardrobe or discard its unsaved appearance draft.
  return ({ preserveWardrobe = false } = {}) => {
    if (!mounted) return;
    mounted = false;
    offs.forEach((off) => off?.());
    wardrobe.listeners.delete(onWardrobeClose);
    if (!preserveWardrobe) wardrobe.handle?.close();
    if (!wardrobe.handle && !wardrobe.listeners.size) wardrobes.delete(id);
  };
}
