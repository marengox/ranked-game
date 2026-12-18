// Hall art, fittings (src/hall/art/{bar-counter,bar-back,grand-hearth,guild-crest-banner,hall-chandelier}.js).
// Pure node tests (no WebGL): the home furniture module contract, bounds against the hall catalog (floor / wall /
// ceiling conventions), the light contract, triangle budgets (with the outline hull, AO on, as the runtime meshes them),
// animate() with stand-in joints (normal and reduced motion), and the crest banner's tint / trim / emblem options.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { toGeometry } from '../src/voxel/engine.js';
import { HALL_PROPS, hallProp } from '../src/hall/art/catalog.js';

const IDS = ['bar-counter', 'bar-back', 'grand-hearth', 'guild-crest-banner', 'hall-chandelier'];
const LIGHTS = new Set(['grand-hearth', 'hall-chandelier']);
const BUDGET = { 'bar-counter': 6000, 'bar-back': 6000, 'guild-crest-banner': 6000, 'grand-hearth': 9000, 'hall-chandelier': 5000 };
const mods = {};
for (const id of IDS) mods[id] = await import('../src/hall/art/' + id + '.js');
const art = Object.fromEntries(IDS.map((id) => [id, mods[id].default]));
const banner = mods['guild-crest-banner'];

// where each part's joint sits in centred model space (voxels)
function placeAll(model) {
  const pos = {};
  const place = (n) => { if (pos[n]) return pos[n]; const p = model.parts[n]; const b = p.parent ? place(p.parent) : [0, 0, 0]; return (pos[n] = [b[0] + p.at[0], b[1] + p.at[1], b[2] + p.at[2]]); };
  for (const n of Object.keys(model.parts)) place(n);
  return pos;
}
// voxel bounds of a model in centred model space (x, z about the footprint centre; wall pieces: z out from the wall)
function bounds(model) {
  const pos = placeAll(model), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (const [n, p] of Object.entries(model.parts)) {
    const o = pos[n], g = p.grid;
    for (let z = 0; z < g.d; z++) for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (g.v[(z * g.h + y) * g.w + x]) {
      const w = [o[0] + x - p.pivot[0], o[1] + y - p.pivot[1], o[2] + z - p.pivot[2]];
      for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], w[a]); hi[a] = Math.max(hi[a], w[a] + 1); }
    }
  }
  return { lo, hi };
}
const stubs = (model) => Object.fromEntries(Object.keys(model.parts).map((n) => [n, { visible: true, position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1, setScalar(v) { this.x = this.y = this.z = v; } }, userData: {}, traverse() {} }]));
const atRest = (j) => j.position.x === 0 && j.position.y === 0 && j.position.z === 0 && j.rotation.x === 0 && j.rotation.y === 0 && j.rotation.z === 0 && j.scale.x === 1 && j.scale.y === 1 && j.scale.z === 1;
const colours = (model) => { const s = new Set(); for (const p of Object.values(model.parts)) for (const c of p.grid.v) if (c) s.add(c); return s; };

test('every fitting has the home furniture contract shape and is in the hall catalog', () => {
  for (const id of IDS) {
    const m = art[id];
    assert.equal(m.id, id);
    assert.equal(typeof m.build, 'function');
    assert.ok(hallProp(id), id + ' is in HALL_PROPS');
    const model = m.build({ THREE });
    assert.ok(Object.keys(model.parts).length >= 1, id);
    for (const [n, p] of Object.entries(model.parts)) {
      assert.ok(p.grid.w && p.grid.h && p.grid.d, id + ' ' + n);
      assert.equal(p.pivot.length, 3); assert.equal(p.at.length, 3);
      if (p.parent) assert.ok(model.parts[p.parent], id + ' ' + n + ' parent');
    }
    assert.equal(Boolean(m.light), LIGHTS.has(id), id + ' light');
    if (m.animate) assert.equal(model.animate, m.animate, id + ' model carries animate');
  }
  assert.equal(HALL_PROPS.filter((p) => IDS.includes(p.id)).length, IDS.length);
});

test('models stay inside their catalog footprint: floor on y = 0, wall on z = 0, ceiling below y = 0', () => {
  const T = 0.5;
  for (const id of IDS) {
    const f = hallProp(id), { lo, hi } = bounds(art[id].build({ THREE })), [w, d] = f.footprint;
    assert.ok(lo[0] >= -w * 16 - T && hi[0] <= w * 16 + T, id + ' x ' + lo[0] + '..' + hi[0]);
    if (f.mount === 'floor') {
      assert.ok(lo[1] >= -T && hi[1] <= f.height + T, id + ' y ' + lo[1] + '..' + hi[1]);
      assert.ok(lo[2] >= -d * 16 - T && hi[2] <= d * 16 + T, id + ' z ' + lo[2] + '..' + hi[2]);
    } else if (f.mount === 'wall') {
      assert.ok(lo[1] >= -T && hi[1] <= Math.min(f.height, d * 32) + T, id + ' y ' + lo[1] + '..' + hi[1]);
      assert.ok(lo[2] >= -T && hi[2] <= 28, id + ' z ' + lo[2] + '..' + hi[2]);
    } else {
      assert.equal(f.mount, 'ceiling');
      assert.ok(hi[1] <= T && lo[1] >= -f.height - T, id + ' y ' + lo[1] + '..' + hi[1]);
      assert.ok(hi[1] >= -1, id + ' reaches its ceiling pivot');
      assert.ok(lo[2] >= -d * 16 - T && hi[2] <= d * 16 + T, id + ' z ' + lo[2] + '..' + hi[2]);
    }
  }
});

test('the big pieces use their footprint: the bar is waist high, the hearth tall, the bar back ~70', () => {
  const h = (id) => bounds(art[id].build({ THREE })).hi[1];
  assert.ok(h('bar-counter') >= 34 && h('bar-counter') <= 56);
  assert.ok(h('bar-back') >= 64 && h('bar-back') <= 72);
  assert.ok(h('grand-hearth') >= 110 && h('grand-hearth') <= 128);
  assert.ok(bounds(art['hall-chandelier'].build({ THREE })).lo[1] <= -40);
});

test('lights are in centred voxels, inside the piece, with a distance in voxels', () => {
  for (const id of LIGHTS) {
    const { at, distance, intensity, color } = art[id].light, f = hallProp(id), [w, d] = f.footprint;
    assert.equal(at.length, 3);
    assert.ok(distance >= 60 && distance <= 600, id + ' distance');
    assert.ok(intensity > 0); assert.match(color, /^#[0-9a-f]{6}$/i);
    assert.ok(Math.abs(at[0]) <= w * 16 && Math.abs(at[2]) <= d * 16, id + ' at x/z');
    if (f.mount === 'ceiling') assert.ok(at[1] < 0 && at[1] > -f.height, id + ' at y'); else assert.ok(at[1] > 0 && at[1] < f.height, id + ' at y');
  }
});

test('triangle budgets with the outline hull: bar pieces and banner <= 6000, hearth <= 9000, chandelier <= 5000', () => {
  for (const id of IDS) {
    const model = art[id].build({ THREE });
    let tris = 0;
    for (const p of Object.values(model.parts)) { const g = toGeometry(THREE, p.grid, { scale: 1 / 32, origin: p.pivot, ramps: model.ramps }); tris += g.index.count / 3 + g.userData.hullGeometry.index.count / 3; }
    assert.ok(tris <= BUDGET[id], id + ' ' + tris + ' > ' + BUDGET[id]);
  }
});

test('animate() runs with stand-in joints, normal and reduced, is idempotent, and reduced motion keeps the rest pose', () => {
  for (const id of IDS) {
    const m = art[id];
    if (!m.animate) continue;
    for (const reduced of [false, true]) {
      const parts = stubs(m.build({ THREE }));
      for (const t of [0, 0.7, 12.3]) m.animate(parts, { t, reduced });
      const a = JSON.stringify(parts); m.animate(parts, { t: 12.3, reduced }); m.animate(parts, { t: 12.3, reduced });
      assert.equal(JSON.stringify(parts), a, id + ' idempotent');
      if (reduced) for (const [n, j] of Object.entries(parts)) assert.ok(atRest(j), id + ' ' + n + ' still under reduced motion');
    }
  }
  // the flames and the cloth do move with motion on
  const moved = (id, name) => { const parts = stubs(art[id].build({ THREE })); art[id].animate(parts, { t: 1.3, reduced: false }); return !atRest(parts[name]); };
  assert.ok(moved('grand-hearth', 'flame1')); assert.ok(moved('hall-chandelier', 'flame0')); assert.ok(moved('guild-crest-banner', 'cloth'));
});

test('animated parts follow the naming the studio and runtime glow on: flames, embers, glow', () => {
  const names = (id) => Object.keys(art[id].build({ THREE }).parts);
  assert.ok(names('grand-hearth').includes('embers'));
  assert.ok(names('grand-hearth').filter((n) => /^flame\d$/.test(n)).length >= 3);
  assert.equal(names('hall-chandelier').filter((n) => /^flame\d$/.test(n)).length, 8);
  assert.ok(names('bar-back').includes('glow'));
});

test('crest banner: options give distinct colours and emblems, bad options fall back to the defaults', () => {
  assert.deepEqual([...banner.BANNER_EMBLEMS], ['swallow', 'crown', 'star', 'tower']);
  const build = (o) => banner.default.build({ THREE, ...o });
  const teal = colours(build({})), red = colours(build({ tint: '#c64434' })), silver = colours(build({ trim: '#c3b9b0' }));
  assert.ok(teal.has('#16757a'), 'default field is guild teal');
  assert.ok(teal.has('#ffb739'), 'default trim is gold');
  assert.ok(red.has('#c64434') && !red.has('#16757a'), 'tint recolours the field');
  assert.ok(silver.has('#c3b9b0') && !silver.has('#ffb739'), 'trim recolours the metal');
  const emblemVoxels = (emblem) => { const g = build({ emblem }).parts.cloth.grid, out = []; for (let i = 0; i < g.v.length; i++) if (g.v[i] && Math.floor(i / (g.w * g.h)) >= 5) out.push(i); return out.join(','); };
  const shapes = banner.BANNER_EMBLEMS.map(emblemVoxels);
  assert.equal(new Set(shapes).size, 4, 'each emblem has its own shape');
  assert.equal(emblemVoxels('dragon'), shapes[0], 'unknown emblem falls back to the swallow');
  assert.deepEqual([...colours(build({ tint: 'teal', trim: 42 }))].sort(), [...teal].sort(), 'invalid colours fall back');
  const b = bounds(build({ tint: '#60438b', emblem: 'tower' }));
  assert.ok(b.lo[2] >= 0 && b.hi[1] <= 64 && b.lo[0] >= -16 && b.hi[0] <= 16, 'options keep the banner inside 1x2');
});
