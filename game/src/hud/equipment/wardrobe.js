// The wardrobe: the dress-up screen over the stage. A big rotating preview of the character with its 11 slots around it, and on
// the right either the owned items of the chosen slot ("Wardrobe") or all 43 items grouped by source ("Collection"), with
// the details of the item under the pointer; or "Appearance" (appearance-tab.js): hair, eyes, skin and the rest, with the same
// preview. Your own character can be dressed and restyled; anyone else's is read-only.
//
//   openWardrobe({ player, game, canEdit, ranks, onClose, initial }) -> { close(), el }
//     player: the derived player (id, name, rank, rankName, rankPlace); game: loadGame() result; ranks: rank names
//     (board.rules.ranks); initial: { tab ('wardrobe' | 'collection' | 'appearance'), slot, hover, dir, group, look } to open on a given state
//     (preview params; group: an Appearance section, look: a partial appearance to start the draft from).
//   Keyboard: Escape closes (and is not passed on, so the panel below stays), Left / Right rotate the character, Up / Down
//   walk a list, arrows walk the collection grid and the appearance options, Tab is kept inside. Focus goes back to where it was.
//   Closing, or leaving the Appearance tab, with an unsaved look asks first (Save and continue / Discard / Keep editing).
import { esc, UP } from '../dom.js';
import { portraitHtml, gemSvg } from '../art.js';
import { strBake } from '../../pixel/engine.js';
import { itemById } from '../../game/catalog.js';
import { itemArt } from '../../assets/items/index.js';
import { DIRECTIONS } from '../../scene/logic.js';
import * as M from './model.js';
import { itemIconUrl, lockedIconUrl, emptySlotUrl, slotGlyphUrl } from './icons.js';
import { createPreview, CELLS_W, CELLS_H } from './preview.js';
import { createAppearanceTab } from './appearance-tab.js';
import { createThumbs } from './thumbs.js';
import { savedAppearance } from './appearance-model.js';

const MARK_SEEN_AFTER_MS = 2500;
const arrow = (dir) => {
  const rows = ['....#', '...##', '..###', '.####', '#####', '.####', '..###', '...##', '....#'];
  const flipped = dir === 'right' ? rows.map((r) => [...r].reverse().join('')) : rows;
  const b = strBake(flipped, { '#': '#000000' });
  let r = '';
  for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) if (b.col[y * b.w + x]) r += `<rect x="${x}" y="${y}" width="1" height="1"/>`;
  return `<svg class="px" viewBox="0 0 ${b.w} ${b.h}" shape-rendering="crispEdges" fill="currentColor" aria-hidden="true">${r}</svg>`;
};

let counter = 0;

export function openWardrobe({ player, game, canEdit, ranks, onClose, initial = {} }) {
  const id = player.id;
  const uid = `wd${++counter}`;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const opener = document.activeElement;
  const entries = () => game.inventory[id] ?? [];
  let owned = M.ownedSet(entries());
  const newIds = canEdit ? M.newItemIds(game.unseen) : new Set();
  const firstNew = [...newIds].map((i) => itemById(i)?.slot).find(Boolean);

  const state = {
    tab: ['collection', 'appearance'].includes(initial.tab) ? initial.tab : 'wardrobe',
    slot: initial.slot && M.slotName(initial.slot) !== initial.slot ? initial.slot : (firstNew ?? 'head'),
    loadout: { ...(game.loadouts[id] ?? {}) },
    hover: null, // { slot, id | null }: under the pointer or focused
    pinned: null, // { slot, id | null }: chosen by a click that does not equip
    dir: DIRECTIONS.includes(initial.dir) ? initial.dir : 'S',
    gear: false, // Appearance tab: show the worn gear on the preview. Off by default so hats and helmets don't hide the hair you're choosing
    busy: false, error: '',
  };
  if (initial.hover) { const it = itemById(initial.hover); if (it) state.hover = { slot: it.slot, id: it.id }; }

  // ---------------------------------------------------------------- markup
  const overlay = document.createElement('div');
  overlay.className = 'wd';
  overlay.dataset.player = id;
  overlay.dataset.tab = state.tab;
  overlay.innerHTML = `<section class="wd-win box" role="dialog" aria-modal="true" aria-labelledby="${uid}-t" style="--pc:var(--p-${esc(id)})">
    <header class="wd-head">
      <div class="wd-who"><div class="wd-face">${portraitHtml(id)}</div>
        <div class="wd-id"><h2 id="${uid}-t">${UP(M.wardrobeTitle(canEdit))} <span>${esc(UP(player.name))}</span></h2>
          <p><span class="gem">${gemSvg(player.rank)}</span>${esc(UP(player.rankName))}<span class="wd-count" data-count></span></p></div></div>
      <div class="wd-views" role="group" aria-label="View">
        <button type="button" data-view="wardrobe">Wardrobe</button><button type="button" data-view="collection">Collection <span data-viewcount></span></button><button type="button" data-view="appearance">Appearance</button></div>
      <button type="button" class="wd-x" data-close aria-label="Close">X</button>
    </header>
    <div class="wd-body">
      <div class="wd-doll">
        <div class="wd-col wd-left">${M.SLOT_LAYOUT.left.map(slotButton).join('')}</div>
        <div class="wd-center">
          <div class="wd-stagebox" data-stagebox></div>
          <p class="wd-cap" data-cap aria-live="polite"></p>
          <button type="button" class="wd-gear" data-gear aria-pressed="false" hidden>Gear off</button>
          <div class="wd-rot"><button type="button" data-rot="-1" aria-label="Turn left">${arrow('left')}</button>
            <div class="wd-pips" aria-hidden="true">${DIRECTIONS.map((d) => `<button type="button" tabindex="-1" data-dir="${d}" title="${M.DIRECTION_NAMES[d]}"></button>`).join('')}</div>
            <button type="button" data-rot="1" aria-label="Turn right">${arrow('right')}</button></div>
          <p class="wd-dirname" data-dirname></p>
        </div>
        <div class="wd-col wd-right">${M.SLOT_LAYOUT.right.map(slotButton).join('')}</div>
      </div>
      <div class="wd-side">
        <div class="wd-pane" data-pane></div>
        <div class="wd-detail" data-detail aria-live="polite"></div>
      </div>
    </div>
    <footer class="wd-foot"><button type="button" class="wd-help" data-help title="The rule book: your character, gear and rewards" aria-label="Open the rule book"><b>?</b>RULES</button><p class="wd-err" role="alert" data-err></p></footer>
  </section>`;
  const q = (sel) => overlay.querySelector(sel);
  const qa = (sel) => [...overlay.querySelectorAll(sel)];

  function slotButton(slot) {
    return `<button type="button" class="wd-slot" data-slot="${slot}"><span class="wd-tile"><img alt="" draggable="false"><i class="wd-new" hidden>NEW</i></span><span class="wd-scap"></span></button>`;
  }

  // ---------------------------------------------------------------- the preview
  const stagebox = q('[data-stagebox]');
  const appearanceTab = createAppearanceTab({
    player, game, canEdit, initial,
    onChange: () => { if (state.tab === 'appearance' && !closed) paintPreview(); },
    onFocus: (focus) => { if (focus === 'face') state.dir = 'S'; if (!closed) paintPreview(); },
  });
  let thumbs = null;
  const lookNow = () => (state.tab === 'appearance' ? appearanceTab.shown() : savedAppearance(game, id));
  const preview = createPreview({ player: id, appearance: lookNow(), reduced, loadout: state.loadout, dir: state.dir });
  stagebox.append(preview.canvas);
  const fit = () => {
    const w = stagebox.clientWidth, h = stagebox.clientHeight;
    if (!w || !h) return;
    preview.setScale(Math.max(3, Math.min(6, Math.floor(Math.min(w / CELLS_W, h / CELLS_H)))));
  };
  const resizer = typeof ResizeObserver === 'function' ? new ResizeObserver(fit) : null;

  // What is shown on the character: the item under the pointer or chosen, else what is worn.
  const target = () => state.hover ?? state.pinned;
  const previewable = (t) => t && (t.id === null || owned.has(t.id));
  const shown = () => (state.tab === 'appearance' ? (state.gear ? state.loadout : {}) : previewable(target()) ? M.tryOn(state.loadout, target().slot, target().id) : state.loadout);

  function paintPreview() {
    preview.set({ appearance: lookNow(), loadout: shown(), dir: state.dir });
    const t = target();
    const cap = q('[data-cap]');
    const gear = q('[data-gear]');
    gear.hidden = state.tab !== 'appearance';
    gear.textContent = state.gear ? 'Gear on' : 'Gear off';
    gear.setAttribute('aria-pressed', String(state.gear));
    if (state.tab === 'appearance') {
      const trying = appearanceTab.trying;
      cap.innerHTML = trying ? '<b>Trying</b> ' + esc(trying) : appearanceTab.dirty ? '<b>New look</b> not saved yet' : canEdit ? 'Your look' : esc(player.name) + "'s look";
      cap.dataset.mode = trying || appearanceTab.dirty ? 'try' : '';
    } else if (previewable(t) && shown()[t.slot] !== state.loadout[t.slot]) {
      const it = t.id ? itemById(t.id) : null;
      cap.innerHTML = `<b>Trying on</b> ${it ? esc(it.name) : `no ${esc(M.slotName(t.slot).toLowerCase())}`}`;
      cap.dataset.mode = 'try';
    } else {
      cap.innerHTML = canEdit ? 'Wearing now' : `${esc(player.name)} wears`;
      cap.dataset.mode = '';
    }
    q('[data-dirname]').textContent = UP(M.DIRECTION_NAMES[state.dir]);
    qa('[data-dir]').forEach((b) => b.classList.toggle('on', b.dataset.dir === state.dir));
  }
  function turn(step) { state.dir = M.rotate(state.dir, step); paintPreview(); }

  // ---------------------------------------------------------------- slots
  const frameStyle = (item) => `--rc:${item ? M.rarityColor(item.rarity) : 'transparent'};--g:${item ? M.glowPercent(item.rarity) : 0}%`;
  function paintSlot(btn) {
    const slot = btn.dataset.slot;
    const wornId = state.loadout[slot];
    const item = wornId ? itemById(wornId) : null;
    const ownHair = M.isOwnHairSlot(slot);
    const img = btn.querySelector('img');
    img.src = item ? itemIconUrl(item.id) : ownHair ? slotGlyphUrl('hair', '#c9a36a') : emptySlotUrl(slot);
    btn.style.cssText = frameStyle(item);
    btn.classList.toggle('empty', !item);
    btn.classList.toggle('own', ownHair);
    btn.setAttribute('aria-current', slot === state.slot ? 'true' : 'false');
    btn.title = `${M.slotName(slot)}: ${ownHair ? 'own hair' : item ? item.name : 'nothing'}`; // full name when the caption is cut
    const chips = slot === 'aura' ? M.auraColors(item && itemArt(item.id)).map((c) => `<i class="wd-chip" style="background:${esc(c)}"></i>`).join('') : '';
    btn.querySelector('.wd-scap').innerHTML = `${esc(M.slotName(slot))}${ownHair ? '<small>own hair</small>' : item ? `<small>${esc(item.name)}</small>` : '<small>nothing</small>'}${chips ? `<span class="wd-chips">${chips}</span>` : ''}`;
    const hasNew = [...newIds].some((n) => itemById(n)?.slot === slot);
    btn.querySelector('.wd-new').hidden = !hasNew;
    btn.setAttribute('aria-label', `${M.slotName(slot)}: ${ownHair ? 'own hair' : item ? item.name : 'nothing'}${hasNew ? ', new items' : ''}`);
  }
  const paintSlots = () => qa('.wd-slot').forEach(paintSlot);

  // ---------------------------------------------------------------- the pane
  const rowItem = ({ item, entry }) => {
    const grant = M.grantText(entry);
    return `<li><button type="button" class="wd-row" data-item="${item.id}" data-slot="${item.slot}" style="${frameStyle(item)}">
      <span class="wd-tile"><img alt="" src="${itemIconUrl(item.id)}" draggable="false"></span>
      <span class="wd-rtext"><b>${esc(item.name)}</b><small>${esc(M.rarityName(item.rarity))} · ${esc(grant?.reason ?? '')}</small></span>
      <span class="wd-flags"><i class="wd-new" ${newIds.has(item.id) ? '' : 'hidden'}>NEW</i><i class="wd-worn">WORN</i></span></button></li>`;
  };
  function wardrobePane() {
    const slot = state.slot;
    const rows = M.slotItems(slot, entries());
    const head = `<div class="wd-ph"><h3>${esc(UP(M.slotName(slot)))}</h3><span>${M.isOwnHairSlot(slot) ? 'own hair' : `${rows.length} owned`}</span></div>`;
    if (M.isOwnHairSlot(slot)) return `${head}<p class="wd-empty">${esc(player.name)} keeps their own hair. There are no hair items yet, so nothing to change here.</p>`;
    const nothing = M.canWearNothing(slot)
      ? `<li><button type="button" class="wd-row nothing" data-item="" data-slot="${slot}"><span class="wd-tile"><img alt="" src="${emptySlotUrl(slot)}" draggable="false"></span><span class="wd-rtext"><b>Nothing</b><small>${canEdit ? 'Leave the slot empty' : 'Nothing worn'}</small></span><span class="wd-flags"><i class="wd-worn">WORN</i></span></button></li>`
      : '';
    const none = rows.length ? '' : `<li class="wd-empty">Nothing owned for this slot yet. The Collection shows how to earn gear.</li>`;
    return `${head}<ul class="wd-list scroll" aria-label="${esc(M.slotName(slot))} items">${rows.map(rowItem).join('')}${nothing}${none}</ul>`;
  }

  const tile = (item) => {
    const has = owned.has(item.id);
    const how = M.howToEarn(item);
    return `<button type="button" class="wd-t ${has ? 'owned' : 'locked'}" data-item="${item.id}" data-slot="${item.slot}" style="${frameStyle(item)}" tabindex="-1" title="${esc(item.name)}: ${esc(has ? M.grantText(M.entryOf(entries(), item.id))?.reason : how)}" aria-label="${esc(item.name)}, ${esc(M.rarityName(item.rarity))}, ${has ? 'owned' : `locked: ${esc(how)}`}">
      <span class="wd-tile"><img alt="" src="${has ? itemIconUrl(item.id) : lockedIconUrl(item.id)}" draggable="false"><i class="wd-new" ${newIds.has(item.id) ? '' : 'hidden'}>NEW</i></span><span class="wd-tcap">${esc(M.tileCaption(item))}</span></button>`;
  };
  function collectionPane() {
    const sections = M.collectionSections().map((sec) => {
      const all = sec.groups.flatMap((g) => g.items);
      const groups = sec.groups.map((g) => `<div class="wd-grp">${g.title ? `<h5>${esc(g.title)}<small>${esc(g.note)}</small></h5>` : ''}<div class="wd-grid">${g.items.map(tile).join('')}</div></div>`).join('');
      return `<section class="wd-sec"><h4>${esc(UP(sec.title))}<small>${all.filter((i) => owned.has(i.id)).length}/${all.length}</small></h4><div class="wd-groups">${groups}</div></section>`;
    }).join('');
    return `<div class="wd-ph"><h3>COLLECTION</h3><span>${M.ownedCount(entries())} / ${M.TOTAL_ITEMS}</span></div><div class="wd-coll scroll" role="group" aria-label="All items">${sections}</div>`;
  }

  function paintPane() {
    overlay.dataset.tab = state.tab;
    if (state.tab === 'appearance') {
      if (!thumbs && canEdit) { thumbs = createThumbs({ player: id }); appearanceTab.setThumbs(thumbs.ok ? thumbs : null); }
      q('[data-pane]').replaceChildren(appearanceTab.pane);
      q('[data-detail]').replaceChildren(appearanceTab.bar);
      paintFlags();
      return;
    }
    if (q('[data-detail]').contains(appearanceTab.bar)) q('[data-detail]').replaceChildren();
    q('[data-pane]').innerHTML = state.tab === 'collection' ? collectionPane() : wardrobePane();
    if (state.tab === 'collection') { const first = q('.wd-t'); if (first) first.tabIndex = 0; }
    paintFlags();
  }
  // Which rows are worn, which slot and view are chosen: updated in place, so focus and hover survive.
  function paintFlags() {
    qa('.wd-row').forEach((row) => {
      const slot = row.dataset.slot, worn = (state.loadout[slot] ?? '') === row.dataset.item;
      row.classList.toggle('worn', worn);
      row.setAttribute('aria-pressed', String(worn));
      if (row.dataset.item === '') row.setAttribute('aria-label', `No ${M.slotName(slot).toLowerCase()}${worn ? ', worn' : ''}`);
    });
    qa('.wd-t').forEach((t) => t.classList.toggle('worn', state.loadout[t.dataset.slot] === t.dataset.item));
    qa('.wd-t').forEach((t) => t.classList.toggle('pin', state.pinned?.id === t.dataset.item));
    qa('[data-view]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === state.tab)));
    qa('.wd-slot').forEach((b) => b.setAttribute('aria-current', b.dataset.slot === state.slot ? 'true' : 'false'));
    const n = M.ownedCount(entries());
    q('[data-count]').innerHTML = `<b>${n}</b>/${M.TOTAL_ITEMS} items<i class="wd-bar"><i style="width:${(n / M.TOTAL_ITEMS * 100).toFixed(1)}%"></i></i>`;
    q('[data-viewcount]').textContent = `${n}/${M.TOTAL_ITEMS}`;
  }

  // ---------------------------------------------------------------- details
  function detailFor() {
    const t = target();
    if (t) return t;
    if (state.tab === 'collection') return null;
    return { slot: state.slot, id: state.loadout[state.slot] ?? null, worn: true };
  }
  function paintDetails() {
    if (state.tab === 'appearance') return; // the actions bar lives there
    const el = q('[data-detail]');
    const t = detailFor();
    if (!t) {
      el.innerHTML = `<p class="wd-empty">${M.ownedCount(entries())} of ${M.TOTAL_ITEMS} items collected. Hover or select an item to see how to get it.</p>`;
      return;
    }
    const item = t.id ? itemById(t.id) : null;
    if (!item) {
      const hair = M.isOwnHairSlot(t.slot);
      el.innerHTML = `<div class="wd-d"><div class="wd-dtop"><span class="wd-tile big empty"><img alt="" src="${hair ? slotGlyphUrl('hair', '#c9a36a') : emptySlotUrl(t.slot)}"></span><div><h3 class="wd-dname plain">${hair ? 'Own hair' : 'Nothing'}</h3><p class="wd-dmeta">${esc(M.slotName(t.slot))}</p></div></div>
        <p class="wd-flavor">${hair ? `${esc(player.name)}'s hair is part of who they are. No item changes it yet.` : `The ${esc(M.slotName(t.slot).toLowerCase())} slot is empty.`}</p></div>`;
      return;
    }
    const has = owned.has(item.id);
    const entry = M.entryOf(entries(), item.id);
    const grant = M.grantText(entry);
    const set = M.setProgress(item, owned);
    const stats = M.statLines(item);
    const worn = state.loadout[item.slot] === item.id;
    const wearBtn = canEdit && has && state.tab === 'collection'
      ? (worn ? '<p class="wd-wornnow">Worn now</p>' : `<button type="button" class="wd-wear" data-wear="${item.id}">Wear</button>`) : '';
    el.innerHTML = `<div class="wd-d ${has ? '' : 'locked'}" style="${frameStyle(item)}">
      <div class="wd-dtop"><span class="wd-tile big"><img alt="" src="${has ? itemIconUrl(item.id) : lockedIconUrl(item.id)}"></span>
        <div><h3 class="wd-dname">${esc(item.name)}</h3><p class="wd-dmeta"><b class="wd-rar">${esc(M.rarityName(item.rarity))}</b> · ${esc(M.slotName(item.slot))}${has ? '' : ' · <span class="wd-lock">LOCKED</span>'}</p></div>${wearBtn}</div>
      <dl class="wd-dl">${has
    ? `<dt>Got it</dt><dd>${esc(grant.reason)}${grant.when ? `<small>${esc(grant.when)}</small>` : ''}</dd>`
    : `<dt>To earn</dt><dd>${esc(M.howToEarn(item))}<small>${esc(M.earnRule(item))}</small></dd>`}</dl>
      ${has ? `<p class="wd-flavor">${esc(item.flavor)}</p>` : ''}
      ${set ? `<div class="wd-set"><b>${esc(set.name)} ${set.owned}/${set.total}</b><span class="wd-pieces">${set.pieces.map((p) => `<span class="wd-piece ${p.owned ? 'on' : ''} ${p.id === item.id ? 'cur' : ''}" style="--rc:${M.rarityColor('rare')}" title="${esc(p.name)}${p.owned ? '' : ' (not yet)'}"><img alt="" src="${p.owned ? itemIconUrl(p.id) : lockedIconUrl(p.id)}"></span>`).join('')}</span></div>` : ''}
      ${has ? `<p class="wd-stats ${stats[0].active ? '' : 'off'}">${stats.map((s) => `<span>${esc(s.label)} <b>${esc(s.text)}</b></span>`).join('')}${stats[0].active ? '' : '<em>not active yet</em>'}</p>` : ''}
    </div>`;
  }

  // ---------------------------------------------------------------- actions
  function setError(text) { state.error = text; q('[data-err]').textContent = text; }
  async function equip(slot, itemId) {
    if (!canEdit || state.busy) return;
    if ((state.loadout[slot] ?? null) === itemId) return;
    state.busy = true; setError('');
    overlay.classList.add('busy');
    try { await game.equip(id, slot, itemId); } catch (e) { setError(String(e?.message ?? e)); }
    state.busy = false; overlay.classList.remove('busy');
    if (!closed) sync();
  }
  // The loadout changed (here, or elsewhere in the app): repaint everything that shows it.
  function sync() {
    state.loadout = { ...(game.loadouts[id] ?? {}) };
    owned = M.ownedSet(entries());
    appearanceTab.refresh();
    paintSlots(); paintFlags(); paintPreview(); paintDetails();
  }
  // The loadout or the saved look changed (here, or elsewhere in the app): repaint.
  const offChange = game.on('change', (e) => { if (!closed && (e?.player === id || e?.player == null || e?.appearance)) sync(); });

  function pick(slot, itemId) { // a click on an item (row or tile)
    const item = itemId ? itemById(itemId) : null;
    if (state.tab === 'wardrobe' && canEdit) { state.pinned = null; equip(slot, item ? item.id : null); return; }
    state.pinned = { slot, id: item ? item.id : null };
    if (item) state.slot = item.slot;
    paintSlots(); paintFlags(); paintPreview(); paintDetails();
  }
  function selectSlot(slot) {
    state.slot = slot; state.pinned = null; state.hover = null;
    if (state.tab === 'wardrobe') paintPane();
    paintSlots(); paintFlags(); paintPreview(); paintDetails();
  }
  function setView(view) {
    if (view === state.tab) return;
    const go = () => {
      state.tab = view; state.pinned = null; state.hover = null;
      paintPane(); paintFlags(); paintPreview(); paintDetails();
    };
    if (state.tab === 'appearance') appearanceTab.guard(go); else go();
  }
  // Closing from the screen (X, scrim, Escape) asks first when the look is not saved.
  function requestClose() { if (state.tab === 'appearance') appearanceTab.guard(close); else close(); }
  function setHover(next) {
    const same = next?.slot === state.hover?.slot && next?.id === state.hover?.id;
    if (same) return;
    state.hover = next;
    paintPreview(); paintDetails();
  }
  const hoverOf = (el) => {
    const t = el?.closest?.('[data-item]');
    return t && overlay.contains(t) ? { slot: t.dataset.slot, id: t.dataset.item || null } : null;
  };

  // ---------------------------------------------------------------- events
  overlay.addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t) { if (e.target === overlay && downOnScrim) requestClose(); return; }
    if (t.dataset.close !== undefined) requestClose();
    else if (t.dataset.help !== undefined) import('../rules/index.js').then((m) => m.openRules({ chapter: state.tab === 'collection' ? 'loot' : 'home' }));
    else if (t.dataset.gear !== undefined) { state.gear = !state.gear; paintPreview(); }
    else if (t.dataset.view) setView(t.dataset.view);
    else if (t.dataset.rot) turn(Number(t.dataset.rot));
    else if (t.dataset.dir) { state.dir = t.dataset.dir; paintPreview(); }
    else if (t.dataset.wear) equip(itemById(t.dataset.wear).slot, t.dataset.wear);
    else if (t.classList.contains('wd-slot')) selectSlot(t.dataset.slot);
    else if (t.dataset.item !== undefined && t.dataset.slot) pick(t.dataset.slot, t.dataset.item || null);
  });
  let downOnScrim = false;
  overlay.addEventListener('pointerdown', (e) => { downOnScrim = e.target === overlay; });
  overlay.addEventListener('pointerover', (e) => { setHover(hoverOf(e.target)); });
  overlay.addEventListener('pointerleave', () => setHover(null));
  overlay.addEventListener('focusin', (e) => { const h = hoverOf(e.target); if (h) setHover(h); const sl = e.target.closest?.('.wd-t'); if (sl) { qa('.wd-t').forEach((x) => { x.tabIndex = x === sl ? 0 : -1; }); } });
  overlay.addEventListener('focusout', (e) => { if (!overlay.contains(e.relatedTarget) || !hoverOf(e.relatedTarget)) { if (hoverOf(e.target)) setHover(null); } });

  // drag to turn
  let drag = null;
  stagebox.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, from: state.dir }; stagebox.setPointerCapture?.(e.pointerId); stagebox.classList.add('drag'); });
  stagebox.addEventListener('pointermove', (e) => { if (!drag) return; const d = M.dragDirection(drag.from, e.clientX - drag.x); if (d !== state.dir) { state.dir = d; paintPreview(); } });
  const endDrag = () => { drag = null; stagebox.classList.remove('drag'); };
  stagebox.addEventListener('pointerup', endDrag); stagebox.addEventListener('pointercancel', endDrag);

  function focusables() {
    return qa('button, [href], [tabindex]').filter((el) => !el.disabled && el.tabIndex >= 0 && el.getClientRects().length && !el.closest('[hidden]'));
  }
  function walk(list, current, step) {
    const i = list.indexOf(current);
    const next = list[Math.max(0, Math.min(list.length - 1, (i < 0 ? 0 : i + step)))];
    next?.focus();
  }
  function gridWalk(current, key) {
    const tiles = qa('.wd-t');
    const r = current.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    let best = null, bestScore = Infinity;
    for (const t of tiles) {
      if (t === current) continue;
      const b = t.getBoundingClientRect(), x = b.left + b.width / 2, y = b.top + b.height / 2;
      const dx = x - cx, dy = y - cy;
      const row = Math.abs(dy) < r.height / 2;
      let score = Infinity;
      if (key === 'ArrowRight' && row && dx > 0) score = dx;
      else if (key === 'ArrowLeft' && row && dx < 0) score = -dx;
      else if (key === 'ArrowDown' && dy > r.height / 2) score = dy * 4 + Math.abs(dx);
      else if (key === 'ArrowUp' && dy < -r.height / 2) score = -dy * 4 + Math.abs(dx);
      if (score < bestScore) { bestScore = score; best = t; }
    }
    if (!best && (key === 'ArrowRight' || key === 'ArrowLeft')) { const i = tiles.indexOf(current) + (key === 'ArrowRight' ? 1 : -1); best = tiles[i]; }
    if (best) { best.focus(); best.scrollIntoView?.({ block: 'nearest' }); }
  }
  function onKey(e) {
    if (closed) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (appearanceTab.asking) appearanceTab.handleKey(e); else requestClose(); return; }
    if (e.key === 'Tab') {
      const list = focusables(); if (!list.length) return;
      const at = list.indexOf(document.activeElement);
      if (e.shiftKey && (at <= 0)) { e.preventDefault(); list[list.length - 1].focus(); }
      else if (!e.shiftKey && (at < 0 || at === list.length - 1)) { e.preventDefault(); list[0].focus(); }
      return;
    }
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const el = document.activeElement;
    if (state.tab === 'appearance' && appearanceTab.handleKey(e)) return;
    if (el?.classList.contains('wd-t') && e.key.startsWith('Arrow')) { e.preventDefault(); gridWalk(el, e.key); return; }
    if (e.key === 'ArrowLeft') { e.preventDefault(); turn(-1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); turn(1); }
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      const group = el?.closest?.('.wd-list') ? qa('.wd-list .wd-row') : el?.classList.contains('wd-slot') ? qa('.wd-slot') : null;
      if (group && group.includes(el)) { e.preventDefault(); walk(group, el, e.key === 'ArrowUp' ? -1 : 1); }
    }
  }

  // ---------------------------------------------------------------- open and close
  let closed = false, seenTimer = 0;
  const inertTargets = ['hud', 'scene', 'tags'].map((n) => document.getElementById(n)).filter(Boolean);
  document.body.append(overlay);
  inertTargets.forEach((el) => { el.inert = true; });
  document.addEventListener('keydown', onKey, true);
  paintSlots(); paintPane(); paintDetails(); paintPreview(); paintFlags();
  resizer?.observe(stagebox);
  fit();
  preview.start();
  requestAnimationFrame(() => { overlay.classList.add('in'); fit(); });
  const firstFocus = q(`.wd-slot[data-slot="${state.slot}"]`) ?? q('[data-close]');
  firstFocus?.focus({ preventScroll: true });
  // The NEW badges show for a moment, then the items count as seen.
  if (canEdit && newIds.size) seenTimer = setTimeout(() => game.markSeen?.(), MARK_SEEN_AFTER_MS);

  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(seenTimer);
    if (canEdit && newIds.size) game.markSeen?.();
    offChange(); resizer?.disconnect(); preview.destroy(); appearanceTab.destroy(); thumbs?.destroy();
    document.removeEventListener('keydown', onKey, true);
    overlay.remove();
    inertTargets.forEach((el) => { el.inert = false; });
    if (opener && opener.isConnected && typeof opener.focus === 'function') opener.focus({ preventScroll: true });
    onClose?.();
  }
  return { close, el: overlay, get closed() { return closed; } };
}
