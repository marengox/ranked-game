// Home art, second half of the furniture catalog and the wall styles (src/home/art/furniture/<id>.js, styles/wall-<id>.js).
// Pure node tests (no WebGL): module shape, models stay inside their footprint and the wall plane, light contract
// (centred voxels, distance in voxels), triangle budgets, animation with stand-in joints, wall tiles.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { toGeometry } from '../src/voxel/engine.js';
import { FURNITURE, WALL_STYLES } from '../src/game/furniture.js';

const IDS = ['floor-lamp', 'candle-stand', 'lantern', 'wall-sconce', 'potted-plant', 'potted-tree', 'flower-box', 'painting', 'banner', 'mirror', 'wall-shelf', 'window', 'wall-clock', 'fireplace', 'training-dummy', 'guestbook-lectern'];
const LIGHTS = new Set(['floor-lamp', 'candle-stand', 'lantern', 'wall-sconce', 'fireplace']);
const art = {};
for (const id of IDS) art[id] = (await import('../src/home/art/furniture/' + id + '.js')).default;

// the voxel bounds of a model in centred model space (x, z about the footprint centre; wall pieces: z out from the wall)
function bounds(model) {
  const pos = {}, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  const place = (name) => { if (pos[name]) return pos[name]; const p = model.parts[name]; const base = p.parent ? place(p.parent) : [0, 0, 0]; return (pos[name] = [base[0] + p.at[0], base[1] + p.at[1], base[2] + p.at[2]]); };
  for (const [name, p] of Object.entries(model.parts)) {
    const o = place(name), g = p.grid;
    for (let z = 0; z < g.d; z++) for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (g.v[(z * g.h + y) * g.w + x]) {
      const w = [o[0] + x - p.pivot[0], o[1] + y - p.pivot[1], o[2] + z - p.pivot[2]];
      for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], w[a]); hi[a] = Math.max(hi[a], w[a] + 1); }
    }
  }
  return { lo, hi };
}
const stubs = (model) => Object.fromEntries(Object.keys(model.parts).map((n) => [n, { visible: true, position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1, setScalar(v) { this.x = this.y = this.z = v; } }, userData: {}, traverse() {} }]));

test('every module has the contract shape and a build() that returns a model', () => {
  for (const id of IDS) {
    const m = art[id];
    assert.equal(m.id, id);
    const model = m.build({ THREE });
    assert.ok(Object.keys(model.parts).length >= 1, id);
    for (const p of Object.values(model.parts)) { assert.ok(p.grid.w && p.grid.h && p.grid.d, id); assert.equal(p.pivot.length, 3); assert.equal(p.at.length, 3); }
    assert.equal(Boolean(m.light), LIGHTS.has(id), id + ' light');
    assert.equal(FURNITURE.some((f) => f.id === id), true, id + ' is in the catalog');
  }
});

test('models stand on y = 0 inside their footprint (floor) or on the wall plane (wall)', () => {
  for (const id of IDS) {
    const f = FURNITURE.find((x) => x.id === id), { lo, hi } = bounds(art[id].build({ THREE }));
    const [w, d] = f.footprint, T = 0.5;
    assert.ok(lo[1] >= -T, id + ' y min ' + lo[1]);
    if (f.mount === 'wall') {
      assert.ok(lo[2] >= -T && hi[2] <= 28, id + ' z ' + lo[2] + '..' + hi[2]);
      assert.ok(lo[0] >= -w * 16 - T && hi[0] <= w * 16 + T, id + ' x ' + lo[0] + '..' + hi[0]);
      assert.ok(hi[1] <= d * 32 + T, id + ' height ' + hi[1]);
    } else {
      assert.ok(lo[0] >= -w * 16 - T && hi[0] <= w * 16 + T, id + ' x ' + lo[0] + '..' + hi[0]);
      assert.ok(lo[2] >= -d * 16 - T && hi[2] <= d * 16 + T, id + ' z ' + lo[2] + '..' + hi[2]);
      assert.ok(hi[1] <= 96, id + ' height ' + hi[1]);
    }
  }
});

test('lights are in centred voxels, inside the piece, with a distance in voxels', () => {
  for (const id of LIGHTS) {
    const { at, distance, intensity, color } = art[id].light, f = FURNITURE.find((x) => x.id === id);
    assert.equal(at.length, 3); assert.ok(distance >= 60 && distance <= 400, id + ' distance'); assert.ok(intensity > 0); assert.match(color, /^#[0-9a-f]{6}$/i);
    const [w] = f.footprint;
    assert.ok(Math.abs(at[0]) <= w * 16, id + ' at x ' + at[0]);
    if (f.mount === 'wall') assert.ok(at[2] > 0 && at[2] < 28, id + ' at z'); else assert.ok(Math.abs(at[2]) <= 16, id + ' at z');
    assert.ok(at[1] > 0 && at[1] < 96);
  }
});

test('triangle budgets (with the outline hull): small pieces ~3k, big ones ~6k, nothing runaway', () => {
  const BIG = new Set(['fireplace', 'potted-tree', 'potted-plant', 'training-dummy']);
  for (const id of IDS) {
    const model = art[id].build({ THREE });
    let tris = 0;
    for (const p of Object.values(model.parts)) { const g = toGeometry(THREE, p.grid, { scale: 1 / 32, origin: p.pivot, ramps: model.ramps }); tris += g.index.count / 3 + g.userData.hullGeometry.index.count / 3; }
    assert.ok(tris < (BIG.has(id) ? 8000 : 4500), id + ' ' + tris);
  }
});

test('animate() runs with stand-in joints, normal and reduced, and is idempotent', (t) => {
  // The wall clock reads the real time: freeze it so "idempotent" isn't racing the second hand.
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-11-13T10:20:30.400Z') });
  for (const id of IDS) {
    const m = art[id], model = m.build({ THREE });
    if (!m.animate) continue;
    for (const reduced of [false, true]) {
      const parts = stubs(model);
      for (const t of [0, 0.7, 12.3]) m.animate(parts, { t, reduced });
      const a = JSON.stringify(parts); m.animate(parts, { t: 12.3, reduced }); m.animate(parts, { t: 12.3, reduced });
      assert.equal(JSON.stringify(parts), a, id + ' idempotent');
    }
  }
});

test('the clock shows the local time and drops the second hand under reduced motion', () => {
  const m = art['wall-clock'], parts = stubs(m.build({ THREE }));
  m.animate(parts, { t: 0, reduced: true });
  const d = new Date(), min = d.getMinutes(), h = (d.getHours() % 12) + min / 60;
  assert.ok(Math.abs(parts.minute.rotation.z + (min / 60) * Math.PI * 2) < 1e-6);
  assert.ok(Math.abs(parts.hour.rotation.z + (h / 12) * Math.PI * 2) < 1e-6);
  assert.equal(parts.second.visible, false);
});

test('wall styles: one 32 x 96 x 4 tile per WALL_STYLES id, no holes', async () => {
  for (const { id } of WALL_STYLES) {
    const s = (await import('../src/home/art/styles/wall-' + id + '.js')).default;
    assert.equal(s.id, id);
    const g = s.tile();
    assert.deepEqual([g.w, g.h, g.d], [32, 96, 4], id);
    for (let y = 0; y < 96; y++) for (let x = 0; x < 32; x++) assert.ok(g.v[y * 32 + x], id + ' hole at ' + x + ',' + y);   // z = 0 is always filled
  }
});
