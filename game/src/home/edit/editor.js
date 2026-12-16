// The edit mode controller: no DOM. It owns the working copy of the home, the held piece (placing or moving), the selection,
// undo/redo and saving, and drives the world through a small adapter (world.setHome / setGhost / setSelected / setEditMode).
// The views (src/home/ui/) read state() and call the methods; test/home-edit.test.js drives it with a fake world. OWNER: home-edit.
//
//   const ed = createEditor({ world, client, space, getContext, drafts?, askLeave? })
//     world:  { home, setHome(home), setGhost(g|null), setSelected(uid|null), setEditMode(bool) }   (each optional but home)
//     client: { home, version, save(home, { baseVersion }) -> Promise<{ home, version }> }     (src/game/home-client.js loadHome result)
//     getHome(): latest committed home on entry and discard (otherwise snapshot world.home on entry)
//     space:  fallback room id ('main'); the editor owns the active room and frames it on its floor
//     getContext() -> { owned: Set<itemId>, trophies: Set<trophyId> }   what validateHome needs for stands and trophies
//   ed.on('change', fn) -> off;  ed.state() -> see below
//   ed.start() / ed.cancel() / await ed.save()                 enter, discard unsent edits, save (true only if editing ended)
//   ed.resume() / await ed.canLeave(signal) / ed.dispose()   recover on mount, lock approved departures until abort or teardown
//   ed.state().conflict / ed.resolve('mine' | 'saved')   preview a choice, then explicitly save
//   ed.openCard() -> save(change)                             pin a stand/trophy action when its card opens
//   ed.beginPlace({ kind, ref }) / ed.beginMove(uid) / ed.endTool()    pick up a piece from the catalog or the room
//   ed.placeAuto({ kind, ref }) -> bool   put a catalog piece on the first free spot and select it (the keyboard way)
//   ed.hover(pick|null) / ed.commit(pick?) -> bool / ed.select(uid|null)
//   ed.rotate() / ed.remove() / ed.nudge(dx, dz) / ed.undo() / ed.redo()
//   ed.plans() / ed.build(id) / ed.selectRoom(id)   preview additions, commit a private choice, frame a space
//   ed.setStyle({ floor?, walls? }) / ed.setLoadout(uid, loadout)
// pick is what world.pick returns: { object, space, cell, wallSpace, wall: { wall, along, y } }.
// Save errors become { message, details } (describeSaveError): a stale version reads "changed somewhere else", validation
// errors are listed by object name, anything else shows its message.
import { buildEstate, estatePlans } from '../../game/estate.js';
import { newKey } from '../../game/inventory.js';
import { mergeHome, saveRevision, isConflict } from './merge.js';
import { createDrafts } from './drafts.js';
import { createHistory } from './history.js';
import { clone, objectOf, specFor, firstFree, snapToPick, evaluate, rotated, nudged, addObject, replaceObject, removeObject, canRemove, setStyle, setStandLoadout, nameOf, sentence, defOf, counts, spaceOf } from './placement.js';

export function describeSaveError(err, home) {
  const list = (err?.errors ?? []).map((e) => {
    const m = /^objects\[(\d+)\]/.exec(e.path ?? ''), o = m && home?.objects?.[Number(m[1])];
    return (o ? `${nameOf(o)}: ` : '') + sentence(e.message, home);
  });
  if (isConflict(err)) return { message: 'Your home changed while you were editing. Review the changes, then press Save again.', details: [] };
  if (list.length) return { message: err?.home ? 'Fix the layout before saving.' : 'The server did not accept the home.', details: list.slice(0, 4) };
  if (err?.code === 'offline' || err?.name === 'TypeError') return { message: 'Could not reach the server. Your changes are still here; try Save again.', details: [] };
  if (err?.code === 'not_yours') return { message: 'Only the owner can edit this home.', details: [] };
  return { message: err?.message ? String(err.message) : 'Saving failed. Your changes are still here; try again.', details: [] };
}

// Only a successful acknowledgement may add automatically placed trophies to the
// submission. If a later edit took a trophy's cell, keep it on a free spot (01).
function keepAwards(next, submitted, stored) {
  for (const o of stored.objects) {
    if (o.kind !== 'trophy' || objectOf(submitted, o.uid) || evaluate(next, o).ok) continue;
    const rest = removeObject(next, o.uid);
    const spot = firstFree(rest, o);
    if (spot) next = replaceObject(next, o.uid, spot);
  }
  return next;
}

export function createEditor({ world, client, space = 'main', getContext = () => ({}), getHome, drafts, askLeave }) {
  const checkpoint = drafts && createDrafts(client, drafts);
  let departure = null, disposed = false;
  const locked = () => disposed || departure?.approved === true;
  const editable = () => active && !locked();
  const subs = new Set();
  let history = null, base = null, review = null, active = false, tool = null, selected = null, lastPick = null, wallY = 1;
  let framed = null, drawn = null, hidden = null;
  let pending = null, error = null, notice = '';

  const home = () => history.current;
  // Allocate once, before the snapshot enters history. Independent tabs must never
  // address two new pieces by the same sequential uid, even during a held Save.
  const place = (piece) => addObject(home(), { ...piece, uid: newKey() });
  const revision = () => ({ home: clone(getHome?.() ?? client.home ?? world.home), version: client.version ?? 0 });
  const emit = () => {
    if (active) checkpoint?.write(base, history, review, pending);
    subs.forEach((fn) => fn());
  };
  const setNotice = (text) => { notice = text; };
  const movingUid = () => (tool?.type === 'move' ? tool.uid : null);

  // Push everything the world should show: the home without the piece in hand, the ghost, the selection.
  function sync() {
    if (!active) return;
    const h = home(), mv = movingUid();
    // Pointer motion only changes the ghost. Rebuilding navigation on every
    // hover gets expensive as rooms accumulate.
    if (h !== drawn || mv !== hidden) {
      world.setHome?.(mv ? { ...h, objects: h.objects.filter((o) => o.uid !== mv) } : h);
      drawn = h; hidden = mv;
    }
    const room = spaceOf(h, space) ?? h.spaces[0];
    space = room.id;
    if (framed !== space) {
      world.setLevel?.(room.level);
      world.frameRoom?.(space, { animate: true });
      framed = space;
    }
    const c = tool?.candidate;
    world.setGhost?.(c ? { kind: c.kind, ref: c.ref, space: c.space, at: c.at, rot: c.rot ?? 0, wall: c.wall, y: c.y, loadout: c.data?.loadout, valid: !!tool.check?.ok } : null);
    world.setSelected?.(mv ? null : selected);
  }
  const changed = () => {
    // Even if undo takes us back to the submission, keep the new redo branch.
    if (pending && home() !== pending.home) pending.edited = true;
    sync(); emit();
  };
  function commitHome(next, { keepSelection = true } = {}) {
    history.push(next);
    if (keepSelection && selected && !objectOf(next, selected)) selected = null;
    error = null;
  }
  function retarget() {
    if (!tool) return;
    const cand = snapToPick(home(), tool.spec, lastPick, { y: wallY });
    tool.candidate = cand;
    tool.check = cand ? evaluate(home(), cand.uid ? cand : { ...cand, uid: tool.uid }, getContext()) : null;
  }

  // Select the highest new room (a plan can add a whole tower). Undo and
  // recovery may replace a room, so never keep a pick from the old layout.
  function focusAddition(previous) {
    const added = home().spaces.filter((r) => !spaceOf(previous, r.id));
    if (added.length) {
      space = added.sort((a, b) => b.level - a.level)[0].id;
      selected = null;
    }
    if (added.length || !spaceOf(home(), space)) lastPick = null;
  }

  function step(direction) {
    if (!editable() || !(direction === 'undo' ? history.canUndo : history.canRedo)) return;
    const previous = home();
    tool = null;
    history[direction]();
    const piece = selected && objectOf(home(), selected);
    if (piece) space = piece.space;
    else selected = null;
    focusAddition(previous);
    error = null; setNotice(''); changed();
  }

  function replay(from, snapshot, latest, choice) {
    const result = mergeHome(from, snapshot, latest, choice);
    if (result.details.length) review = {
      from: result.plan ? from : mergeHome(from, snapshot, latest, 'base').home,
      details: result.details, plan: result.plan,
    };
    return result.home;
  }

  // Rebase all snapshots, not just the visible one. Undo removes private work, not
  // unrelated changes made in another tab. Only the current snapshot needs a decision.
  function rebase(from, latest, acknowledged = false) {
    const current = home();
    base = latest;
    history.markSaved(latest.home, (snapshot) => {
      if (snapshot === from) return latest.home;
      const next = snapshot === current ? replay(from, snapshot, latest.home) : mergeHome(from, snapshot, latest.home, 'savedPlan').home;
      return acknowledged ? keepAwards(next, from, latest.home) : next;
    });
    if (selected && !objectOf(home(), selected)) { selected = null; tool = null; }
    if (!spaceOf(home(), space)) { tool = null; lastPick = null; }
    retarget();
  }

  async function submit(submission) {
    const h = submission.home;
    const current = () => pending === submission;
    let stored;
    try {
      stored = await saveRevision({ client, base, draft: h, getContext, current });
    } catch (err) {
      if (!current()) return false;
      pending = null;
      if (client.version > base.version) rebase(base.home, revision());
      if (!review) error = describeSaveError(err, err.home ?? h);
      changed();
      return false;
    }
    if (!current()) return false;
    pending = null;
    const latest = client.version > stored.version ? revision() : stored;
    if (submission.edited) {
      rebase(h, latest, true);
      changed();
      return false;
    }
    active = false; tool = null; selected = null;
    world.setGhost?.(null); world.setSelected?.(null);
    world.setHome?.(latest.home);
    world.setEditMode?.(false);
    checkpoint?.clear();
    history = null; drawn = null; notice = 'Home saved'; error = null;
    if (departure && !departure.saving && !departure.approved) departure.controller.abort();
    emit();
    return true;
  }

  function close(discard) {
    if (!active) return;
    if (discard) checkpoint?.clear();
    active = false; tool = null; selected = null;
    world.setGhost?.(null); world.setSelected?.(null);
    world.setHome?.(getHome?.() ?? client.home ?? base.home);
    world.setEditMode?.(false);
    history = null; drawn = null; review = null; pending = null; error = null; notice = '';
    emit();
  }

  // One navigation owns both its prompt and its approval. Superseding the
  // navigation dismisses the prompt, but never revokes a submitted save.
  async function canLeave(signal) {
    if (locked() || signal?.aborted) return false;
    departure?.controller.abort();
    const controller = new AbortController(), abort = () => controller.abort();
    const request = { controller, approved: false, saving: null };
    departure = request;
    signal?.addEventListener('abort', abort, { once: true });
    const cancelled = new Promise((resolve) => {
      controller.signal.addEventListener('abort', () => {
        signal?.removeEventListener('abort', abort);
        if (pending && pending === request.saving) pending.edited = true;
        departure = null;
        if (request.approved) emit();
        resolve(false);
      }, { once: true });
    });

    try {
      if (active && (history.dirty || pending)) {
        const decision = askLeave?.({ signal: controller.signal, saving: !!pending, conflict: !!review });
        const choice = await Promise.race([decision, cancelled]);
        if (controller.signal.aborted) return false;
        if (choice === 'discard') close(true);
        else if (choice === 'keep') {
          if (!checkpoint?.write(base, history, review, pending, true)) {
            error = { message: 'Could not keep the draft in this tab. Stay here or save your home.', details: [] };
            emit(); return false;
          }
        } else if (choice === 'save') {
          const result = pending ? pending.done : api.save();
          request.saving = pending;
          if (!await Promise.race([result, cancelled])) return false;
        } else return false;
      }
      if (controller.signal.aborted || (request.saving && active)) return false;
      request.approved = true;
      emit();
      return true;
    } finally {
      if (!request.approved) abort();
    }
  }

  const api = {
    on(type, fn) { if (type !== 'change') throw new Error('unknown event ' + type); subs.add(fn); return () => subs.delete(fn); },
    state() {
      const h = active ? home() : null;
      return {
        locked: locked(), baseVersion: active ? base.version : null, conflict: review && { details: review.details, plan: review.plan },
        active, home: h, space, saving: !!pending, changedWhileSaving: !!pending && h !== pending.home, error, notice,
        tool: tool && { type: tool.type, spec: tool.spec, candidate: tool.candidate, ok: !!tool.check?.ok, reason: tool.check?.reason ?? '', uid: tool.uid ?? null },
        selected, selectedObject: h && selected ? objectOf(h, selected) : null,
        canUndo: !!history?.canUndo, canRedo: !!history?.canRedo, dirty: !!history?.dirty,
        counts: h ? counts(h) : null,
      };
    },
    get active() { return active; },
    get locked() { return locked(); },
    get home() { return active ? home() : null; },

    start() {
      if (active || locked()) return;
      base = revision();
      history = createHistory(base.home);
      framed = null;
      space = base.home.spaces.find((r) => r.level === world.level)?.id ?? space;
      active = true; tool = null; selected = null; lastPick = null; error = null; notice = '';
      world.setEditMode?.(true);
      changed();
    },
    resume() {
      if (active || locked() || !checkpoint) return false;
      const latest = revision(), saved = checkpoint.read(latest);
      if (!saved) return false;
      const next = replay(saved.from, saved.home, latest.home);
      const recovered = keepAwards(next, saved.from, latest.home);
      history = createHistory(latest.home);
      if (!history.push(recovered)) { history = null; review = null; checkpoint.clear(); return false; }
      base = latest;
      framed = null;
      focusAddition(latest.home);
      active = true; error = null; notice = 'Private draft restored. Save to share your changes.';
      world.setEditMode?.(true); changed();
      return true;
    },
    canLeave,
    cancel() {
      if (!editable()) return;
      departure?.controller.abort();
      close(true);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      departure?.controller.abort();
      close(false);
      subs.clear();
    },

    resolve(choice) {
      if (!editable() || !review || !['mine', 'saved'].includes(choice)) return;
      if (review.plan) {
        if (choice !== 'saved') return;
        // Don't leave the incompatible private branch accessible through Undo.
        const { from } = review;
        review = null;
        const next = replay(from, home(), base.home, 'savedPlan');
        history.reset(base.home);
        commitHome(next);
        lastPick = null;
      } else {
        if (choice === 'saved') commitHome(mergeHome(review.from, home(), base.home, choice).home);
        review = null;
      }
      error = null; tool = null; notice = '';
      changed();
    },
    // Stand/trophy cards are edits too. Pin at open, not when Done is clicked.
    openCard() {
      const seen = revision();
      return async (change) => {
        if (locked()) throw new Error('Leaving home.');
        try {
          const stored = await saveRevision({ client, base: seen, draft: change(seen.home), getContext, current: () => !active && !locked() });
          if (!active && !locked()) world.setHome?.(client.home ?? stored.home);
        } catch (err) {
          if (isConflict(err)) throw new Error([...(err.details ?? []), 'The home changed. Close and reopen the card to review it.'].join(' '));
          const d = describeSaveError(err, err.home ?? seen.home);
          throw new Error([d.message, ...d.details].join(' '));
        }
      };
    },
    save() {
      if (!editable() || pending || review || !history.dirty) return Promise.resolve(false);
      const submission = { home: home(), edited: false };
      pending = submission; error = null; emit();
      submission.done = submit(submission);
      return submission.done;
    },

    // ---- the piece in hand ----
    beginPlace({ kind, ref }) {
      if (!editable()) return;
      tool = { type: 'place', spec: specFor(kind, ref, space), candidate: null, check: null };
      selected = null; setNotice('');
      retarget(); changed();
    },
    placeAuto({ kind, ref }) {
      if (!editable()) return false;
      const cand = firstFree(home(), specFor(kind, ref, space), getContext());
      if (!cand) { setNotice('There is no free spot for it in the room'); changed(); return false; }
      const next = place(cand);
      tool = null; selected = next.objects[next.objects.length - 1].uid;
      commitHome(next); setNotice(''); changed();
      return true;
    },
    beginMove(uid) {
      const o = editable() && objectOf(home(), uid);
      if (!o) return;
      tool = { type: 'move', uid, spec: clone(o), candidate: null, check: null, from: clone(o) };
      selected = uid; space = o.space; setNotice('');
      if (defOf(o)?.mount === 'wall') wallY = (o.y ?? 1);
      retarget(); changed();
    },
    endTool() { if (!editable() || !tool) return; tool = null; setNotice(''); changed(); },
    hover(pick) {
      if (!editable()) return;
      lastPick = pick && pick.space ? pick : null;
      if (pick?.wall) wallY = pick.wall.y;
      if (!tool) return;
      retarget(); changed();
    },
    // Drop the piece in hand on the pick (or where it hovers now). Returns true when it was placed.
    commit(pick) {
      if (!editable() || !tool) return false;
      if (pick !== undefined) { lastPick = pick && pick.space ? pick : null; retarget(); }
      if (!tool.candidate) return false;
      if (!tool.check?.ok) { setNotice(tool.check.reason); changed(); return false; }
      const cand = tool.candidate;
      space = cand.space;
      if (tool.type === 'place') {
        const next = place(cand);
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
      if (!editable()) return;
      const piece = uid && objectOf(home(), uid);
      selected = piece ? uid : null;
      if (piece && piece.space !== space) { space = piece.space; lastPick = null; }
      tool = null;
      changed();
    },

    // ---- on the selected piece ----
    rotate() {
      if (!editable()) return;
      if (tool) { tool.spec = rotated(home(), { ...tool.spec, at: tool.candidate?.at ?? tool.spec.at }); retarget(); changed(); return; }
      const o = selected && objectOf(home(), selected);
      if (!o) return;
      if (defOf(o)?.mount === 'wall') { setNotice('Wall pieces do not rotate'); return changed(); }
      const next = rotated(home(), o), res = evaluate(home(), next, getContext());
      if (!res.ok) { setNotice(`Cannot turn it here: ${res.reason.toLowerCase()}`); return changed(); }
      setNotice(''); commitHome(replaceObject(home(), o.uid, next)); changed();
    },
    nudge(dx, dz) {
      if (!editable() || tool) return;
      const o = selected && objectOf(home(), selected);
      if (!o) return;
      const next = nudged(home(), o, dx, dz);
      if (next.at[0] === o.at[0] && next.at[1] === o.at[1] && next.y === o.y) return;
      const res = evaluate(home(), next, getContext());
      if (!res.ok) { setNotice(res.reason); return changed(); }
      setNotice(''); commitHome(replaceObject(home(), o.uid, next)); changed();
    },
    remove() {
      if (!editable()) return;
      if (tool?.type === 'place') { tool = null; return changed(); }
      const uid = tool?.type === 'move' ? tool.uid : selected, o = uid && objectOf(home(), uid);
      if (!o) return;
      const can = canRemove(o);
      if (!can.ok) { setNotice(can.reason); tool = null; return changed(); }
      tool = null; selected = null; setNotice(`${nameOf(o)} removed`);
      commitHome(removeObject(home(), o.uid), { keepSelection: false }); changed();
    },
    undo() { step('undo'); },
    redo() { step('redo'); },

    // ---- construction ----
    plans() {
      if (!active) return [];
      const h = home(), { owned = new Set() } = getContext();
      return estatePlans(h, owned).map((plan) => {
        if (plan.built) return { ...plan, saved: !!spaceOf(base.home, plan.rooms[0].id) };
        if (!plan.available) return plan;
        const result = buildEstate(h, plan.id, owned);
        return result.ok ? { ...plan, preview: result.home.spaces.slice(h.spaces.length) }
          : { ...plan, reason: result.error };
      });
    },
    build(id) {
      if (!editable() || review) return false;
      const previous = home();
      const result = buildEstate(previous, id, getContext().owned ?? new Set());
      if (!result.ok) { setNotice(result.error); emit(); return false; }
      tool = null; selected = null;
      commitHome(result.home);
      focusAddition(previous);
      setNotice('Private preview. Undo to change your plan, or Save to make it permanent.');
      changed();
      return true;
    },
    selectRoom(id) {
      if (!editable() || !spaceOf(home(), id)) return false;
      space = id; lastPick = null; framed = null;
      selected = null;
      // Keep a piece in hand when switching floors. The next pick targets the new room.
      retarget(); setNotice(''); changed();
      return true;
    },

    // ---- the room and the stands ----
    setStyle(patch) {
      if (!editable() || !spaceOf(home(), space)) return;
      commitHome(setStyle(home(), space, patch)); changed();
    },
    setLoadout(uid, loadout) {
      if (!editable()) return;
      commitHome(setStandLoadout(home(), uid, loadout)); changed();
    },
  };
  return api;
}
