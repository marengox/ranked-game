// Staircase kit, ladder [1,1] (src/home/art/stairs/ladder.js). Pure node: contract shape, bounds, y ranges, the open
// +Z step-off edge (exit '+z', contract change from Gilgamesh), path, compat voxels, budgets, determinism.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { toGeometry } from '../src/voxel/engine.js';
import { VOXEL } from '../src/voxel/contract.js';
import ladder from '../src/home/art/stairs/ladder.js';

const tris = (v) => (v ? toGeometry(THREE, v.grid, { scale: VOXEL, origin: v.min.map((n) => -n), outline: false, ao: false, eps: 0 }).index.count / 3 : 0);
const voxels = function* (v) {
  const g = v.grid;
  for (let z = 0; z < g.d; z++) for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
    const c = g.v[(z * g.h + y) * g.w + x];
    if (c) yield [x + v.min[0], y + v.min[1], z + v.min[2], c];
  }
};
const bounds = (...vs) => {
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (const v of vs) if (v) for (const p of voxels(v)) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], p[a]); hi[a] = Math.max(hi[a], p[a] + 1); }
  return { lo, hi };
};
const solidNear = (v, [x, y, z], r = 1) => { for (let dz = -r; dz <= r; dz++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (v.at(x + dx, y + dy, z + dz)) return true; return false; };

test('ladder exports the staircase kit contract', () => {
  assert.equal(ladder.id, 'ladder');
  for (const up of [true, false]) {
    const d = ladder.build({ up });
    assert.deepEqual(d.footprint, [1, 1]);
    assert.equal(d.scale, VOXEL);
    assert.equal(d.entry, '+z');
    assert.equal(d.exit, '+z');
    assert.ok(d.body?.grid && Array.isArray(d.body.min));
    assert.deepEqual(d.path, ladder.build({ up: !up }).path, 'up and down share the path');
  }
  assert.ok(ladder.build().body, 'build() defaults to up');
});

test('bounds stay inside the footprint and the y range', () => {
  const up = ladder.build({ up: true }), dn = ladder.build({ up: false });
  const a = bounds(up.body, up.glow), b = bounds(dn.body);
  for (const { lo, hi } of [a, b]) { assert.ok(lo[0] >= -16 && hi[0] <= 16); assert.ok(lo[2] >= -16 && hi[2] <= 16); assert.ok(lo[1] >= 0); }
  assert.equal(a.hi[1], 96, 'up reaches the upper floor');
  assert.ok(b.hi[1] <= 28, 'down stays below the rail height');
});

test('the stiles lean from z ~ +12 at the floor to z ~ -12 at the top, rungs every 8', () => {
  const v = ladder.build({ up: true }).body;
  const zAt = (y) => { const zs = []; for (let z = -16; z < 16; z++) if (v.at(10, y, z)) zs.push(z); return zs.reduce((s, z) => s + z, 0) / zs.length; };
  assert.ok(Math.abs(zAt(8) - 10) <= 2.5, 'stile near z +12 at the foot');
  assert.ok(Math.abs(zAt(88) + 10) <= 2.5, 'stile near z -12 at the head');
  for (let y = 8; y <= 88; y += 8) {
    let n = 0; for (let z = -16; z < 16; z++) if (v.at(0, y, z)) n++;
    assert.ok(n >= 1 && n <= 3, `one round rung crosses x = 0 at y ${y}`);
  }
});

test('entry clear: nothing in front of the ladder at the +Z side above the sill', () => {
  const v = ladder.build({ up: true }).body;
  for (let y = 3; y < 48; y++) for (let x = -8; x < 8; x++) for (let z = 13; z < 16; z++) assert.equal(v.at(x, y, z), 0, `entry blocked at ${x},${y},${z}`);
});

test('down hatch: dark well at y 0..3, curb, rail on -X / +X / -Z only, +Z step-off edge open', () => {
  const v = ladder.build({ up: false }).body;
  assert.ok(['dark', 'void'].includes(v.at(0, 2, 6)), 'dark well inside the hatch');
  assert.ok(v.at(0, 4, 13) || v.at(0, 3, 14), 'timber curb on the +Z edge');
  // above the curb (y >= 6), the +Z edge band (z 12..16) is empty except the two corner posts
  for (let y = 6; y < 28; y++) for (let x = -12; x < 12; x++) for (let z = 12; z < 16; z++) assert.equal(v.at(x, y, z), 0, `+Z edge blocked at ${x},${y},${z}`);
  const railAt = (pts) => pts.some(([x, z]) => v.at(x, 21, z));
  assert.ok(railAt([[0, -15], [0, -14], [0, -13]]), 'rail on -Z');
  assert.ok(railAt([[14, 0], [15, 0], [13, 0]]), 'rail on +X');
  assert.ok(railAt([[-15, 0], [-14, 0], [-13, 0]]), 'rail on -X');
});

test('path: straight climb from (0, 8, 12) to (0, 96, -12), then the step-off towards +Z', () => {
  const p = ladder.build().path;
  assert.deepEqual(p[0], [0, 8, 12]);
  assert.deepEqual(p.at(-2), [0, 96, -12]);
  assert.deepEqual(p.at(-1), [0, 96, 12]);
  for (let i = 1; i < p.length; i++) assert.ok(p[i][1] >= p[i - 1][1], 'monotone in y');
  for (let i = 1; i < p.length - 1; i++) assert.ok(p[i][2] < p[i - 1][2], 'climbs towards -Z');
  for (const q of p) assert.ok(Math.abs(q[0]) <= 16 && Math.abs(q[2]) <= 16);
});

test('home compatibility voxels', () => {
  assert.ok(solidNear(ladder.build({ up: true }).body, [0, 48, 0]), 'up: solid near (0, 48, 0)');
  assert.ok(solidNear(ladder.build({ up: false }).body, [0, 3, 0]), 'down: solid near (0, 3, 0)');
});

test('budgets and determinism', () => {
  const up = ladder.build({ up: true }), dn = ladder.build({ up: false });
  assert.ok(tris(up.body) + tris(up.glow) <= 3000, 'up <= 3000 triangles');
  assert.ok(tris(dn.body) + tris(dn.glow) <= 2000, 'down <= 2000 triangles');
  assert.ok(up.glow && tris(up.glow) > 0, 'lantern glow');
  assert.deepEqual(ladder.build({ up: true }).body.grid.v, up.body.grid.v);
});
