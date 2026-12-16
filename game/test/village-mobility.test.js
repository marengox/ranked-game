import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMobility } from '../src/world/mobility.js';
import { createDistrict } from '../src/world/district.js';

const pier = { x: 0, z: 0, kind: 'harbour' };
const district = {
  ground: (x, z) => z < 0 ? 'grass' : z < 2 ? 'plank' : z < 20 ? 'water' : 'sand',
  clear: (x, z) => x < 2,
};

test('on foot both approaches to the water are open and the banks are walkable again', () => {
  const m = createMobility({ district });
  assert.equal(m.speed(0, -1), 4);
  assert.equal(m.travel(0, 1.9), undefined);
  assert.equal(m.travel(0, 2), 'swim');
  const swim = m.speed(0, 2);
  assert.ok(swim > 0 && swim < 4);
  assert.equal(m.dismount(), false);
  assert.equal(m.travel(0, 19), 'swim');
  assert.equal(m.travel(0, 20), undefined);
  assert.equal(m.speed(0, 20), 4);
  assert.equal(m.travel(0, 19.99), 'swim');
  assert.equal(m.speed(0, 1.99), 4);
  assert.equal(m.travel(0, 1.99), undefined);
});

test('riding starts at rest, crosses planks, stops on entering water and does not resume ashore', () => {
  const notices = [];
  const m = createMobility({ district, notify: note => notices.push(note) });
  assert.equal(m.ride(0, 3), false);
  assert.equal(m.ride(3, -1), false);
  assert.equal(m.ride(0, -1), true);
  assert.equal(m.travel(0, -1), 'mount');
  assert.ok(m.speed(0, 1) > 4);
  assert.equal(m.clear(2, 1), false);
  assert.equal(m.travel(0, 1), 'mount', 'a blocked step does not commit a transition');
  const before = notices.length;
  assert.equal(m.travel(0, 2), 'swim');
  assert.equal(m.travel(0, 3), 'swim');
  assert.equal(notices.length, before + 1);
  assert.equal(m.travel(0, 20), undefined);
  assert.ok(m.ride(0, 21));
  assert.ok(m.dismount());
  assert.equal(m.travel(0, 21), undefined);
});

test('launch from Gullhaven puts the whole hull in clear water; swim out or beach on the pier', () => {
  const world = createDistrict({ seed: 'demo' });
  const harbour = world.venues?.find(v => v.id === 'harbour') ?? { ...pier, x: -13.5, z: 52 };
  const m = createMobility({ district: world });
  const { x, z, yaw } = m.launchBoat(harbour);
  assert.equal(x, -13.5);
  assert.ok(z >= 55 && z <= 56.5);
  assert.equal(yaw, 0);
  for (let u = x - 0.6; u <= x + 0.6; u += 0.1) {
    for (let v = z - 1; v <= z + 1; v += 0.1) {
      assert.ok(m.clear(u, v));
      assert.equal(world.ground(u, v), 'water');
    }
  }
  assert.equal(m.travel(x, z), 'boat');
  assert.ok(m.speed(x, z) > 4);
  assert.ok(m.dismount());
  assert.equal(m.travel(x, z), 'swim');
  m.launchBoat(harbour);
  assert.equal(m.travel(x, 54.1), 'boat');
  assert.equal(m.travel(x, 53.99), undefined);
  assert.equal(m.travel(x, 54.1), 'swim');
});

test('an off-centre post inside the beam rules out that berth but not an adjacent one', () => {
  const clear = (x, z) => Math.hypot(x - 0.32, z - 3) > 0.28;
  const m = createMobility({ district: { ...district, clear } });
  const berth = m.launchBoat(pier);
  assert.ok(berth && Math.abs(berth.x - 0.32) > 0.625);
});

test('borrowing never crosses blocked scenery or dry ground to reach another pool', () => {

  const wall = (x, z) => z < 1 || z > 1.5;
  for (const changes of [
    { clear: wall },
    { ground: (x, z) => z > 8 ? 'water' : 'sand' },
    { ground: (x, z) => Math.abs(x) < 0.4 && z > 2 ? 'water' : 'sand' },
  ]) {
    const m = createMobility({ district: { ...district, ...changes } });
    m.ride(0, -1);
    assert.equal(m.launchBoat(pier), null);
    assert.equal(m.travel(0, -1), 'mount');
  }
});

test('a map trip clears borrowed travel silently; scenery checks never project a route onto the rider', () => {
  const messages = [];
  const m = createMobility({ district, notify: x => messages.push(x) });
  m.launchBoat(pier);
  assert.ok(!m.clear(3, 4));
  assert.ok(m.clear(0, -10));
  assert.equal(m.travel(0, 5), 'boat');
  const count = messages.length;
  m.reset();
  assert.equal(messages.length, count);
  assert.equal(m.travel(0, 7), 'swim');
  m.ride(0, -1);
  m.reset();
  assert.equal(m.travel(0, -1), undefined);
});
