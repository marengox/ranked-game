// The home world's pure parts (src/home/grid.js): placement, navigation, collision, seats, picking maths.
import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultHome, validateHome } from '../src/game/home.js';
import { placementOf, modelToWorld, buildNav, findPath, lineClear, moveDisc, nearestFree, seatsOf, ownerSpot, spawnOf, rayPlaneY, rayWall, cellAt, PLAYER_RADIUS } from '../src/home/grid.js';

const home = () => defaultHome();
const room = (extra = {}) => ({ id: 'main', kind: 'room', name: 'R', level: 0, origin: [0, 0], size: [6, 6], style: { floor: 'oak-planks', walls: 'plaster' }, openings: [{ wall: 's', at: 2, width: 2, kind: 'door', to: null }], ...extra });
const obj = (uid, ref, at, rot = 0, extra = {}) => ({ uid, kind: 'furniture', ref, space: 'main', at, rot, ...extra });
const small = (objects = [], spaces = [room()]) => ({ v: 1, spaces, objects });

test('the default home is valid and every object has a placement', () => {
  const h = home();
  assert.ok(validateHome(h).ok);
  for (const o of h.objects) assert.ok(placementOf(h, o), o.uid);
});

test('floor objects are centred on their footprint, rotation swaps it', () => {
  const h = small([obj('bed', 'single-bed', [1, 1]), obj('bed2', 'single-bed', [3, 1], 1)]);
  assert.deepEqual(['x', 'z', 'w', 'd'].map((k) => placementOf(h, h.objects[0])[k]), [1.5, 2, 1, 2]);
  const p = placementOf(h, h.objects[1]);
  assert.deepEqual([p.x, p.z, p.w, p.d, p.yaw], [4, 1.5, 2, 1, Math.PI / 2]);
});

test('wall objects sit on the wall plane, centred along it, facing into the room', () => {
  const h = small([obj('p', 'painting', [2, 0], 0, { wall: 'n', y: 1 }), obj('s', 'painting', [1, 0], 0, { wall: 's', y: 1 }), obj('w', 'wall-shelf', [1, 0], 0, { wall: 'w', y: 1 }), obj('e', 'painting', [3, 0], 0, { wall: 'e', y: 1 })]);
  const [n, s, w, e] = h.objects.map((o) => placementOf(h, o));
  assert.deepEqual([n.x, n.y, n.z, n.yaw], [2.5, 1, 0, 0]);
  assert.deepEqual([s.x, s.z, s.yaw], [1.5, 6, Math.PI]);
  assert.deepEqual([w.x, w.z, w.yaw, w.w], [0, 2, Math.PI / 2, 2]);
  assert.deepEqual([e.x, e.z, e.yaw], [6, 3.5, -Math.PI / 2]);
  // a point 1 unit in front of the object (+z in model space) lands inside the room
  assert.deepEqual(['x', 'z'].map((k) => +modelToWorld(e, [0, 0, 32])[k].toFixed(6)), [5, 3.5]);
  assert.deepEqual(['x', 'z'].map((k) => +modelToWorld(w, [0, 0, 32])[k].toFixed(6)), [1, 2]);
});

test('rot 3 faces west, rot 1 east', () => {
  const h = small([obj('c', 'armchair', [3, 3], 3), obj('d', 'armchair', [1, 3], 1)]);
  const f = (o) => modelToWorld(placementOf(h, o), [0, 0, 32]);
  assert.ok(f(h.objects[0]).x < 3.5 - 0.99);
  assert.ok(f(h.objects[1]).x > 1.5 + 0.99);
});

test('floor objects block cells, rugs do not, outside the room is not walkable', () => {
  const h = small([obj('t', 'dining-table', [1, 1]), obj('r', 'rug-round', [3, 3])]);
  const nav = buildNav(h);
  assert.equal(nav.free(0, 1, 1), false);
  assert.equal(nav.free(0, 2, 1), false);
  assert.equal(nav.free(0, 3, 3), true);
  assert.equal(nav.free(0, 0, 0), true);
  assert.equal(nav.free(0, -1, 0), false);
  assert.equal(nav.free(0, 6, 0), false);
});

test('A* routes around furniture and refuses blocked goals', () => {
  const h = small([obj('t1', 'dining-table', [1, 2]), obj('t2', 'dining-table', [3, 2])]);
  const nav = buildNav(h);
  const path = findPath(nav, 0, { x: 0.5, z: 0.5 }, [5, 5]);
  assert.ok(path && path.length >= 1);
  let at = { x: 0.5, z: 0.5 };
  for (const p of path) { assert.ok(lineClear(nav, 0, at, p), `segment to ${p.x},${p.z}`); at = p; }
  assert.deepEqual([at.x, at.z], [5.5, 5.5]);
  assert.equal(findPath(nav, 0, { x: 0.5, z: 0.5 }, [1, 2]), null);
});

test('a wall of furniture with no gap leaves no path', () => {
  const row = [0, 1, 2, 3, 4, 5].map((x) => obj('c' + x, 'chest', [x, 3]));
  const nav = buildNav(small(row));
  assert.equal(findPath(nav, 0, { x: 0.5, z: 0.5 }, [3, 5]), null);
});

test('the disc slides along furniture and stays out of walls', () => {
  const h = small([obj('t', 'dining-table', [2, 2])]);
  const nav = buildNav(h);
  let p = { x: 1.2, z: 2.5 };
  for (let i = 0; i < 40; i++) { const m = moveDisc(nav, 0, p, 0.05, 0.005); p = m; }
  assert.ok(p.x <= 2 - PLAYER_RADIUS + 1e-6, 'stopped at the table');
  assert.ok(p.z > 2.5, 'slid along it');
  let q = { x: 0.5, z: 0.5 };
  for (let i = 0; i < 40; i++) q = moveDisc(nav, 0, q, -0.05, -0.05);
  assert.ok(q.x >= PLAYER_RADIUS - 1e-6 && q.z >= PLAYER_RADIUS - 1e-6);
});

test('doors are gaps in the wall; the rest of the wall stops you', () => {
  const nav = buildNav(small());
  assert.equal(nav.clear(0, 2.5, 6.1), true, 'in the doorway');
  assert.equal(nav.clear(0, 0.5, 6.05), false, 'at the wall beside it');
  assert.equal(nav.doors.length, 1);
  assert.deepEqual(nav.doors[0].out, [0, 1]);
});

test('two rooms connect only through their door', () => {
  const a = room({ openings: [{ wall: 'e', at: 2, width: 1, kind: 'door', to: 'b' }] });
  const b = room({ id: 'b', origin: [6, 0], openings: [{ wall: 'w', at: 2, width: 1, kind: 'door', to: 'main' }] });
  const nav = buildNav(small([], [a, b]));
  assert.ok(nav.stepOk(0, 5, 2, 1, 0));
  assert.equal(nav.stepOk(0, 5, 3, 1, 0), false);
  const path = findPath(nav, 0, { x: 0.5, z: 0.5 }, [8, 4]);
  assert.ok(path);
  assert.ok(path.some((p) => p.x > 6 && Math.abs(p.z - 2.5) < 1.2), 'goes through the doorway');
});

test('seats: the approach cell is free and in front of the seat', () => {
  const h = small([obj('c', 'wooden-chair', [3, 3], 2), obj('a', 'armchair', [1, 1], 0)]);
  const seats = seatsOf(h);
  assert.equal(seats.length, 2);
  const c = seats.find((s) => s.uid === 'c');
  assert.deepEqual(c.approach, [3, 2]); // rot 2 faces north
  assert.ok(Math.abs(c.x - 3.5) < 1e-6 && Math.abs(c.z - 3.5) < 1e-6);
  assert.deepEqual(seats.find((s) => s.uid === 'a').approach, [1, 2]);
});

test('seat specs from art are turned into the world', () => {
  const h = small([obj('s', 'sofa', [2, 2], 1)]);
  const [seat] = seatsOf(h, () => [{ at: [-8, 18, 0], facing: 0 }, { at: [8, 18, 0], facing: 0 }].slice(0, 1));
  const p = placementOf(h, h.objects[0]);
  assert.ok(Math.abs(seat.y - 18 / 32) < 1e-9);
  assert.ok(Math.abs(seat.z - (p.z + 8 / 32)) < 1e-6, 'x of the model is z in the world at rot 1');
});

test('the owner waits on a seat, else near the middle; arrivals are in the doorway facing in', () => {
  const withSeat = small([obj('c', 'armchair', [4, 2])]);
  assert.equal(ownerSpot(withSeat, seatsOf(withSeat)).seat.uid, 'c');
  const bare = small([]);
  const s = ownerSpot(bare, []);
  assert.ok(s.x > 2 && s.x < 4 && s.z > 2 && s.z < 4);
  const sp = spawnOf(bare);
  assert.ok(Math.abs(sp.x - 3) < 1e-9 && sp.z === 5.5);
  assert.ok(Math.abs(Math.cos(sp.yaw) + 1) < 1e-9, 'facing -z, into the room');
  assert.ok(buildNav(bare).clear(0, sp.x, sp.z));
});

test('nearestFree finds a cell next to a blocked one', () => {
  const nav = buildNav(small([obj('t', 'dining-table', [2, 2])]));
  const n = nearestFree(nav, 0, 2.5, 2.5);
  assert.ok(n && nav.free(0, Math.floor(n.x), Math.floor(n.z)));
});

test('picking maths: floor cell, wall cell, cut-away walls', () => {
  const h = small();
  const o = { x: 3, y: 8, z: 12 }, d = { x: 0, y: -0.6, z: -0.8 };
  const p = rayPlaneY(o, d, 0);
  assert.ok(Math.abs(p.z - (12 - 8 / 0.6 * 0.8)) < 1e-9 && Math.abs(p.x - 3) < 1e-9);
  assert.deepEqual(cellAt(h, 3.2, 4.9), { space: 'main', cell: [3, 4] });
  assert.equal(cellAt(h, 7, 1), null);
  // from inside, looking at the north wall
  const w = rayWall(h, { x: 3.4, y: 1.5, z: 4 }, { x: 0, y: 0, z: -1 });
  assert.deepEqual([w.wall, w.along, w.y], ['n', 3, 1]);
  // from outside the south wall the south wall is cut away: the ray meets the far (north) wall instead
  const far = rayWall(h, { x: 3.4, y: 1.5, z: 9 }, { x: 0, y: 0, z: -1 });
  assert.equal(far.wall, 'n');
  assert.equal(rayWall(h, { x: 3.4, y: 5, z: 4 }, { x: 0, y: 0, z: -1 }), null, 'above the wall');
});
