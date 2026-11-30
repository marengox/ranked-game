// The edit mode controller: no DOM. It owns the working copy of the home, the held piece (placing or moving), the selection,
// undo/redo and saving, and drives the world through a small adapter (world.setHome / setGhost / setSelected / setEditMode).
// The views (src/home/ui/) read state() and call the methods; test/home-edit.test.js drives it with a fake world. OWNER: home-edit.
//
//   const ed = createEditor({ world, client, space, getContext })
//     world:  { home, setHome(home), setGhost(g|null), setSelected(uid|null), setEditMode(bool) }   (each optional but home)
//     client: { save(home) -> Promise<{ home }> }     (src/game/home-client.js loadHome result)
//     getHome(): the home to start from (default world.home; the index passes client.home, the freshest copy)
//     space:  id of the room being edited ('main')
//     getContext() -> { owned: Set<itemId>, trophies: Set<trophyId> }   what validateHome needs for stands and trophies
//   ed.on('change', fn) -> off;  ed.state() -> see below
//   ed.start() / ed.cancel() / await ed.save()                 enter, leave without saving, save and leave
//   ed.beginPlace({ kind, ref }) / ed.beginMove(uid) / ed.endTool()    pick up a piece from the catalog or the room
//   ed.placeAuto({ kind, ref }) -> bool   put a catalog piece on the first free spot and select it (the keyboard way)
//   ed.hover(pick|null) / ed.commit(pick?) -> bool / ed.select(uid|null)
//   ed.rotate() / ed.remove() / ed.nudge(dx, dz) / ed.undo() / ed.redo()
//   ed.setStyle({ floor?, walls? }) / ed.setLoadout(uid, loadout)
// pick is what world.pick returns: { object, space, cell, wall: { wall, along, y } }.
// Save errors become { message, details } (describeSaveError): a stale version reads "changed somewhere else", validation
// errors are listed by object name, anything else shows its message.
import { validateHome } from '../../game/home.js';
import { createHistory } from './history.js';
import { clone, objectOf, specFor, firstFree, snapToPick, evaluate, rotated, nudged, addObject, replaceObject, removeObject, canRemove, setStyle, setStandLoadout, nameOf, sentence, defOf, counts, spaceOf } from './placement.js';

export function describeSaveError(err, home) {
  const list = (err?.errors ?? []).map((e) => {
    const m = /^objects\[(\d+)\]/.exec(e.path ?? ''), o = m && home?.objects?.[Number(m[1])];
    return (o ? `${nameOf(o)}: ` : '') + sentence(e.message, home);
  });
  if (err?.code === 'conflict' || err?.status === 409) return { message: 'Your home changed while you were editing (another tab, or a trophy placed). Your edit is still here: press Save again to keep your version.', details: [] };
  if (list.length) return { message: 'The server did not accept the home.', details: list.slice(0, 4) };
  if (err?.code === 'offline' || err?.name === 'TypeError') return { message: 'Could not reach the server. Your changes are still here; try Save again.', details: [] };
  if (err?.code === 'not_yours') return { message: 'Only the owner can edit this home.', details: [] };
  return { message: err?.message ? String(err.message) : 'Saving failed. Your changes are still here; try again.', details: [] };
}

export function createEditor({ world, client, space = 'main', getContext = () => ({}), getHome = () => world.home }) {
  const subs = new Set();
  let history = null, baseline = null, active = false, tool = null, selected = null, lastPick = null, wallY = 1;
  let saving = false, error = null, notice = '';

  const home = () => history.current;
  const emit = () => subs.forEach((fn) => fn());
  const setNotice = (text) => { notice = text; };
  const movingUid = () => (tool?.type === 'move' ? tool.uid : null);

  // Push everything the world should show: the home without the piece in hand, the ghost, the selection.
  function sync() {
    if (!active) return;
    const h = home(), mv = movingUid();
    world.setHome?.(mv ? { ...h, objects: h.objects.filter((o) => o.uid !== mv) } : h);
    const c = tool?.candidate;
    world.setGhost?.(c ? { kind: c.kind, ref: c.ref, space: c.space, at: c.at, rot: c.rot ?? 0, wall: c.wall, y: c.y, loadout: c.data?.loadout, valid: !!tool.check?.ok } : null);
    world.setSelected?.(mv ? null : selected);
  }
  const changed = () => { sync(); emit(); };
  function commitHome(next, { keepSelection = true } = {}) {
    history.push(next);
    if (keepSelection && selected && !objectOf(next, selected)) selected = null;
    error = null;
  }
  function retarget() {
    if (!tool) return;
    const cand = lastPick ? snapToPick(home(), tool.spec, lastPick, { y: wallY }) : null;
    tool.candidate = cand;
    tool.check = cand ? evaluate(home(), cand.uid ? cand : { ...cand, uid: tool.uid }, getContext()) : null;
  }

  const api = {
    on(type, fn) { if (type !== 'change') throw new Error('unknown event ' + type); subs.add(fn); return () => subs.delete(fn); },
    state() {
      const h = active ? home() : null;
      return {
        active, home: h, space, saving, error, notice,
        tool: tool && { type: tool.type, spec: tool.spec, candidate: tool.candidate, ok: !!tool.check?.ok, reason: tool.check?.reason ?? '', uid: tool.uid ?? null },
        selected, selectedObject: h && selected ? objectOf(h, selected) : null,
        canUndo: !!history?.canUndo, canRedo: !!history?.canRedo, dirty: !!history?.dirty,
        counts: h ? counts(h) : null,
      };
    },
    get active() { return active; },
    get home() { return active ? home() : null; },

    start() {
      if (active) return;
      const current = clone(getHome());
      baseline = current;
      history = createHistory(clone(current));
      active = true; tool = null; selected = null; lastPick = null; error = null; notice = '';
      world.setEditMode?.(true);
      changed();
    },
    // Leave without saving: the world goes back to the home it had.
    cancel() {
      if (!active) return;
      active = false; tool = null; selected = null;
      world.setGhost?.(null); world.setSelected?.(null);
      world.setHome?.(baseline);
      world.setEditMode?.(false);
      history = null; error = null; notice = '';
      emit();
    },
    async save() {
      if (!active || saving) return false;
      const h = home(), ctx = getContext(), res = validateHome(h, ctx);
      if (!res.ok) { error = describeSaveError({ errors: res.errors }, h); emit(); return false; }
      saving = true; error = null; emit();
      let stored = h;
      try {
        const res = await client.save(clone(h));
        if (res?.home) stored = res.home; // the stored copy (the server may have placed earned trophies)
      } catch (err) {
        saving = false; error = describeSaveError(err, h); emit(); return false;
      }
      saving = false;
      active = false; tool = null; selected = null;
      world.setGhost?.(null); world.setSelected?.(null);
      world.setHome?.(stored);
      world.setEditMode?.(false);
      history = null; notice = 'Home saved'; error = null;
      emit();
      return true;
    },

    // ---- the piece in hand ----
    beginPlace({ kind, ref }) {
      if (!active) return;
      tool = { type: 'place', spec: specFor(kind, ref, space), candidate: null, check: null };
      selected = null; setNotice('');
      retarget(); changed();
    },
    placeAuto({ kind, ref }) {
      if (!active) return false;
      const cand = firstFree(home(), specFor(kind, ref, space), getContext());
      if (!cand) { setNotice('There is no free spot for it in the room'); changed(); return false; }
      const next = addObject(home(), cand);
      tool = null; selected = next.objects[next.objects.length - 1].uid;
      commitHome(next); setNotice(''); changed();
      return true;
    },
    beginMove(uid) {
      const o = active && objectOf(home(), uid);
      if (!o) return;
      tool = { type: 'move', uid, spec: clone(o), candidate: null, check: null, from: clone(o) };
      selected = uid; setNotice('');
      if (defOf(o)?.mount === 'wall') wallY = (o.y ?? 1);
      retarget(); changed();
    },
    endTool() { if (!tool) return; tool = null; setNotice(''); changed(); },
    hover(pick) {
      if (!active) return;
      lastPick = pick && pick.space ? pick : null;
      if (pick?.wall) wallY = pick.wall.y;
      if (!tool) return;
      retarget(); changed();
    },
    // Drop the piece in hand on the pick (or where it hovers now). Returns true when it was placed.
    commit(pick) {
      if (!active || !tool) return false;
      if (pick !== undefined) { lastPick = pick && pick.space ? pick : null; retarget(); }
      if (!tool.candidate) return false;
      if (!tool.check?.ok) { setNotice(tool.check.reason); changed(); return false; }
      const cand = tool.candidate;
      if (tool.type === 'place') {
        const next = addObject(home(), cand);
        selected = next.objects[next.objects.length - 1].uid;
        commitHome(next);
      } else {
        commitHome(replaceObject(home(), tool.uid, cand));
        selected = tool.uid;
      }
      tool = null; setNotice('');
      changed();
      return true;
    },
    select(uid) {
      if (!active) return;
      selected = uid && objectOf(home(), uid) ? uid : null;
      if (tool && tool.type === 'place') tool = null;
      changed();
    },

    // ---- on the selected piece ----
    rotate() {
      if (!active) return;
      if (tool) { tool.spec = rotated(home(), { ...tool.spec, at: tool.candidate?.at ?? tool.spec.at }); retarget(); changed(); return; }
      const o = selected && objectOf(home(), selected);
      if (!o) return;
      if (defOf(o)?.mount === 'wall') { setNotice('Wall pieces do not rotate'); return changed(); }
      const next = rotated(home(), o), res = evaluate(home(), next, getContext());
      if (!res.ok) { setNotice(`Cannot turn it here: ${res.reason.toLowerCase()}`); return changed(); }
      setNotice(''); commitHome(replaceObject(home(), o.uid, next)); changed();
    },
    nudge(dx, dz) {
      if (!active || tool) return;
      const o = selected && objectOf(home(), selected);
      if (!o) return;
      const next = nudged(home(), o, dx, dz);
      if (next.at[0] === o.at[0] && next.at[1] === o.at[1] && next.y === o.y) return;
      const res = evaluate(home(), next, getContext());
      if (!res.ok) { setNotice(res.reason); return changed(); }
      setNotice(''); commitHome(replaceObject(home(), o.uid, next)); changed();
    },
    remove() {
      if (!active) return;
      if (tool?.type === 'place') { tool = null; return changed(); }
      const uid = tool?.type === 'move' ? tool.uid : selected, o = uid && objectOf(home(), uid);
      if (!o) return;
      const can = canRemove(o);
      if (!can.ok) { setNotice(can.reason); tool = null; return changed(); }
      tool = null; selected = null; setNotice(`${nameOf(o)} removed`);
      commitHome(removeObject(home(), o.uid), { keepSelection: false }); changed();
    },
    undo() { if (!active || !history.canUndo) return; tool = null; history.undo(); if (selected && !objectOf(home(), selected)) selected = null; setNotice(''); changed(); },
    redo() { if (!active || !history.canRedo) return; tool = null; history.redo(); if (selected && !objectOf(home(), selected)) selected = null; setNotice(''); changed(); },

    // ---- the room and the stands ----
    setStyle(patch) {
      if (!active || !spaceOf(home(), space)) return;
      commitHome(setStyle(home(), space, patch)); changed();
    },
    setLoadout(uid, loadout) {
      if (!active) return;
      commitHome(setStandLoadout(home(), uid, loadout)); changed();
    },
  };
  return api;
}
