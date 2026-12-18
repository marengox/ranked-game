// Player homes: the document format, validation, the default home and automatic trophy placement. Pure, shared by
// the game (home scene, edit mode) and the server (validation of home actions). See estate.js for construction plans.
// OWNER (after the foundation): game-state-ext worker (keep the format; extend it compatibly).
//
// home = {
//   v: 1,
//   spaces: [{ id, kind: 'room', name, level: 0, origin: [x, z], size: [w, d],
//              style: { floor, walls }, openings: [{ wall, at, width, kind: 'door' | 'window', to: spaceId | null }] }],
//   objects: [{ uid, kind: 'furniture' | 'stand' | 'trophy', ref, space, at: [x, z], rot: 0..3,
//               wall?: 'n' | 'e' | 's' | 'w', y?: number, data?: { loadout?: { [slot]: itemId } } }],
// }
// Grid: 1 cell = 1 world unit. Space-local cells; +x east, +z south (toward the default camera). A room's walls stand on
// its edges: 'n' at z = 0, 's' at z = d, 'w' at x = 0, 'e' at x = w. Walls are STOREY cells tall.
// Floor and rug objects: at = the cell of the footprint's min corner after rotation (rot 1 and 3 swap w and d).
// Wall objects: wall + at[0] = the cell along that wall (west to east on n/s, north to south on e/w), y = the height
// cell of its bottom; footprint [w, h] runs along the wall and up. Rotation doesn't apply to wall objects.
// Multiple rooms, storeys (level), gardens and yards all use the same v1 document.
//
// Extensions by game-state-ext (compatible: the format itself is unchanged):
//   sanitizeHome(raw)                 -> a clean copy with only the known fields (the server stores this, never the raw body)
//   settleHome({ home, placed }, earned) -> { home, placed, added }: auto-places earned trophies that were never placed
//   checkHomeSet(raw, { owned, earned, placed, previous }) -> { ok, errors, home, placed }: what the server (and the offline
//                                        fallback) run for a save: sanitize, validateHome with the owner's items and
//                                        trophies, then settle. The same function on both sides.
//   normalizeGuestbookText(text), GUESTBOOK: the guestbook's text rules and limits, for both sides
// "placed" is the list of trophies ever placed in this home (by the server or by the owner). A trophy is auto-placed
// only while it is not in that list, so one the owner put away is never put back; it stays placeable from the
// edit catalog. It is kept beside the home (ranked_v1.game_homes.placed), not inside the document.
// A stricter validateHome check: the height of a wall object must be an integer cell.
import { furnitureById, FLOOR_STYLES, WALL_STYLES } from './furniture.js';
import { trophyById } from './trophies.js';
import { itemById, SLOT_IDS } from './catalog.js';
import { starterRoom, trophyEdge, footprintOf, mountOf, estateError, passageError } from './estate.js';
export { footprintOf, mountOf };

export const HOME_VERSION = 1;
export const STOREY = 3;
export const WALLS = Object.freeze(['n', 'e', 's', 'w']);
export const SPACE_KINDS = Object.freeze(['room', 'garden', 'yard']);
export const STAND = 'armor-stand';
export const LIMITS = Object.freeze({ spaces: 12, objects: 150, stands: 8, minSize: 4, maxSize: 20, uid: 40, guestbookText: 280, name: 40, openings: 40 });
export const GUESTBOOK = Object.freeze({ maxText: LIMITS.guestbookText, perDay: 3, shown: 200 });

const err = (path, message) => ({ path, message });
// Two valid edits can conflict when combined. The pieces are safe to display
// in a private draft, but the owner must repair the layout before saving.
const conflict = (path, message) => ({ path, message, code: 'layout_conflict' });
export const wallLength = (space, wall) => (wall === 'n' || wall === 's' ? space.size[0] : space.size[1]);
// The floor cells a floor/rug object covers, as 'x,z' strings.
export function cellsOf(obj) {
  const [w, d] = footprintOf(obj), out = [];
  for (let x = 0; x < w; x++) for (let z = 0; z < d; z++) out.push(`${obj.at[0] + x},${obj.at[1] + z}`);
  return out;
}
// The wall cells a wall object covers, as 'wall:along,y' strings.
export function wallCellsOf(obj) {
  const [w, h] = furnitureById(obj.ref)?.footprint ?? [1, 1], out = [];
  for (let a = 0; a < w; a++) for (let y = 0; y < h; y++) out.push(`${obj.wall}:${obj.at[0] + a},${(obj.y ?? 0) + y}`);
  return out;
}

// validateHome(home, { owned, trophies }) -> { ok, errors: [{ path, message }] }
//   owned: Set of item ids the owner has (for armor stands); trophies: Set of earned trophy ids. Omit to skip those checks.
export function validateHome(home, ctx = {}) {
  const errors = [];
  if (!home || typeof home !== 'object') return { ok: false, errors: [err('', 'Home must be an object')] };
  if (home.v !== HOME_VERSION) errors.push(err('v', `Unknown home version ${home.v}`));
  const spaces = Array.isArray(home.spaces) ? home.spaces : [], objects = Array.isArray(home.objects) ? home.objects : [];
  if (!spaces.length) errors.push(err('spaces', 'A home needs at least one space'));
  if (spaces.length > LIMITS.spaces) errors.push(err('spaces', `At most ${LIMITS.spaces} spaces`));
  const byId = new Map();
  spaces.forEach((s, i) => {
    const p = `spaces[${i}]`;
    if (typeof s?.id !== 'string' || !s.id || s.id.length > LIMITS.uid) return errors.push(err(p, 'Bad space id'));
    if (byId.has(s.id)) errors.push(err(p, `Duplicate space id "${s.id}"`));
    byId.set(s.id, s);
    if (!SPACE_KINDS.includes(s.kind)) errors.push(err(p, `Unknown space kind "${s.kind}"`));
    if (!Number.isInteger(s.level) || s.level < 0) errors.push(err(p, 'Bad level'));
    const [w, d] = s.size ?? [];
    if (![w, d].every((n) => Number.isInteger(n) && n >= LIMITS.minSize && n <= LIMITS.maxSize)) errors.push(err(p, `Size must be ${LIMITS.minSize}..${LIMITS.maxSize} cells each way`));
    if (!Array.isArray(s.origin) || !s.origin.every(Number.isInteger)) errors.push(err(p, 'Bad origin'));
    if (!FLOOR_STYLES.some((x) => x.id === s.style?.floor)) errors.push(err(p, `Unknown floor style "${s.style?.floor}"`));
    if (s.kind === 'room' && !WALL_STYLES.some((x) => x.id === s.style?.walls)) errors.push(err(p, `Unknown wall style "${s.style?.walls}"`));
    for (const [j, o] of (s.openings ?? []).entries()) {
      if (!WALLS.includes(o.wall) || !['door', 'window'].includes(o.kind) || !Number.isInteger(o.at) || !Number.isInteger(o.width) || o.width < 1 || o.at < 0 || o.at + o.width > wallLength(s, o.wall)) errors.push(err(`${p}.openings[${j}]`, 'Bad opening'));
    }
  });
  if (objects.length > LIMITS.objects) errors.push(conflict('objects', `At most ${LIMITS.objects} objects`));
  const uids = new Set(), floor = new Map(), rugs = new Map(), walls = new Map(), trophiesPlaced = new Set();
  let stands = 0, guestbooks = 0;
  objects.forEach((o, i) => {
    const p = `objects[${i}]`;
    if (typeof o?.uid !== 'string' || !o.uid || o.uid.length > LIMITS.uid) return errors.push(err(p, 'Bad uid'));
    if (uids.has(o.uid)) errors.push(err(p, `Duplicate uid "${o.uid}"`));
    uids.add(o.uid);
    const s = byId.get(o.space);
    if (!s) return errors.push(err(p, `Unknown space "${o.space}"`));
    if (o.kind === 'furniture') { const fdef = furnitureById(o.ref); if (!fdef) return errors.push(err(p, `Unknown furniture "${o.ref}"`)); if (fdef.hallOnly && !ctx.allowHallOnly) return errors.push(err(p, `Furniture "${o.ref}" is only for shared halls`)); if (fdef.special === 'guestbook') guestbooks++; }
    else if (o.kind === 'stand') { if (o.ref !== STAND) return errors.push(err(p, `Unknown stand "${o.ref}"`)); stands++; }
    else if (o.kind === 'trophy') {
      if (!trophyById(o.ref)) return errors.push(err(p, `Unknown trophy "${o.ref}"`));
      if (trophiesPlaced.has(o.ref)) errors.push(conflict(p, `Trophy "${o.ref}" placed twice`));
      trophiesPlaced.add(o.ref);
      if (ctx.trophies && !ctx.trophies.has(o.ref)) errors.push(err(p, `Trophy "${o.ref}" not earned`));
    } else return errors.push(err(p, `Unknown object kind "${o.kind}"`));
    if (!Array.isArray(o.at) || !o.at.every(Number.isInteger)) return errors.push(err(p, 'Bad position'));
    const mount = mountOf(o);
    if (mount === 'wall') {
      if (!WALLS.includes(o.wall)) return errors.push(err(p, 'Wall objects need a wall'));
      const [w, h] = furnitureById(o.ref).footprint, y = o.y ?? 0;
      if (!Number.isInteger(y) || o.at[0] < 0 || o.at[0] + w > wallLength(s, o.wall) || y < 0 || y + h > STOREY) return errors.push(err(p, 'Outside the wall'));
      for (const op of s.openings ?? []) if (op.wall === o.wall && o.at[0] < op.at + op.width && op.at < o.at[0] + w) errors.push({ ...err(p, 'Over a door or window'), code: 'blocked_access' });
      for (const c of wallCellsOf(o)) { const k = `${s.id}|${c}`; if (walls.has(k)) errors.push(conflict(p, `Overlaps ${walls.get(k)}`)); walls.set(k, o.uid); }
    } else {
      if (![0, 1, 2, 3].includes(o.rot)) errors.push(err(p, 'Rotation must be 0..3'));
      const [w, d] = footprintOf(o);
      if (o.at[0] < 0 || o.at[1] < 0 || o.at[0] + w > s.size[0] || o.at[1] + d > s.size[1]) return errors.push(err(p, 'Outside the room'));
      const layer = mount === 'rug' ? rugs : floor;
      for (const c of cellsOf(o)) { const k = `${s.id}|${c}`; if (layer.has(k)) errors.push(conflict(p, `Overlaps ${layer.get(k)}`)); layer.set(k, o.uid); }
    }
    if (o.kind === 'stand') {
      const l = o.data?.loadout ?? {};
      for (const [slot, id] of Object.entries(l)) {
        if (!SLOT_IDS.includes(slot) || slot === 'aura' || slot === 'hair') { errors.push(err(p, `Bad stand slot "${slot}"`)); continue; }
        if (id === null) continue;
        if (itemById(id)?.slot !== slot) errors.push(err(p, `"${id}" does not go in ${slot}`));
        else if (ctx.owned && !ctx.owned.has(id)) errors.push(err(p, `"${id}" is not owned`));
      }
    }
  });
  if (stands > LIMITS.stands) errors.push(conflict('objects', `At most ${LIMITS.stands} armor stands`));
  if (guestbooks > 1) errors.push(conflict('objects', 'Only one guestbook'));
  if (!errors.length) {
    const blocked = passageError(home);
    if (blocked) errors.push(blocked);
  }
  return { ok: errors.length === 0, errors };
}

// The home every player starts with: one room, a few basics, the guestbook by the door, one armor stand.
export function defaultHome() {
  const o = (uid, kind, ref, at, rot = 0, extra = {}) => ({ uid, kind, ref, space: 'main', at, rot, ...extra });
  return {
    v: HOME_VERSION,
    spaces: [starterRoom()],
    objects: [
      o('bed', 'furniture', 'single-bed', [0, 0]),
      o('side-table', 'furniture', 'side-table', [1, 0]),
      o('fireplace', 'furniture', 'fireplace', [4, 0]),
      o('stand-1', 'stand', STAND, [8, 0], 0, { data: { loadout: {} } }),
      o('rug', 'furniture', 'rug-round', [4, 3]),
      o('armchair', 'furniture', 'armchair', [7, 3], 3),
      o('table', 'furniture', 'round-table', [8, 4]),
      o('chair', 'furniture', 'wooden-chair', [8, 5]),
      o('lamp', 'furniture', 'floor-lamp', [9, 0]),
      o('plant', 'furniture', 'potted-plant', [9, 7]),
      o('guestbook', 'furniture', 'guestbook-lectern', [3, 6]),
      o('painting', 'furniture', 'painting', [1, 0], 0, { wall: 'n', y: 1 }),
      o('window', 'furniture', 'window', [3, 0], 0, { wall: 'w', y: 1 }),
    ],
  };
}

// autoPlaceTrophies(home, earnedTrophyIds) -> { home, placed: [ids] }: puts every earned trophy that isn't in the home on
// the first free floor cell, walking the first room's edge cells (keeping door fronts clear). Pure; never moves anything.
export function autoPlaceTrophies(home, earned = []) {
  const out = structuredClone(home), have = new Set(out.objects.filter((o) => o.kind === 'trophy').map((o) => o.ref));
  const room = out.spaces.find((s) => s.kind === 'room') ?? out.spaces[0], placed = [];
  if (!room) return { home: out, placed };
  const [w, d] = room.size, taken = new Set();
  for (const o of out.objects) if (o.space === room.id && mountOf(o) === 'floor') for (const c of cellsOf(o)) taken.add(c);
  for (const op of room.openings ?? []) if (op.kind === 'door') for (let a = 0; a < op.width; a++) {
    const c = op.wall === 'n' ? [op.at + a, 0] : op.wall === 's' ? [op.at + a, d - 1] : op.wall === 'w' ? [0, op.at + a] : [w - 1, op.at + a];
    taken.add(`${c[0]},${c[1]}`);
  }
  const edge = trophyEdge(room);
  let n = 0;
  for (const id of earned) {
    if (have.has(id) || !trophyById(id)) continue;
    if (out.objects.length >= LIMITS.objects) break;
    const spot = edge.find(([x, z]) => {
      if (taken.has(`${x},${z}`)) return false;
      // Settlement runs after validation (and on its own for new grants).
      // A free edge cell can be the last path between two rooms.
      const candidate = { kind: 'trophy', ref: id, space: room.id, at: [x, z] };
      return !passageError({ ...out, objects: [...out.objects, candidate] });
    });
    if (!spot) break;
    taken.add(`${spot[0]},${spot[1]}`);
    let uid; do uid = `trophy-${++n}`; while (out.objects.some((o) => o.uid === uid));
    out.objects.push({ uid, kind: 'trophy', ref: id, space: room.id, at: spot, rot: 0 });
    placed.push(id);
  }
  return { home: out, placed };
}

// ---- game-state-ext: sanitizing, settling and saving ----
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const pair = (v) => (Array.isArray(v) ? v.slice(0, 2) : v);

// sanitizeHome(raw) -> a copy with only the known fields (unknown fields, and anything bulky hiding in them, are dropped).
// It never throws and never repairs a wrong value: validateHome still sees it and rejects. Lists are cut one past their
// limit so the limit error shows without walking a huge array.
export function sanitizeHome(raw) {
  return cleanHome(raw, LIMITS.objects);
}

// A merge can exceed the publication limit by more than one piece. Only
// validated private checkpoints may keep the full list for repair.
export function recoverHomeDraft(raw) {
  if (!Array.isArray(raw?.objects)) return null;
  const { errors } = validateHome(raw);
  if (errors.some(e => e.code !== 'layout_conflict' && e.code !== 'blocked_access')) return null;
  return cleanHome(raw, raw.objects.length);
}

function cleanHome(raw, maxObjects) {
  if (!isObj(raw)) return raw;
  const list = (v, max) => (Array.isArray(v) ? v.slice(0, max + 1) : []);
  return {
    v: raw.v,
    spaces: list(raw.spaces, LIMITS.spaces).map((s) => {
      if (!isObj(s)) return {};
      return {
        id: s.id, kind: s.kind, name: typeof s.name === 'string' ? s.name.slice(0, LIMITS.name) : 'Room', level: s.level,
        origin: pair(s.origin), size: pair(s.size), style: { floor: s.style?.floor, walls: s.style?.walls },
        openings: list(s.openings, LIMITS.openings).map((o) => (isObj(o) ? { wall: o.wall, at: o.at, width: o.width, kind: o.kind, to: typeof o.to === 'string' ? o.to.slice(0, LIMITS.uid) : null } : {})),
      };
    }),
    objects: list(raw.objects, maxObjects).map((o) => {
      if (!isObj(o)) return {};
      const out = { uid: o.uid, kind: o.kind, ref: o.ref, space: o.space, at: pair(o.at), rot: o.rot };
      if (o.wall !== undefined) out.wall = o.wall;
      if (o.y !== undefined) out.y = o.y;
      if (o.kind === 'stand') {
        const loadout = {};
        if (isObj(o.data?.loadout)) for (const [slot, id] of Object.entries(o.data.loadout)) if (id === null || typeof id === 'string') loadout[slot] = id;
        out.data = { loadout };
      }
      return out;
    }),
  };
}

// settleHome({ home, placed }, earned) -> { home, placed, added }. placed: trophies ever placed here. Every earned trophy
// that is neither in the home nor in placed is put on a free cell (autoPlaceTrophies) and added to placed; a trophy
// the owner took out stays in placed, so it is not put back.
export function settleHome({ home, placed = [] }, earned = []) {
  const ever = new Set([...placed, ...home.objects.filter((o) => o.kind === 'trophy').map((o) => o.ref)]);
  const result = autoPlaceTrophies(home, earned.filter((id) => !ever.has(id)));
  for (const id of result.placed) ever.add(id);
  return { home: result.home, placed: [...ever], added: result.placed };
}

// checkHomeSet(raw, { owned: Set, earned: [trophy ids], placed: [trophy ids] }) -> { ok, errors, home, placed }
// (owned or earned left out: that part is not checked, which is all a client without the owner's items can do)
// A save: the owner's whole document, sanitized and validated against their items and earned trophies, then settled
// (a trophy earned since the owner's last look is placed; one they put away is not).
// previous is the owner's trusted stored document, never part of raw.
export function checkHomeSet(raw, { owned, earned, placed = [], previous } = {}) {
  const clean = sanitizeHome(raw);
  let result;
  try { result = validateHome(clean, { owned, trophies: earned && new Set(earned) }); } catch { result = { ok: false, errors: [err('', 'That is not a valid home')] }; }
  if (!result.ok) return { ok: false, errors: result.errors, home: null, placed };
  if (owned || previous) {
    const reason = estateError(clean, owned, previous);
    if (reason) return { ok: false, errors: [err('spaces', reason)], home: null, placed };
  }
  const settled = settleHome({ home: clean, placed }, earned ?? []);
  return { ok: true, errors: [], home: settled.home, placed: settled.placed };
}
// "Overlaps bed (objects[3]); Outside the room (objects[7])": the errors as one readable sentence.
export const describeHomeErrors = (errors) => {
  const shown = errors.slice(0, 3).map((e) => (e.path ? e.message + ' (' + e.path + ')' : e.message)).join('; ');
  return errors.length > 3 ? shown + '; and ' + (errors.length - 3) + ' more' : shown;
};

// normalizeGuestbookText(text) -> the text to store: control characters dropped (new lines kept, at most one blank line),
// trimmed, 1..280 characters. Throws Error (with .code 'bad_text') otherwise.
export function normalizeGuestbookText(text) {
  const fail = (message) => Object.assign(new Error(message), { code: 'bad_text' });
  if (typeof text !== 'string') throw fail('Write something to sign the guestbook');
  const clean = text.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000B-\u001F\u007F\u2028\u2029]/g, '').replace(/\n{3,}/g, '\n\n').trim();
  if (!clean) throw fail('Write something to sign the guestbook');
  if ([...clean].length > GUESTBOOK.maxText) throw fail('Keep it to ' + GUESTBOOK.maxText + ' characters');
  return clean;
}
