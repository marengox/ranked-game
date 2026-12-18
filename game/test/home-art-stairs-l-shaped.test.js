// Staircase kit, L-shaped quarter-landing stair [2,3] (src/home/art/stairs/l-shaped.js). Pure node tests (no WebGL):
// contract shape, bounds, path (monotone, walkable pitch, headroom), entry/exit openings, compat voxels, budgets,
// left/right mirror, and the index.js bake.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { toGeometry, RAMPS } from '../src/voxel/engine.js';
import { VOXEL } from '../src/voxel/contract.js';
import art, { G1, G2 } from '../src/home/art/stairs/l-shaped.js';
import { registerStairArt, buildStairArt, disposeStairArt } from '../src/home/art/stairs/index.js';

const COMBOS = [];
for (const up of [true, false]) for (const turn of ['left', 'right']) for (const finish of ['oak', 'library']) COMBOS.push({ up, turn, finish });
const name = (o) => `${o.up ? 'up' : 'down'} ${o.turn} ${o.finish}`;
const at = (v, x, y, z) => {
  const [x0, y0, z0] = v.min, g = v.grid, ix = Math.floor(x) - x0, iy = Math.floor(y) - y0, iz = Math.floor(z) - z0;
  return ix < 0 || iy < 0 || iz < 0 || ix >= g.w || iy >= g.h || iz >= g.d ? 0 : g.v[(iz * g.h + iy) * g.w + ix];
};
function bounds(v) {
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], g = v.grid;
  for (let z = 0; z < g.d; z++) for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (g.v[(z * g.h + y) * g.w + x]) {
    const p = [x + v.min[0], y + v.min[1], z + v.min[2]];
    for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], p[a]); hi[a] = Math.max(hi[a], p[a] + 1); }
  }
  return { lo, hi };
}
// every solid voxel in [x0,x1) x [y0,y1) x [z0,z1) of the body
function solids(v, x0, y0, z0, x1, y1, z1) { const out = []; for (let z = z0; z < z1; z++) for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (at(v, x, y, z)) out.push([x, y, z]); return out; }
const tris = (d) => [d.body, d.glow].filter(Boolean).reduce((n, v) => n + toGeometry(THREE, v.grid, { outline: false, ao: false, eps: 0, ramps: { ...RAMPS, ...d.ramps } }).index.count / 3, 0);
const built = new Map(COMBOS.map((o) => [name(o), art.build(o)]));

test('contract shape', () => {
  assert.equal(art.id, 'l-shaped');
  for (const o of COMBOS) {
    const d = built.get(name(o));
    assert.deepEqual(d.footprint, [2, 3], name(o));
    assert.equal(d.scale, VOXEL);
    assert.equal(d.entry, '+z');
    assert.equal(d.exit, o.turn === 'right' ? '+x' : '-x', name(o));
    assert.ok(d.body.grid.v.length === d.body.grid.w * d.body.grid.h * d.body.grid.d && d.body.min.length === 3);
    assert.ok(d.glow && d.glow.grid.v.some(Boolean), name(o) + ' has a lantern glow');
    assert.ok(Array.isArray(d.path) && d.path.length >= 10 && d.path.every((p) => p.length === 3 && p.every(Number.isFinite)));
  }
  assert.deepEqual(art.build().exit, '-x', 'defaults: up, left, oak');
});

test('bounds inside the [2,3] footprint and the storey (up) / curb height (down)', () => {
  for (const o of COMBOS) {
    const d = built.get(name(o));
    for (const v of [d.body, d.glow]) {
      const { lo, hi } = bounds(v);
      assert.ok(lo[0] >= -32 && hi[0] <= 32 && lo[2] >= -48 && hi[2] <= 48, name(o) + ' xz ' + lo + ' ' + hi);
      assert.ok(lo[1] >= 0 && hi[1] <= (o.up ? 96 : 28), name(o) + ' y ' + lo[1] + '..' + hi[1]);
    }
  }
});

test('path: from the first tread to the exit, monotone, 8-voxel risers, walkable pitch, standing on real treads', () => {
  for (const o of COMBOS) {
    const { path, body } = built.get(name(o)), s = o.turn === 'right' ? -1 : 1;
    assert.equal(path[0][1], 8);
    assert.deepEqual(path.at(-1), [-32 * s, 96, -32], name(o) + ' ends on the exit edge');
    for (let i = 1; i < path.length; i++) {
      const [a, b] = [path[i - 1], path[i]], dy = b[1] - a[1], run = Math.hypot(b[0] - a[0], b[2] - a[2]);
      assert.ok(dy >= 0 && dy <= 8, name(o) + ' riser ' + dy);
      if (i === path.length - 1) { assert.ok(Math.abs(run - G2 / 2) < 0.01, 'last step: top tread centre to the exit edge (half a going)'); continue; }
      if (dy > 0) { const deg = Math.atan2(dy, run) * 180 / Math.PI; assert.ok(run >= 8 && deg <= 45, `${name(o)} step ${i}: run ${run.toFixed(2)} pitch ${deg.toFixed(1)}`); }
    }
    for (const p of path) for (const q of [p[0], p[2]]) assert.ok(Number.isFinite(q));
    if (!o.up) continue;
    for (const [x, y, z] of path.slice(0, -1)) {
      assert.ok(at(body, x, y - 1, z), `${name(o)} solid tread under (${x},${y},${z})`);
      assert.ok(!at(body, x, y, z), `${name(o)} free above the tread at (${x},${y},${z})`);
    }
  }
});

test('pitch of each part: lower 41.2 deg, flat landing at 64, upper 36.9 deg', () => {
  assert.ok(Math.abs(Math.atan2(8, G1) * 180 / Math.PI - 41.19) < 0.05);
  assert.ok(Math.abs(Math.atan2(8, G2) * 180 / Math.PI - 36.87) < 0.05);
  const b = built.get('up left oak').body;
  for (const [x, z] of [[6, -20], [16, -32], [26, -44]]) { assert.ok(at(b, x, 63, z) && !at(b, x, 64, z), 'landing at y 64'); }
});

test('headroom: nothing within 48 voxels above the walk line (up)', () => {
  for (const o of COMBOS.filter((c) => c.up)) {
    const { path, body } = built.get(name(o));
    for (const [x, y, z] of path.slice(0, -1)) {
      const hit = solids(body, Math.floor(x) - 3, y, Math.floor(z) - 3, Math.floor(x) + 3, Math.min(96, y + 48), Math.floor(z) + 3);
      assert.deepEqual(hit, [], `${name(o)} headroom at (${x},${y},${z})`);
    }
  }
});

test('entry and exit openings are clear over the full walking width', () => {
  for (const o of COMBOS.filter((c) => c.up)) {
    const b = built.get(name(o)).body, m = (x0, x1) => (o.turn === 'right' ? [-x1, -x0] : [x0, x1]);
    const [ex0, ex1] = m(4, 28);
    assert.deepEqual(solids(b, ex0, 8, 44, ex1, 60, 48), [], name(o) + ' entry (+Z) above the first tread');
    const [xx0, xx1] = m(-32, -24);
    assert.deepEqual(solids(b, xx0, 88, -44, xx1, 96, -20), [], name(o) + ' exit above the top tread');
  }
  for (const o of COMBOS.filter((c) => !c.up)) {
    const b = built.get(name(o)).body, [x0, x1] = o.turn === 'right' ? [29, 32] : [-32, -29];
    assert.deepEqual(solids(b, x0, 2, -44, x1, 28, -20), [], name(o) + ' no rail on the exit edge');
    const [r0, r1] = o.turn === 'right' ? [-32, -29] : [29, 32];
    assert.ok(solids(b, r0, 20, -44, r1, 28, 44).length > 100, name(o) + ' rail on the far side');
    assert.ok(solids(b, -32, 20, 45, 32, 28, 48).length > 20 || solids(b, -32, 20, 44, 32, 28, 48).length > 20, name(o) + ' rail on +Z');
    assert.ok(solids(b, -32, 20, -48, 32, 28, -45).length > 50, name(o) + ' rail on -Z');
  }
});

test('home compat voxels: (0,48,0) up, (0,3,0) down', () => {
  for (const o of COMBOS) {
    const b = built.get(name(o)).body, y = o.up ? 48 : 3;
    assert.ok(solids(b, -1, y - 1, -1, 1, y + 1, 1).length > 0, name(o));
  }
});

test('named ramps cover every non-hex material and are well formed', () => {
  for (const o of COMBOS) {
    const d = built.get(name(o)), all = { ...RAMPS, ...d.ramps };
    for (const v of [d.body, d.glow]) for (const m of new Set(v.grid.v)) if (m && m[0] !== '#') assert.ok(all[m], name(o) + ' unknown material ' + m);
    for (const r of Object.values(d.ramps)) assert.ok(r.length === 5 && r.every((c) => /^#[0-9a-f]{6}$/.test(c)));
  }
});

test('the down well reads dark from above (ramp keys, not lifted hex)', () => {
  for (const o of COMBOS.filter((c) => !c.up)) {
    const b = built.get(name(o)).body, s = o.turn === 'right' ? -1 : 1;
    assert.equal(at(b, 16 * s, 0, 20), 'dark', name(o));
    assert.ok(['void', 'dark'].includes(at(b, 16 * s, 1, -32) || at(b, 16 * s, 0, -32)), name(o) + ' landing deep in the well');
  }
});

test('right is the exact mirror of left', () => {
  for (const up of [true, false]) for (const finish of ['oak', 'library']) {
    const L = built.get(name({ up, turn: 'left', finish })), R = built.get(name({ up, turn: 'right', finish }));
    for (const k of ['body', 'glow']) {
      const a = L[k], b = R[k], g = a.grid;
      assert.equal(b.min[0], -(a.min[0] + g.w));
      let same = true;
      for (let z = 0; z < g.d && same; z++) for (let y = 0; y < g.h && same; y++) for (let x = 0; x < g.w; x++) if (a.grid.v[(z * g.h + y) * g.w + x] !== b.grid.v[(z * g.h + y) * g.w + (g.w - 1 - x)]) { same = false; break; }
      assert.ok(same, `${k} ${up} ${finish}`);
    }
    assert.deepEqual(R.path, L.path.map(([x, y, z]) => [x === 0 ? 0 : -x, y, z]));
  }
});

test('triangle budgets (outline:false, ao:false, eps:0): up <= 10000, down <= 5000', () => {
  for (const o of COMBOS) { const n = tris(built.get(name(o))); assert.ok(n <= (o.up ? 10000 : 5000), `${name(o)}: ${n}`); }
});

test('index.js bakes it into a group', () => {
  registerStairArt(art);
  const g = buildStairArt(THREE, { kind: 'l-shaped', up: true, turn: 'right', finish: 'library' });
  assert.equal(g.name, 'stairs:up');
  assert.equal(g.userData.exit, '+x');
  assert.deepEqual(g.userData.footprint, [2, 3]);
  assert.equal(g.children.length, 2);
  const d = buildStairArt(THREE, { kind: 'l-shaped', up: false });
  assert.equal(d.name, 'stairs:down');
  disposeStairArt();
});
