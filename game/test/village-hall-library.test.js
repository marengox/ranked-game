// The Map Room exterior (game/src/village/art/halls/library.js): contract, footprint bounds, the clear door
// approach and the triangle budget. OWNER: housed-cook-engmsq5 (art, task 3912).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { toGeometry } from '../src/voxel/engine.js';
import { VOXEL } from '../src/voxel/contract.js';
import { mapRoom } from '../src/village/art/halls/library.js';

const art = mapRoom();
const S = 1 / art.scale; // voxels per world unit (16)

function voxels(v, visit) {
  const { grid: g, min } = v;
  for (let z = 0; z < g.d; z++) for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
    const c = g.v[(z * g.h + y) * g.w + x];
    if (c) visit(x + min[0], y + min[1], z + min[2], c);
  }
}
const at = (v, x, y, z) => {
  const { grid: g, min } = v, i = x - min[0], j = y - min[1], k = z - min[2];
  return i >= 0 && j >= 0 && k >= 0 && i < g.w && j < g.h && k < g.d ? g.v[(k * g.h + j) * g.w + i] : 0;
};

test('the Map Room returns the hall exterior contract', () => {
  for (const k of ['frame', 'roof', 'lights']) assert.ok(art[k]?.grid && art[k].min, k);
  assert.equal(art.scale, 2 * VOXEL);
  assert.deepEqual(art.footprint, [10, 8]);
  assert.equal(art.doorZ, 4);
  assert.equal(art.door.x, 0);
  assert.equal(art.door.z, 4);
  assert.equal(art.door.width, 2);
  assert.ok(art.door.height >= 2.6 && art.door.height <= 4, `door height ${art.door.height}`);
  assert.ok(art.cutawayBoxes.length >= 2 && art.cutawayBoxes.length <= 4);
  for (const [x0, y0, z0, x1, y1, z1] of art.cutawayBoxes) {
    assert.ok(x0 < x1 && y0 < y1 && z0 < z1);
    assert.ok(x0 >= -5 && x1 <= 5 && z0 >= -4 && z1 <= 4 && y0 >= 0, 'cutaway box inside the footprint');
  }
});

test('every voxel sits inside the 10 x 8 footprint, on or above the ground, dome top near 9-10 units', () => {
  let top = 0;
  for (const k of ['frame', 'roof', 'lights']) voxels(art[k], (x, y, z) => {
    assert.ok(x >= -80 && x < 80 && z >= -64 && z < 64 && y >= 0, `${k} voxel ${x},${y},${z} outside the footprint`);
    top = Math.max(top, y + 1);
  });
  assert.ok(top / S >= 9 && top / S <= 10.25, `height ${top / S}`);
  let roofLow = Infinity;
  voxels(art.roof, (x, y) => { roofLow = Math.min(roofLow, y); });
  assert.ok(roofLow / S >= 2.9, 'the roof starts at the eaves');
});

test('the door is drawn closed in a recess and the approach x [-1, 1], y [0.07, 2.7] out to z = 4 is clear', () => {
  const leaf = [-8, 0, 8].map((x) => Math.max(...[10, 20, 30].map((y) => {
    for (let z = 63; z >= -64; z--) if (at(art.frame, x, y, z)) return z;
    return -Infinity;
  })));
  const front = Math.max(...leaf);
  assert.ok(Number.isFinite(front) && front < 40, `door leaf recessed (front voxel z ${front})`);
  const y0 = Math.floor(0.07 * S), y1 = Math.ceil(2.7 * S); // voxels overlapping the approach height
  for (const k of ['frame', 'roof', 'lights']) {
    for (let z = front + 1; z < 64; z++) for (let y = y0; y < y1; y++) for (let x = -16; x < 16; x++) {
      assert.equal(at(art[k], x, y, z), 0, `${k} blocks the door approach at ${x},${y},${z}`);
    }
  }
});

test('lights are emissive panes only (no overlap with the body) and the model stays within 22000 triangles', () => {
  voxels(art.lights, (x, y, z) => {
    assert.ok(!at(art.frame, x, y, z) && !at(art.roof, x, y, z), `light voxel ${x},${y},${z} inside the body`);
  });
  const parts = Object.fromEntries(['frame', 'roof', 'lights'].map((k) =>
    [k, toGeometry(THREE, art[k].grid, { outline: false, ao: false, eps: 0 }).index.count / 3]));
  const total = parts.frame + parts.roof + parts.lights;
  assert.ok(parts.lights > 0);
  assert.ok(total <= 22000, `Map Room uses ${total} triangles (${JSON.stringify(parts)})`);
});
