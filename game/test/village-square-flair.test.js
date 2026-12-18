// Village square flair kit: footprints, ground, bench seat height, bunting hang height and triangle budgets.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { toGeometry } from '../src/voxel/engine.js';
import {
  SQUARE_FLAIR, FLAIR_FOOTPRINTS, BENCH_SEAT_TOP, BENCH_SEATS, BUNTING_HANG_Y,
  squareBench, buntingPost, buntingRun,
} from '../src/village/art/square-flair.js';

const CELL = 32;
const voxels = ({ grid, min }) => {
  const out = [];
  for (let z = 0; z < grid.d; z++) for (let y = 0; y < grid.h; y++) for (let x = 0; x < grid.w; x++) {
    const c = grid.v[(z * grid.h + y) * grid.w + x];
    if (c) out.push([x + min[0], y + min[1], z + min[2], c]);
  }
  return out;
};
const bounds = (v) => {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of voxels(v)) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], p[i]); hi[i] = Math.max(hi[i], p[i] + 1); }
  return { lo, hi };
};
const tris = (v) => toGeometry(THREE, v.grid, { outline: false, ao: false, eps: 0 }).index.count / 3;
const volumes = (name) => { const v = SQUARE_FLAIR[name](); return name === 'post' ? [v.body, v.light] : [v]; };

test('every prop stands on the ground inside its footprint, centred on the origin', () => {
  assert.deepEqual(Object.keys(SQUARE_FLAIR).sort(), Object.keys(FLAIR_FOOTPRINTS).sort());
  for (const name of Object.keys(SQUARE_FLAIR)) {
    const [w, d] = FLAIR_FOOTPRINTS[name];
    for (const v of volumes(name)) {
      assert.ok(Array.isArray(v.min) && v.grid?.v, `${name}: { grid, min }`);
      const ps = voxels(v);
      assert.ok(ps.length > 0, `${name}: empty volume`);
      assert.ok(ps.every((p) => p[1] >= 0), `${name}: voxel below y = 0`);
      assert.ok(ps.every((p) => /^#[0-9a-f]{6}$/i.test(p[3])), `${name}: hex colours only`);
      // The bunting post's pennant and lantern fly overhead; only its foot is held to the 1 x 1 cell.
      const ground = name === 'post' ? ps.filter((p) => p[1] < 48) : ps;
      for (const [x, , z] of ground) {
        assert.ok(x >= -w * CELL / 2 && x < w * CELL / 2, `${name}: x ${x} outside ${w} cells`);
        assert.ok(z >= -d * CELL / 2 && z < d * CELL / 2, `${name}: z ${z} outside ${d} cells`);
      }
    }
    const lowest = Math.min(...volumes(name).map((v) => bounds(v).lo[1]));
    assert.equal(lowest, 0, `${name}: rests on the ground`);
  }
});

test('heights match the brief (pot ~0.8, urn ~1.1, post ~3.5 cells)', () => {
  const h = (name) => bounds(volumes(name)[0]).hi[1] / CELL;
  assert.ok(h('pot') > 0.7 && h('pot') < 0.95, `pot ${h('pot')}`);
  assert.ok(h('urn') > 1 && h('urn') < 1.25, `urn ${h('urn')}`);
  assert.ok(h('post') > 3.3 && h('post') < 3.7, `post ${h('post')}`);
});

test('bench seat top is at y = 13 across both seats and the backrest stands on the -Z side', () => {
  const bench = squareBench(), at = (x, y, z) => voxels(bench).some((p) => p[0] === x && p[1] === y && p[2] === z);
  assert.equal(BENCH_SEAT_TOP, 13);
  for (const x of [-20, -13, 0, 13, 20]) for (const z of [-4, 0, 3, 8]) {
    assert.ok(at(x, BENCH_SEAT_TOP - 1, z), `seat surface at ${x},${z}`);
    for (let y = BENCH_SEAT_TOP; y < 40; y++) assert.ok(!at(x, y, z), `clear above the seat at ${x},${y},${z}`);
  }
  assert.ok(at(0, 27, -13) && !at(0, 27, 13), 'backrest on -Z');
  assert.equal(BENCH_SEATS.length, 2);
  for (const s of BENCH_SEATS) assert.equal(s.at[1], BENCH_SEAT_TOP + 4);
});

test('bunting post: separate lantern core and a cord ring at the hang height', () => {
  const { body, light } = buntingPost();
  const lb = bounds(light), bb = bounds(body);
  assert.ok(lb.lo[1] > 40 && lb.hi[1] < bb.hi[1], 'lantern hangs on the pole');
  const lv = new Set(voxels(light).map((p) => p.slice(0, 3).join()));
  assert.ok(voxels(body).every((p) => !lv.has(p.slice(0, 3).join())), 'body and light do not overlap');
  const ring = voxels(body).filter((p) => p[1] === BUNTING_HANG_Y - 1 && p[2] === 0);
  assert.ok(ring.some((p) => p[0] > 2) && ring.some((p) => p[0] < -3), 'ring on both sides of the pole');
});

test('bunting run spans 0..cells along +X and meets the posts at the hang height, above head height', () => {
  for (const cells of [2, 3, 4.5, 7, 10]) {
    const run = buntingRun(cells), b = bounds(run);
    assert.equal(b.lo[0], 0);
    assert.equal(b.hi[0], Math.round(cells * CELL));
    assert.equal(b.hi[1], BUNTING_HANG_Y, `${cells}: cord ends at the hang height`);
    assert.ok(b.lo[1] > 60, `${cells}: lowest pennant tip ${b.lo[1]} stays well above a 44-voxel player`);
    const ends = voxels(run).filter((p) => p[0] === 0 || p[0] === b.hi[0] - 1);
    assert.ok(ends.some((p) => p[1] === BUNTING_HANG_Y - 1), `${cells}: cord end on the ring`);
  }
});

test('triangle budgets: <= 1500 per prop, bunting <= 120 per cell', () => {
  for (const name of Object.keys(SQUARE_FLAIR)) {
    const n = volumes(name).reduce((t, v) => t + tris(v), 0);
    assert.ok(n <= 1500, `${name}: ${n} triangles`);
  }
  for (const cells of [1, 2, 3, 4, 5, 6, 8, 10, 12]) {
    const n = tris(buntingRun(cells));
    assert.ok(n / cells <= 120, `bunting ${cells} cells: ${n} triangles`);
  }
});
