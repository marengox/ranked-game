import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { FAIR_STALLS, fairStall } from '../src/village/art/fair.js';
import { toGeometry } from '../src/voxel/engine.js';
import { VOXEL } from '../src/voxel/contract.js';

// Every filled voxel of a sculpt volume, in the stall's own voxel space
// (16 voxels per cell, origin at the footprint centre on the ground).
function voxels({ grid, min }) {
  const out = [];
  for (let z = 0; z < grid.d; z++) for (let y = 0; y < grid.h; y++) for (let x = 0; x < grid.w; x++) {
    const c = grid.v[(z * grid.h + y) * grid.w + x];
    if (c) out.push([x + min[0], y + min[1], z + min[2], c]);
  }
  return out;
}
const triangles = (v) => toGeometry(THREE, v.grid, { outline: false, ao: false, eps: 0 }).index.count / 3;
const PER_CELL = 16, STRIP = 16; // customer strip: z in [1, 1.5] units, voxels z >= 16
const units = (n) => n / PER_CELL;
// The two front posts with their stone shoes: x -24..-20 and 19..23, z 17..21.
const frontPost = (x, z) => (x < -19 || x >= 19) && z >= 17 && z < 22;

test('five fair stalls share the workshop contract', () => {
  assert.deepEqual(FAIR_STALLS, ['bakery', 'florist', 'potter', 'weaver', 'curios']);
  for (const kind of FAIR_STALLS) {
    const s = fairStall(kind);
    assert.equal(s.scale, 2 * VOXEL, kind);
    assert.equal(s.scale * PER_CELL, 1, kind);
    assert.deepEqual(s.footprint, [3, 3], kind);
    for (const part of ['frame', 'roof', 'lights']) {
      assert.ok(s[part]?.grid && s[part].min, `${kind} ${part}`);
      assert.ok(voxels(s[part]).length > 0, `${kind} ${part} is empty`);
    }
  }
  assert.throws(() => fairStall('tannery'), /unknown fair stall/);
});

test('every stall stays inside its 3x3 footprint, on the ground and under 3.4 units', () => {
  for (const kind of FAIR_STALLS) {
    const s = fairStall(kind);
    let top = 0;
    for (const part of ['frame', 'roof', 'lights']) {
      for (const [x, y, z] of voxels(s[part])) {
        assert.ok(x >= -24 && x < 24 && z >= -24 && z < 24, `${kind} ${part} voxel ${x},${y},${z} outside the footprint`);
        assert.ok(y >= 0, `${kind} ${part} below the ground`);
        top = Math.max(top, units(y + 1));
      }
    }
    assert.ok(top <= 3.4, `${kind} is ${top} units tall`);
    assert.ok(top >= 3, `${kind} pennant missing (${top})`);
  }
});

test('the customer strip in front of the counter is clear below head height', () => {
  for (const kind of FAIR_STALLS) {
    const s = fairStall(kind);
    let posts = 0;
    for (const [x, y, z] of voxels(s.frame)) {
      if (z < STRIP || units(y + 1) <= 0.07) continue;
      assert.ok(frontPost(x, z), `${kind} frame voxel ${x},${y},${z} blocks the customer strip`);
      posts++;
    }
    assert.ok(posts > 0, `${kind} has no front posts`);
    for (const [x, y, z] of voxels(s.lights)) assert.ok(z < STRIP, `${kind} light ${x},${y},${z} in the customer strip`);
    // Only the roof crosses the strip (lip, beam, valance, tassels, sign, arms), at 2 units or more.
    let lowest = Infinity;
    for (const [, y, z] of voxels(s.roof)) if (z >= STRIP) lowest = Math.min(lowest, units(y));
    assert.ok(lowest >= 2, `${kind} roof hangs to ${lowest} units over the strip`);
    // The counter front sits right at the strip edge so players can walk up to it.
    assert.ok(voxels(s.frame).some(([x, y, z]) => z === STRIP - 1 && y === 12 && x === 0), `${kind} counter front`);
  }
});

test('each stall fits the 5000 triangle budget across all three volumes', () => {
  for (const kind of FAIR_STALLS) {
    const s = fairStall(kind);
    const n = triangles(s.frame) + triangles(s.roof) + triangles(s.lights);
    assert.ok(n <= 5000, `${kind} uses ${n} triangles`);
  }
});

test('stalls build deterministically and every variant differs', () => {
  const key = (s) => ['frame', 'roof', 'lights'].map((p) => s[p].grid.v.join(',')).join('|');
  const seen = new Map();
  for (const kind of FAIR_STALLS) {
    const k = key(fairStall(kind));
    assert.equal(k, key(fairStall(kind)), `${kind} is not deterministic`);
    for (const [other, ok] of seen) assert.notEqual(k, ok, `${kind} matches ${other}`);
    seen.set(kind, k);
  }
  // Each awning has its own livery: the set of roof colours differs between every pair.
  const palettes = FAIR_STALLS.map((kind) => new Set(voxels(fairStall(kind).roof).map((v) => v[3])));
  for (let i = 0; i < palettes.length; i++) for (let j = i + 1; j < palettes.length; j++) {
    const a = palettes[i], b = palettes[j];
    assert.ok([...a].some((c) => !b.has(c)) || [...b].some((c) => !a.has(c)), `${FAIR_STALLS[i]} and ${FAIR_STALLS[j]} share an awning`);
  }
});

test('two lantern cores light every stall', () => {
  for (const kind of FAIR_STALLS) {
    const lit = voxels(fairStall(kind).lights);
    const left = lit.some(([x]) => x < 0), right = lit.some(([x]) => x > 0);
    assert.ok(left && right, `${kind} lantern cores`);
  }
});
