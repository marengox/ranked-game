// The room shells: floor tiles, wall tiles with their openings, door frames, windows and the base slab, built from the
// styles registry (src/home/art/styles) and drawn instanced. OWNER: home-world worker.
//
//   const rooms = createRooms({ THREE, skyMaterial? })     skyMaterial: the shared sky of sky-view.js, shown behind the panes of window openings
//   rooms.build(space) -> { group, walls: { n, e, s, w: { material, meshes: [InstancedMesh], extras: [Object3D] } } | {}, base, dispose() }
// The space is built in space-local cells (x east, z south, floor top at y = 0): the caller puts the group at the space's
// origin and level. A floor tile is 32 x 4 x 32 voxels with its top at y = 0; a wall tile is 32 x 96 x 4 voxels, one cell wide
// and one storey tall, inner face toward +z, which is placed so the inner face stands on the wall line (the tile is outside
// the room). Walls are cut at doors (open up to a lintel two cells up) and windows (sill below, lintel above, a pane between).
// A style without art gets a flat neutral tile.
import { toGeometry, Grid3, fill, Box, RAMPS } from '../voxel/engine.js';
import { VOXEL } from '../voxel/contract.js';
import { buildStair } from './stairs.js';
import { STOREY } from '../game/home.js';
import { floorStyle, wallStyle } from './art/styles/index.js';

const TILE = 32, FLOOR_H = 4, WALL_H = TILE * STOREY, WALL_T = 4;
export const DOOR_H = 2, SILL = 1, WINDOW_H = 1; // cells

// Flat stand-ins: one neutral colour with a one-voxel seam so the tiles still read as tiles.
function floorFallback(id) {
  const g = Grid3(TILE, FLOOR_H, TILE);
  fill(g, '#a08662', Box(0, 0, 0, TILE, FLOOR_H, TILE));
  fill(g, '#8a7254', Box(0, FLOOR_H - 1, 0, TILE, FLOOR_H, 1));
  fill(g, '#8a7254', Box(0, FLOOR_H - 1, 0, 1, FLOOR_H, TILE));
  return g;
}
function wallFallback(id) {
  const g = Grid3(TILE, WALL_H, WALL_T);
  fill(g, '#cfc4b2', Box(0, 0, 0, TILE, WALL_H, WALL_T));
  fill(g, '#9d8f7a', Box(0, 0, WALL_T - 1, TILE, 4, WALL_T));
  return g;
}

// Keep only the rows y0..y1 (voxels) of a grid: the wall above a door, below a window.
function band(g, y0, y1) {
  const out = Grid3(g.w, g.h, g.d);
  for (let z = 0; z < g.d; z++) for (let y = Math.max(0, y0); y < Math.min(g.h, y1); y++) for (let x = 0; x < g.w; x++) out.v[(z * g.h + y) * g.w + x] = g.v[(z * g.h + y) * g.w + x];
  return out;
}

const WOOD = '#7a5434', WOOD_LIGHT = '#98693f';

export function createRooms({ THREE, skyMaterial = null }) {
  const geoCache = new Map(); // style key -> { full, top, bottom }
  const mat = (opts = {}) => new THREE.MeshLambertMaterial({ vertexColors: true, ...opts });
  // style modules are { id, ramps, tile }: their ramps (keys like 'floor-oak-planks:a') are meshed with the tile; no outline hull
  const geoOf = (g, ramps) => toGeometry(THREE, g, { scale: VOXEL, origin: [0, 0, 0], outline: false, ramps: { ...RAMPS, ...ramps } });
  function floorGeo(id) {
    const k = 'f:' + id;
    if (!geoCache.has(k)) {
      let g = null, ramps = null;
      try { const mod = floorStyle(id); g = mod?.tile?.() ?? null; ramps = mod?.ramps ?? null; if (g) geoOf(g, ramps).dispose(); } catch (e) { console.warn(`home: floor style "${id}" failed`, e); g = null; }
      geoCache.set(k, { full: g ? geoOf(g, ramps) : geoOf(floorFallback(id)) });
    }
    return geoCache.get(k);
  }
  function wallGeo(id) {
    const k = 'w:' + id;
    if (!geoCache.has(k)) {
      let g = null, ramps = null;
      try { const mod = wallStyle(id); g = mod?.tile?.() ?? null; ramps = mod?.ramps ?? null; if (g) geoOf(g, ramps).dispose(); } catch (e) { console.warn(`home: wall style "${id}" failed`, e); g = null; }
      if (!g) { g = wallFallback(id); ramps = null; }
      geoCache.set(k, {
        full: geoOf(g, ramps),
        door: geoOf(band(g, DOOR_H * TILE, WALL_H), ramps),
        sill: geoOf(band(g, 0, SILL * TILE), ramps),
        lintel: geoOf(band(g, (SILL + WINDOW_H) * TILE, WALL_H), ramps),
      });
    }
    return geoCache.get(k);
  }

  const flat = (w, h, d, color, x, y, z, opts = {}) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color, ...opts }));
    m.position.set(x, y, z);
    return m;
  };

  // Where a wall's tile instance goes: the cell `a` along the wall, in space-local coordinates.
  function wallMatrix(wall, a, w, d, out = new THREE.Matrix4()) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1);
    const yaw = { n: 0, s: Math.PI, w: Math.PI / 2, e: -Math.PI / 2 }[wall];
    const t = wall === 'n' ? [a, 0, -WALL_T * VOXEL] : wall === 's' ? [a + 1, 0, d + WALL_T * VOXEL] : wall === 'w' ? [-WALL_T * VOXEL, 0, a + 1] : [w + WALL_T * VOXEL, 0, a];
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    return m.compose(new THREE.Vector3(...t), q, s);
  }

  function build(space, flights = []) {
    const [w, d] = space.size, group = new THREE.Group(), disposables = [];
    group.name = `space:${space.id}`;
    // floor
    const fg = floorGeo(space.style.floor).full, floor = new THREE.InstancedMesh(fg, mat(), w * d), m4 = new THREE.Matrix4();
    let n = 0;
    for (let x = 0; x < w; x++) for (let z = 0; z < d; z++) { m4.makeTranslation(x, -FLOOR_H * VOXEL, z); floor.setMatrixAt(n++, m4); }
    floor.instanceMatrix.needsUpdate = true; floor.frustumCulled = false; floor.name = 'floor';
    group.add(floor);
    disposables.push(floor, floor.material);
    const stairs = [];
    for (const flight of flights) {
      const { from, to } = flight;
      if (from.space !== space.id) continue;
      const mesh = buildStair(THREE, flight);
      mesh.position.set(from.x - space.origin[0], 0, from.z - space.origin[1]);
      mesh.rotation.y = (flight.rot ?? 0) * Math.PI / 2;
      const artPath = mesh.userData?.path;
      if (Array.isArray(artPath) && artPath.length >= 2) {
        const isUp = to.level > from.level;
        if (isUp || !flight.climbPath) flight.climbPath = artPath;
        const paired = flights.find((f) =>
          f.from.space === to.space && f.to.space === from.space &&
          f.from.level === to.level && f.to.level === from.level &&
          f.from.x === to.x && f.from.z === to.z,
        );
        if (paired && (isUp || !paired.climbPath)) paired.climbPath = artPath;
      }
      mesh.userData.stair = flight;
      mesh.traverse((child) => {
        child.userData.stair = flight;
      });
      group.add(mesh); stairs.push(mesh);
    }
    // base slab under the floor (the diorama's plinth)
    const lip = 0.18, base = flat(w + lip * 2, 0.55, d + lip * 2, space.kind === 'room' ? '#2b2433' : '#3a4a2c', w / 2, -FLOOR_H * VOXEL - 0.275, d / 2);
    base.name = 'base';
    group.add(base);
    // Keep a low outline around outdoor plots and between cut-away rooms.
    // Door thresholds remain visible even when their lintels are hidden.
    for (const wall of ['n', 'e', 's', 'w']) {
      const doors = (space.openings ?? []).filter(o => o.kind === 'door' && o.wall === wall).sort((a, b) => a.at - b.at);
      if (space.kind === 'room' && !doors.length) continue;
      const horizontal = wall === 'n' || wall === 's', len = horizontal ? w : d;
      const strip = (a, b, height, depth, color, y = height / 2) => {
        if (a >= b) return;
        const c = (a + b) / 2;
        const x = horizontal ? c : wall === 'w' ? -depth / 2 : w + depth / 2;
        const z = !horizontal ? c : wall === 'n' ? -depth / 2 : d + depth / 2;
        const m = flat(horizontal ? b - a : depth, height, horizontal ? depth : b - a, color, x, y, z);
        group.add(m);
        disposables.push(m.geometry, m.material);
      };
      let start = 0;
      const edge = end => strip(start, end, 0.2, 0.12, space.kind === 'garden' ? '#66804a' : WOOD);
      for (const o of doors) {
        if (o.to) {
          edge(o.at);
          strip(o.at, o.at + o.width, 0.025, 0.17, '#daa95f');
        } else strip(o.at, o.at + o.width, 0.2, 0.95, '#756279', -0.12);
        start = o.at + o.width;
      }
      if (space.kind !== 'room' || doors.some(o => o.to)) edge(len);
    }
    const walls = {};
    if (space.kind === 'room') {
      const wg = wallGeo(space.style.walls);
      for (const wall of ['n', 'e', 's', 'w']) {
        const len = wall === 'n' || wall === 's' ? w : d, mate = mat({ transparent: false }), side = { material: mate, meshes: [], extras: [] };
        const ops = (space.openings ?? []).filter((o) => o.wall === wall);
        side.linked = ops.some(o => o.kind === 'door' && o.to);
        const kind = (a) => ops.find((o) => a >= o.at && a < o.at + o.width)?.kind ?? null;
        const lists = { full: [], door: [], sill: [], lintel: [] };
        for (let a = 0; a < len; a++) {
          const k = kind(a);
          if (k === 'door') lists.door.push(a);
          else if (k === 'window') { lists.sill.push(a); lists.lintel.push(a); }
          else lists.full.push(a);
        }
        for (const [name, cells] of Object.entries(lists)) {
          if (!cells.length) continue;
          const im = new THREE.InstancedMesh(wg[name], mate, cells.length);
          cells.forEach((a, i) => im.setMatrixAt(i, wallMatrix(wall, a, w, d)));
          im.instanceMatrix.needsUpdate = true; im.frustumCulled = false; im.name = `wall:${wall}:${name}`;
          group.add(im); side.meshes.push(im); disposables.push(im);
        }
        // frames of the openings
        for (const o of ops) {
          const frame = new THREE.Group();
          frame.name = `opening:${o.kind}`;
          const yaw = { n: 0, s: Math.PI, w: Math.PI / 2, e: -Math.PI / 2 }[wall];
          const cx = (a) => a, t = 0.14, depth = WALL_T * VOXEL + 0.04;
          // local: x along the wall (0 .. width), z from the inner face (0) outward (negative z = into the wall)
          const x0 = 0, x1 = o.width;
          if (o.kind === 'door') {
            frame.add(flat(t, DOOR_H, depth, WOOD, x0 + t / 2, DOOR_H / 2, -depth / 2 + 0.02));
            frame.add(flat(t, DOOR_H, depth, WOOD, x1 - t / 2, DOOR_H / 2, -depth / 2 + 0.02));
            frame.add(flat(o.width, t, depth, WOOD_LIGHT, o.width / 2, DOOR_H - t / 2, -depth / 2 + 0.02));
            // threshold
            frame.add(flat(o.width, 0.05, depth, '#5d5568', o.width / 2, -0.02, -depth / 2 + 0.02));
          } else {
            const y0 = SILL, y1 = SILL + WINDOW_H;
            frame.add(flat(t, WINDOW_H, depth, WOOD, x0 + t / 2, (y0 + y1) / 2, -depth / 2 + 0.02));
            frame.add(flat(t, WINDOW_H, depth, WOOD, x1 - t / 2, (y0 + y1) / 2, -depth / 2 + 0.02));
            frame.add(flat(o.width, t, depth, WOOD_LIGHT, o.width / 2, y0 + t / 2, -depth / 2 + 0.02));
            frame.add(flat(o.width, t, depth, WOOD_LIGHT, o.width / 2, y1 - t / 2, -depth / 2 + 0.02));
            for (let i = 1; i < o.width; i++) frame.add(flat(0.07, WINDOW_H, 0.08, WOOD, i, (y0 + y1) / 2, -0.07));
            frame.add(flat(o.width, 0.06, 0.08, WOOD, o.width / 2, (y0 + y1) / 2, -0.07));
            if (skyMaterial) { // the sky behind the glass, flush with the outside of the wall
              const view = new THREE.Mesh(new THREE.PlaneGeometry(o.width - t, WINDOW_H - t), skyMaterial);
              view.position.set(o.width / 2, (y0 + y1) / 2, -WALL_T * VOXEL + 0.004);
              view.name = 'sky';
              frame.add(view);
            }
            const pane = flat(o.width - t, WINDOW_H - t, 0.02, 0xbfd8f0, o.width / 2, (y0 + y1) / 2, -0.1, { transparent: true, opacity: 0.22, depthWrite: false, emissive: 0x6c8fb8 });
            pane.name = 'pane';
            frame.add(pane);
          }
          // place: the frame's local x runs along the wall from cell o.at
          const g = new THREE.Group();
          g.add(frame);
          const origin = wall === 'n' ? [o.at, 0, 0] : wall === 's' ? [o.at + o.width, 0, d] : wall === 'w' ? [0, 0, o.at + o.width] : [w, 0, o.at];
          g.position.set(...origin);
          g.rotation.y = yaw;
          group.add(g); side.extras.push(g);
        }
        for (const e of side.extras) e.traverse((o) => { if (o.material && o.material !== skyMaterial) disposables.push(o.material); if (o.geometry) disposables.push(o.geometry); });
        disposables.push(mate);
        walls[wall] = side;
      }
    }
    disposables.push(base.geometry, base.material);
    return { group, walls, floor, stairs, dispose() { disposables.forEach((x) => x.dispose()); } };
  }

  return { build, dispose() { for (const s of geoCache.values()) for (const g of Object.values(s)) g.dispose(); geoCache.clear(); } };
}
