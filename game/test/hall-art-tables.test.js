// Hall art, game tables (src/hall/art/{poker,chess,checkers,dice,map}-table.js). Pure node tests (no WebGL): the home
// furniture module contract, models inside the catalog footprint and height, the anchors data (surface, play area, seats
// outside the footprint facing the table), game pieces in their own parts, triangle budgets, animate() with stand-ins.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { toGeometry } from '../src/voxel/engine.js';
import { hallProp } from '../src/hall/art/catalog.js';

// id -> the loose game-piece parts (the runtime hides them while a live game draws real state) and the seat count
const SPEC = {
  'poker-table': { pieces: ['chips', 'cards', 'button'], seats: 6 },
  'chess-table': { pieces: ['pieces'], seats: 2 },
  'checkers-table': { pieces: ['pieces', 'taken'], seats: 2 },
  'dice-table': { pieces: ['cups', 'dice'], seats: 6 },
  'map-table': { pieces: ['charts'], seats: 0 },
};
const IDS = Object.keys(SPEC);
const LIGHTS = new Set(['map-table']), ANIMATED = new Set(['map-table']);
const art = {}, named = {};
for (const id of IDS) { const m = await import('../src/hall/art/' + id + '.js'); art[id] = m.default; named[id] = m.anchors; }

// each part's world offset (centred voxels), following parents
const offsets = (model) => {
  const pos = {};
  const place = (name) => { if (pos[name]) return pos[name]; const p = model.parts[name]; const base = p.parent ? place(p.parent) : [0, 0, 0]; return (pos[name] = [base[0] + p.at[0], base[1] + p.at[1], base[2] + p.at[2]]); };
  for (const name of Object.keys(model.parts)) place(name);
  return pos;
};
// every filled voxel of a part as its min corner in centred model space
function* voxels(model, name, pos = offsets(model)) {
  const p = model.parts[name], o = pos[name], g = p.grid;
  for (let z = 0; z < g.d; z++) for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (g.v[(z * g.h + y) * g.w + x]) yield [o[0] + x - p.pivot[0], o[1] + y - p.pivot[1], o[2] + z - p.pivot[2]];
}
function bounds(model, names = Object.keys(model.parts)) {
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], pos = offsets(model);
  for (const n of names) for (const w of voxels(model, n, pos)) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], w[a]); hi[a] = Math.max(hi[a], w[a] + 1); }
  return { lo, hi };
}
const stubs = (model) => Object.fromEntries(Object.keys(model.parts).map((n) => [n, { visible: true, position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1, setScalar(v) { this.x = this.y = this.z = v; } }, userData: {}, traverse() {} }]));

test('every table has the home furniture contract shape and is in the hall catalog', () => {
  for (const id of IDS) {
    const m = art[id], f = hallProp(id);
    assert.ok(f, id + ' in catalog'); assert.equal(f.mount, 'floor');
    assert.equal(m.id, id);
    assert.equal(typeof m.build, 'function');
    const model = m.build({ THREE });
    assert.ok(model.parts.table, id + ' has a table part');
    for (const p of Object.values(model.parts)) { assert.ok(p.grid.w && p.grid.h && p.grid.d, id); assert.equal(p.pivot.length, 3); assert.equal(p.at.length, 3); if (p.parent) assert.ok(model.parts[p.parent], id + ' parent'); }
    assert.equal(Boolean(m.light), LIGHTS.has(id), id + ' light');
    assert.equal(Boolean(m.animate), ANIMATED.has(id), id + ' animate');
    assert.equal(m.anchors, named[id], id + ' default export carries the named anchors');
    assert.deepEqual(m.build({ THREE }).parts.table.grid.v, model.parts.table.grid.v, id + ' builds the same every time');
  }
});

test('models stand on y = 0 inside their catalog footprint and height', () => {
  for (const id of IDS) {
    const f = hallProp(id), { lo, hi } = bounds(art[id].build({ THREE })), [w, d] = f.footprint, T = 0.5;
    assert.ok(lo[1] >= 0 && lo[1] <= T, id + ' stands on the floor ' + lo[1]);
    assert.ok(lo[0] >= -w * 16 - T && hi[0] <= w * 16 + T, id + ' x ' + lo[0] + '..' + hi[0]);
    assert.ok(lo[2] >= -d * 16 - T && hi[2] <= d * 16 + T, id + ' z ' + lo[2] + '..' + hi[2]);
    assert.ok(hi[1] <= f.height, id + ' height ' + hi[1] + ' > ' + f.height);
  }
});

test('anchors: a 22-24 voxel surface, a play area on it, seats outside the footprint facing the table', () => {
  for (const id of IDS) {
    const a = art[id].anchors, [w, d] = hallProp(id).footprint, model = art[id].build({ THREE });
    assert.ok(Number.isInteger(a.top) && a.top >= 22 && a.top <= 24, id + ' top ' + a.top);
    const [cx, cy, cz] = a.play.center, [pw, pd] = a.play.size;
    assert.equal(cy, a.top, id + ' play area on the surface');
    assert.ok(pw > 0 && pd > 0 && Math.abs(cx) + pw / 2 <= w * 16 && Math.abs(cz) + pd / 2 <= d * 16, id + ' play area inside the footprint');
    // the table part's surface under the play centre is the anchor's top
    let surf = -1;
    for (const [x, y, z] of voxels(model, 'table')) if (Math.floor(x) === Math.floor(cx) && Math.floor(z) === Math.floor(cz)) surf = Math.max(surf, y + 1);
    assert.equal(surf, a.top, id + ' surface under the play centre');
    assert.equal(a.seats.length, SPEC[id].seats, id + ' seats');
    for (const s of a.seats) {
      const [x, y, z] = s.at;
      assert.ok(Math.abs(x) > w * 16 || Math.abs(z) > d * 16, id + ' seat outside the footprint ' + s.at);
      assert.ok(y > 0 && y < a.top, id + ' seat hips below the top');
      const q = s.facing / (Math.PI / 2);
      assert.ok(Math.abs(q - Math.round(q)) < 1e-9, id + ' facing in quarter turns');
      assert.ok(Math.sin(s.facing) * -x + Math.cos(s.facing) * -z > 0, id + ' seat faces the table ' + s.at);
    }
  }
});

test('game pieces are separate parts on the surface, never inside the furniture', () => {
  for (const id of IDS) {
    const model = art[id].build({ THREE }), a = art[id].anchors, pos = offsets(model);
    const table = new Set(); for (const v of voxels(model, 'table', pos)) table.add(v.join());
    for (const name of SPEC[id].pieces) {
      assert.ok(model.parts[name], id + ' part ' + name);
      let n = 0;
      for (const v of voxels(model, name, pos)) { n++; assert.ok(!table.has(v.join()), id + ' ' + name + ' overlaps the table at ' + v); assert.ok(v[1] >= a.top - 1, id + ' ' + name + ' below the surface'); }
      assert.ok(n > 0, id + ' ' + name + ' is empty');
    }
    // with every game piece hidden, the furniture is still all there (the table part alone stands)
    const rest = Object.keys(model.parts).filter((n) => !SPEC[id].pieces.includes(n));
    assert.ok(bounds(model, rest).hi[1] >= a.top, id + ' furniture without pieces');
  }
});

test('triangle budgets (with the outline hull): <= 6000 per table', () => {
  for (const id of IDS) {
    const model = art[id].build({ THREE });
    let tris = 0;
    for (const p of Object.values(model.parts)) { const g = toGeometry(THREE, p.grid, { scale: 1 / 32, origin: p.pivot, ramps: model.ramps }); tris += g.index.count / 3 + g.userData.hullGeometry.index.count / 3; }
    assert.ok(tris <= 6000, id + ' ' + tris);
  }
});

test('the map table candle: a light in centred voxels over its flame, animate() idempotent, still under reduced motion', () => {
  const m = art['map-table'], { at, distance, intensity, color } = m.light;
  assert.equal(at.length, 3); assert.ok(distance >= 60 && distance <= 400); assert.ok(intensity > 0); assert.match(color, /^#[0-9a-f]{6}$/i);
  assert.ok(Math.abs(at[0]) <= 32 && Math.abs(at[2]) <= 32 && at[1] > m.anchors.top && at[1] <= hallProp('map-table').height);
  const model = m.build({ THREE });
  assert.ok(model.parts.flame, 'flame part');
  for (const reduced of [false, true]) {
    const parts = stubs(model);
    for (const t of [0, 0.7, 12.3]) m.animate(parts, { t, reduced });
    const a = JSON.stringify(parts); m.animate(parts, { t: 12.3, reduced }); m.animate(parts, { t: 12.3, reduced });
    assert.equal(JSON.stringify(parts), a, 'idempotent');
    if (reduced) assert.deepEqual([parts.flame.scale.x, parts.flame.scale.y, parts.flame.rotation.z], [1, 1, 0], 'still flame');
    else assert.notEqual(parts.flame.scale.y, 1, 'flickers');
  }
  // the model's own animate (assemble extra) is the module's
  assert.equal(model.animate, m.animate);
});
