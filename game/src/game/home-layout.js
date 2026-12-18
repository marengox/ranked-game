// The Home floor and its cushions. Pure game rules, mirrored in server/src/game/shared:
// a seat that cannot be approached from the door cannot be claimed, even after a Save.
//
// World coordinates: 1 cell = 1 unit, +x east, +z south, +y up. A space's cell (x, z) is the world cell
// (origin[0] + x, origin[1] + z) at height level * STOREY. All "cell" arguments below are WORLD cells unless a function says
// "local". Rotation: rot r turns an object r * 90 degrees about +y (three.js), a model faces +z at rot 0, so rot 3 faces west.
import { STOREY, footprintOf, mountOf } from './home.js';
import { stairsOf } from './estate.js';
import { cellsOfStair, landingCells } from './stairs.js';
import { furnitureById } from './furniture.js';

export const PLAYER_RADIUS = 0.24;
export const WALL_THICK = 0.2; // outside the room; leave a player radius at the next room’s cell centres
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
// Characters share the floor. Only scenery blocks either a click path or keyboard movement.
export function buildNav(home) {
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
  // The same flight is approached from either floor. Keep every occupied stair cell
  // out of ordinary paths; each directed flight carries its own approach/arrival landings.
  const stairs = stairsOf(home).flatMap((f) => [
    f,
    {
      ...f,
      from: f.to,
      to: f.from,
      landingFrom: f.landingTo,
      landingTo: f.landingFrom,
      boxFrom: f.boxTo,
      boxTo: f.boxFrom,
    },
  ]);
  for (const s of stairs) {
    const { level } = s.from;
    for (const [cx, cz] of cellsOfStair(s.from, s)) {
      blockedCells.set(keyOf(level, cx, cz), null);
    }
    const { x0, x1, z0, z1 } = s.boxFrom;
    boxes.push({ level, x0, x1, z0, z1, kind: 'stairs' });
  }
  // walls: boxes outside the room, split at doors (windows keep their wall: they have a sill)
  for (const s of spaces) {
    // Gardens and yards have a low border rather than a wall, with the same door gaps.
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
  const reachable = new Map();
  const nav = {
    spaces, boxes, doors, stairs,
    spaceAt: (level, cx, cz) => cellSpace.get(keyOf(level, cx, cz)) ?? null,
    objectAt: (level, cx, cz) => blockedCells.get(keyOf(level, cx, cz)) ?? null,
    free: (level, cx, cz) => cellSpace.has(keyOf(level, cx, cz)) && !blockedCells.has(keyOf(level, cx, cz)),
    // A free cell can still be a sealed pocket, or the disc may overlap the next cell.
    canLand(level, x, z) {
      const cx = Math.floor(x), cz = Math.floor(z);
      if (!nav.free(level, cx, cz) || !nav.clear(level, x, z)) return false;
      if (!reachable.has(level)) reachable.set(level, connectedToDoor(nav, level));
      const exits = reachable.get(level);
      return !exits.size || exits.has(keyOf(level, cx, cz));
    },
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

// One flood per layout and floor, from exterior doors or the landing coming up from below.
function connectedToDoor(nav, level) {
  const seen = new Set(), queue = [];
  function add(x, z) {
    const key = keyOf(level, x, z);
    if (seen.has(key) || !nav.free(level, x, z)) return;
    seen.add(key); queue.push([x, z]);
  }
  for (const d of nav.doors) if (d.level === level && d.to === null) for (const [x, z] of d.cells) add(x, z);
  for (const s of nav.stairs) {
    if (s.from.level === level && s.to.level < level) {
      const landing = s.landingFrom ?? { x: s.from.x, z: s.from.z + 1 };
      for (const [cx, cz] of landingCells(landing)) add(cx, cz);
    }
  }
  const steps = Object.values(OUT);
  for (const [x, z] of queue) {
    for (const [dx, dz] of steps) if (nav.stepOk(level, x, z, dx, dz)) add(x + dx, z + dz);
  }
  return seen;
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
        if (nav.spaceAt(place.level, cx, cz)?.id === o.space && nav.canLand(place.level, cx + 0.5, cz + 0.5)) { approach = [cx, cz]; break; }
      }
      out.push({ uid: o.uid, key: `${o.uid}#${i}`, space: o.space, level: place.level, x: p.x, y: p.y, z: p.z, yaw, approach });
    });
  }
  return out;
}
