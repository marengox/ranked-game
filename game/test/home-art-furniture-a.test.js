// The first half of the home furniture art (src/home/art/furniture/, styles/floor-*.js, lib/furniture-a.js): every
// module builds, follows the contract (id = file name, footprint-sized, centred, standing on y = 0, seats anchored) and
// stays inside the triangle budget. Floor tiles are one cell, 4 voxels thick, solid on top.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { FURNITURE, FLOOR_STYLES } from '../src/game/furniture.js';
import { RAMPS, meshData } from '../src/voxel/engine.js';

const MINE = ['wooden-chair', 'armchair', 'sofa', 'stool', 'bench', 'dining-table', 'round-table', 'desk', 'side-table', 'coffee-table', 'single-bed', 'chest', 'wardrobe-cabinet', 'bookshelf', 'dresser', 'rug-round', 'rug-long'];
const BIG = new Set(['single-bed', 'wardrobe-cabinet']);

for (const id of MINE) {
  test('furniture ' + id, async () => {
    const art = (await import('../src/home/art/furniture/' + id + '.js')).default, meta = FURNITURE.find((f) => f.id === id);
    assert.equal(art.id, id);
    const model = art.build({ THREE: null }), parts = Object.values(model.parts);
    assert.ok(parts.length >= 1);
    const [fw, fd] = meta.footprint, ramps = { ...RAMPS, ...model.ramps };
    let tris = 0;
    for (const p of parts) {
      if (p.parent) continue;
      assert.deepEqual(p.pivot, [fw * 16, 0, fd * 16], 'pivot at the footprint centre on the floor');
      assert.deepEqual(p.at, [0, 0, 0]);
      assert.equal(p.grid.w, fw * 32); assert.equal(p.grid.d, fd * 32);
      const m = meshData(p.grid, { ramps }); // throws on an unknown material
      tris += m.indices.length / 3;
    }
    assert.ok(tris > 0 && tris < (BIG.has(id) ? 5000 : 2500), id + ' has ' + tris + ' visible triangles');
    // nothing hangs below the floor and nothing leaves the footprint (the grid is the footprint, so check the bottom layer is used)
    const g = parts[0].grid;
    assert.ok(g.v.some((v, i) => v && Math.floor(i / g.w) % g.h === 0), 'touches the floor (y = 0)');
    if (meta.seat) {
      assert.ok(art.seat && Array.isArray(art.seat.at) && art.seat.at.length === 3, 'seat anchor');
      assert.ok(Math.abs(art.seat.at[0]) <= fw * 16 && Math.abs(art.seat.at[2]) <= fd * 16);
      assert.ok(art.seat.at[1] > 8 && art.seat.at[1] < 24, 'hips above the seat surface');
    } else assert.equal(art.seat, undefined);
  });
}

for (const s of FLOOR_STYLES) {
  test('floor style ' + s.id, async () => {
    const mod = (await import('../src/home/art/styles/floor-' + s.id + '.js')).default;
    assert.equal(mod.id, 'floor-' + s.id);
    const g = mod.tile();
    assert.deepEqual([g.w, g.h, g.d], [32, 4, 32]);
    for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) assert.ok(g.v[(z * 4 + 0) * 32 + x], 'solid column at ' + x + ',' + z);
    const m = meshData(g, { ramps: { ...RAMPS, ...mod.ramps } }); // throws on an unknown material
    assert.ok(m.indices.length / 3 < 2500, 'tile triangles ' + m.indices.length / 3);
  });
}

test('every file in furniture/ and styles/floor-* is a known id', () => {
  const dir = new URL('../src/home/art/furniture/', import.meta.url);
  for (const f of readdirSync(dir)) if (f !== 'index.js') assert.ok(FURNITURE.some((x) => x.id === f.slice(0, -3)), f);
  for (const f of readdirSync(new URL('../src/home/art/styles/', import.meta.url))) if (f.startsWith('floor-')) assert.ok(FLOOR_STYLES.some((x) => 'floor-' + x.id === f.slice(0, -3)), f);
});
