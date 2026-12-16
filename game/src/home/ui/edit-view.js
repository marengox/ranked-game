// Edit mode, the DOM: toolbar (undo, redo, rotate, remove, cancel, save), catalog dock (furniture, trophies, stands, room styles),
// inspector, status line, and the pointer and keyboard input on the world's canvas. All state lives in the editor
// (src/home/edit/editor.js); this file only draws it and forwards input. Browser only. OWNER: home-edit.
//   createEditView({ container, world, editor, getContext, openStand(uid, opener), onLeave() }) -> { dispose() }
// Pointer: a click on a catalog card picks the piece up (a ghost follows the pointer, green valid / red invalid) and the next click on
// the room puts it down (Shift keeps placing); pressing on a card and dragging into the room puts it down on release; pressing on a
// piece selects it and dragging moves it; dragging empty floor orbits (the world's own camera). Keyboard: Enter on a card places it
// on the first free spot; arrows nudge the selection; R rotates; Delete removes; Escape puts the piece down, then clears the
// selection; Ctrl/Cmd+Z undo, Shift+Ctrl/Cmd+Z or Ctrl+Y redo, Ctrl/Cmd+S saves.
import { buildMenu, roomOptions } from './build-menu.js';
import { catalogTabs, ROOM_STYLES } from '../edit/catalog.js';
import { nameOf, defOf, canRemove, sizeOf, isWall } from '../edit/placement.js';
import { wornCount, previewLoadout } from '../edit/stand.js';
import { LIMITS } from '../../game/home.js';
import { itemById } from '../../game/catalog.js';
import { itemIconUrl } from '../../hud/equipment/icons.js';
import { esc } from '../../hud/dom.js';
import { thumbInto, styleSwatchUrl } from './thumbs.js';

const isTyping = (t) => t && (t.closest?.('input, textarea, select, [contenteditable=""], [contenteditable=true]') || false);

export function createEditView({ container, world, editor, getContext, openStand, onLeave }) {
  const canvas = world.canvas;
  const root = document.createElement('div');
  root.className = 'hm-edit';
  root.style.cssText = 'position:absolute;inset:0;pointer-events:none';
  root.hidden = true;
  root.innerHTML = `
    <div class="hm-panel hm-bar" role="toolbar" aria-label="Edit home"></div>
    <aside class="hm-panel hm-dock" aria-label="Catalog">
      <select class="hm-room-picker" aria-label="Edit room and floor"></select>
      <div class="hm-tabs" role="tablist" aria-label="Catalog sections"></div>
      <div class="hm-list hm-scroll" role="tabpanel"></div>
    </aside>
    <aside class="hm-panel hm-insp" aria-live="polite" hidden></aside>
    <div class="hm-panel hm-status" role="status" aria-live="polite"></div>`;
  container.appendChild(root);
  const bar = root.querySelector('.hm-bar'), tabsEl = root.querySelector('.hm-tabs'), listEl = root.querySelector('.hm-list'), insp = root.querySelector('.hm-insp'), status = root.querySelector('.hm-status');
  const rooms = root.querySelector('.hm-room-picker');
  const ac = new AbortController(), on = { signal: ac.signal };
  let tab = 'furniture', confirmCancel = false, sig = '', press = null, catDrag = null, lastItem = null;
  let roomKey = '', planHome = null;
  const state = () => editor.state();

  // ---------- toolbar ----------
  function drawBar(s) {
    const holding = !!s.tool;
    bar.innerHTML = `
      <button type="button" class="hm-btn" data-act="undo" title="Undo (Ctrl+Z)" ${s.canUndo ? '' : 'disabled'}>UNDO</button>
      <button type="button" class="hm-btn" data-act="redo" title="Redo (Shift+Ctrl+Z)" ${s.canRedo ? '' : 'disabled'}>REDO</button>
      <span class="sep"></span>
      <button type="button" class="hm-btn" data-act="rotate" title="Rotate a quarter turn (R)" ${holding || s.selectedObject ? '' : 'disabled'}>ROTATE <kbd>R</kbd></button>
      <button type="button" class="hm-btn danger" data-act="remove" title="Remove (Delete)" ${holding || s.selectedObject ? '' : 'disabled'}>REMOVE <kbd>DEL</kbd></button>
      <span class="sep"></span>
      <span class="state ${s.dirty ? 'dirty' : ''}">${s.saving ? 'SAVING...' : s.dirty ? 'UNSAVED CHANGES' : 'NO CHANGES'}</span>
      ${confirmCancel ? `<span class="confirm">DISCARD CHANGES? <button type="button" class="hm-btn danger" data-act="discard">DISCARD</button><button type="button" class="hm-btn" data-act="keep">KEEP EDITING</button></span>`
        : `<button type="button" class="hm-btn" data-act="cancel" title="Leave without saving">CANCEL</button>
      <button type="button" class="hm-btn primary" data-act="save" title="Save the home (Ctrl+S)" ${s.saving || s.conflict || !s.dirty ? 'disabled' : ''}>SAVE</button>`}`;
  }

  // ---------- catalog ----------
  const footText = (it) => (it.kind === 'stand' ? `${it.placed} of ${it.limit}` : it.mount === 'wall' ? `wall ${it.footprint[0]} x ${it.footprint[1]}` : `${it.footprint[0]} x ${it.footprint[1]}`);
  const badge = (it) => (it.kind === 'furniture' && it.placed ? `<span class="hm-badge" title="${it.placed} in your home">${it.placed}</span>` : '');
  function drawDock(s) {
    const { spaces } = s.home, room = spaces.find((r) => r.id === s.space);
    const layout = JSON.stringify(spaces.map((r) => [r.id, r.level, r.name]));
    if (layout !== roomKey) {
      roomKey = layout;
      rooms.innerHTML = roomOptions(spaces);
      rooms.hidden = spaces.length < 2;
    }
    rooms.value = s.space;
    const tabs = catalogTabs(s.home, { room, earned: [...(getContext().trophies ?? [])] });
    const key = tab === 'build' ? JSON.stringify([tab, s.space, s.baseVersion, !!s.conflict]) :
      JSON.stringify([tab, tabs.map((t) => t.groups.map((g) => g.items.map((i) => [i.ref, i.placed, i.disabled]))), s.tool && [s.tool.spec.kind, s.tool.spec.ref], room.style, room.kind]);
    if (key === sig && (tab !== 'build' || planHome === s.home)) return;
    sig = key;
    if (!tabsEl.childElementCount) {
      tabsEl.innerHTML = [...tabs, { id: 'build', name: 'Build' }].map((t) =>
        `<button type="button" class="hm-tab" role="tab" data-tab="${t.id}">${esc(t.name.toUpperCase())}</button>`).join('');
    }
    for (const b of tabsEl.children) {
      b.setAttribute('aria-selected', String(b.dataset.tab === tab));
      b.tabIndex = b.dataset.tab === tab ? 0 : -1;
    }
    if (tab === 'build') {
      planHome = s.home;
      listEl.innerHTML = buildMenu(s, editor.plans());
      return;
    }
    const cur = tabs.find((t) => t.id === tab), held = s.tool?.type === 'place' ? s.tool.spec : null;
    const focused = document.activeElement?.dataset?.ref ? document.activeElement.dataset.kind + ':' + document.activeElement.dataset.ref : null, top = listEl.scrollTop;
    if (cur.id === 'rooms') {
      const st = room.style;
      listEl.innerHTML = [['floor', 'Floor', ROOM_STYLES.floor, st.floor], ['walls', 'Walls', ROOM_STYLES.walls, st.walls]].filter(([k]) => k === 'floor' || room.kind === 'room').map(([k, name, list, now]) => `
        <div class="hm-cat"><span>${name.toUpperCase()}</span></div><div class="hm-styles">${list.map((x) => `
        <button type="button" class="hm-sw" data-style="${k}" data-id="${x.id}" aria-pressed="${x.id === now}" title="${esc(x.name)}"><img alt="" src="${styleSwatchUrl(k === 'floor' ? 'floor' : 'walls', x.id)}"><span>${esc(x.name)}</span></button>`).join('')}</div>`).join('');
    } else {
      const groups = cur.groups.map((g) => `<div class="hm-cat"><span>${esc(g.name.toUpperCase())}</span><span>${g.items.length}</span></div><div class="hm-grid">${g.items.map((it) => `
        <button type="button" class="hm-card" data-kind="${it.kind}" data-ref="${esc(it.ref)}" aria-pressed="${!!held && held.ref === it.ref && held.kind === it.kind}" ${it.disabled && !(cur.id === 'trophies' && g.id === 'placed') ? `disabled title="${esc(it.disabled)}"` : ''}${cur.id === 'trophies' && g.id === 'placed' ? ' data-placed="1"' : ''}>
        ${badge(it)}<img alt=""><b>${esc(it.name)}</b><small>${esc(footText(it))}</small></button>`).join('')}</div>`).join('');
      listEl.innerHTML = groups || `<p class="hm-empty">${esc(cur.empty ?? 'Nothing here yet.')}</p>`;
      if (cur.id === 'trophies' && cur.unearned > 0 && groups) listEl.insertAdjacentHTML('beforeend', `<p class="hm-empty">${cur.unearned} more to earn.</p>`);
      if (cur.id === 'trophies' && !cur.groups.some((g) => g.id === 'unplaced') && groups) listEl.insertAdjacentHTML('afterbegin', '<p class="hm-empty">Every trophy you have earned is in your home.</p>');
      const byKey = new Map(cur.groups.flatMap((g) => g.items).map((i) => [i.kind + ':' + i.ref, i]));
      listEl.querySelectorAll('.hm-card').forEach((b) => thumbInto(b.querySelector('img'), byKey.get(b.dataset.kind + ':' + b.dataset.ref)));
    }
    listEl.scrollTop = top;
    if (focused) listEl.querySelector(`[data-kind="${focused.split(':')[0]}"][data-ref="${focused.split(':')[1]}"]`)?.focus({ preventScroll: true });
  }

  // ---------- inspector ----------
  function placeText(o) {
    if (isWall(o)) return `${({ n: 'North', e: 'East', s: 'South', w: 'West' })[o.wall]} wall, ${o.at[0] + 1}, height ${(o.y ?? 0) + 1}`;
    return `column ${o.at[0] + 1}, row ${o.at[1] + 1}`;
  }
  function drawInsp(s) {
    const t = s.tool, o = t ? (t.candidate ?? t.spec) : s.selectedObject;
    insp.hidden = !o;
    if (!o) { insp.innerHTML = ''; return; }
    const def = defOf(o), [w, d] = sizeOf(o), can = canRemove(o);
    const rows = `<dl><dt>Size</dt><dd>${w} x ${d}${isWall(o) ? ' (wall)' : ''}</dd>${t && !t.candidate ? '' : `<dt>At</dt><dd>${esc(placeText(o))}</dd>`}${o.kind === 'furniture' && !isWall(o) ? `<dt>Facing</dt><dd>${['south', 'east', 'north', 'west'][o.rot]}</dd>` : ''}</dl>`;
    if (t) {
      insp.innerHTML = `<h3>${t.type === 'place' ? 'PLACING' : 'MOVING'}</h3><div class="hm-sub">${esc(def?.name ?? o.ref)}</div>${rows}
        <div class="ghost-state ${!t.candidate ? '' : t.ok ? 'ok' : 'bad'}">${t.candidate && !t.ok ? 'Cannot go here' : ''}</div>
        <div class="row"><button type="button" class="hm-btn" data-act="rotate" ${isWall(o) ? 'disabled' : ''}>ROTATE <kbd>R</kbd></button><button type="button" class="hm-btn" data-act="put-down">PUT BACK <kbd>ESC</kbd></button></div>`;
      return;
    }
    const isStand = o.kind === 'stand', worn = isStand ? Object.values(previewLoadout(o.data?.loadout)) : [];
    insp.innerHTML = `<h3>${esc((def?.name ?? o.ref).toUpperCase())}</h3>${rows}
      ${isStand ? `<div class="hm-sub">${wornCount(o.data?.loadout)} of 9 slots dressed</div><div class="worn">${worn.map((id) => `<img alt="${esc(itemById(id)?.name ?? id)}" title="${esc(itemById(id)?.name ?? id)}" src="${itemIconUrl(id)}">`).join('')}</div>
        <button type="button" class="hm-btn primary" data-act="dress">DRESS THE STAND</button>` : ''}
      <div class="row"><button type="button" class="hm-btn" data-act="move">MOVE</button><button type="button" class="hm-btn" data-act="rotate" ${isWall(o) ? 'disabled title="Wall pieces do not rotate"' : ''}>ROTATE</button><button type="button" class="hm-btn danger" data-act="remove" ${can.ok ? '' : `disabled title="${esc(can.reason)}"`}>REMOVE</button></div>`;
  }

  // ---------- status ----------
  function drawStatus(s) {
    let cls = '', html = '';
    if (s.conflict) {
      cls = 'hm-conflict';
      html = `${s.error ? `<p role="alert">${esc(s.error.message)}</p>` : ''}<b>${s.conflict.plan ? 'A different plan was saved' : 'Choose which changes to keep'}</b>
        <ul class="hm-scroll">${s.conflict.details.map((d) => `<li>${esc(d)}</li>`).join('')}</ul>
        Other changes are combined. Review your choice before saving.
        <div>${s.conflict.plan ? '' : '<button type="button" class="hm-btn" data-act="mine">KEEP MINE</button>'}
        <button type="button" class="hm-btn" data-act="saved">USE SAVED${s.conflict.plan ? ' PLAN' : ''}</button></div>`;
    } else if (s.error) { cls = 'bad'; html = esc(s.error.message) + (s.error.details.length ? `<ul>${s.error.details.map((d) => `<li>${esc(d)}</li>`).join('')}</ul>` : ''); }
    else if (s.tool?.candidate && !s.tool.ok) { cls = 'bad'; html = esc(s.tool.reason); }
    else if (s.saving && confirmCancel) html = 'The current save will continue. Only later changes will be discarded.';
    else if (s.notice) { cls = ''; html = esc(s.notice); }
    else if (s.changedWhileSaving) html = 'Saving earlier changes. Save again to include your latest edits.';
    status.className = 'hm-panel hm-status ' + cls;
    status.innerHTML = html;
    status.hidden = !html; // the controls are in the rule book; this line is only for a notice, an error or why a spot is refused
  }

  function draw() {
    const s = state();
    root.hidden = !s.active;
    if (!s.active) { confirmCancel = false; sig = ''; planHome = null; press = null; catDrag = null; canvas.style.cursor = ''; return; }
    const ae = document.activeElement, fa = ae?.dataset?.act, region = fa && (bar.contains(ae) ? bar : insp.contains(ae) ? insp : null);
    drawBar(s); drawDock(s); drawInsp(s); drawStatus(s);
    if (fa && region && !region.contains(document.activeElement)) region.querySelector(`[data-act="${fa}"]:not(:disabled)`)?.focus({ preventScroll: true });
  }
  const off = editor.on('change', draw);

  // ---------- actions ----------
  const act = {
    mine: () => editor.resolve('mine'), saved: () => editor.resolve('saved'),
    undo: () => editor.undo(), redo: () => editor.redo(), rotate: () => editor.rotate(), remove: () => editor.remove(),
    save: async () => { if (!confirmCancel && await editor.save()) onLeave?.(true); },
    cancel: () => { const s = state(); if (s.dirty || s.saving) { confirmCancel = true; draw(); bar.querySelector('[data-act=keep]')?.focus(); } else { editor.cancel(); onLeave?.(false); } },
    discard: () => { confirmCancel = false; editor.cancel(); onLeave?.(false); },
    keep: () => { confirmCancel = false; draw(); bar.querySelector('[data-act=cancel]')?.focus(); },
    move: () => { const s = state(); if (s.selected) editor.beginMove(s.selected); },
    'put-down': () => editor.endTool(),
    dress: (btn) => { const s = state(); if (s.selected) openStand?.(s.selected, btn); },
  };
  function switchTab(id) {
    tab = id; sig = ''; listEl.scrollTop = 0;
    editor.endTool(); draw();
    tabsEl.querySelector('[aria-selected=true]')?.focus();
  }
  function selectPlaced(b) {
    const o = state().home.objects.find((x) => x.kind === b.dataset.kind && x.ref === b.dataset.ref);
    if (o) editor.select(o.uid);
  }
  rooms.addEventListener('change', () => editor.selectRoom(rooms.value));
  root.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || !root.contains(b)) return;
    if (b.dataset.act) { act[b.dataset.act]?.(b); return; }
    if (b.dataset.tab) return switchTab(b.dataset.tab);
    if (b.dataset.build) {
      if (editor.build(b.dataset.build)) {
        listEl.scrollTop = 0;
        tabsEl.querySelector('[data-tab=build]').focus();
      }
      return;
    }
    if (b.dataset.room) { editor.selectRoom(b.dataset.room); (rooms.hidden ? b : rooms).focus(); return; }
    if (b.dataset.style) { editor.setStyle({ [b.dataset.style]: b.dataset.id }); sig = ''; draw(); listEl.querySelector(`[data-style="${b.dataset.style}"][data-id="${b.dataset.id}"]`)?.focus(); return; }
    if (b.dataset.ref && e.detail === 0 && !b.disabled) { // keyboard activation: place on the first free spot
      if (b.dataset.placed) selectPlaced(b);
      else editor.placeAuto({ kind: b.dataset.kind, ref: b.dataset.ref });
    }
  });
  tabsEl.addEventListener('keydown', (e) => {
    const k = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!k) return;
    const ids = [...tabsEl.querySelectorAll('[data-tab]')].map((b) => b.dataset.tab);
    e.preventDefault();
    switchTab(ids[(ids.indexOf(tab) + k + ids.length) % ids.length]);
  });

  // ---------- pointer ----------
  const onCanvas = (e) => e.target === canvas;
  const swallow = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };
  const hoverAt = (e) => {
    const pick = world.pick(e.clientX, e.clientY), s = state();
    editor.hover(pick);
    canvas.style.cursor = s.tool ? (s.tool.candidate ? (s.tool.ok ? 'copy' : 'not-allowed') : '') : pick?.object ? 'grab' : '';
    return pick;
  };
  // drag a piece in from the catalog: press on a card, hold, release over the room
  listEl.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('.hm-card');
    if (!b || b.disabled || e.button !== 0) return;
    if (b.dataset.placed) return selectPlaced(b);
    lastItem = { kind: b.dataset.kind, ref: b.dataset.ref };
    editor.beginPlace(lastItem);
    catDrag = { x: e.clientX, y: e.clientY, moved: false };
  });
  window.addEventListener('pointerdown', (e) => {
    if (editor.locked || !state().active || !onCanvas(e) || e.button !== 0) return;
    const s = state(), pick = world.pick(e.clientX, e.clientY);
    if (s.tool) { swallow(e); press = { x: e.clientX, y: e.clientY, mode: 'tool' }; editor.hover(pick); return; }
    if (pick?.object) { swallow(e); editor.select(pick.object); press = { x: e.clientX, y: e.clientY, mode: 'object', uid: pick.object, moved: false }; return; }
    press = { x: e.clientX, y: e.clientY, mode: 'empty' };
  }, { capture: true, signal: ac.signal });
  window.addEventListener('pointermove', (e) => {
    if (editor.locked || !state().active) return;
    if (catDrag && Math.hypot(e.clientX - catDrag.x, e.clientY - catDrag.y) > 8) catDrag.moved = true;
    if (press?.mode === 'object' && !press.moved && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 6) { press.moved = true; editor.beginMove(press.uid); }
    if (onCanvas(e)) hoverAt(e);
    else if (state().tool && (press || catDrag)) editor.hover(null);
  }, on);
  window.addEventListener('pointerup', (e) => {
    const s = state();
    if (editor.locked || !s.active) { press = null; catDrag = null; return; }
    if (catDrag) {
      const d = catDrag; catDrag = null;
      if (d.moved) { if (onCanvas(e)) { const pick = world.pick(e.clientX, e.clientY); if (!editor.commit(pick)) editor.endTool(); } else editor.endTool(); }
      return;
    }
    if (!press || !onCanvas(e)) { if (press?.moved) editor.endTool(); press = null; return; }
    const p = press; press = null;
    const pick = world.pick(e.clientX, e.clientY);
    if (p.mode === 'tool' || (p.mode === 'object' && p.moved)) {
      const before = state().tool, ok = editor.commit(pick);
      if (ok && e.shiftKey && before?.type === 'place' && lastItem) editor.beginPlace(lastItem);
      else if (!ok && p.mode === 'object') editor.endTool();
    } else if (p.mode === 'empty' && Math.hypot(e.clientX - p.x, e.clientY - p.y) < 5) {
      if (pick?.space && pick.space !== s.space) editor.selectRoom(pick.space);
      else editor.select(null);
    }
  }, on);
  window.addEventListener('dblclick', (e) => {
    if (editor.locked || !state().active || !onCanvas(e)) return;
    const pick = world.pick(e.clientX, e.clientY), o = pick?.object && state().home.objects.find((x) => x.uid === pick.object);
    if (o?.kind === 'stand') { editor.select(o.uid); openStand?.(o.uid, null); }
  }, on);

  // ---------- keyboard ----------
  window.addEventListener('keydown', (e) => {
    if (editor.locked || !state().active || (isTyping(e.target) && e.target !== rooms) || document.querySelector('.hm-modal')) return;
    const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
    if (mod && k === 'z') { e.preventDefault(); e.shiftKey ? editor.redo() : editor.undo(); return; }
    if (mod && k === 'y') { e.preventDefault(); editor.redo(); return; }
    if (mod && k === 's') { e.preventDefault(); act.save(); return; }
    if (mod || e.altKey || e.target === rooms) return;
    if (k === 'r') { e.preventDefault(); editor.rotate(); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { if (e.target.closest?.('button') && e.key === 'Backspace') return; e.preventDefault(); editor.remove(); }
    else if (e.key === 'Escape') {
      const s = state();
      if (confirmCancel) act.keep(); else if (s.tool) editor.endTool(); else if (s.selected) editor.select(null); else act.cancel();
    } else if (e.key.startsWith('Arrow') && !e.target.closest?.('[role=tablist]')) {
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (state().selected && !state().tool) { e.preventDefault(); editor.nudge(d[0], d[1]); }
    }
  }, on);
  draw();

  return {
    dispose() { off(); ac.abort(); root.remove(); canvas.style.cursor = ''; },
    redraw() { sig = ''; draw(); },
    get limits() { return LIMITS; },
  };
}
