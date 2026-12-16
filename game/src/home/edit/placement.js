// Edit mode, pure placement logic: snapping a pointer pick to cells, rotation, moving, removing, room styles, stand
// outfits and the validity of a candidate. No DOM, no three.js: runs in node (test/home-edit.test.js). OWNER: home-edit.
//
// Validity is validateHome (src/game/home.js), the same function the server runs, on the home with the candidate put
// in. Only errors that concern the candidate (or the whole home, like the object limits) count: a home that already
// carries an old mistake does not stop you placing a chair. Editor-only rules on top, they are not server rules:
//   - floor pieces keep the cells in front of doors free (so the owner never walls themselves in);
//   - 'againstWall' pieces (the fireplace) stand with their back flush against a wall.
// Rotation: rot 0 faces +z (south), rot 1 faces +x (east), rot 2 faces -z, rot 3 faces -x, as three.js rotation.y = rot * 90
// degrees, so a piece's back is at the north wall at rot 0, the west wall at rot 1, the south wall at rot 2, the east wall at rot 3.
// A "spec" is an object without a uid: { kind, ref, space, at, rot, wall?, y?, data? }.
import { validateHome, footprintOf, mountOf, wallLength, STOREY, STAND, LIMITS, HOME_VERSION } from '../../game/home.js';
import { furnitureById } from '../../game/furniture.js';
import { trophyById } from '../../game/trophies.js';

export const GHOST_UID = '__ghost__';
export const BACK_WALL = Object.freeze(['n', 'w', 's', 'e']); // the wall behind a piece at rot 0..3
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const clone = (home) => structuredClone(home);
export const spaceOf = (home, id) => home.spaces.find((s) => s.id === id) ?? null;
export const objectOf = (home, uid) => home.objects.find((o) => o.uid === uid) ?? null;

// ---- what an object is ----
export function defOf(obj) {
  if (obj.kind === 'furniture') { const f = furnitureById(obj.ref); return f ? { name: f.name, mount: f.mount, footprint: f.footprint, special: f.special ?? null, againstWall: !!f.againstWall } : null; }
  if (obj.kind === 'stand') return { name: 'Armor stand', mount: 'floor', footprint: [1, 1], special: null, againstWall: false };
  if (obj.kind === 'trophy') { const t = trophyById(obj.ref); return t ? { name: t.name, mount: 'floor', footprint: [1, 1], special: null, againstWall: false } : null; }
  return null;
}
export const fitsRoom = (room, def) => room.kind === 'room' || !(def?.mount === 'wall' || def?.againstWall);
export const nameOf = (obj) => defOf(obj)?.name ?? obj.ref;
export const isWall = (obj) => mountOf(obj) === 'wall';
// The size a spec covers: [w, d] on the floor after rotation, [w, h] on a wall.
export const sizeOf = (obj) => (isWall(obj) ? furnitureById(obj.ref).footprint : footprintOf(obj));

export function newUid(home, prefix) {
  const taken = new Set(home.objects.map((o) => o.uid));
  let n = 1;
  while (taken.has(`${prefix}-${n}`)) n++;
  return `${prefix}-${n}`;
}
const uidPrefix = (spec) => (spec.kind === 'stand' ? 'stand' : spec.kind === 'trophy' ? 'trophy' : spec.ref);

// A fresh spec for the catalog: where it goes is decided by the first snap.
export function specFor(kind, ref, space, extra = {}) {
  const spec = { kind, ref, space, at: [0, 0], rot: 0, ...extra };
  if (kind === 'stand') spec.data = { loadout: {} };
  if (kind === 'furniture' && furnitureById(ref)?.mount === 'wall') { spec.wall = 'n'; spec.y = 1; }
  return spec;
}

// ---- snapping ----
const flushAt = (room, wall, w, d, along) => {
  const [rw, rd] = room.size;
  if (wall === 'n') return [clamp(along, 0, rw - w), 0];
  if (wall === 's') return [clamp(along, 0, rw - w), rd - d];
  if (wall === 'w') return [0, clamp(along, 0, rd - d)];
  return [rw - w, clamp(along, 0, rd - d)];
};
// The wall nearest to a floor cell, and how far it is.
export function nearestWall(room, cell) {
  const [w, d] = room.size, [x, z] = cell;
  const cands = [['n', z], ['s', d - 1 - z], ['w', x], ['e', w - 1 - x]];
  cands.sort((a, b) => a[1] - b[1]);
  return { wall: cands[0][0], dist: cands[0][1] };
}

// Put a floor or rug spec on the cell under the pointer, centred on it and kept inside the room.
// Against-wall pieces swing to the nearest wall instead (their rotation follows).
export function snapFloor(home, spec, cell) {
  const room = spaceOf(home, spec.space);
  if (!room || !cell) return null;
  const out = { ...spec, wall: undefined, y: undefined };
  delete out.wall; delete out.y;
  if (defOf(spec)?.againstWall) {
    const { wall } = nearestWall(room, cell);
    out.rot = BACK_WALL.indexOf(wall);
    const [w, d] = footprintOf(out);
    out.at = flushAt(room, wall, w, d, wall === 'n' || wall === 's' ? cell[0] - Math.floor(w / 2) : cell[1] - Math.floor(d / 2));
    return out;
  }
  const [w, d] = footprintOf(out);
  out.at = [clamp(cell[0] - Math.floor(w / 2), 0, room.size[0] - w), clamp(cell[1] - Math.floor(d / 2), 0, room.size[1] - d)];
  return out;
}

// Put a wall spec on the wall cell under the pointer ({ wall, along, y }), or - when the pointer is only over the floor
// - on the wall nearest to that floor cell at the remembered height.
export function snapWall(home, spec, pick, { y: wallY = 1 } = {}) {
  const room = spaceOf(home, spec.space);
  if (!room) return null;
  let hit = pick?.wall ?? null;
  if (!hit && pick?.cell) {
    const { wall } = nearestWall(room, pick.cell);
    hit = { wall, along: wall === 'n' || wall === 's' ? pick.cell[0] : pick.cell[1], y: wallY };
  }
  if (!hit) return null;
  const [w, h] = furnitureById(spec.ref).footprint, len = wallLength(room, hit.wall);
  return { ...spec, wall: hit.wall, at: [clamp(hit.along - Math.floor((w - 1) / 2), 0, len - w), 0], y: clamp(hit.y - Math.floor((h - 1) / 2), 0, STOREY - h), rot: 0 };
}

// snapToPick(home, spec, pick, { wallY }) -> the spec moved to where the pointer is, or null when the pointer is nowhere useful.
export function snapToPick(home, spec, pick, opts = {}) {
  if (!pick) return null;
  // In a cutaway a wall can obscure the next room's floor.
  if (isWall(spec)) return snapWall(home, { ...spec, space: pick.wallSpace ?? pick.space ?? spec.space }, pick, opts);
  return snapFloor(home, { ...spec, space: pick.space ?? spec.space }, pick.cell);
}

// ---- rotation ----
// A quarter turn about the piece's own centre (kept inside the room). Wall pieces do not rotate.
export function rotated(home, obj, turns = 1) {
  if (isWall(obj)) return obj;
  const room = spaceOf(home, obj.space);
  let cur = { ...obj };
  for (let i = 0; i < ((turns % 4) + 4) % 4; i++) {
    const [w, d] = footprintOf(cur), next = { ...cur, rot: (cur.rot + 1) % 4 }, [nw, nd] = footprintOf(next);
    next.at = [cur.at[0] + Math.floor((w - nw) / 2), cur.at[1] + Math.floor((d - nd) / 2)];
    if (room) next.at = [clamp(next.at[0], 0, room.size[0] - nw), clamp(next.at[1], 0, room.size[1] - nd)];
    cur = next;
  }
  if (room && defOf(cur)?.againstWall) {
    const [w, d] = footprintOf(cur), wall = BACK_WALL[cur.rot];
    cur.at = flushAt(room, wall, w, d, wall === 'n' || wall === 's' ? cur.at[0] : cur.at[1]);
  }
  return cur;
}

// A piece one cell over: floor pieces by (dx, dz), wall pieces along the wall by dx and up by -dz (screen up = higher).
export function nudged(home, obj, dx, dz) {
  const room = spaceOf(home, obj.space);
  if (!room) return obj;
  if (isWall(obj)) {
    const [w, h] = sizeOf(obj), len = wallLength(room, obj.wall);
    return { ...obj, at: [clamp(obj.at[0] + dx, 0, len - w), 0], y: clamp((obj.y ?? 0) - dz, 0, STOREY - h) };
  }
  const [w, d] = sizeOf(obj);
  let at = [clamp(obj.at[0] + dx, 0, room.size[0] - w), clamp(obj.at[1] + dz, 0, room.size[1] - d)];
  if (defOf(obj)?.againstWall) at = flushAt(room, BACK_WALL[obj.rot], w, d, BACK_WALL[obj.rot] === 'n' || BACK_WALL[obj.rot] === 's' ? at[0] : at[1]);
  return { ...obj, at };
}

// ---- validity ----
// The cells in front of doors (one deep, as wide as the door): nothing stands there.
export function doorCells(room) {
  const [w, d] = room.size, out = new Set();
  for (const op of room.openings ?? []) {
    if (op.kind !== 'door') continue;
    for (let a = 0; a < op.width; a++) {
      const c = op.wall === 'n' ? [op.at + a, 0] : op.wall === 's' ? [op.at + a, d - 1] : op.wall === 'w' ? [0, op.at + a] : [w - 1, op.at + a];
      out.add(`${c[0]},${c[1]}`);
    }
  }
  return out;
}
const touchesWallBack = (room, obj) => {
  const [w, d] = footprintOf(obj), wall = BACK_WALL[obj.rot];
  return wall === 'n' ? obj.at[1] === 0 : wall === 's' ? obj.at[1] + d === room.size[1] : wall === 'w' ? obj.at[0] === 0 : obj.at[0] + w === room.size[0];
};

// evaluate(home, candidate, ctx) -> { ok, reason }. candidate: a spec, or an object with the uid of one already in the home
// (a move); ctx: { owned, trophies } as validateHome takes them (omit to skip those checks).
export function evaluate(home, candidate, ctx = {}) {
  const next = clone(home);
  const cand = { ...clone(candidate), uid: candidate.uid ?? GHOST_UID };
  next.objects = next.objects.filter((o) => o.uid !== cand.uid);
  next.objects.push(cand); // last, so an overlap is reported on the candidate and not on the piece it lands on
  const idx = next.objects.length - 1, res = validateHome(next, ctx);
  const mine = res.errors.filter((e) => e.path === `objects[${idx}]` || e.path === 'objects');
  if (mine.length) return { ok: false, reason: sentence(mine[0].message, home) };
  const room = spaceOf(next, cand.space), def = defOf(cand);
  if (room && !fitsRoom(room, def)) return { ok: false, reason: 'Choose an indoor room for this piece' };
  if (room && mountOf(cand) === 'floor') {
    if (def?.againstWall && !touchesWallBack(room, cand)) return { ok: false, reason: `${def.name} stands against a wall` };
    const doors = doorCells(room);
    if (cellsOfFloor(cand).some((c) => doors.has(c))) return { ok: false, reason: 'Keep the doorway clear' };
  }
  return { ok: true, reason: '' };
}
const cellsOfFloor = (obj) => { const [w, d] = footprintOf(obj), out = []; for (let x = 0; x < w; x++) for (let z = 0; z < d; z++) out.push(`${obj.at[0] + x},${obj.at[1] + z}`); return out; };

// "Overlaps sofa-1" -> "Overlaps the Sofa" (a uid is not for people).
export function sentence(message, home) {
  return String(message).replace(/(Overlaps|Duplicate uid) "?([\w-]+)"?/, (m, verb, uid) => {
    const o = home && objectOf(home, uid);
    return o ? `${verb === 'Overlaps' ? 'Overlaps' : verb} the ${nameOf(o).toLowerCase()}` : m;
  }).replace(/^Outside the wall$/, 'Does not fit on the wall here');
}

// The first free spot for a spec, scanning outward from the middle of the room (floor) or along the walls (wall pieces).
// Used by the keyboard (a catalog entry placed without a pointer). Returns a candidate spec or null when the room is full.
export function firstFree(home, spec, ctx = {}) {
  const room = spaceOf(home, spec.space);
  if (!room || !fitsRoom(room, defOf(spec))) return null;
  const [rw, rd] = room.size;
  if (isWall(spec)) {
    for (const wall of ['n', 'w', 'e', 's']) {
      const len = wallLength(room, wall);
      for (let a = 0; a < len; a++) {
        const cand = snapWall(home, spec, { wall: { wall, along: a, y: 1 } });
        if (cand && evaluate(home, cand, ctx).ok) return cand;
      }
    }
    return null;
  }
  const cells = [];
  for (let x = 0; x < rw; x++) for (let z = 0; z < rd; z++) cells.push([x, z]);
  cells.sort((a, b) => Math.hypot(a[0] - (rw - 1) / 2, a[1] - (rd - 1) / 2) - Math.hypot(b[0] - (rw - 1) / 2, b[1] - (rd - 1) / 2));
  for (const c of cells) {
    const cand = snapFloor(home, spec, c);
    if (cand && evaluate(home, cand, ctx).ok) return cand;
  }
  return null;
}

// ---- operations (pure: each returns a new home) ----
export function addObject(home, spec) {
  const next = clone(home), o = clone(spec);
  o.uid = o.uid ?? newUid(next, uidPrefix(o));
  if (o.wall === undefined) delete o.wall;
  if (o.y === undefined) delete o.y;
  next.objects.push(o);
  return next;
}
export function replaceObject(home, uid, obj) {
  const next = clone(home);
  next.objects = next.objects.map((o) => (o.uid === uid ? { ...clone(obj), uid } : o));
  return next;
}
export function removeObject(home, uid) { const next = clone(home); next.objects = next.objects.filter((o) => o.uid !== uid); return next; }
// Only the guestbook lectern stays: a home keeps exactly one.
export function canRemove(obj) {
  const def = defOf(obj);
  return def?.special === 'guestbook' ? { ok: false, reason: 'The guestbook stays in your home; you can move it' } : { ok: true, reason: '' };
}
export function setStyle(home, spaceId, patch) {
  const next = clone(home), s = spaceOf(next, spaceId);
  if (s) s.style = { ...s.style, ...patch };
  return next;
}

// ---- armor stand outfits ----
export const loadoutOf = (obj) => ({ ...(obj?.data?.loadout ?? {}) });
export function setStandLoadout(home, uid, loadout) {
  const next = clone(home), o = objectOf(next, uid);
  if (!o || o.kind !== 'stand') return next;
  const clean = {};
  for (const [slot, id] of Object.entries(loadout)) if (id) clean[slot] = id;
  o.data = { ...(o.data ?? {}), loadout: clean };
  return next;
}

// Counts for the catalog and the limits panel.
export function counts(home) {
  const c = { objects: home.objects.length, stands: 0, trophies: 0, furniture: 0 };
  for (const o of home.objects) c[o.kind === 'stand' ? 'stands' : o.kind === 'trophy' ? 'trophies' : 'furniture']++;
  return c;
}
export { LIMITS, STAND, HOME_VERSION, STOREY };
