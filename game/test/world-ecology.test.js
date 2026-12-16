import test from 'node:test';
import assert from 'node:assert/strict';
import { createDistrict } from '../src/world/district.js';

const addresses = ['ada', 'ben', 'cleo', 'dev'].map((id, slot) => ({ id, slot }));
const demo = () => createDistrict({ seed: 'demo', addresses });

test('one stable site drives physical height, natural material and ecological fields across chunk seams', () => {
  const d = demo(), other = createDistrict({ seed: 'cedar', addresses });
  function survey(d) {
    const result = [];
    for (let z = -196; z <= 196; z += 7) for (let x = -320; x <= 320; x += 5) {
      const s = d.site(x, z);
      assert.deepEqual(d.site(x + 0.99, z + 0.5), s);
      assert.equal(d.height(x, z), s.y);
      if (Math.abs(z) > 17) assert.equal(d.ground(x, z), s.surface);
      assert.ok(s.depth >= 0 && s.slope >= 0 && Number.isFinite(s.temperature));
      for (const f of [s.green, s.humidity, s.moisture]) assert.ok(f >= 0 && f <= 1);
      result.push(s);
    }
    return result;
  }
  const sites = survey(d);
  assert.deepEqual(survey(d), sites, 'same site after leaving the cache window');
  const elseworld = survey(other);
  for (const key of ['geology', 'soil', 'depth', 'humidity', 'temperature', 'green']) {
    assert.ok(sites.some((s, i) => s[key] !== elseworld[i][key]), key);
  }
  assert.deepEqual(new Set(sites.map(s => s.geology)), new Set(['granite', 'sandstone', 'slate']));
  const soil = new Set(sites.map(s => s.soil));
  for (const name of ['sand', 'scree', 'loam', 'bare', 'clay', 'peat']) assert.ok(soil.has(name), name);
});

test('cool summits, eroded slopes, damp banks and shaded grass are related, not independent noise maps', () => {
  const d = demo();
  let high = [], low = [], steep = [], flat = [], dry = [], wet = [];
  for (let x = -192; x < 192; x += 2) for (let z = -240; z < 192; z += 2) {
    const s = d.site(x, z);
    if (s.surface === 'water') continue;
    if (s.y >= 16) high.push(s.temperature);
    if (s.y <= 3) low.push(s.temperature);
    if (s.slope >= 0.75) steep.push(s.depth);
    if (s.slope <= 0.125) flat.push(s.depth);
    if (s.surface === 'grass' && s.moisture < 0.4) dry.push(s.green);
    if (s.surface === 'grass' && s.moisture > 0.65) wet.push(s.green);
  }
  const mean = values => values.reduce((a, b) => a + b, 0) / values.length;
  assert.ok(mean(high) < mean(low) - 8);
  assert.ok(mean(steep) < mean(flat) / 2);
  assert.ok(mean(wet) > mean(dry) + 0.15);
  for (const x of [-20, 20]) {
    let z = 6;
    while (z < 17 && d.ground(x, z) !== 'water') z++;
    assert.ok(d.site(x, z - 1).moisture > d.site(x, z - 6).moisture, 'riparian margin');
  }
});

test('the reserved street and stream end; there is no causeway or tree-free belt across the wider world', () => {
  const d = demo();
  const heights = new Set(), river = new Set();
  for (let x = -640; x <= 640; x += 3) {
    if (Math.abs(x) < 100) continue;
    heights.add(d.height(x, 0));
    river.add(d.ground(x, 11));
  }
  assert.ok(heights.size > 15 && heights.has(-0.5));
  assert.ok(river.has('water') && river.has('grass') && river.has('rock'));
  assert.ok(d.woods.treesIn(-880, -15, 880, 15).some(t => Math.abs(t.x) > 100));
});

test('woodland and mixed undergrowth follow real soil, avoid paved routes and reproduce across split windows', () => {
  const d = demo(), { plantsIn, treesIn } = d.woods;
  const trees = treesIn(-80, -92, 80, 68);
  assert.ok(new Set(trees.map(t => t.species)).size >= 5);
  for (const t of trees) {
    const s = d.site(t.x, t.z);
    assert.ok(s.depth > 0.2 && s.temperature > -3);
    assert.equal(s.y, t.y);
    assert.equal(d.ground(t.x, t.z), 'grass');
    assert.equal(d.clear(t.x, t.z), false);
  }
  const plants = plantsIn(-80, -92, 80, 68);
  const split = [...plantsIn(-80, -92, 0, 68), ...plantsIn(0, -92, 80, 68)];
  assert.deepEqual(new Set(plants), new Set(split));
  assert.equal(plants.length, split.length);
  assert.deepEqual(new Set(plants.map(p => p.kind)), new Set(['bent', 'oat', 'berry', 'daisy', 'gorse']));
  assert.ok(plants.some(p => Math.abs(p.x) < 28 && p.z > 2 && p.z < 10), 'village verges');
  for (const p of plants) {
    assert.equal(d.ground(p.x, p.z), 'grass');
    assert.ok(d.clear(p.x, p.z));
    assert.equal(p.y, d.height(p.x, p.z));
    assert.ok(p.variation >= 0 && p.variation < 1);
  }
  plantsIn(512, 512, 540, 540);
  assert.deepEqual(plantsIn(-80, -92, 80, 68), plants);
});
