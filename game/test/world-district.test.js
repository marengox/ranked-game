// Exercise the same data as Village terrain, placement and walking, without a renderer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDistrict } from '../src/world/district.js';
import { createLandscape } from '../src/world/landscape.js';

const roster = length => Array.from({ length }, (_, slot) => ({ id: 'player-' + slot, slot }));
const addresses = roster(36);
const paved = new Set(['cobble', 'path', 'plank']);

test('addresses grow out from the market, without moving earlier homes or reusing holes', () => {
  const few = [addresses[12], addresses[0], addresses[4]];
  const old = createDistrict({ addresses: few });
  const reordered = createDistrict({ addresses: [...few].reverse() });
  const grown = createDistrict({ addresses });
  assert.deepEqual(old.homes, reordered.homes);
  assert.deepEqual(old.trees, reordered.trees);
  assert.deepEqual(old.homes, grown.homes.filter(h => few.some(a => a.id === h.id)));
  const capital = grown.homes.filter(h => h.village === 0);
  assert.deepEqual(capital[0].center, { x: 0, y: 0, z: -11 });
  assert.ok(capital.length >= 6);
  assert.ok(capital.some(h => h.center.x > 6) && capital.some(h => h.center.x < -6));
  assert.ok(capital.some(h => h.center.z >= 18), 'follow the bridge to the far bank');
  assert.ok(grown.villages.length > 1);
  assert.ok(new Set(grown.homes.map(h => [h.front.x, h.front.z].join())).size === 4);
  const vacant = grown.homes[1].center;
  assert.ok(old.clear(vacant.x, vacant.z), 'a reserved address is not a phantom building');
});

test('the seed changes the sites, not just the paint; villages leave steep terrain and water intact', () => {
  const layouts = new Set();
  for (const seed of ['demo', 'cedar', 'aster']) {
    const d = createDistrict({ seed, addresses });
    const { column } = createLandscape(seed);
    const occupied = new Set();
    layouts.add(JSON.stringify(d.homes.map(h => [h.center.x, h.center.z])));
    for (const { slot, id, center, door, gate, front, village } of d.homes) {
      const { x, y, z } = center;
      assert.equal(id, addresses[slot].id);
      assert.equal(Math.abs(front.x) + Math.abs(front.z), 1);
      assert.deepEqual(door, { x: x + 5 * front.x, z: z + 5 * front.z });
      assert.equal(gate.x, x + 8 * front.x);
      assert.equal(gate.z, z + 8 * front.z);
      assert.ok(Math.abs(Math.sin(gate.yaw) + front.x) < 1e-6);
      assert.ok(Math.abs(Math.cos(gate.yaw) + front.z) < 1e-6);
      const market = d.villages[village];
      assert.ok(Math.hypot(x - market.x, z - market.z) < 80);
      for (let i = x - 6; i < x + 6; i++) for (let j = z - 6; j < z + 6; j++) {
        assert.ok(!occupied.has(i + ',' + j), 'non-overlapping footprints');
        occupied.add(i + ',' + j);
        const natural = column(i, j);
        assert.ok(!paved.has(natural.surface) && natural.surface !== 'water');
        assert.ok(Math.abs(y - natural.y) <= 1, 'no deep cuts or fills');
        assert.equal(d.height(i, j), y);
        assert.equal(d.site(i, j).y, y);
      }
    }
    for (const hub of d.villages) {
      for (let i = hub.x - 62; i < hub.x + 62; i++) for (let j = hub.z - 62; j < hub.z + 62; j++) {
        const s = column(i, j);
        if (s.surface === 'water' || s.surface === 'plank' || s.surface === 'snow') {
          assert.equal(d.ground(i, j), s.surface);
          assert.equal(d.height(i, j), s.y);
        }
      }
    }
  }
  assert.equal(layouts.size, 3);
});

// Flood only paved, walkable cell centres. This catches a lane stopping a
// single cell short, or a later pad, tree or porch interrupting an older path.
function walkFrom(d, start) {
  const queue = [start], seen = new Set([start.x + ',' + start.z]);
  for (const { x, z } of queue) {
    for (const [i, j] of [[x + 1, z], [x - 1, z], [x, z + 1], [x, z - 1]]) {
      const key = i + ',' + j;
      if (seen.has(key) || !paved.has(d.ground(i, j)) || !d.clear(i + 0.5, j + 0.5)) continue;
      seen.add(key);
      queue.push({ x: i, z: j });
    }
  }
  return seen;
}

test('a dry, connected walk from each market to every gate and door', () => {
  for (const seed of ['demo', 'ranked', 'cedar', 'aster']) {
    const d = createDistrict({ seed, addresses });
    assert.deepEqual(d.spawn, { x: 0, z: 4, yaw: Math.PI });
    const walks = d.villages.map((hub, index) => walkFrom(d, index ? hub : d.spawn));
    for (const { gate, door, front, village, slot } of d.homes) {
      assert.ok(walks[village].has(gate.x + ',' + gate.z), seed + ' isolated gate ' + slot);
      for (let t = 0; t <= 3; t += 0.125) {
        const x = door.x + t * front.x, z = door.z + t * front.z;
        assert.ok(d.clear(x, z), seed + ' blocked walk ' + slot);
        assert.ok(paved.has(d.ground(x, z)), seed + ' unpaved walk ' + slot);
      }
    }
  }
});

test('porch, side rails and window boxes rotate with the home around a walkable landing', () => {
  const { homes, clear } = createDistrict({ addresses });
  for (const { center: { x, z }, front: f } of homes) {
    const free = (u, v) => clear(x + f.z * u + f.x * v, z - f.x * u + f.z * v);
    for (const side of [-1, 1]) {
      assert.ok(free(side * 1.5, 5));
      assert.ok(!free(side * 1.6, 5), 'rail');
      assert.ok(!free(side * 3, 4.9), 'window box');
    }
    assert.ok(!free(-3.75, 5.5) && !free(3.625, 5.5));
    assert.ok(!free(5.8, 0) && !free(0, 0));
  }
});

test('the fountain, domestic trees and bridge leave room for exploration', () => {
  const { spawn, fountain, trees, ground, height, clear } = createDistrict({ addresses: addresses.slice(0, 3) });
  assert.ok(clear(spawn.x, spawn.z));
  assert.deepEqual(fountain, { x: 0, z: 0, radius: 1.5 });
  assert.equal(ground(0, 0), 'cobble');
  assert.ok(!clear(0, 0));
  assert.ok(!clear(fountain.radius + 0.2, 0));
  assert.ok(clear(fountain.radius + 0.25, 0));
  assert.ok(trees.some(t => t.kind === 'willow'));
  for (const tree of trees) {
    assert.equal(ground(tree.x, tree.z), 'grass');
    assert.equal(height(tree.x, tree.z), tree.y);
    assert.ok(!clear(tree.x, tree.z));
  }
  for (let z = -20; z < -2; z += 0.25) assert.ok(clear(7.5, z), 'gap to Blue Pass');
  assert.ok(!clear(0, -6.6) && !clear(0, -11) && !clear(5.3, -11) && !clear(0, -15.4));
  assert.ok(!clear(NaN, 0) && !clear(0, Infinity));
  const crossing = [];
  for (let z = 7; z < 17; z++) {
    if (ground(4.5, z) === 'water') crossing.push(height(4.5, z));
    assert.equal(height(0, z), 0, 'level crossing from square to shore');
  }
  assert.deepEqual(crossing, [-0.25, -0.25, -0.25]);
});

test('the seeded surface keeps column tops, ecology and footsteps aligned past old edges', () => {
  const a = createDistrict({ seed: 'spruce' });
  const b = createDistrict({ seed: 'spruce', addresses });
  const c = createDistrict({ seed: 'beech' });
  const sample = (d, x, z) => [d.height(x, z), d.ground(x, z)];
  const scan = d => {
    const result = [];
    for (let x = -840; x <= 840; x += 21) for (let z = -640; z <= 640; z += 23) {
      if (Math.abs(z) < 24) continue;
      const [y, surface] = sample(d, x, z);
      assert.ok(Number.isInteger(y * 4));
      assert.deepEqual(sample(d, x + 0.999, z + 0.999), [y, surface]);
      result.push([y, surface]);
    }
    return result;
  };
  const first = scan(a);
  const built = scan(b);
  for (let i = 0; i < built.length; i++) {
    if (first[i][1] === 'water' || first[i][1] === 'snow') assert.deepEqual(built[i], first[i]);
  }
  assert.notDeepEqual(scan(c), first);
  assert.deepEqual(scan(a), first, 'revisit after streaming out');
  for (const ground of ['rock', 'snow', 'sand', 'grass', 'water']) assert.ok(first.some(v => v[1] === ground), ground);
  const trees = a.woods.treesIn(-55, -95, 55, -24);
  assert.ok(trees.length > 10);
  for (const tree of trees) {
    assert.equal(a.height(tree.x, tree.z), tree.y);
    assert.equal(a.ground(tree.x, tree.z), 'grass');
    assert.ok(!a.clear(tree.x, tree.z));
  }
});

test('Blue Pass: continuous foot trail climbs to an open saddle flanked by higher broken summits', () => {
  for (const seed of ['demo', 'ranked', 'a', 'b']) {
    const d = createDistrict({ seed, addresses });
    const route = [[7, 18, 0], [4, 30, 1], [-4, 43, 3], [5, 56, 5.5], [8, 68, 8]];
    let previous = 0;
    for (let i = 1; i < route.length; i++) {
      const [ax, az] = route[i - 1], [bx, bz, by] = route[i];
      for (let z = az; z <= bz; z++) {
        const x = ax + (bx - ax) * (z - az) / (bz - az);
        assert.ok(d.clear(x, -z), seed + ' trail blocked at ' + [x, -z]);
        assert.equal(d.ground(x, -z), 'path');
        const y = d.height(x, -z);
        assert.ok(Math.abs(y - previous) <= 0.25);
        previous = y;
      }
      assert.equal(previous, by);
    }
    assert.ok(d.height(-24, -62) > 16 && d.height(29, -69) > 12);
    assert.ok(d.height(7, -88) < 8);
  }
});

test('Gullhaven: beach, connected sea, rock arms and a walkable pier with a clear berth', () => {
  const d = createDistrict({ seed: 'demo', addresses });
  assert.equal(d.ground(0, 32), 'sand');
  for (let z = 39; z < 94; z++) {
    assert.equal(d.ground(0, z), 'water');
    assert.equal(d.height(0, z), -0.5);
    assert.ok(d.clear(0, z));
  }
  assert.ok(d.height(-29, 54) >= 3.5 && d.height(22, 53) >= 3.5);
  for (let z = 36; z < 54; z++) {
    assert.ok(d.clear(-13.5, z));
    assert.equal(d.height(-13.5, z), 0);
    assert.equal(d.ground(-13.5, z), z < 40 ? 'cobble' : 'plank');
    if (z >= 42 && z <= 50) assert.equal(d.ground(-11, z), 'water');
  }
  for (let x = -17; x < -10; x++) assert.equal(d.ground(x, 52), 'plank');
});
