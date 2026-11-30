// The Appearance tab of the wardrobe: pick hair, eyes, brows, facial hair, glasses, skin and extras for your own character
// (free, every option), with the 3D preview following as you hover or focus an option. Another player's look is shown
// read-only as a list. Pure logic is in appearance-model.js; thumbnails in thumbs.js; wardrobe.js hosts it.
//
//   createAppearanceTab({ player, game, canEdit, thumbs, initial, onChange, onFocus }) -> tab
//     player: the derived player (id, name); game: loadGame() result (game.appearances, game.setAppearance, game.on);
//     thumbs: createThumbs() result or null; initial: { group, look } (look: a partial appearance to start the draft from);
//     onChange(): the look to show changed (draft or the option under the pointer): read tab.shown();
//     onFocus('face' | 'hair' | 'body'): the group changed, so the preview can turn to show it.
//   tab = {
//     pane, bar,            // elements: the groups and controls; the actions (Save, Reset, Randomize), status, errors
//     shown(),              // the appearance to draw now: the option under the pointer on the draft
//     get draft, get saved, get dirty, get busy,
//     guard(go),            // run go() now, or (unsaved changes) ask first: Save and leave / Discard / Keep editing
//     handleKey(e) -> bool, // arrow keys inside the controls (the wardrobe's key handler delegates here)
//     setThumbs(t),         // thumbnails became available (or null): draw them
//     get trying,           // 'Hairstyle: Spiky' while an option is under the pointer, else null
//     refresh(),            // the game changed: take its saved look (keeps your unsaved edits)
//     destroy(),
//   }
// Keys: arrows walk the options, Enter / Space choose, Escape inside the leave question keeps editing.
import { esc } from '../dom.js';
import { FIELDS, optionsFor, validateAppearance } from '../../game/appearance.js';
import * as A from './appearance-model.js';

export function createAppearanceTab({ player, game, canEdit, thumbs: initialThumbs = null, initial = {}, onChange = () => {}, onFocus = () => {} }) {
  const id = player.id;
  const groups = A.groupsFor();
  let saved = A.savedAppearance(game, id);
  let draft = saved;
  if (canEdit && initial.look && typeof initial.look === 'object') { try { draft = validateAppearance(initial.look, saved); } catch { /* bad preview param: ignore */ } }
  let group = groups.find((g) => g.id === initial.group)?.id ?? groups[0].id;
  let hover = null;      // { field, id } under the pointer or focused
  let thumbs = initialThumbs;
  let busy = false, error = '', note = '', asking = null, cancelThumbs = [];

  const pane = Object.assign(document.createElement('div'), { className: 'ap' });
  const bar = Object.assign(document.createElement('div'), { className: 'ap-bar' });
  const dirty = () => A.isDirty(draft, saved);

  // ------------------------------------------------------------ the preview's look
  const tried = () => {
    if (!hover || !canEdit) return draft;
    try { return FIELDS[hover.field].kind === 'multi' ? A.toggleExtra(draft, hover.id) : A.withField(draft, hover.field, hover.id); } catch { return draft; }
  };
  const shown = () => (canEdit ? tried() : saved);

  // ------------------------------------------------------------ markup
  const swatch = (field, c) => `<button type="button" class="ap-c" role="radio" data-field="${field}" data-id="${c.id}" style="--sw:${esc(c.hex)};--ink:${A.inkOn(c.hex)}" aria-label="${esc(c.name)}" title="${esc(c.name)}"></button>`;
  const option = (field, o) => `<button type="button" class="ap-o" role="${FIELDS[field].kind === 'multi' ? 'checkbox' : 'radio'}" data-field="${field}" data-id="${o.id}" title="${esc(o.name)}"><span class="ap-th"><img alt="" draggable="false" hidden></span><span class="ap-name">${esc(o.name)}</span></button>`;
  function fieldBlock(field) {
    const spec = FIELDS[field], label = A.fieldLabel(field), note = A.FIELD_NOTES[field];
    const items = optionsFor(field).map((o) => (spec.kind === 'color' ? swatch(field, o) : option(field, o))).join('');
    return `<section class="ap-f ${spec.kind}" data-block="${field}">
      <h4 id="ap-${id}-${field}">${esc(label)}<small data-now="${field}"></small>${note ? `<em>${esc(note)}</em>` : ''}</h4>
      <div class="ap-grid" role="${spec.kind === 'multi' ? 'group' : 'radiogroup'}" aria-labelledby="ap-${id}-${field}">${items}</div></section>`;
  }
  function paintPaneMarkup() {
    const g = groups.find((x) => x.id === group);
    const head = `<div class="wd-ph"><h3>APPEARANCE</h3><span>${canEdit ? 'free, every option' : `${esc(player.name)}'s look`}</span></div>`;
    if (!canEdit) {
      const rows = A.describe(saved).map((r) => `<dt>${esc(r.label)}</dt><dd>${r.hex ? `<i class="ap-chip" style="--sw:${esc(r.hex)}"></i>` : ''}${esc(r.text)}</dd>`).join('');
      pane.innerHTML = `${head}<div class="ap-body scroll"><dl class="ap-read">${rows}</dl></div>`;
      return;
    }
    const nav = groups.map((x) => `<button type="button" class="ap-g" data-group="${x.id}" aria-pressed="${x.id === group}">${esc(x.name)}<i data-gmark="${x.id}" hidden aria-label="changed"></i></button>`).join('');
    pane.innerHTML = `${head}<div class="ap-nav" role="group" aria-label="Appearance sections">${nav}</div>
      <div class="ap-body scroll${g.layout ? ' ' + g.layout : ''}">${g.note ? `<p class="ap-note">${esc(g.note)}</p>` : ''}${g.fields.map(fieldBlock).join('')}</div>`;
    paintChosen();
    loadThumbs();
  }

  // The chosen state of every control, updated in place so focus and hover survive.
  function paintChosen() {
    for (const el of pane.querySelectorAll('[data-field][data-id]')) {
      const field = el.dataset.field, on = A.isChosen(draft, field, el.dataset.id);
      el.setAttribute('aria-checked', String(on));
      el.classList.toggle('on', on);
    }
    for (const grid of pane.querySelectorAll('.ap-grid')) {
      const btns = [...grid.querySelectorAll('[data-id]')];
      const stop = btns.find((b) => b === document.activeElement) ?? btns.find((b) => b.classList.contains('on')) ?? btns[0];
      btns.forEach((b) => { b.tabIndex = b === stop ? 0 : -1; });
    }
    for (const el of pane.querySelectorAll('[data-now]')) {
      const f = el.dataset.now;
      el.textContent = FIELDS[f].kind === 'multi' ? (draft[f].length ? draft[f].map((x) => A.optionName(f, x)).join(', ') : 'none') : A.optionName(f, draft[f]);
    }
    pane.querySelector('[data-block=eyewearColor]')?.classList.toggle('idle', draft.eyewear === 'none'); // no glasses: the frame colour does nothing yet
    const changed = new Set(A.changedFields(draft, saved));
    for (const g of groups) { const m = pane.querySelector(`[data-gmark="${g.id}"]`); if (m) m.hidden = !g.fields.some((f) => changed.has(f)); }
  }

  // ------------------------------------------------------------ thumbnails
  function loadThumbs() {
    cancelThumbs.forEach((c) => c()); cancelThumbs = [];
    if (!thumbs || !canEdit) return;
    for (const btn of pane.querySelectorAll('.ap-o')) {
      const field = btn.dataset.field, img = btn.querySelector('img');
      const variant = FIELDS[field].kind === 'multi' ? A.toggleExtra(A.withField(draft, field, []), btn.dataset.id, true) : A.withField(draft, field, btn.dataset.id);
      cancelThumbs.push(thumbs.request(field, variant, (url) => { if (url) { img.src = url; img.hidden = false; } }));
    }
  }

  // ------------------------------------------------------------ the bar
  function paintBar() {
    if (!canEdit) { bar.innerHTML = `<p class="wd-empty">You are looking at ${esc(player.name)}'s look. Only ${esc(player.name)} can change it.</p>`; return; }
    const isDirty = dirty();
    if (asking) {
      bar.innerHTML = `<div class="ap-ask" role="alertdialog" aria-label="Unsaved look" aria-describedby="ap-ask-t-${id}">
        <p id="ap-ask-t-${id}"><b>Save your new look?</b> It is not saved yet.</p>
        <div class="ap-actions"><button type="button" class="ap-save" data-ask="save">Save and continue</button><button type="button" data-ask="discard">Discard</button><button type="button" data-ask="keep">Keep editing</button></div>
        ${error ? `<p class="ap-err" role="alert">${esc(error)}</p>` : ''}</div>`;
      return;
    }
    const changed = A.changedFields(draft, saved).map(A.fieldLabel);
    const status = busy ? 'Saving...' : isDirty ? `Not saved yet: ${esc(changed.join(', ').toLowerCase())}` : (note || 'This is your saved look.');
    bar.innerHTML = `<div class="ap-status ${isDirty ? 'dirty' : ''}" aria-live="polite">${status}</div>
      <div class="ap-actions"><button type="button" data-act="random" ${busy ? 'disabled' : ''}>Randomize</button><button type="button" data-act="reset" ${busy || !isDirty ? 'disabled' : ''}>Reset</button><button type="button" class="ap-save" data-act="save" ${busy || !isDirty ? 'disabled' : ''}>Save look</button></div>
      <p class="ap-err" role="alert">${esc(error)}</p>`;
  }

  // ------------------------------------------------------------ actions
  const changed = () => { paintChosen(); paintBar(); onChange(); };
  function choose(field, value) {
    if (!canEdit || busy) return;
    draft = FIELDS[field].kind === 'multi' ? A.toggleExtra(draft, value) : A.withField(draft, field, value);
    error = ''; note = '';
    changed();
    loadThumbs();
  }
  async function save() {
    if (!canEdit || busy || !dirty()) return true;
    busy = true; error = ''; paintBar(); pane.classList.add('busy');
    try {
      saved = await A.saveAppearance(game, id, draft);
      draft = saved; note = typeof game?.setAppearance === 'function' ? 'Saved.' : 'Saved on this device only.';
    } catch (e) { error = String(e?.message ?? e); }
    busy = false; pane.classList.remove('busy');
    changed();
    return !error;
  }
  const randomize = () => { if (canEdit && !busy) { draft = A.randomAppearance(Math.random, draft); error = ''; note = ''; changed(); loadThumbs(); } };
  const reset = () => { if (canEdit && !busy) { draft = saved; error = ''; note = ''; changed(); loadThumbs(); } };
  function setGroup(next) {
    if (next === group) return;
    group = next; hover = null; paintPaneMarkup(); paintBar(); onChange();
    onFocus(groups.find((g) => g.id === next)?.focus ?? 'body');
  }

  // Leaving: run go() now, or after the question when there is something unsaved.
  let pendingGo = null;
  function guard(go) {
    if (!canEdit || !dirty() || busy) { go(); return; }
    asking = true; pendingGo = go; paintBar();
    bar.querySelector('[data-ask="keep"]')?.focus({ preventScroll: true });
  }
  async function answer(what) {
    if (what === 'keep') { asking = false; pendingGo = null; paintBar(); (pane.querySelector('[tabindex="0"]') ?? pane.querySelector('button'))?.focus({ preventScroll: true }); return; }
    if (what === 'save') { busy = true; paintBar(); try { saved = await A.saveAppearance(game, id, draft); draft = saved; error = ''; } catch (e) { error = String(e?.message ?? e); } busy = false; if (error) { paintBar(); bar.querySelector('[data-ask="keep"]')?.focus({ preventScroll: true }); return; } }
    else { draft = saved; paintChosen(); loadThumbs(); }
    asking = false; const go = pendingGo; pendingGo = null; paintBar(); onChange(); go?.();
  }

  // ------------------------------------------------------------ events
  const target = (e) => e.target?.closest?.('[data-field][data-id]');
  pane.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.group) setGroup(b.dataset.group);
    else if (b.dataset.field && b.dataset.id) choose(b.dataset.field, b.dataset.id);
  });
  bar.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b || b.disabled) return;
    if (b.dataset.act === 'save') save(); else if (b.dataset.act === 'random') randomize(); else if (b.dataset.act === 'reset') reset();
    else if (b.dataset.ask) answer(b.dataset.ask);
  });
  const setHover = (next) => {
    if (next?.field === hover?.field && next?.id === hover?.id) return;
    hover = next; onChange();
  };
  pane.addEventListener('pointerover', (e) => { const t = target(e); setHover(t ? { field: t.dataset.field, id: t.dataset.id } : null); });
  pane.addEventListener('pointerleave', () => { if (!pane.contains(document.activeElement) || !target({ target: document.activeElement })) setHover(null); else { const t = document.activeElement; setHover({ field: t.dataset.field, id: t.dataset.id }); } });
  pane.addEventListener('focusin', (e) => {
    const t = target(e);
    if (t) { const grid = t.closest('.ap-grid'); grid?.querySelectorAll('[data-id]').forEach((b) => { b.tabIndex = b === t ? 0 : -1; }); setHover({ field: t.dataset.field, id: t.dataset.id }); }
  });
  pane.addEventListener('focusout', (e) => { if (target(e) && !target({ target: e.relatedTarget })) setHover(null); });

  // Arrow keys walk the options of a grid (and on to the next one), spatially like the collection grid.
  function handleKey(e) {
    if (e.key === 'Escape' && asking) { e.preventDefault(); answer('keep'); return true; }
    const el = document.activeElement;
    if (!el || !pane.contains(el) || !el.dataset.id || !e.key.startsWith('Arrow')) return false;
    const all = [...pane.querySelectorAll('[data-field][data-id]')];
    const r = el.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    let best = null, bestScore = Infinity;
    for (const t of all) {
      if (t === el) continue;
      const b = t.getBoundingClientRect(), dx = b.left + b.width / 2 - cx, dy = b.top + b.height / 2 - cy, sameRow = Math.abs(dy) < r.height / 2;
      let score = Infinity;
      if (e.key === 'ArrowRight' && sameRow && dx > 0) score = dx;
      else if (e.key === 'ArrowLeft' && sameRow && dx < 0) score = -dx;
      else if (e.key === 'ArrowDown' && dy > r.height / 2) score = dy * 4 + Math.abs(dx);
      else if (e.key === 'ArrowUp' && dy < -r.height / 2) score = -dy * 4 + Math.abs(dx);
      if (score < bestScore) { bestScore = score; best = t; }
    }
    if (!best && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) best = all[all.indexOf(el) + (e.key === 'ArrowRight' ? 1 : -1)];
    e.preventDefault();
    if (best) { best.focus(); best.scrollIntoView?.({ block: 'nearest' }); }
    return true;
  }

  function refresh() {
    const next = A.savedAppearance(game, id);
    if (A.sameLook(next, saved)) return;
    const wasClean = !dirty();
    saved = next; if (wasClean) draft = saved;
    paintChosen(); paintBar(); onChange();
    if (wasClean) loadThumbs();
  }

  paintPaneMarkup();
  paintBar();

  return {
    pane, bar, shown, guard, handleKey, refresh,
    get draft() { return draft; }, get saved() { return saved; }, get dirty() { return canEdit && dirty(); }, get busy() { return busy; },
    get trying() { return hover && canEdit ? A.fieldLabel(hover.field) + ': ' + A.optionName(hover.field, hover.id) : null; },
    setThumbs(t) { thumbs = t; loadThumbs(); },
    get asking() { return Boolean(asking); }, get group() { return group; },
    destroy() { cancelThumbs.forEach((c) => c()); cancelThumbs = []; },
  };
}
