// Staircase kit, straight flights (src/home/art/stairs/straight.js). Pure node tests (no WebGL): the stair art contract
// (.scratch BRIEF / stairs/index.js), bounds inside the footprint, y ranges, an open entry and exit, a walkable path
// (12 risers of 8, monotone, run >= 8), headroom over the walking width, the home compat voxels, the stairwell ramp
// keys, determinism and triangle budgets (toGeometry outline:false, ao:false, eps:0; body + glow).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { toGeometry, RAMPS } from '../src/voxel/engine.js';
import { VOXEL } from '../src/voxel/contract.js';
import straight, { straight1, straight2, layout } from '../src/home/art/stairs/straight.js';

const VARIANTS = [];
for (const width of [1, 2]) for (const length of [3, 4, 5]) for (const up of [true, false]) VARIANTS.push({ width, length, up });
const BUDGET = { 1: 7000, 2: 10000 };
const tag = (v) => `${v.width}x${v.length} ${v.up ? 'up' : 'down'}`;

const at = (vol, x, y, z) => {
  const g = vol.grid, [x0, y0, z0] = vol.min, i = x - x0, j = y - y0, k = z - z0;
  if (i < 0 || j < 0 || k < 0 || i >= g.w || j >= g.h || k >= g.d) return 0;
  return g.v[(k * g.h + j) * g.w + i];
};
function bounds(vol) {
  const g = vol.grid, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (let z = 0; z < g.d; z++) for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (g.v[(z * g.h + y) * g.w + x]) {
    const p = [x + vol.min[0], y + vol.min[1], z + vol.min[2]];
    for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], p[a]); hi[a] = Math.max(hi[a], p[a] + 1); }
  }
  return { lo, hi };
}
const tris = (v, ramps) => (v ? toGeometry(THREE, v.grid, { scale: VOXEL, origin: v.min.map((n) => -n), outline: false, ao: false, eps: 0, ramps: { ...RAMPS, ...ramps } }).index.count / 3 : 0);
const near = (vol, [cx, cy, cz], r = 2) => {
  for (let y = cy - r; y <= cy + r; y++) for (let z = cz - r; z <= cz + r; z++) for (let x = cx - r; x <= cx + r; x++) if (at(vol, x, y, z)) return true;
  return false;
};

test('module ids and contract shape', () => {
  assert.equal(straight.id, 'straight');
  assert.equal(straight1.id, 'straight-1xN');
  assert.equal(straight2.id, 'straight-2xN');
  for (const m of [straight, straight1, straight2]) assert.equal(typeof m.build, 'function');
  assert.deepEqual(straight1.build({ length: 3 }).footprint, [1, 3]);
  assert.deepEqual(straight2.build({ length: 5, width: 1 }).footprint, [2, 5]);
  assert.deepEqual(straight.build().footprint, [1, 4]);
  for (const v of VARIANTS) {
    const o = straight.build(v);
    assert.deepEqual(o.footprint, [v.width, v.length], tag(v));
    assert.equal(o.scale, VOXEL);
    assert.equal(o.entry, '+z');
    assert.equal(o.exit, '-z');
    assert.ok(o.body.grid.w && o.body.grid.h && o.body.grid.d && o.body.min.length === 3, tag(v));
    assert.equal(Boolean(o.glow), v.width === 2, tag(v) + ' glow only on the ceremonial flight');
    assert.ok(Array.isArray(o.path) && o.path.length >= 12, tag(v));
  }
});

test('bounds stay inside the footprint and the storey (up) or the floor band (down)', () => {
  for (const v of VARIANTS) {
    const o = straight.build(v), W = v.width * 16, D = v.length * 16, H = v.up ? 96 : 28;
    for (const vol of [o.body, o.glow].filter(Boolean)) {
      const { lo, hi } = bounds(vol);
      assert.ok(lo[0] >= -W && hi[0] <= W, tag(v) + ' x ' + lo[0] + '..' + hi[0]);
      assert.ok(lo[2] >= -D && hi[2] <= D, tag(v) + ' z ' + lo[2] + '..' + hi[2]);
      assert.ok(lo[1] >= 0 && hi[1] <= H, tag(v) + ' y ' + lo[1] + '..' + hi[1]);
    }
    const b = bounds(o.body);
    if (v.up) { assert.equal(b.hi[1], 96, tag(v) + ' reaches the upper floor'); assert.equal(b.lo[1], 0); }
  }
});

test('path: 12 risers of 8 from the entry tread to the -Z exit at y 96, run >= 8, pitch 30..45 and gentler when longer', () => {
  let last = 99;
  for (const length of [3, 4, 5]) {
    const o = straight.build({ length }), p = o.path, D = length * 16;
    assert.equal(p[0][1], 8);
    assert.equal(p.at(-1)[1], 96);
    assert.equal(p.at(-1)[2], -D, 'ends on the -Z edge');
    assert.ok(p[0][2] < D && p[0][2] > D - 16, 'starts on the first tread');
    for (let i = 1; i < p.length; i++) {
      assert.ok(p[i][1] >= p[i - 1][1], 'y monotone');
      assert.ok(p[i][2] < p[i - 1][2], 'z towards -Z');
      assert.equal(p[i][1] % 8, 0);
      assert.equal(p[i][0], 0);
    }
    for (let i = 1; i < 11; i++) assert.ok(p[i - 1][2] - p[i][2] >= 7.9, 'tread run >= 8');
    assert.ok(o.pitch <= 45.01 && o.pitch >= 29.5, 'pitch ' + o.pitch);
    assert.ok(o.pitch < last); last = o.pitch;
    assert.deepEqual(straight.build({ length, up: false }).path, p, 'up:false returns the same path');
  }
});

test('walking width: every column tops out at its tread (nothing overhead), the entry and exit are open', () => {
  for (const v of VARIANTS.filter((v) => v.up)) {
    const o = straight.build(v), L = layout(v.width, v.length), D = v.length * 16;
    for (let z = -D; z < D; z++) for (let x = -L.half; x < L.half; x++) {
      let top = -1;
      for (let y = 95; y >= 0; y--) if (at(o.body, x, y, z)) { top = y + 1; break; }
      const k = L.treadAt(z), nose = L.r.findIndex((r, i) => i >= 1 && i <= 12 && r === z);
      const surface = Math.max(k * 8, nose > 0 ? nose * 8 : 0, v.width === 2 && z >= L.r[2] && z < D - 1 ? 8 : 0);
      const rod = v.width === 2 ? 1 : 0;
      assert.ok(top <= surface + rod, `${tag(v)} column (${x}, ${z}) tops at ${top}, tread surface ${surface}`);
      if (k) assert.ok(top >= surface, `${tag(v)} tread present at (${x}, ${z})`);
    }
    // the floor strip in front of the first riser is clear over the walking width
    for (let x = -L.half; x < L.half; x++) for (let y = 0; y < 96; y++) assert.equal(at(o.body, x, y, D - 1), 0, tag(v) + ' entry');
  }
});

test('home compat voxels: solid near (0, 48, 0) up and (0, 3, 0) down; the well is the dark ramp key', () => {
  for (const v of VARIANTS) {
    const o = straight.build(v);
    if (v.up) assert.ok(near(o.body, [0, 47, 0], 1), tag(v) + ' (0,48,0)');
    else {
      assert.ok(near(o.body, [0, 2, 0], 1), tag(v) + ' (0,3,0)');
      assert.equal(at(o.body, 0, 1, 0), 'dark', tag(v) + ' well at the centre');
    }
  }
});

test('stairwell: rails on +Z, +X and -X, open on -Z over the walking width', () => {
  for (const v of VARIANTS.filter((v) => !v.up)) {
    const o = straight.build(v), L = layout(v.width, v.length), W = v.width * 16, D = v.length * 16;
    const railAt = (x, z) => { for (let y = 18; y < 28; y++) if (at(o.body, x, y, z)) return true; return false; };
    for (let z = -D + 4; z < D - 4; z += 5) { assert.ok(railAt(W - 2, z), tag(v) + ' +X rail ' + z); assert.ok(railAt(-W + 1, z), tag(v) + ' -X rail ' + z); }
    for (let x = -W + 4; x < W - 4; x += 5) assert.ok(railAt(x, D - 2), tag(v) + ' +Z rail ' + x);
    for (let x = -L.half; x < L.half; x++) for (let z = -D; z < -D + 6; z++) for (let y = 3; y < 28; y++) assert.equal(at(o.body, x, y, z), 0, tag(v) + ' -Z exit open');
  }
});

test('deterministic builds and triangle budgets (body + glow)', () => {
  for (const v of VARIANTS) {
    const a = straight.build(v), b = straight.build(v);
    assert.deepEqual(a.body.grid.v, b.body.grid.v, tag(v));
    const n = tris(a.body, a.ramps) + tris(a.glow, a.ramps), cap = BUDGET[v.width] / (v.up ? 1 : 2);
    assert.ok(n <= cap, `${tag(v)} ${n} triangles > ${cap}`);
  }
});

test('custom ramps: every non-hex material is a returned ramp or a built-in key; library swaps the runner ramp', () => {
  for (const v of VARIANTS) for (const finish of ['oak', 'library']) {
    const o = straight.build({ ...v, finish });
    for (const [name, r] of Object.entries(o.ramps)) assert.ok(r.length === 5 && r.every((c) => /^#[0-9a-f]{6}$/.test(c)), name);
    for (const c of new Set([...o.body.grid.v, ...(o.glow?.grid.v ?? [])])) if (c && c[0] !== '#') assert.ok(o.ramps[c] || RAMPS[c], tag(v) + ' material ' + c);
    assert.ok(o.body.grid.v.includes('runner'), tag(v) + ' runner');
  }
  const oak = straight.build({ width: 1, length: 3 }), lib = straight.build({ width: 1, length: 3, finish: 'library' });
  assert.notEqual(oak.ramps.runner[1], lib.ramps.runner[1]);
  assert.deepEqual(straight.build({ finish: 'nope' }).body.grid.v, straight.build().body.grid.v);
});
