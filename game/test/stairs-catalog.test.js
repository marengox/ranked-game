import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import {
  STAIR_KINDS,
  STAIR_CATALOG,
  stairSpec,
  stairBounds,
  cellsOfStair,
  landingCells,
  normalizeStair,
  sampleClimbPath,
} from '../src/game/stairs.js';
import { STOREY, validateHome } from '../src/game/home.js';
import { stairsOf } from '../src/game/estate.js';
import { buildNav, seatsOf } from '../src/game/home-layout.js';
import { hallLayout, hallMeta, hallTables, hallSeats } from '../src/game/halls.js';
import { buildStair, disposeStairArt } from '../src/home/stairs.js';

const moduleUrl = (source) => 'data:text/javascript;base64,' + Buffer.from(source).toString('base64');
async function loadCreateRooms() {
  const url = new URL('../src/home/rooms.js', import.meta.url);
  const src = await readFile(url, 'utf8');
  const rewritten = src.replace(/from '([^']+)'/g, (_, name) =>
    name === './art/styles/index.js'
      ? `from '${moduleUrl('export const floorStyle = () => null, wallStyle = () => null;')}'`
      : `from '${new URL(name, url).href}'`,
  );
  return (await import(moduleUrl(rewritten))).createRooms;
}
import { createController } from '../src/home/controller.js';
import { spawnOf, findPath } from '../src/home/grid.js';

const approx = (a, b, eps = 1e-6, msg = '') => assert.ok(Math.abs(a - b) <= eps, `${msg} expected ${a} ≈ ${b} (eps=${eps})`);

const ALL_CONFIGS = [
  { kind: 'ladder' },
  { kind: 'spiral' },
  { kind: 'straight-1xN', length: 3 },
  { kind: 'straight-1xN', length: 4 },
  { kind: 'straight-1xN', length: 5 },
  { kind: 'straight-2xN', length: 3 },
  { kind: 'straight-2xN', length: 4 },
  { kind: 'straight-2xN', length: 5 },
  { kind: 'l-shaped', turn: 'left' },
  { kind: 'l-shaped', turn: 'right' },
  { kind: 'grand-winding' },
];

function centerForSize([w, d]) {
  // Align odd dimensions on half-integers and even dimensions on integers inside a 20x20 room
  return {
    x: w % 2 ? 10.5 : 10,
    z: d % 2 ? 10.5 : 10,
  };
}

test('STAIR_KINDS and STAIR_CATALOG define all 6 architectural families and legacy default', () => {
  assert.deepEqual([...STAIR_KINDS], [
    'ladder',
    'spiral',
    'straight-1xN',
    'straight-2xN',
    'l-shaped',
    'grand-winding',
  ]);
  for (const kind of STAIR_KINDS) {
    const entry = STAIR_CATALOG[kind];
    assert.ok(entry, `catalog entry for ${kind}`);
    assert.equal(entry.kind, kind);
    assert.ok(entry.name.length > 0);
    assert.ok(Array.isArray(entry.footprint) && entry.footprint.length === 2);
  }
  // Legacy stair with no kind defaults to 1x1 ladder at rot 0
  const legacy = normalizeStair({
    from: { space: 'main', level: 0, x: 2.5, z: 4.5 },
    to: { space: 'suite', level: 1, x: 2.5, z: 4.5 },
  });
  assert.equal(legacy.kind, 'ladder');
  assert.equal(legacy.rot, 0);
  assert.deepEqual(legacy.size, [1, 1]);
  assert.deepEqual(legacy.landingFrom, { x: 2.5, z: 5.5 });
  assert.deepEqual(legacy.landingTo, { x: 2.5, z: 5.5 });
  assert.deepEqual(cellsOfStair(legacy.from, legacy), [[2, 4]]);
});

test('all 6 stair families x rotations 0..3 produce exact footprints, cells, and exterior walkable landings', () => {
  for (const cfg of ALL_CONFIGS) {
    for (const rot of [0, 1, 2, 3]) {
      const spec = stairSpec({ ...cfg, rot });
      const [bw, bd] = spec.baseSize;
      assert.deepEqual(spec.size, rot % 2 ? [bd, bw] : [bw, bd], `${cfg.kind} rot=${rot} size`);

      const c = centerForSize(spec.size);
      const flight = normalizeStair({
        ...cfg,
        rot,
        from: { space: 'g', level: 0, x: c.x, z: c.z },
        to: { space: 'u', level: 1, x: c.x, z: c.z },
      });

      const cells = cellsOfStair(flight.from, flight);
      assert.equal(cells.length, bw * bd, `${cfg.kind} rot=${rot} cell count`);
      const cellSet = new Set(cells.map(([cx, cz]) => `${cx},${cz}`));
      assert.equal(cellSet.size, bw * bd, `${cfg.kind} rot=${rot} unique cells`);

      const bounds = stairBounds(flight.from, flight);
      assert.equal(bounds.x1 - bounds.x0, spec.size[0]);
      assert.equal(bounds.z1 - bounds.z0, spec.size[1]);
      assert.deepEqual(bounds, flight.boxFrom);

      // Both bottom and top landings must lie strictly OUTSIDE the occupied footprint cells
      for (const [label, landing] of [['bottom', flight.landingFrom], ['top', flight.landingTo]]) {
        const lCells = landingCells(landing);
        assert.ok(lCells.length >= 1, `${cfg.kind} rot=${rot} ${label} landingCells`);
        for (const [lx, lz] of lCells) {
          assert.equal(cellSet.has(`${lx},${lz}`), false, `${cfg.kind} rot=${rot} ${label} landing [${lx},${lz}] must not overlap footprint`);
        }
        // Distance from landing to footprint box should be 0.5 (immediately adjacent to edge)
        const qx = Math.max(bounds.x0, Math.min(landing.x, bounds.x1));
        const qz = Math.max(bounds.z0, Math.min(landing.z, bounds.z1));
        approx(Math.hypot(landing.x - qx, landing.z - qz), 0.5, 1e-6, `${cfg.kind} rot=${rot} ${label} adjacency`);
      }
    }
  }
});

test('sampleClimbPath traces true 3D trajectories matching exact landings for all 6 families and rotations', () => {
  for (const cfg of ALL_CONFIGS) {
    for (const rot of [0, 1, 2, 3]) {
      const spec = stairSpec({ ...cfg, rot });
      const c = centerForSize(spec.size);
      const upFlight = normalizeStair({
        ...cfg,
        rot,
        from: { space: 'g', level: 0, x: c.x, z: c.z },
        to: { space: 'u', level: 1, x: c.x, z: c.z },
      });
      const downFlight = {
        ...upFlight,
        from: upFlight.to,
        to: upFlight.from,
        landingFrom: upFlight.landingTo,
        landingTo: upFlight.landingFrom,
        boxFrom: upFlight.boxTo,
        boxTo: upFlight.boxFrom,
      };

      const start = sampleClimbPath(upFlight, 0);
      const mid = sampleClimbPath(upFlight, 0.5);
      const end = sampleClimbPath(upFlight, 1);

      approx(start.x, upFlight.landingFrom.x, 1e-6, `${cfg.kind} rot=${rot} start.x`);
      approx(start.z, upFlight.landingFrom.z, 1e-6, `${cfg.kind} rot=${rot} start.z`);
      approx(start.y, 0, 1e-6, `${cfg.kind} rot=${rot} start.y`);

      approx(end.x, upFlight.landingTo.x, 1e-6, `${cfg.kind} rot=${rot} end.x`);
      approx(end.z, upFlight.landingTo.z, 1e-6, `${cfg.kind} rot=${rot} end.z`);
      approx(end.y, STOREY, 1e-6, `${cfg.kind} rot=${rot} end.y`);

      assert.ok(mid.y > 0 && mid.y < STOREY, `${cfg.kind} rot=${rot} mid.y=${mid.y}`);

      // Reversed (downward) flight descriptor samples the exact same 3D curve for t ∈ [0, 1]
      const downMid = sampleClimbPath(downFlight, 0.5);
      approx(downMid.x, mid.x, 1e-6);
      approx(downMid.y, mid.y, 1e-6);
      approx(downMid.z, mid.z, 1e-6);

      // Height is monotonically non-decreasing from t = 0 to t = 1
      let prevY = -1;
      for (let i = 0; i <= 20; i++) {
        const p = sampleClimbPath(upFlight, i / 20);
        assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z) && Number.isFinite(p.yaw));
        assert.ok(p.y >= prevY - 1e-6, `${cfg.kind} rot=${rot} non-monotonic y at i=${i}`);
        prevY = p.y;
      }
    }
  }

  // Specific geometric signature checks at rot = 0:
  // 1. Spiral visits west (-X) and north (-Z) quadrants during its 270° sweep
  const spiral = normalizeStair({
    kind: 'spiral', rot: 0,
    from: { space: 'g', level: 0, x: 10, z: 10 },
    to: { space: 'u', level: 1, x: 10, z: 10 },
  });
  const spiralPts = Array.from({ length: 21 }, (_, i) => sampleClimbPath(spiral, i / 20));
  assert.ok(spiralPts.some((p) => p.x < 9.5), 'spiral sweeps west (-X)');
  assert.ok(spiralPts.some((p) => p.z < 9.5), 'spiral sweeps north (-Z)');
  assert.ok(spiralPts.some((p) => p.x > 10.5), 'spiral sweeps east (+X)');

  // 2. L-shaped holds flat quarter landing at y = 64 vox (2/3 * STOREY) and turns left vs right
  for (const turn of ['left', 'right']) {
    const lStair = normalizeStair({
      kind: 'l-shaped', turn, rot: 0,
      from: { space: 'g', level: 0, x: 10, z: 10.5 },
      to: { space: 'u', level: 1, x: 10, z: 10.5 },
    });
    const m1 = sampleClimbPath(lStair, 0.58);
    const m2 = sampleClimbPath(lStair, 0.68);
    approx(m1.y, (STOREY * 2) / 3, 1e-6, `l-shaped ${turn} quarter landing flat at y=64/32`);
    approx(m2.y, (STOREY * 2) / 3, 1e-6, `l-shaped ${turn} quarter landing flat at y=64/32`);
    const end = sampleClimbPath(lStair, 1);
    if (turn === 'left') assert.ok(end.x < 9, 'l-shaped left exits west (-X)');
    else assert.ok(end.x > 11, 'l-shaped right exits east (+X)');
  }

  // 3. Grand-winding curves laterally in both +X and -X during S-sweep
  const grand = normalizeStair({
    kind: 'grand-winding', rot: 0,
    from: { space: 'g', level: 0, x: 10.5, z: 10.5 },
    to: { space: 'u', level: 1, x: 10.5, z: 10.5 },
  });
  const grandPts = Array.from({ length: 25 }, (_, i) => sampleClimbPath(grand, i / 24));
  assert.ok(grandPts.some((p) => p.x > 10.8), 'grand-winding curves east');
  assert.ok(grandPts.some((p) => p.x < 10.2), 'grand-winding curves west');
});

test('buildStair builds valid, bounded, low-poly geometry for all 6 stair families in up and down states', () => {
  for (const cfg of ALL_CONFIGS) {
    const spec = stairSpec({ ...cfg, rot: 0 });
    const [w, d] = spec.baseSize;
    const c = centerForSize(spec.baseSize);
    const upFlight = normalizeStair({
      ...cfg,
      rot: 0,
      from: { space: 'g', level: 0, x: c.x, z: c.z },
      to: { space: 'u', level: 1, x: c.x, z: c.z },
    });
    const downFlight = { ...upFlight, from: upFlight.to, to: upFlight.from };

    for (const [label, flight] of [['up', upFlight], ['down', downFlight]]) {
      const obj = buildStair(THREE, flight);
      assert.equal(obj.name, label === 'up' ? 'stairs:up' : 'stairs:down');
      assert.equal(obj.userData.stair, flight);

      let meshCount = 0;
      let triangles = 0;
      const box = new THREE.Box3();
      obj.traverse((child) => {
        assert.equal(child.userData.stair, flight, `${cfg.kind} ${label} child tagged with flight`);
        if (child.isMesh) {
          meshCount++;
          const pos = child.geometry.getAttribute('position');
          assert.ok(pos && pos.count > 0, `${cfg.kind} ${label} non-empty geometry`);
          const idx = child.geometry.getIndex();
          triangles += idx ? idx.count / 3 : pos.count / 3;
          child.geometry.computeBoundingBox();
          box.union(child.geometry.boundingBox);
        }
      });

      assert.ok(meshCount >= 1, `${cfg.kind} ${label} produced at least one mesh`);
      assert.ok(triangles > 0 && triangles < 14000, `${cfg.kind} ${label} triangles=${triangles} within budget`);
      // Bounding box fits within [-w/2, +w/2] x [0, STOREY] x [-d/2, +d/2] (with tiny voxel tolerance)
      assert.ok(box.min.x >= -w / 2 - 0.08 && box.max.x <= w / 2 + 0.08, `${cfg.kind} ${label} X bounds [${box.min.x}, ${box.max.x}] vs ±${w / 2}`);
      assert.ok(box.min.z >= -d / 2 - 0.08 && box.max.z <= d / 2 + 0.08, `${cfg.kind} ${label} Z bounds [${box.min.z}, ${box.max.z}] vs ±${d / 2}`);
      assert.ok(box.min.y >= -0.05 && box.max.y <= STOREY + 0.08, `${cfg.kind} ${label} Y bounds [${box.min.y}, ${box.max.y}]`);
      if (label === 'up') {
        assert.ok(box.max.y >= STOREY * 0.85, `${cfg.kind} up reaches near STOREY (${box.max.y})`);
      }
    }
  }
});

test('all 3 shared hall showcases validate cleanly with expected stair families and full upper-floor climb', (t) => {
  const expected = [
    { id: 'tavern', kind: 'spiral', size: [2, 2], upper: 'balcony' },
    { id: 'guild', kind: 'grand-winding', size: [3, 3], upper: 'gallery' },
    { id: 'library', kind: 'l-shaped', size: [2, 3], upper: 'mezzanine' },
  ];

  // Verify Library Reading Mezzanine includes Grandmaster Chess
  const libTables = hallTables('library');
  assert.ok(libTables.some((tbl) => tbl.space === 'mezzanine' && tbl.game === 'chess' && /Grandmaster Chess/i.test(tbl.label)),
    'Library Reading Mezzanine has a Grandmaster Chess table');

  for (const { id, kind, size, upper } of expected) {
    const layout = hallLayout(id);
    const meta = hallMeta(id);
    assert.equal(meta.levels, 2, `${id} has 2 levels`);
    const val = validateHome(layout, { allowHallOnly: true });
    assert.equal(val.ok, true, `${id} validation: ${JSON.stringify(val.errors)}`);

    const flights = stairsOf(layout);
    assert.equal(flights.length, 1, `${id} has 1 staircase`);
    assert.equal(flights[0].kind, kind, `${id} staircase kind`);
    assert.deepEqual(flights[0].size, size, `${id} staircase footprint`);
    assert.equal(flights[0].to.space, upper, `${id} upper space`);

    const nav = buildNav(layout);
    const spawn = spawnOf(layout);
    const lf = flights[0].landingFrom;
    const lt = flights[0].landingTo;

    // Every occupied stair cell is blocked on both floors
    for (const [cx, cz] of cellsOfStair(flights[0].from, flights[0])) {
      assert.equal(nav.free(0, cx, cz), false, `${id} level 0 cell [${cx},${cz}] blocked`);
      assert.equal(nav.free(1, cx, cz), false, `${id} level 1 cell [${cx},${cz}] blocked`);
    }
    // Both landings are walkable and reachable from entrance / upper floor
    assert.equal(nav.canLand(0, lf.x, lf.z), true, `${id} bottom landing walkable`);
    assert.equal(nav.canLand(1, lt.x, lt.z), true, `${id} top landing walkable`);
    assert.ok(findPath(nav, 0, spawn, [Math.floor(lf.x), Math.floor(lf.z)]), `${id} path from front door to stairs`);

    // All upper-floor seats are reachable
    const seats = hallSeats(id);
    const upperSeats = [...seats.values()].filter((s) => s.level === 1);
    assert.ok(upperSeats.length >= 2, `${id} has upper-floor seats`);
    for (const s of upperSeats) {
      assert.ok(s.approach, `${id} upper seat ${s.key} reachable`);
    }

    // Exercise live controller climbing up and back down via click + E
    const keyboard = new EventTarget();
    const savedAdd = globalThis.addEventListener, savedRem = globalThis.removeEventListener;
    globalThis.addEventListener = keyboard.addEventListener.bind(keyboard);
    globalThis.removeEventListener = keyboard.removeEventListener.bind(keyboard);
    let ctl;
    try {
      const blocked = [], poses = [];
      const world = {
        canvas: { style: {} }, rig: { forward: () => ({ x: 0, z: -1 }) },
        home: layout, nav, seats: seatsOf(layout), level: 0,
        pick: () => world.hit, setMarker() {}, setHover() {}, emit() {},
        setLevel(lvl) { world.level = lvl; },
      };
      const avatar = { set(x, y, z) { poses.push({ x, y, z }); }, character: { play() {} } };
      ctl = createController({ world, avatar, start: spawn, onBlocked: (e) => blocked.push(e.reason) });
      const tick = (n = 500) => { for (let i = 0; i < n; i++) ctl.update(1 / 30); };

      const upStair = nav.stairs.find((s) => s.from.level === 0 && s.to.level === 1);
      world.hit = { stair: upStair };
      ctl.tap({});
      tick();

      assert.equal(ctl.state().level, 1, `${id} climbed to level 1`);
      approx(ctl.position.x, lt.x, 1e-6, `${id} arrived at top landing x`);
      approx(ctl.position.z, lt.z, 1e-6, `${id} arrived at top landing z`);
      approx(ctl.position.y, STOREY, 1e-6, `${id} arrived at top landing y`);
      assert.ok(poses.some((p) => p.y > 0.2 && p.y < STOREY - 0.2), `${id} animated through intermediate heights`);

      // Press E at top landing to descend back to ground floor
      keyboard.dispatchEvent(Object.assign(new Event('keydown'), { key: 'e' }));
      tick();
      assert.equal(ctl.state().level, 0, `${id} descended back to level 0 via E`);
      approx(ctl.position.x, lf.x, 1e-6, `${id} returned to bottom landing x`);
      approx(ctl.position.z, lf.z, 1e-6, `${id} returned to bottom landing z`);
      approx(ctl.position.y, 0, 1e-6, `${id} returned to bottom landing y`);
      assert.deepEqual(blocked, [], `${id} had no blocked events`);
    } finally {
      ctl?.dispose();
      if (savedAdd) globalThis.addEventListener = savedAdd; else delete globalThis.addEventListener;
      if (savedRem) globalThis.removeEventListener = savedRem; else delete globalThis.removeEventListener;
    }
  }
});

test('group.userData.path drives sampleClimbPath across rotations and rooms.js wires art paths onto both up & down flights', async () => {
  // Nitocris's exact L-shaped left path from thread #545 (centred voxels at 32 vox/cell)
  const nitocrisLeftPath = [
    [16, 8, 43.4], [16, 16, 34.3], [16, 24, 25.1], [16, 32, 16.0],
    [16, 40, 6.9], [16, 48, -2.3], [16, 56, -11.4], [16, 64, -32],
    [-5.3, 72, -32], [-16, 80, -32], [-26.7, 88, -32], [-32, 96, -32],
  ];

  for (const rot of [0, 1, 2, 3]) {
    const spec = stairSpec({ kind: 'l-shaped', turn: 'left', rot });
    const c = centerForSize(spec.size);
    const flight = normalizeStair({
      kind: 'l-shaped', turn: 'left', rot,
      from: { space: 'g', level: 0, x: c.x, z: c.z },
      to: { space: 'u', level: 1, x: c.x, z: c.z },
    });
    flight.climbPath = nitocrisLeftPath;

    const p0 = sampleClimbPath(flight, 0);
    const p1 = sampleClimbPath(flight, 1);
    approx(p0.x, flight.landingFrom.x, 1e-6, `art path rot=${rot} start x`);
    approx(p0.z, flight.landingFrom.z, 1e-6, `art path rot=${rot} start z`);
    approx(p0.y, 0, 1e-6);
    approx(p1.x, flight.landingTo.x, 1e-6, `art path rot=${rot} end x`);
    approx(p1.z, flight.landingTo.z, 1e-6, `art path rot=${rot} end z`);
    approx(p1.y, STOREY, 1e-6);

    // Path passes through the flat quarter landing at y = 64/32 = 2.0
    const samples = Array.from({ length: 41 }, (_, i) => sampleClimbPath(flight, i / 40));
    assert.ok(samples.some((p) => Math.abs(p.y - 2.0) < 0.08), `art path rot=${rot} hits y=64/32 landing`);
  }

  // Verify buildStairArt returns THREE.Group with contract userData and rooms.js wires path onto both up & down flights
  const lib = hallLayout('library');
  const nav = buildNav(lib);
  const createRooms = await loadCreateRooms();
  const rooms = createRooms({ THREE });
  const built = lib.spaces.map((s) => rooms.build(s, nav.stairs));
  try {
    const stairGroups = built.flatMap((b) => b.stairs);
    assert.equal(stairGroups.length, 2);
    for (const grp of stairGroups) {
      assert.equal(grp.isGroup, true, 'buildStairArt returns THREE.Group');
      assert.equal(grp.userData.kind, 'l-shaped');
      assert.deepEqual(grp.userData.footprint, [2, 3]);
      assert.equal(String(grp.userData.entry).toLowerCase(), '+z');
      assert.equal(String(grp.userData.exit).toLowerCase(), '-x');
      assert.ok(Array.isArray(grp.userData.path) && grp.userData.path.length >= 6);
    }
    for (const f of nav.stairs) {
      assert.ok(Array.isArray(f.climbPath) && f.climbPath.length >= 6, 'rooms.js attaches climbPath to both up and down flights');
    }
  } finally {
    built.forEach((b) => b.dispose());
    rooms.dispose();
    disposeStairArt();
  }
});

test('shared stair modules stay identically mirrored between server/src/game/shared and game/src/game', async () => {
  for (const name of ['stairs.js', 'estate.js', 'home-layout.js', 'halls.js']) {
    const [a, b] = await Promise.all([
      readFile(new URL(`../../server/src/game/shared/${name}`, import.meta.url), 'utf8'),
      readFile(new URL(`../src/game/${name}`, import.meta.url), 'utf8'),
    ]);
    assert.equal(a, b, `${name} mirror parity`);
  }
});
