import test from 'node:test';
import assert from 'node:assert/strict';
import { createDistrict } from '../src/world/district.js';
import { createLandscape } from '../src/world/landscape.js';

const paving = new Set(['path', 'plank', 'cobble']);

function checkLanes(d, bridge) {
  const { x, z, axis, width, length, y } = bridge;
  const at = (along, across) => axis === 'x' ? [x + along, z + across] : [x + across, z + along];
  for (let across = 0.5 - width / 2; across < width / 2; across++) {
    let previous = d.height(...at(-length / 2 - 1, across));
    for (let t = -length / 2 - 1; t <= length / 2 + 1; t += 0.125) {
      const p = at(t, across), s = d.site(...p);
      assert.ok(d.clear(...p), `blocked bridge lane at ${p}`);
      assert.ok(paving.has(s.surface), `broken approach at ${p}`);
      assert.ok(Math.abs(s.y - previous) <= 0.5, `step at ${p}: ${previous} to ${s.y}`);
      previous = s.y;
      if (Math.abs(t) >= length / 2) continue;
      assert.equal(s.bridge, bridge);
      assert.equal(s.surface, 'plank');
      assert.equal(s.y, y);
      assert.ok(!d.clear(...at(t, Math.sign(across) * width / 2)), 'rail stops the walker');
    }
  }
}

test('a bridge on a sloping shore meets both lanes of both banks', () => {
  const d = createDistrict({ seed: 'beech', addresses: [{ id: 'end', slot: 118 }] });
  const span = d.bridges.find(b => b.z < -300);
  assert.ok(span, 'retain the useful crossing');
  checkLanes(d, span);
});

test('two roads leaving the same market leave room for each other’s handrails', () => {
  const d = createDistrict({ seed: 'aster', addresses: [{ id: 'end', slot: 971 }] });
  const { village } = d.homes[0];
  const routes = d.roads.filter(r => r.from === village || r.to === village);
  assert.ok(routes.length >= 2, 'keep both connections');
  const crossings = new Set();
  for (const { path } of routes) {
    const spans = path.map(p => d.site(p.x, p.z).bridge).filter(Boolean);
    assert.ok(spans.length, 'cross the channel');
    for (const b of spans) crossings.add(b);
  }
  assert.equal(crossings.size, 1, 'reuse the crossing before the fork');
  for (const b of crossings) checkLanes(d, b);
});

const addresses = Array.from({ length: 124 }, (_, slot) => ({ id: String(slot), slot }));

test('a reproducible walk links the demo markets around the bay without grading or cutting through plots', () => {
  const seed = 'demo', d = createDistrict({ seed, addresses });
  const shuffled = createDistrict({ seed, addresses: [...addresses].reverse() });
  assert.deepEqual(shuffled.roads, d.roads);
  const { column } = createLandscape(seed);
  const plots = new Set();
  for (const { center } of d.homes) {
    for (let x = center.x - 6; x < center.x + 6; x++) {
      for (let z = center.z - 6; z < center.z + 6; z++) plots.add(x + ',' + z);
    }
  }

  const markets = [d.spawn, ...d.villages.slice(1)];
  const neighbours = markets.map(() => []);
  let aroundBay = false;
  for (const { from, to, path } of d.roads) {
    neighbours[from].push(to);
    neighbours[to].push(from);
    const a = markets[from], b = markets[to];
    assert.deepEqual(path[0], { x: a.x, z: a.z });
    assert.deepEqual(path.at(-1), { x: b.x, z: b.z });
    const seen = new Set();
    let previous = d.height(a.x, a.z), length = 0, rise = 0, fall = 0;
    for (const [index, { x, z }] of path.entries()) {
      const key = x + ',' + z;
      assert.ok(!seen.has(key), 'backtracking spur at ' + key);
      seen.add(key);
      for (let u = x - 1; u <= x; u++) for (let v = z - 1; v <= z; v++) {
        const s = d.site(u, v);
        assert.ok(!plots.has(u + ',' + v), 'reserved yard');
        assert.ok(paving.has(s.surface), 'two-cell road');
        assert.equal(s.y, column(u, v).y, 'follow the terrain');
        if (u === x) assert.ok(Math.abs(s.y - d.height(u - 1, v)) <= 0.5);
        if (v === z) assert.ok(Math.abs(s.y - d.height(u, v - 1)) <= 0.5);
      }
      if (!index) continue;
      const p = path[index - 1], dx = x - p.x, dz = z - p.z;
      assert.equal(Math.max(Math.abs(dx), Math.abs(dz)), 1, 'no missing stretches');
      length += Math.hypot(dx, dz);
      for (let t = 0; t <= 1; t += 0.25) {
        const u = p.x + dx * t, v = p.z + dz * t;
        assert.ok(d.clear(u, v), 'obstacle at ' + [u, v]);
        const y = d.height(u, v);
        assert.ok(Math.abs(y - previous) <= 0.5);
        rise += Math.max(0, y - previous);
        fall += Math.max(0, previous - y);
        previous = y;
      }
    }

    // Find the pair whose straight line would cross a wide expanse of sea.
    const direct = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z));
    let wet = 0;
    for (let i = 0; i <= direct; i++) {
      const s = column(a.x + (b.x - a.x) * i / direct, a.z + (b.z - a.z) * i / direct);
      wet = s.surface === 'water' ? wet + 1 : 0;
      if (wet < 100) continue;
      assert.ok(length > direct && rise > 0 && fall > 0);
      assert.ok(path.every(p => d.ground(p.x, p.z) !== 'plank'), 'stay on land around the bay');
      aroundBay = true;
      break;
    }
  }
  assert.ok(aroundBay);
  const reached = new Set([0]);
  for (const i of reached) for (const j of neighbours[i]) reached.add(j);
  assert.equal(reached.size, markets.length);
});

test('narrow channels take a complete bridge in either direction, with the riverbed left in place', () => {
  for (const [seed, axis] of [['glacier', 'z'], ['fir', 'x']]) {
    const d = createDistrict({ seed, addresses }), land = createLandscape(seed);
    const spans = new Set(d.bridges.filter(b => b.width === 2));
    assert.ok([...spans].some(b => b.axis === axis));
    assert.deepEqual(d.bridges, createDistrict({ seed, addresses: [...addresses].reverse() }).bridges);
    for (const b of spans) {
      checkLanes(d, b);
      let water = 0;
      for (let i = 0; i < b.length; i++) for (const offset of [-0.5, 0.5]) {
        const along = i + 0.5 - b.length / 2;
        const x = b.x + (b.axis === 'x' ? along : offset), z = b.z + (b.axis === 'x' ? offset : along);
        const { below } = d.site(x, z);
        assert.deepEqual(below, land.column(x, z));
        if (below.surface === 'water') water++;
      }
      assert.ok(water >= 4, 'real channel, not a paved ford');
    }
    for (const { path } of d.roads) for (const p of path) spans.delete(d.site(p.x, p.z).bridge);
    assert.equal(spans.size, 0, 'no abandoned crossings after a detour');
  }
});
