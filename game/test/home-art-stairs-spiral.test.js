// Stairs art, spiral 2x2 (src/home/art/stairs/spiral.js). Pure node: the stair art contract (thread #542 brief),
// bounds inside the footprint, the climb path, the entry / exit openings, headroom on the walk line, the up:false rail
// opening towards +Z, the home compat voxels and the triangle budgets (outline off, AO off, eps 0, body + glow).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { toGeometry, RAMPS } from '../src/voxel/engine.js';
import { VOXEL } from '../src/voxel/contract.js';
import spiral, { build } from '../src/home/art/stairs/spiral.js';

const up = spiral.build({ up: true });
const down = spiral.build({ up: false });
const DEG = Math.PI / 180;

// every occupied voxel of a sculpt volume as [x, y, z, colour] in centred coordinates
function* cells(v) {
  if (!v) return;
  const g = v.grid;
  for (let z = 0; z < g.d; z++) for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
    const c = g.v[(z * g.h + y) * g.w + x];
    if (c) yield [x + v.min[0], y + v.min[1], z + v.min[2], c];
  }
}
const at = (v, x, y, z) => {
  const g = v.grid, ix = x - v.min[0], iy = y - v.min[1], iz = z - v.min[2];
  if (ix < 0 || iy < 0 || iz < 0 || ix >= g.w || iy >= g.h || iz >= g.d) return 0;
  return g.v[(iz * g.h + iy) * g.w + ix];
};
const tris = (o) => [o.body, o.glow].filter(Boolean).reduce((n, v) => {
  const geo = toGeometry(THREE, v.grid, { outline: false, ao: false, eps: 0, ramps: { ...RAMPS, ...o.ramps } });
  return n + (geo.index ? geo.index.count : geo.attributes.position.count) / 3;
}, 0);
const angleDeg = (x, z) => { let a = Math.atan2(z, x) / DEG; return a < 0 ? a + 360 : a; };
// clockwise-from-above angle from the start of tread 0 (105 deg), as the module lays the treads out
const rel = (x, z) => (angleDeg(x, z) - 105 + 720) % 360;

test('spiral: module contract', () => {
  assert.equal(spiral.id, 'spiral');
  assert.equal(spiral.build, build);
  for (const o of [up, down]) {
    assert.deepEqual(o.footprint, [2, 2]);
    assert.equal(o.scale, VOXEL);
    assert.equal(o.entry, '+z');
    assert.equal(o.exit, '+z');
    assert.ok(o.body?.grid?.v && Array.isArray(o.body.min));
    assert.ok(o.glow?.grid?.v, 'glow volume (lantern cores)');
    assert.ok(Array.isArray(o.path) && o.path.length === 12);
    // every material is a '#hex' or a ramp the engine or the module defines
    for (const v of [o.body, o.glow]) for (const [, , , c] of cells(v)) assert.ok(c[0] === '#' || RAMPS[c] || o.ramps[c], 'material ' + c);
  }
  assert.deepEqual(down.path, up.path, 'up:false returns the same path');
  assert.deepEqual([...spiral.build({ up: true }).body.grid.v], [...up.body.grid.v], 'deterministic');
});

test('spiral: bounds inside the 2x2 footprint and the storey', () => {
  for (const [o, ymax] of [[up, 96], [down, 28]]) {
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (const v of [o.body, o.glow]) for (const [x, y, z] of cells(v)) {
      const p = [x, y, z];
      for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], p[a]); hi[a] = Math.max(hi[a], p[a] + 1); }
    }
    assert.ok(lo[0] >= -32 && hi[0] <= 32 && lo[2] >= -32 && hi[2] <= 32, `x/z in [-32, 32]: ${lo} ${hi}`);
    assert.ok(lo[1] >= 0 && hi[1] <= ymax, `y in [0, ${ymax}]: ${lo[1]}..${hi[1]}`);
    assert.equal(hi[1], ymax, 'reaches the top of its range');
  }
});

test('spiral: path climbs clockwise on the walk circle from the +Z entry to the +Z exit at y = 96', () => {
  const p = up.path;
  assert.equal(p[0][1], 8);
  assert.equal(p[p.length - 1][1], 96);
  for (let i = 0; i < p.length; i++) {
    const [x, y, z] = p[i];
    assert.ok(Math.abs(Math.hypot(x, z) - 20) < 0.5, 'radius ~20');
    if (i) {
      assert.equal(y - p[i - 1][1], 8, '8-voxel risers');
      const step = (angleDeg(x, z) - angleDeg(p[i - 1][0], p[i - 1][2]) + 360) % 360;
      assert.ok(Math.abs(step - 30) < 1, 'clockwise 30 deg per tread');
    }
    // the walk line has a tread under it at its height
    assert.ok(at(up.body, Math.floor(x), y - 1, Math.floor(z)), `tread under path point ${i}`);
  }
  assert.ok(p[0][2] > 15 && p[0][0] < 0, 'first tread on the +Z side');
  assert.ok(p[11][2] > 19 && Math.abs(p[11][0]) < 1, 'exit tread centred on +Z');
});

test('spiral: headroom over the walk line and clear entry / exit treads', () => {
  for (const [x, y, z] of up.path) {
    for (let dy = 0; dy < 48 && y + dy < 96; dy++) for (const [dx, dz] of [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]])
      assert.equal(at(up.body, Math.floor(x) + dx, y + dy, Math.floor(z) + dz), 0, `headroom at ${x},${y + dy},${z}`);
  }
  // nothing stands on the entry tread (rel 0..30) or the exit landing (rel 330..360) across the flight width
  for (const [x, y, z] of cells(up.body)) {
    const r = Math.hypot(x + 0.5, z + 0.5), a = rel(x + 0.5, z + 0.5);
    if (r < 8.5 || r >= 27 || y < 2) continue; // column and its base / outer string / plinth
    if (a < 30) assert.ok(y < 9, `entry tread clear above y 8: ${x},${y},${z}`);
    if (a >= 330) assert.ok(y >= 85, `exit landing only (no rail): ${x},${y},${z}`);
  }
  // you can walk in under the top landing to the first riser from +Z
  for (let z = 22; z < 32; z++) for (let x = -5; x < 5; x++) for (let y = 2; y < 50; y++)
    assert.equal(at(up.body, x, y, z), 0, `entry approach clear at ${x},${y},${z}`);
});

test('spiral: up:false is a dark well with a rail open only towards +Z', () => {
  // ramp keys keep the well dark from above
  assert.equal(at(down.body, -20, 0, -5), 'dark');
  // the runner is the module's crimson ramp (true crimson top face)
  assert.equal(up.ramps.runner[0], '#c23a4e');
  assert.equal(at(up.body, 0, 95, 20), 'runner');
  let rim = 0;
  for (const [, , , c] of cells(down.body)) if (c === 'void') rim++;
  assert.ok(rim > 50, 'void rim ring');
  // the exit tread is flush with the curb and the treads below step down
  assert.ok(at(down.body, 0, 2, 20) && !at(down.body, 0, 3, 20), 'exit tread top at y 3');
  let openHits = 0, railByDir = { 0: 0, 180: 0, 270: 0 };
  for (const [x, y, z] of cells(down.body)) {
    const r = Math.hypot(x + 0.5, z + 0.5), d = angleDeg(x + 0.5, z + 0.5);
    if (y >= 4 && r >= 26.5 && d >= 64 && d <= 106) openHits++;
    if (y >= 21 && y < 24 && r >= 28.5) for (const k of Object.keys(railByDir)) if (Math.abs(((d - k + 540) % 360) - 180) < 5) railByDir[k]++;
  }
  assert.equal(openHits, 0, 'nothing above the curb across the +Z exit opening');
  for (const [k, n] of Object.entries(railByDir)) assert.ok(n > 0, `rail on the ${k} deg side`);
  // the column and its finial rise out of the well
  assert.ok(at(down.body, 0, 27, 0), 'finial tip');
});

test('spiral: home compat voxels', () => {
  assert.ok(at(up.body, 0, 48, 0), 'solid at (0,48,0) up');
  assert.ok(at(down.body, 0, 3, 0), 'solid at (0,3,0) down');
});

test('spiral: triangle budgets', () => {
  const tu = tris(up), td = tris(down);
  assert.ok(tu <= 10000, `up ${tu} <= 10000`);
  assert.ok(td <= 5000, `down ${td} <= 5000`);
});
