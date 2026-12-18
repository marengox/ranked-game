// Grand winding staircase art (game/src/home/art/stairs/grand-winding.js): contract shape, bounds, path, openings,
// headroom, compat voxels and triangle budgets. Pure node (no WebGL).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { toGeometry, RAMPS } from '../src/voxel/engine.js';
import art, { CORE, R_IN, T0, walkPath } from '../src/home/art/stairs/grand-winding.js';

const up = art.build({ up: true }), down = art.build({ up: false });
const at = (vol, x, y, z) => {
  const { grid: g, min } = vol, ix = x - min[0], iy = y - min[1], iz = z - min[2];
  if (ix < 0 || iy < 0 || iz < 0 || ix >= g.w || iy >= g.h || iz >= g.d) return 0;
  return g.v[(iz * g.h + iy) * g.w + ix];
};
const voxels = (vol) => {
  const out = [], { grid: g, min } = vol;
  for (let z = 0; z < g.d; z++) for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
    const m = g.v[(z * g.h + y) * g.w + x]; if (m) out.push([x + min[0], y + min[1], z + min[2], m]);
  }
  return out;
};
const tris = (o) => [o.body, o.glow].reduce((n, v) => n + toGeometry(THREE, v.grid, { scale: 1 / 32, origin: v.min.map((k) => -k), outline: false, ao: false, eps: 0, ramps: { ...RAMPS, ...o.ramps } }).index.count / 3, 0);
// the starter frame: u along the flight mouth (0 = inner stringer), v in front of it (towards the +Z entry)
const E = [Math.cos(T0), Math.sin(T0)], F = [Math.sin(T0), -Math.cos(T0)], O = [CORE[0] + R_IN * E[0], CORE[1] + R_IN * E[1]];

test('module shape and contract data', () => {
  assert.equal(art.id, 'grand-winding');
  assert.equal(typeof art.build, 'function');
  for (const o of [up, down]) {
    assert.deepEqual(o.footprint, [3, 3]);
    assert.equal(o.scale, 1 / 32);
    assert.equal(o.entry, '+z');
    assert.equal(o.exit, '-z');
    for (const v of [o.body, o.glow]) { assert.ok(v.grid && Array.isArray(v.min)); assert.equal(v.grid.v.length, v.grid.w * v.grid.h * v.grid.d); }
    for (const [name, ramp] of Object.entries(o.ramps)) { assert.equal(ramp.length, 5, name); for (const c of ramp) assert.match(c, /^#[0-9a-f]{6}$/, name); }
  }
  assert.deepEqual(up.path, down.path, 'up:false returns the same path');
  assert.deepEqual(art.build({ up: true }).body.grid.v, up.body.grid.v, 'deterministic');
});

test('every voxel sits inside the 3x3 footprint and the storey (up 0..96, down 0..28), materials resolve', () => {
  for (const [o, H] of [[up, 96], [down, 28]]) for (const v of [o.body, o.glow]) {
    const all = voxels(v);
    assert.ok(all.length > 0);
    for (const [x, y, z, m] of all) {
      assert.ok(x >= -48 && x < 48 && z >= -48 && z < 48 && y >= 0 && y < H, `${x},${y},${z}`);
      assert.ok(m[0] === '#' || RAMPS[m] || o.ramps[m], 'material ' + m);
    }
  }
  // the bounds are actually used: the piece reads as a 3x3 storey-high stair
  const b = voxels(up.body), ext = (i) => b.reduce(([lo, hi], p) => [Math.min(lo, p[i]), Math.max(hi, p[i])], [Infinity, -Infinity]);
  assert.ok(ext(0)[0] <= -46 && ext(0)[1] >= 45, 'x extent ' + ext(0));
  assert.ok(ext(2)[0] <= -46 && ext(2)[1] >= 44, 'z extent ' + ext(2));
  assert.equal(ext(1)[1], 95, 'top at y = 96');
});

test('path: entry tread ~8 to the gallery at 96, monotone, 12 risers of 8, treads >= 8 deep on the walk line', () => {
  const p = up.path;
  assert.deepEqual(p, walkPath());
  assert.equal(p[0][1], 8);
  assert.equal(p.at(-1)[1], 96);
  let risers = 0;
  for (let i = 1; i < p.length; i++) {
    const dy = p[i][1] - p[i - 1][1];
    assert.ok(dy >= 0, 'monotone in y');
    if (dy > 0) { assert.equal(dy, 8, 'riser 8'); risers++; assert.ok(Math.hypot(p[i][0] - p[i - 1][0], p[i][2] - p[i - 1][2]) >= 8.5, 'tread run ' + i); }
  }
  assert.equal(risers, 11, 'path rises 8 -> 96 (the first riser is the entry tread itself): 12 risers');
  for (const [x, y, z] of p) {
    assert.ok(Math.abs(x) < 48 && Math.abs(z) < 48);
    assert.ok(at(up.body, Math.floor(x), y - 1, Math.floor(z)), `a tread under ${x},${y},${z}`);
  }
  assert.ok(p[0][2] > 30, 'enters from the +Z side');
  assert.ok(p.at(-1)[2] < -40, 'exits on the -Z side');
});

test('headroom: nothing within 48 voxels above the walk line (except the ceiling at the top)', () => {
  for (const [x, y, z] of up.path) for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++)
    for (let yy = y; yy < Math.min(96, y + 48); yy++) assert.equal(at(up.body, Math.floor(x) + dx, yy, Math.floor(z) + dz), 0, `${x + dx},${yy},${z + dz}`);
});

test('entry opening: the full flight width over the starters is clear of rails and newels', () => {
  // the flight's clear width between the stringer faces is u 3.5..36.5 (33 voxels): every voxel column whose centre lies
  // in it, on the starters (v 1..32), has 44 voxels of air above its step
  const uvOf = (px, pz) => [(px - O[0]) * E[0] + (pz - O[1]) * E[1], (px - O[0]) * F[0] + (pz - O[1]) * F[1]];
  let n = 0;
  for (let z = -48; z < 48; z++) for (let x = -48; x < 48; x++) {
    const [u, v] = uvOf(x + 0.5, z + 0.5);
    if (u <= 3.5 || u >= 36.5 || v < 1 || v > 32) continue;   // a centre on a face belongs to the stringer
    let top = 0; while (top < 96 && at(up.body, x, top, z)) top++;
    for (let y = top; y < top + 44; y++) assert.equal(at(up.body, x, y, z), 0, `u ${u.toFixed(1)} v ${v.toFixed(1)} y ${y}`);
    n++;
  }
  assert.ok(n > 900, 'columns checked ' + n);
});

test('exit: the gallery landing is a floor at y = 96 reaching the -Z edge', () => {
  for (let z = -47; z <= -14; z += 3) for (let x = 30; x <= 46; x += 4) assert.ok(at(up.body, x, 95, z), `gallery ${x},${z}`);
  const [lx, , lz] = up.path.at(-2);
  assert.ok(at(up.body, Math.floor(lx), 95, Math.floor(lz)), 'landing under the arrival point');
});

test('up:false: dark well, fading treads, curb and rails on +Z/+X/-X/-Z, -Z open only at the exit', () => {
  assert.equal(at(down.body, 30, 0, 30), 'dark', 'well in the open front of the hole');
  assert.match(String(at(down.body, -30, 0, -30)), /^gwRunFade|^gwFade/, 'treads fade down in the well');
  for (const [x, z] of [[0, 46], [46, 20], [-46, 0]]) {
    let rail = false; for (let y = 20; y < 28; y++) rail ||= !!at(down.body, x, y, z);
    assert.ok(rail, `rail at ${x},${z}`);
  }
  // -Z: railed over the well (a handrail at y 20..27 above every column from the -X corner to the first exit post) ...
  for (let x = -46; x < 16; x++) {
    let rail = false; for (let z = -48; z < -43; z++) for (let y = 20; y < 28; y++) rail ||= !!at(down.body, x, y, z);
    assert.ok(rail, `-Z rail over the well at x ${x}`);
  }
  // ... and clear across the exit span x 22..42 (21 voxels, between the gilded posts), where the floor below is the
  // gallery (y 96) or the top tread one riser down (y 88), never the well
  for (let z = -48; z < -43; z++) for (let x = 22; x <= 42; x++) for (let y = 3; y < 28; y++) assert.equal(at(down.body, x, y, z), 0, `-Z exit clear ${x},${y},${z}`);
  for (let x = 22; x <= 42; x++) {
    assert.ok(at(up.body, x, 95, -47) || at(up.body, x, 87, -47), `floor under the exit at x ${x}, z -47`);
    for (let z = -46; z < -43; z++) assert.ok(at(up.body, x, 95, z) || at(up.body, x, 87, z), `floor under the exit at ${x},${z}`);
  }
  for (const x of [19, 45]) { let post = false; for (let y = 10; y < 17; y++) post ||= !!at(down.body, x, y, -46); assert.ok(post, 'gilded exit post at x ' + x); }
  const [ex, , ez] = down.path.at(-1);
  assert.ok(ex >= 22 && ex <= 42 && ez < -44, 'path exit inside the opening');
});

test('home compatibility voxels: (0, 48, 0) up and (0, 3, 0) down', () => {
  assert.ok(at(up.body, 0, 48, 0));
  assert.ok(at(down.body, 0, 3, 0));
});

test('triangle budgets (outline off, ao off, eps 0; body + glow): up <= 14000, down <= 7000', () => {
  const tu = tris(up), td = tris(down);
  assert.ok(tu <= 14000, 'up ' + tu);
  assert.ok(td <= 7000, 'down ' + td);
  assert.ok(voxels(up.glow).length > 0 && voxels(down.glow).length > 0, 'lantern glow in both');
});
