import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { toGeometry } from '../src/voxel/engine.js';
import { VOXEL } from '../src/voxel/contract.js';
import { guildHall } from '../src/village/art/halls/guild.js';

const hall = guildHall();
const S = hall.scale;
const volumes = { frame: hall.frame, roof: hall.roof, lights: hall.lights };

// every filled voxel of a sculpt volume as integer voxel coordinates (origin = footprint centre)
function* voxels({ grid, min }) {
  const { w, h, d, v } = grid;
  for (let z = 0; z < d; z++) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = v[(z * h + y) * w + x];
    if (c) yield [x + min[0], y + min[1], z + min[2], c];
  }
}
const bake = (vol) => toGeometry(THREE, vol.grid, { scale: S, origin: vol.min.map((n) => -n), outline: false, ao: false, eps: 0 });

test('guild hall honours the hall contract fields', () => {
  assert.equal(S, 2 * VOXEL);
  assert.deepEqual(hall.footprint, [12, 10]);
  assert.equal(hall.doorZ, 5);
  const { door } = hall;
  assert.equal(door.x, 0);
  assert.equal(door.z, 5);
  assert.equal(door.width, 3);
  assert.ok(door.height >= 3.5 && door.height <= 6, `door height ${door.height}`);
  assert.ok(door.leafZ > 3 && door.leafZ < 5, `door leaves at z=${door.leafZ}`);
  for (const name of Object.keys(volumes)) assert.ok(volumes[name]?.grid && volumes[name].min, name);
  assert.ok(hall.cutawayBoxes.length >= 2 && hall.cutawayBoxes.length <= 4);
  for (const b of hall.cutawayBoxes) {
    assert.equal(b.length, 6);
    const [x0, y0, z0, x1, y1, z1] = b;
    assert.ok(x0 < x1 && y0 < y1 && z0 < z1, `${b}`);
    assert.ok(x0 >= -6 && x1 <= 6 && z0 >= -5 && z1 <= 5 && y0 >= 0, `${b}`);
  }
});

test('guild hall stays inside its 12 x 10 footprint, on or above the ground, under 13.5 units', () => {
  for (const [name, vol] of Object.entries(volumes)) {
    let n = 0;
    for (const [x, y, z] of voxels(vol)) {
      n++;
      assert.ok(x >= -96 && x < 96 && z >= -80 && z < 80 && y >= 0, `${name} voxel ${x},${y},${z}`);
      assert.ok((y + 1) * S <= 13.5 + 1e-9, `${name} voxel ${x},${y},${z} above 13.5`);
    }
    assert.ok(n > 0, `${name} is empty`);
    const g = bake(vol);
    g.computeBoundingBox();
    const { min, max } = g.boundingBox;
    assert.ok(min.x >= -6 && max.x <= 6 && min.z >= -5 && max.z <= 5 && min.y >= 0 && max.y <= 13.5, `${name} ${JSON.stringify(g.boundingBox)}`);
  }
  // silhouette: the nave ridge stands about 10 units, the weathervane is the top of the village
  const roofTop = (x, z) => { let top = 0; for (const [vx, y, vz] of voxels(hall.roof)) if (vx === x && vz === z) top = Math.max(top, (y + 1) * S); return top; };
  const ridge = roofTop(0, 20);
  assert.ok(ridge >= 9.5 && ridge <= 10.6, `ridge ${ridge}`);
  const g = bake(hall.roof); g.computeBoundingBox();
  assert.ok(g.boundingBox.max.y > 13 && g.boundingBox.max.y <= 13.5, `fleche top ${g.boundingBox.max.y}`);
});

test('the grand doorway is open from the closed leaves out to the door point', () => {
  const { door } = hall;
  const hit = [];
  for (const [name, vol] of Object.entries(volumes)) {
    for (const [x, y, z] of voxels(vol)) {
      const X0 = x * S, X1 = X0 + S, Y0 = y * S, Y1 = Y0 + S, Z0 = z * S, Z1 = Z0 + S;
      if (X1 > -1.5 && X0 < 1.5 && Y1 > 0.07 && Y0 < 3.6 && Z1 > door.leafZ && Z0 < 5) hit.push(`${name} ${x},${y},${z}`);
    }
  }
  assert.deepEqual(hit.slice(0, 5), [], `${hit.length} voxels block the approach`);
  // the double doors are drawn closed right behind the approach, filling the opening at least 3 wide and 3.5 tall
  const leaf = new Set();
  for (const [x, y, z] of voxels(hall.frame)) if (z * S < door.leafZ && (z + 1) * S >= door.leafZ - 4 * S) leaf.add(`${x},${y}`);
  for (let x = -24; x < 24; x += 4) for (let y = 2; y < 56; y += 4) assert.ok(leaf.has(`${x},${y}`), `no door leaf at ${x},${y}`);
});

test('guild hall fits its triangle budget and keeps the lights to glass', () => {
  const tris = Object.fromEntries(Object.entries(volumes).map(([n, v]) => [n, bake(v).index.count / 3]));
  const total = tris.frame + tris.roof + tris.lights;
  assert.ok(total <= 26000, `guild hall uses ${total} triangles ${JSON.stringify(tris)}`);
  // emissive panes never share a voxel with the opaque body or the roof
  const solid = new Set();
  for (const vol of [hall.frame, hall.roof]) for (const [x, y, z] of voxels(vol)) solid.add(`${x},${y},${z}`);
  let panes = 0;
  for (const [x, y, z] of voxels(hall.lights)) { panes++; assert.ok(!solid.has(`${x},${y},${z}`), `light voxel ${x},${y},${z} inside the body`); }
  assert.ok(panes > 200, `${panes} glowing voxels`);
});

test('guild hall builds deterministically', () => {
  const again = guildHall();
  for (const n of Object.keys(volumes)) assert.deepEqual(again[n].grid.v, hall[n].grid.v, n);
});
