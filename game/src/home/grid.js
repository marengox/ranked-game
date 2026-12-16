// Navigation, movement and picking on the same floor plan used by Home presence.
import { STOREY } from '../game/home.js';
import { MinHeap } from '../game/min-heap.js';
import { buildNav, levelY, PLAYER_RADIUS } from '../game/home-layout.js';
export { buildNav, levelY, PLAYER_RADIUS, WALL_THICK, wallOut, wallYaw, placementOf, modelToWorld, seatsOf } from '../game/home-layout.js';

// Slide a disc by (dx, dz): the full move, else along x, else along z. Returns the new position (never inside a blocked box
// unless it started inside one).
export function moveDisc(nav, level, pos, dx, dz, r = PLAYER_RADIUS, ignore = null) {
  if (nav.clear(level, pos.x + dx, pos.z + dz, r, ignore)) return { x: pos.x + dx, z: pos.z + dz, hit: false };
  if (dx && nav.clear(level, pos.x + dx, pos.z, r, ignore)) return { x: pos.x + dx, z: pos.z, hit: true };
  if (dz && nav.clear(level, pos.x, pos.z + dz, r, ignore)) return { x: pos.x, z: pos.z + dz, hit: true };
  return { x: pos.x, z: pos.z, hit: true };
}

// Compare actual distances: off-centre, a cell in the next square ring can be closer.
// When a room is known, don't put the player on the other side of a wall.
export function nearestFree(nav, level, x, z, max = 12) {
  const cx = Math.floor(x), cz = Math.floor(z), room = nav.spaceAt(level, cx, cz);
  let best = null, bd = Infinity;
  for (const s of room ? [room] : nav.spaces) {
    if (s.level !== level) continue;
    for (let i = Math.max(s.x0, cx - max); i < s.x1 && i <= cx + max; i++) {
      for (let j = Math.max(s.z0, cz - max); j < s.z1 && j <= cz + max; j++) {
        const d = (i + 0.5 - x) ** 2 + (j + 0.5 - z) ** 2;
        if (d < bd && nav.canLand(level, i + 0.5, j + 0.5)) { bd = d; best = { x: i + 0.5, z: j + 0.5 }; }
      }
    }
  }
  return best;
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
  const open = new MinHeap(), best = new Map(), came = new Map(), id = (x, z) => `${x},${z}`;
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
