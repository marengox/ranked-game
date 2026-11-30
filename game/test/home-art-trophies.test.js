// Trophy art and the armor stand (src/home/art/trophies/*.js, src/home/art/stand.js): every trophy id has a module that builds
// valid grids with known materials inside the triangle budget. Pure node: the registries use import.meta.glob, so files are imported directly.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { TROPHIES } from '../src/game/trophies.js';
import { meshData, RAMPS } from '../src/voxel/engine.js';
import { VOXEL } from '../src/voxel/contract.js';

const dir = new URL('../src/home/art/trophies/', import.meta.url);
const ids = readdirSync(dir).filter((f) => f.endsWith('.js') && f !== 'index.js').map((f) => f.slice(0, -3));
const load = async (id) => (await import(new URL(`${id}.js`, dir))).default;
const hex = /^#[0-9a-fA-F]{6}$/;

// tris of a Model's parts as the viewer counts them: the visible mesh plus about 40% for the outline hull (measured against the viewer's count)
function triangles(model) {
  let tris = 0;
  for (const p of Object.values(model.parts)) {
    const d = meshData(p.grid, { scale: VOXEL, origin: p.pivot, ramps: { ...RAMPS, ...model.ramps, ...p.ramps } });
    tris += d.indices.length / 3;
  }
  return Math.round(tris * 1.4);
}

test('every trophy has art, and nothing else lives in the folder', () => {
  assert.deepEqual([...ids].sort(), TROPHIES.map((t) => t.id).sort());
});

for (const t of TROPHIES) {
  test(`${t.id}: a valid 1x1 floor piece`, async () => {
    const mod = await load(t.id);
    assert.equal(mod.id, t.id);
    const model = mod.build({ THREE: null });
    const names = Object.keys(model.parts);
    assert.ok(names.includes('main'));
    for (const [name, p] of Object.entries(model.parts)) {
      assert.equal(p.grid.v.length, p.grid.w * p.grid.h * p.grid.d, name);
      const ramps = { ...RAMPS, ...model.ramps, ...p.ramps };
      for (const m of p.grid.v) assert.ok(!m || hex.test(m) || ramps[m], `${t.id}/${name}: unknown material ${m}`);
      if (p.parent) assert.ok(names.includes(p.parent));
    }
    // a 1x1 piece standing on y = 0, centred on its cell: voxels stay inside 32 x 32 and touch the floor
    const g = model.parts.main.grid;
    assert.equal(g.w, 32); assert.equal(g.d, 32);
    assert.deepEqual(model.parts.main.pivot, [16, 0, 16]);
    assert.ok(g.v.some((m, i) => m && Math.floor(i / g.w) % g.h === 0), 'rests on the floor (y = 0)');
    const budget = t.kind === 'season' ? 6000 : 3600;
    assert.ok(triangles(model) <= budget, `${t.id}: ${triangles(model)} triangles (budget ${budget})`);
    if (mod.light) assert.ok(mod.light.color && mod.light.intensity > 0 && mod.light.at.length === 3);
  });
}

test('armor stand: base and pole with a mount for the mannequin', async () => {
  const stand = (await import('../src/home/art/stand.js')).default;
  assert.equal(stand.id, 'armor-stand');
  assert.equal(stand.figureAt.length, 3);
  const model = stand.build({ THREE: null });
  assert.ok(triangles(model) <= 3000, 'stand triangles: ' + triangles(model));
  const g = model.parts.main.grid;
  // the figure's feet stand on the plate (y = 3) and the figure's column is free of stand voxels above it
  const at = (x, y, z) => g.v[(Math.floor(z + 16) * g.h + y) * g.w + Math.floor(x + 16)];
  for (let y = stand.figureAt[1]; y < 40; y++) for (const x of [-4, 0, 3]) for (const z of [-3, 0, 5]) if (y > 3) assert.ok(!at(x, y, z), `stand voxel inside the figure at ${x},${y},${z}`);
});
