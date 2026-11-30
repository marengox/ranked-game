// The home's floor plan as numbers: where objects stand in the world, which cells can be walked on, walls, doors and
// seats, A* paths and circle-vs-box collision. Pure (no DOM, no three.js), so it is tested in node (test/home-world.test.js).
// OWNER: home-world worker.
//
// World coordinates: 1 cell = 1 unit, +x east, +z south, +y up. A space's cell (x, z) is the world cell
// (origin[0] + x, origin[1] + z) at height level * STOREY. All "cell" arguments below are WORLD cells unless a function says
// "local". Rotation: rot r turns an object r * 90 degrees about +y (three.js), a model faces +z at rot 0, so rot 3 faces west.
import { STOREY, footprintOf, mountOf } from '../game/home.js';
import { furnitureById } from '../game/furniture.js';

export const PLAYER_RADIUS = 0.24;
export const WALL_THICK = 0.3; // collision thickness of a wall, outside the room
const WALL_YAW = { n: 0, s: Math.PI, w: Math.PI / 2, e: -Math.PI / 2 };
const OUT = { n: [0, -1], s: [0, 1], w: [-1, 0], e: [1, 0] };
const keyOf = (level, x, z) => `${level}|${x},${z}`;

export const levelY = (level) => level * STOREY;
export const wallOut = (wall) => OUT[wall];
export const wallYaw = (wall) => WALL_YAW[wall];

// Placement of one object in the world: { x, y, z, yaw, w, d } for floor and rug pieces (centre of the footprint, w and d
// after rotation) or { x, y, z, yaw, wall, along, w, h } for wall pieces (the point on the wall plane, centred along the wall).
export function placementOf(home, obj) {
  const space = home.spaces.find((s) => s.id === obj.space);
  if (!space) return null;
  const [ox, oz] = space.origin, base = levelY(space.level);
  if (mountOf(obj) === 'wall') {
    const [w, h] = furnitureById(obj.ref)?.footprint ?? [1, 1], c = obj.at[0] + w / 2, [sw, sd] = space.size;
    const p = obj.wall === 'n' ? [ox + c, oz] : obj.wall === 's' ? [ox + c, oz + sd] : obj.wall === 'w' ? [ox, oz + c] : [ox + sw, oz + c];
    return { x: p[0], y: base + (obj.y ?? 0), z: p[1], yaw: WALL_YAW[obj.wall], wall: obj.wall, along: obj.at[0], w, h, level: space.level };
  }
  const [w, d] = footprintOf(obj);
  return { x: ox + obj.at[0] + w / 2, y: base, z: oz + obj.at[1] + d / 2, yaw: (obj.rot ?? 0) * Math.PI / 2, w, d, level: space.level };
}

// World position and heading of a point given in an object's model space (voxels, centred on the footprint, +z forward).
export function modelToWorld(place, at, voxel = 1 / 32) {
  const c = Math.cos(place.yaw), s = Math.sin(place.yaw), x = at[0] * voxel, z = at[2] * voxel;
  return { x: place.x + x * c + z * s, y: place.y + at[1] * voxel, z: place.z - x * s + z * c };
}

// ---- navigation ----
// buildNav(home, { extra: [{ level, x, z, r }] }) -> nav. extra: other characters, treated as small blocked discs for paths.
export function buildNav(home, { extra = [] } = {}) {
  const spaces = home.spaces.map((s) => ({ ...s, x0: s.origin[0], z0: s.origin[1], x1: s.origin[0] + s.size[0], z1: s.origin[1] + s.size[1] }));
  const cellSpace = new Map(), blockedCells = new Map(), boxes = [], doors = [], openEdges = new Set();
  for (const s of spaces) for (let x = s.x0; x < s.x1; x++) for (let z = s.z0; z < s.z1; z++) cellSpace.set(keyOf(s.level, x, z), s);
  // floor objects block their footprint (rugs do not)
  for (const o of home.objects) {
    if (mountOf(o) !== 'floor') continue;
    const p = placementOf(home, o);
    if (!p) continue;
    const cx = Math.round(p.x - p.w / 2), cz = Math.round(p.z - p.d / 2);
    for (let x = 0; x < p.w; x++) for (let z = 0; z < p.d; z++) {
      blockedCells.set(keyOf(p.level, cx + x, cz + z), o.uid);
      boxes.push({ level: p.level, x0: cx + x, z0: cz + z, x1: cx + x + 1, z1: cz + z + 1, kind: 'object', uid: o.uid });
    }
  }
  // walls: boxes outside the room, split at doors (windows keep their wall: they have a sill)
  for (const s of spaces) {
    if (s.kind !== 'room') continue;
    for (const wall of ['n', 's', 'w', 'e']) {
      const horizontal = wall === 'n' || wall === 's', len = horizontal ? s.size[0] : s.size[1];
      const gaps = (s.openings ?? []).filter((o) => o.wall === wall && o.kind === 'door').sort((a, b) => a.at - b.at);
      const spans = [];
      let from = 0;
      for (const g of gaps) { if (g.at > from) spans.push([from, g.at]); from = Math.max(from, g.at + g.width); }
      if (from < len) spans.push([from, len]);
      for (const [a, b] of spans) {
        const ext = (a === 0 ? WALL_THICK : 0), ext2 = (b === len ? WALL_THICK : 0);
        if (horizontal) {
          const z = wall === 'n' ? s.z0 - WALL_THICK : s.z1;
          boxes.push({ level: s.level, x0: s.x0 + a - (horizontal ? ext : 0), x1: s.x0 + b + ext2, z0: z, z1: z + WALL_THICK, kind: 'wall' });
        } else {
          const x = wall === 'w' ? s.x0 - WALL_THICK : s.x1;
          boxes.push({ level: s.level, x0: x, x1: x + WALL_THICK, z0: s.z0 + a, z1: s.z0 + b, kind: 'wall' });
        }
      }
      for (const g of gaps) {
        const out = OUT[wall], cells = [];
        for (let i = 0; i < g.width; i++) {
          const cx = horizontal ? s.x0 + g.at + i : wall === 'w' ? s.x0 : s.x1 - 1, cz = horizontal ? (wall === 'n' ? s.z0 : s.z1 - 1) : s.z0 + g.at + i;
          cells.push([cx, cz]);
          const nx = cx + out[0], nz = cz + out[1];
          if (cellSpace.has(keyOf(s.level, nx, nz))) { openEdges.add(`${keyOf(s.level, cx, cz)}>${nx},${nz}`); openEdges.add(`${keyOf(s.level, nx, nz)}>${cx},${cz}`); }
        }
        doors.push({ space: s.id, level: s.level, wall, at: g.at, width: g.width, to: g.to ?? null, cells, out });
      }
    }
  }
  const extraBlocked = new Set(extra.map((e) => keyOf(e.level ?? 0, Math.floor(e.x), Math.floor(e.z))));
  const nav = {
    spaces, boxes, doors,
    spaceAt: (level, cx, cz) => cellSpace.get(keyOf(level, cx, cz)) ?? null,
    objectAt: (level, cx, cz) => blockedCells.get(keyOf(level, cx, cz)) ?? null,
    // A cell you can stand on: inside a space and not under a floor object (or a parked character).
    free: (level, cx, cz) => cellSpace.has(keyOf(level, cx, cz)) && !blockedCells.has(keyOf(level, cx, cz)) && !extraBlocked.has(keyOf(level, cx, cz)),
    // Can you step from cell (cx, cz) to its orthogonal neighbour? Cells of different spaces connect only through a door.
    stepOk(level, cx, cz, dx, dz) {
      const a = cellSpace.get(keyOf(level, cx, cz)), b = cellSpace.get(keyOf(level, cx + dx, cz + dz));
      if (!a || !b) return false;
      return a === b || openEdges.has(`${keyOf(level, cx, cz)}>${cx + dx},${cz + dz}`);
    },
    // Is the disc (x, z, r) clear of every blocked box on this level? ignore: a uid to treat as walkable (a seat being approached)
    clear(level, x, z, r = PLAYER_RADIUS, ignore = null) {
      for (const b of boxes) {
        if (b.level !== level || (ignore && b.uid === ignore)) continue;
        const qx = Math.max(b.x0, Math.min(x, b.x1)), qz = Math.max(b.z0, Math.min(z, b.z1));
        if ((x - qx) ** 2 + (z - qz) ** 2 < r * r - 1e-9) return false;
      }
      return true;
    },
  };
  return nav;
}

// Slide a disc by (dx, dz): the full move, else along x, else along z. Returns the new position (never inside a blocked box
// unless it started inside one).
export function moveDisc(nav, level, pos, dx, dz, r = PLAYER_RADIUS, ignore = null) {
  if (nav.clear(level, pos.x + dx, pos.z + dz, r, ignore)) return { x: pos.x + dx, z: pos.z + dz, hit: false };
  if (dx && nav.clear(level, pos.x + dx, pos.z, r, ignore)) return { x: pos.x + dx, z: pos.z, hit: true };
  if (dz && nav.clear(level, pos.x, pos.z + dz, r, ignore)) return { x: pos.x, z: pos.z + dz, hit: true };
  return { x: pos.x, z: pos.z, hit: true };
}

// The nearest free cell centre to (x, z) on a level, or null: used to put someone down after an edit.
export function nearestFree(nav, level, x, z, max = 12) {
  const cx = Math.floor(x), cz = Math.floor(z);
  for (let rad = 0; rad <= max; rad++) {
    let best = null, bd = Infinity;
    for (let i = -rad; i <= rad; i++) for (let j = -rad; j <= rad; j++) {
      if (Math.max(Math.abs(i), Math.abs(j)) !== rad || !nav.free(level, cx + i, cz + j)) continue;
      const d = (cx + i + 0.5 - x) ** 2 + (cz + j + 0.5 - z) ** 2;
      if (d < bd && nav.clear(level, cx + i + 0.5, cz + j + 0.5)) { bd = d; best = { x: cx + i + 0.5, z: cz + j + 0.5 }; }
    }
    if (best) return best;
  }
  return null;
}

class Heap {
  constructor() { this.a = []; }
  get size() { return this.a.length; }
  push(n) { const a = this.a; a.push(n); let i = a.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (a[p].f <= a[i].f) break; [a[p], a[i]] = [a[i], a[p]]; i = p; } }
  pop() {
    const a = this.a, top = a[0], last = a.pop();
    if (a.length) { a[0] = last; let i = 0; for (;;) { let m = i; const l = 2 * i + 1, r = l + 1; if (l < a.length && a[l].f < a[m].f) m = l; if (r < a.length && a[r].f < a[m].f) m = r; if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m; } }
    return top;
  }
}

// A* over cells with 8 neighbours (no corner cutting), then straightened by line of sight with the disc's radius.
// from: { x, z } world position; goal: [cx, cz] a free cell. -> [{ x, z }, ...] (cell centres, the last is the goal's centre)
// or null. The first waypoint is the first place to walk to (not the start).
export function findPath(nav, level, from, goal, { radius = PLAYER_RADIUS, ignore = null } = {}) {
  let sx = Math.floor(from.x), sz = Math.floor(from.z);
  if (!nav.free(level, goal[0], goal[1])) return null;
  const startFree = nav.free(level, sx, sz);
  if (!startFree) { const n = nearestFree(nav, level, from.x, from.z, 3); if (!n) return null; sx = Math.floor(n.x); sz = Math.floor(n.z); }
  if (sx === goal[0] && sz === goal[1]) return [{ x: goal[0] + 0.5, z: goal[1] + 0.5 }];
  const open = new Heap(), best = new Map(), came = new Map(), id = (x, z) => `${x},${z}`;
  const h = (x, z) => { const dx = Math.abs(x - goal[0]), dz = Math.abs(z - goal[1]); return dx + dz + (Math.SQRT2 - 2) * Math.min(dx, dz); };
  open.push({ x: sx, z: sz, g: 0, f: h(sx, sz) });
  best.set(id(sx, sz), 0);
  let found = false, guard = 0;
  while (open.size && guard++ < 20000) {
    const n = open.pop();
    if (n.g > (best.get(id(n.x, n.z)) ?? Infinity)) continue;
    if (n.x === goal[0] && n.z === goal[1]) { found = true; break; }
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      if (!dx && !dz) continue;
      const nx = n.x + dx, nz = n.z + dz;
      if (!nav.free(level, nx, nz)) continue;
      if (dx && dz) { // diagonal: both orthogonal steps must work, or the corner would be cut
        if (!nav.free(level, n.x + dx, n.z) || !nav.free(level, n.x, n.z + dz) || !nav.stepOk(level, n.x, n.z, dx, 0) || !nav.stepOk(level, n.x, n.z, 0, dz)
          || !nav.stepOk(level, n.x + dx, n.z, 0, dz) || !nav.stepOk(level, n.x, n.z + dz, dx, 0)) continue;
      } else if (!nav.stepOk(level, n.x, n.z, dx, dz)) continue;
      const g = n.g + (dx && dz ? Math.SQRT2 : 1);
      if (g < (best.get(id(nx, nz)) ?? Infinity)) { best.set(id(nx, nz), g); came.set(id(nx, nz), n); open.push({ x: nx, z: nz, g, f: g + h(nx, nz) }); }
    }
  }
  if (!found) return null;
  const cells = [];
  for (let n = { x: goal[0], z: goal[1] }; n; n = came.get(id(n.x, n.z))) cells.push({ x: n.x + 0.5, z: n.z + 0.5 });
  cells.reverse(); // starts at the start cell
  // string pulling: from the current point jump to the farthest waypoint that can be walked straight, across the same space
  const out = [], pt = { x: from.x, z: from.z };
  let i = 0;
  while (i < cells.length - 1) {
    let j = cells.length - 1;
    while (j > i + 1 && !lineClear(nav, level, pt, cells[j], radius, ignore)) j--;
    if (j === i + 1 && !lineClear(nav, level, pt, cells[j], radius, ignore)) j = i + 1;
    out.push(cells[j]); pt.x = cells[j].x; pt.z = cells[j].z; i = j;
  }
  return out.length ? out : [cells[cells.length - 1]];
}

// Can a disc walk the straight segment a -> b? (also stays inside spaces, and does not cross a wall between spaces)
export function lineClear(nav, level, a, b, r = PLAYER_RADIUS, ignore = null) {
  const len = Math.hypot(b.x - a.x, b.z - a.z), steps = Math.max(1, Math.ceil(len / 0.12));
  let last = [Math.floor(a.x), Math.floor(a.z)];
  for (let i = 1; i <= steps; i++) {
    const x = a.x + (b.x - a.x) * i / steps, z = a.z + (b.z - a.z) * i / steps;
    if (!nav.clear(level, x, z, r, ignore)) return false;
    const c = [Math.floor(x), Math.floor(z)];
    if (c[0] !== last[0] || c[1] !== last[1]) {
      if (!nav.free(level, c[0], c[1])) return false;
      const sa = nav.spaceAt(level, last[0], last[1]), sb = nav.spaceAt(level, c[0], c[1]);
      if (sa !== sb && !(c[0] === last[0] || c[1] === last[1] ? nav.stepOk(level, last[0], last[1], c[0] - last[0], c[1] - last[1]) : false)) return false;
      last = c;
    }
  }
  return true;
}

// ---- seats ----
// seatsOf(home, artSeat(ref) -> seat spec | null) -> [{ uid, space, level, x, y, z, yaw, approach: [cx, cz] | null, key }]
// A seat spec is { at: [x, y, z] (voxels in the model's space, centred on the footprint), facing: radians } as in the art
// contract; a piece without art, or without a seat in its art, sits at the middle of the footprint, seat surface 16 voxels up (hips at 20). A spec
// may also be an array (a sofa seats two). yaw is the way the sitter faces; approach is the free neighbour cell in front
// of the seat (where you stand to sit down and get up).
export function seatsOf(home, artSeat = () => null, voxel = 1 / 32) {
  const nav = buildNav(home), out = [];
  for (const o of home.objects) {
    const def = o.kind === 'furniture' ? furnitureById(o.ref) : null;
    if (!def?.seat) continue;
    const place = placementOf(home, o);
    if (!place) continue;
    const art = artSeat(o.ref), specs = Array.isArray(art) ? art : [art ?? { at: [0, 20, 0], facing: 0 }];
    specs.forEach((spec, i) => {
      const p = modelToWorld(place, spec.at, voxel), yaw = place.yaw + (spec.facing ?? 0);
      const fx = Math.sin(yaw), fz = Math.cos(yaw), own = new Set();
      const c0 = Math.round(place.x - place.w / 2), z0 = Math.round(place.z - place.d / 2);
      for (let x = 0; x < place.w; x++) for (let z = 0; z < place.d; z++) own.add(`${c0 + x},${z0 + z}`);
      // candidate approach cells: in front first, then the other neighbours, then anything around the footprint
      const sx = Math.floor(p.x), sz = Math.floor(p.z);
      const cands = [[Math.round(fx), Math.round(fz)], [Math.round(-fz), Math.round(fx)], [Math.round(fz), Math.round(-fx)], [-Math.round(fx), -Math.round(fz)]];
      let approach = null;
      for (const [dx, dz] of cands) {
        let cx = sx + dx, cz = sz + dz;
        if (own.has(`${cx},${cz}`)) { cx += dx; cz += dz; }
        if (nav.free(place.level, cx, cz)) { approach = [cx, cz]; break; }
      }
      out.push({ uid: o.uid, key: `${o.uid}#${i}`, space: o.space, level: place.level, x: p.x, y: p.y, z: p.z, yaw, approach });
    });
  }
  return out;
}

// A good place for the owner to wait when someone visits: a seat if there is one, else a free cell near the middle of the
// room that is not in front of the door. -> { x, z, yaw, seat? }
export function ownerSpot(home, seats) {
  const seat = seats.find((s) => s.approach);
  if (seat) return { x: seat.x, z: seat.z, y: seat.y, yaw: seat.yaw, seat };
  const nav = buildNav(home), room = nav.spaces.find((s) => s.kind === 'room') ?? nav.spaces[0];
  if (!room) return null;
  const cx = (room.x0 + room.x1) / 2, cz = (room.z0 + room.z1) / 2;
  const doors = nav.doors.flatMap((d) => d.cells);
  let best = null, bd = Infinity;
  for (let x = room.x0; x < room.x1; x++) for (let z = room.z0; z < room.z1; z++) {
    if (!nav.free(room.level, x, z) || doors.some(([dx, dz]) => Math.abs(dx - x) + Math.abs(dz - z) < 3)) continue;
    const d = (x + 0.5 - cx) ** 2 + (z + 0.5 - cz) ** 2;
    if (d < bd) { bd = d; best = { x: x + 0.5, z: z + 0.5, yaw: 0 }; }
  }
  return best;
}

// Where you arrive: just inside the first door (the middle of the doorway), facing into the room.
export function spawnOf(home) {
  const nav = buildNav(home), door = nav.doors.find((d) => d.to === null) ?? nav.doors[0];
  if (door) {
    const mid = door.cells[Math.floor(door.cells.length / 2)], inward = [-door.out[0], -door.out[1]];
    let cx = mid[0], cz = mid[1];
    for (let k = 0; k < 4 && !nav.free(door.level, cx, cz); k++) { cx += inward[0]; cz += inward[1]; }
    return { x: cx + 0.5 + (door.cells.length % 2 === 0 ? -0.5 : 0) * Math.abs(door.out[1]), z: cz + 0.5 + (door.cells.length % 2 === 0 ? -0.5 : 0) * Math.abs(door.out[0]), yaw: Math.atan2(inward[0], inward[1]), level: door.level };
  }
  const room = nav.spaces[0], n = nearestFree(nav, room.level, (room.x0 + room.x1) / 2, (room.z0 + room.z1) / 2);
  return { ...(n ?? { x: room.x0 + 0.5, z: room.z0 + 0.5 }), yaw: 0, level: room.level };
}

// Picking maths on plain vectors: the point where a ray meets a horizontal plane y = h, or null.
export function rayPlaneY(origin, dir, h) {
  if (Math.abs(dir.y) < 1e-9) return null;
  const t = (h - origin.y) / dir.y;
  return t > 0 ? { x: origin.x + dir.x * t, y: h, z: origin.z + dir.z * t, t } : null;
}

// The wall cell (and which wall) a ray hits on the inner face of a room's walls, nearest first: { space, wall, along, y, t } | null.
// Walls the camera is outside of (cut away) are skipped: camera = { x, z } of the ray origin.
export function rayWall(home, origin, dir, { spaceIds = null } = {}) {
  let best = null;
  for (const s of home.spaces) {
    if (s.kind !== 'room' || (spaceIds && !spaceIds.includes(s.id))) continue;
    const [ox, oz] = s.origin, [w, d] = s.size, base = levelY(s.level);
    for (const wall of ['n', 's', 'w', 'e']) {
      const horizontal = wall === 'n' || wall === 's';
      const plane = wall === 'n' ? oz : wall === 's' ? oz + d : wall === 'w' ? ox : ox + w;
      const o = horizontal ? origin.z : origin.x, dv = horizontal ? dir.z : dir.x;
      const inside = wall === 'n' || wall === 'w' ? o > plane : o < plane; // the camera is on the room side of this wall
      if (!inside || Math.abs(dv) < 1e-9) continue;
      const t = (plane - o) / dv;
      if (t <= 0) continue;
      const hx = origin.x + dir.x * t, hy = origin.y + dir.y * t, hz = origin.z + dir.z * t;
      const along = horizontal ? hx - ox : hz - oz, y = hy - base;
      if (along < 0 || along >= (horizontal ? w : d) || y < 0 || y >= STOREY) continue;
      if (!best || t < best.t) best = { space: s.id, wall, along: Math.floor(along), y: Math.floor(y), t };
    }
  }
  return best;
}

// Which space's floor cell (local cell) a world point is over, or null.
export function cellAt(home, x, z, level = null) {
  for (const s of home.spaces) {
    if (level !== null && s.level !== level) continue;
    const lx = Math.floor(x - s.origin[0]), lz = Math.floor(z - s.origin[1]);
    if (lx >= 0 && lz >= 0 && lx < s.size[0] && lz < s.size[1]) return { space: s.id, cell: [lx, lz] };
  }
  return null;
}
