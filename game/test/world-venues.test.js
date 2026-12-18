import test from 'node:test';
import assert from 'node:assert/strict';
import { createDistrict } from '../src/world/district.js';
import { createMobility } from '../src/world/mobility.js';

const roster = count => Array.from({ length: count }, (_, slot) => ({ id: 'owner-' + slot, slot }));

test('working counters face an open landing; their walls, posts and fishing rack match the art', () => {
  for (const [seed, count] of [['demo', 124], ['ranked', 0], ['aster', 36], ['cedar', 4], ['glacier', 58]]) {
    const d = createDistrict({ seed, addresses: roster(count) });
    const ids = new Set(d.venues.map(v => v.id));
    assert.equal(ids.size, d.venues.length);
    for (const id of ['guild', 'library', 'stable', 'market', 'forge', 'tavern', 'harbour']) assert.ok(ids.has(id), seed + ':' + id);
    if (d.villages.length > 1) assert.ok(d.venues.some(v => v.village === 1));
    for (const { id, kind, x, y, z, center, front: f, enterable, footprint } of d.venues) {
      assert.equal(d.height(x, z), y);
      assert.ok(d.clear(x, z), id);
      assert.notEqual(d.ground(x, z), 'water');
      if (kind === 'harbour') continue;
      const clear = (u, v) => d.clear(center.x + f.z * u + f.x * v, center.z - f.x * u + f.z * v);
      if (enterable && footprint) {
        const [w, depth] = footprint;
        assert.ok(!clear(0, 0) && !clear(-(w / 2 - 1), -(depth / 2 - 1.5)), id);
        assert.ok(clear(0, depth / 2 + 1.5), id);
      } else if (kind === 'fair') {
        assert.ok(!clear(0, 0) && !clear(-1.3, 1.3) && !clear(1.3, 1.3), id);
        assert.ok(clear(0, 1.5) && clear(0, 2.5), id);
      } else {
        assert.ok(!clear(0, -1) && !clear(-1.75, 1.6) && !clear(1.75, 1.6));
        assert.ok(clear(0, 1.5) && clear(0, 2.5) && clear(1, 2), id);
      }
      for (const { center: home, gate } of d.homes) {
        assert.ok(Math.abs(home.x - center.x) >= 8 || Math.abs(home.z - center.z) >= 8);
        assert.ok(d.clear(gate.x, gate.z));
      }
    }
    const pier = d.venues.find(v => v.kind === 'harbour');
    assert.ok(!d.clear(-11.5, 53.5));
    assert.ok(createMobility({ district: d }).launchBoat(pier));
    for (const site of d.discoveries) {
      assert.ok(!d.clear(site.x, site.z));
      assert.ok(d.clear(site.landing.x, site.landing.z));
    }
  }
});

test('the survey and addresses ignore roster order; the shell follows construction, not rank', () => {
  const addresses = roster(12);
  const a = createDistrict({ seed: 'demo', addresses });
  addresses[1].stage = 7;
  const b = createDistrict({ seed: 'demo', addresses: addresses.reverse() });
  assert.deepEqual(a.venues, b.venues);
  assert.deepEqual(a.discoveries, b.discoveries);
  assert.deepEqual(a.homes[1].gate, b.homes[1].gate);
  assert.equal(a.homes[1].stage, 0);
  assert.equal(b.homes[1].stage, 7);
});

test('a move swaps only the occupied lot, keeping the survey, other Gates and a visitor’s known destinations', () => {
  const addresses = roster(4);
  const district = createDistrict({ seed: 'demo', addresses, surveySize: 68 });
  const { homes, lots, venues, roads, discoveries, clear } = district;
  assert.equal(lots.length, 68);
  const old = homes[0].center, next = lots.at(-1).center;
  const neighbour = homes[1];
  assert.ok(!clear(old.x, old.z) && clear(next.x, next.z));
  const moves = [...addresses.slice(1), { id: addresses[0].id, slot: 67, stage: 3 }];
  assert.equal(district.syncHomes(moves), true);
  assert.equal(district.syncHomes(moves), false);
  assert.equal(homes, district.homes);
  assert.equal(homes.at(-1).stage, 3);
  assert.ok(clear(old.x, old.z) && !clear(next.x, next.z));
  assert.equal(homes[0], neighbour);
  assert.equal(venues, district.venues);
  assert.equal(roads, district.roads);
  assert.equal(discoveries, district.discoveries);
  assert.deepEqual(homes.at(-1).gate, lots.at(-1).gate);
});
