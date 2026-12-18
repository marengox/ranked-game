// The Amber Bell exterior (halls/tavern.js): contract fields, footprint bounds, a clear door approach and the budget.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { toGeometry } from '../src/voxel/engine.js';
import { VOXEL } from '../src/voxel/contract.js';
import { tavern } from '../src/village/art/halls/tavern.js';

const art = tavern();
const U = art.scale; // world units per voxel
const PARTS = ['frame', 'roof', 'lights'];

// every filled voxel of a sculpt volume as its world-space box [x0, y0, z0, x1, y1, z1]
function* voxels({ grid, min }) {
  const { w, h, d, v } = grid;
  for (let z = 0; z < d; z++) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!v[(z * h + y) * w + x]) continue;
    const X = (x + min[0]) * U, Y = (y + min[1]) * U, Z = (z + min[2]) * U;
    yield [X, Y, Z, X + U, Y + U, Z + U];
  }
}
const extent = (vol) => {
  const e = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (const b of voxels(vol)) for (let i = 0; i < 3; i++) { e[i] = Math.min(e[i], b[i]); e[i + 3] = Math.max(e[i + 3], b[i + 3]); }
  return e;
};

test('the tavern exterior honours the hall contract fields', () => {
  assert.equal(art.scale, 2 * VOXEL);
  assert.deepEqual(art.footprint, [10, 8]);
  assert.equal(art.doorZ, 4);
  assert.equal(art.door.x, 0);
  assert.equal(art.door.z, 4);
  assert.equal(art.door.width, 2);
  assert.ok(art.door.height >= 2.5, `door height ${art.door.height}`);
  for (const k of PARTS) assert.ok(art[k]?.grid && Array.isArray(art[k].min), k);
  assert.ok(art.cutawayBoxes.length >= 2 && art.cutawayBoxes.length <= 4);
  for (const b of art.cutawayBoxes) {
    assert.equal(b.length, 6);
    for (let i = 0; i < 3; i++) assert.ok(b[i] < b[i + 3], `box ${b}`);
    assert.ok(b[0] >= -5 && b[3] <= 5 && b[2] >= -4 && b[5] <= 4 && b[1] >= 0, `box ${b} inside the footprint`);
    // standing at the door must not count as hidden by the body
    assert.ok(!(b[0] < 0 && b[3] > 0 && b[2] < art.doorZ && b[5] > art.doorZ - 0.5 && b[1] < 1), `box ${b} swallows the doorstep`);
  }
});

test('every volume stays inside the 10 x 8 footprint, on or above the ground, under 9 units', () => {
  for (const k of PARTS) {
    const [x0, y0, z0, x1, y1, z1] = extent(art[k]);
    assert.ok(x0 >= -5 && x1 <= 5, `${k} x ${x0}..${x1}`);
    assert.ok(z0 >= -4 && z1 <= 4, `${k} z ${z0}..${z1}`);
    assert.ok(y0 >= 0 && y1 <= 9, `${k} y ${y0}..${y1}`);
  }
  // the ridge sits around 7-7.5 units; only the chimney (east gable) rises above it
  let ridge = 0;
  for (const b of voxels(art.roof)) if (b[0] < 3.5) ridge = Math.max(ridge, b[4]);
  assert.ok(ridge >= 7 && ridge <= 7.75, `ridge ${ridge}`);
});

test('the door approach is clear from the recessed leaf out to the doorstep, and the leaf is drawn', () => {
  const leaf = art.door.leafZ;
  assert.ok(leaf > 0 && leaf < art.doorZ);
  const A = [-1, 0.07, leaf, 1, 2.6, art.doorZ]; // open box
  for (const k of PARTS) for (const b of voxels(art[k])) {
    const hit = b[0] < A[3] && b[3] > A[0] && b[1] < A[4] && b[4] > A[1] && b[2] < A[5] && b[5] > A[2];
    assert.ok(!hit, `${k} voxel ${b.map((n) => n.toFixed(3))} blocks the door approach`);
  }
  const closed = [...voxels(art.frame)].some((b) => b[0] <= 0 && b[3] > 0 && b[1] <= 1 && b[4] > 1 && b[5] === leaf);
  assert.ok(closed, 'the closed oak leaf faces the approach at leafZ');
});

test('the porch roof fades with the canopy: it is in the roof volume, and door.porch boxes the open porch', () => {
  const p = art.door.porch;
  assert.equal(p.length, 6);
  assert.ok(p[0] <= -1 && p[3] >= 1 && p[1] === 0 && p[5] >= art.doorZ && p[2] <= art.door.leafZ + 0.5, `porch ${p}`);
  assert.ok(p[0] >= -5 && p[3] <= 5 && p[2] >= -4 && p[5] <= 4);
  // nothing in the frame over the porch above the post caps (the bell bracket starts at |x| 1.5; the jetty beam,
  // upper wall and window sills end by z 2.625)
  for (const b of voxels(art.frame)) {
    const over = b[0] >= -1.5 && b[3] <= 1.5 && b[1] >= p[4] && b[2] >= 2.75 && b[5] <= 4; // in front of the wall trim
    assert.ok(!over, `frame voxel ${b.map((n) => n.toFixed(3))} over the porch should be roof`);
  }
  let porchRoof = 0;
  for (const b of voxels(art.roof)) if (Math.abs(b[0]) < 1.5 && b[2] >= 3 && b[1] >= p[4] && b[4] <= 4.5) porchRoof++;
  assert.ok(porchRoof > 100, `porch roof voxels in roof: ${porchRoof}`);
});

test('frame, roof and lights bake within 18000 triangles', () => {
  let total = 0;
  for (const k of PARTS) {
    const { grid, min } = art[k];
    const g = toGeometry(THREE, grid, { scale: art.scale, origin: min.map((n) => -n), outline: false, ao: false, eps: 0 });
    const n = g.index.count / 3;
    assert.ok(n > 0, k);
    total += n;
  }
  assert.ok(total <= 18000, `${total} triangles`);
});
