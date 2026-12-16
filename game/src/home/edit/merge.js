// Three-way Home merge. Plans are append-only; a room and its reciprocal doors
// move together. Never infer ownership of a change from client.version.
import { estatePlans } from '../../game/estate.js';
import { validateHome } from '../../game/home.js';
import { itemById } from '../../game/catalog.js';
import { FLOOR_STYLES, WALL_STYLES } from '../../game/furniture.js';
import { clone, loadoutOf, nameOf, spaceOf } from './placement.js';
import { slotLabel } from './stand.js';

const position = ({ space, at, rot, wall, y }) => ({ space, at, rot, wall, y });
// A save sanitizes pieces into a different field order. Compare the properties the
// owner can change, not the insertion order of those properties in a snapshot.
const comparable = (o) => o?.uid ? [o.kind, o.ref, position(o), Object.entries(loadoutOf(o)).sort()] : o;
const same = (a, b) => a === b || JSON.stringify(comparable(a)) === JSON.stringify(comparable(b));
const location = (o) => o.wall ? `${o.wall} wall, ${o.at[0] + 1} (height ${o.y})` : `column ${o.at[0] + 1}, row ${o.at[1] + 1}, turned ${o.rot * 90}°`;
const describe = (o) => o ? `${nameOf(o)} at ${location(o)}` : 'removed';
const item = (id) => itemById(id)?.name ?? 'empty';
const byUid = (home) => new Map(home.objects.map((o) => [o.uid, o]));

export function mergeHome(base, draft, saved, choice = 'mine') {
  const details = [];
  function pick(before, mine, theirs, label, format) {
    if (same(mine, before) || same(mine, theirs)) return theirs;
    // The comparison base for an unresolved review tracks the latest revision
    // everywhere except the disputed fields. Another reload must not mistake
    // changes inherited from that revision for the owner's private edits.
    if (same(theirs, before)) return choice === 'base' ? theirs : mine;
    if (choice === 'base') return before;
    details.push(`${label}: yours — ${format(mine)}; saved — ${format(theirs)}.`);
    return choice === 'saved' ? theirs : mine;
  }

  // 'savedPlan' resolves geometry only. Unrelated choices like competing
  // finishes still require their own review, even after a plan was accepted.
  const built = (h) => estatePlans(h, new Set()).filter((p) => p.built);
  const localPlans = built(draft), savedPlans = built(saved);
  const split = localPlans.findIndex((p, i) => savedPlans[i] && p.id !== savedPlans[i].id);
  if (split !== -1 && choice === 'mine') {
    // Keep both documents intact until the owner accepts the permanent choice.
    // Do not splice doors, resize rooms, or move pieces onto an unknown floor.
    const mine = localPlans[split], theirs = savedPlans[split];
    return { home: clone(draft), plan: true, details: [
      `${mine.rank}: your ${mine.name} conflicts with the saved ${theirs.name}.`,
      'Using the saved plan discards draft-only rooms and their decorations. Move pieces to a shared room first to keep them.',
    ] };
  }

  const home = clone(saved);
  if (split === -1 && localPlans.length > savedPlans.length && choice !== 'base') home.spaces = clone(draft.spaces);
  // Independently built copies of a room share the plan's original finishes.
  const defaults = savedPlans.flatMap((p) => p.rooms);
  for (const room of home.spaces) {
    const before = spaceOf(base, room.id) ?? defaults.find((r) => r.id === room.id);
    const mine = spaceOf(draft, room.id), theirs = spaceOf(saved, room.id);
    if (!before || !mine || !theirs) continue;
    for (const [field, styles] of [['floor', FLOOR_STYLES], ['walls', WALL_STYLES]]) {
      room.style[field] = pick(before.style[field], mine.style[field], theirs.style[field], `${room.name} ${field}`,
        (id) => styles.find((s) => s.id === id)?.name ?? id);
    }
  }

  // The move of a piece is one decision. A stand's outfit and its location are independent,
  // as are two slots on the same stand. Removal competes with any change to that piece.
  const original = byUid(base), local = byUid(draft), remote = byUid(home);
  const objects = [];
  for (const uid of new Set([...remote.keys(), ...local.keys()])) {
    const before = original.get(uid), mine = local.get(uid), theirs = remote.get(uid);
    if (mine && !spaceOf(home, mine.space)) {
      if (theirs) objects.push(theirs);
      continue;
    }
    if (!before || !mine || !theirs || mine.kind !== theirs.kind || before.kind !== theirs.kind) {
      const picked = pick(before, mine, theirs, nameOf(before ?? mine ?? theirs), describe);
      if (picked) objects.push(picked);
      continue;
    }
    const moved = pick(position(before), position(mine), position(theirs), nameOf(before), location);
    const o = { ...theirs, space: moved.space, at: moved.at, rot: moved.rot };
    if (moved.wall !== undefined) { o.wall = moved.wall; o.y = moved.y; }
    o.ref = pick(before.ref, mine.ref, theirs.ref, nameOf(before), (ref) => nameOf({ ...o, ref }));
    if (o.kind === 'stand') {
      const start = loadoutOf(before), a = loadoutOf(mine), b = loadoutOf(theirs), loadout = {};
      for (const slot of new Set([...Object.keys(b), ...Object.keys(a), ...Object.keys(start)])) {
        const value = pick(start[slot], a[slot], b[slot], `Armor stand · ${slotLabel(slot)}`, item);
        if (value) loadout[slot] = value;
      }
      o.data = { loadout };
    }
    objects.push(o);
  }
  home.objects = objects;
  return { home, details };
}

export const isConflict = (err) => err?.code === 'conflict' || err?.status === 409;

// Both card actions and whole drafts submit the revision they actually saw. A stale
// response can trigger one retry, always rebuilt from the original submission.
export async function saveRevision({ client, base, draft, getContext, current }) {
  for (let attempt = 0; ; attempt++) {
    const baseVersion = Math.max(base.version, client.version ?? 0);
    const { home, details } = baseVersion === base.version ? { home: draft, details: [] } : mergeHome(base.home, draft, client.home);
    if (details.length) throw Object.assign(new Error(details.join(' ')), { code: 'conflict', details });
    const valid = validateHome(home, getContext());
    if (!valid.ok) throw Object.assign(new Error('Fix the layout before saving.'), { code: 'invalid', errors: valid.errors, home });
    try {
      const result = await client.save(clone(home), { baseVersion });
      return { home: result?.home ?? home, version: result?.version ?? baseVersion };
    } catch (err) {
      if (attempt || !current() || !isConflict(err) || !(client.version > baseVersion)) throw err;
    }
  }
}
