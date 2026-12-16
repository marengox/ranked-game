import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultHome } from '../src/game/home.js';
import { createOccupants } from '../src/home/occupants.js';

const seat = { key: 'chair#0', x: 2, z: 3, y: 0.5, yaw: 0, level: 0, approach: [2, 4] };
function setup(me = 'ben') {
  const world = { home: defaultHome(), seats: [seat] }, people = new Map();
  const make = id => {
    assert.equal(people.has(id), false, 'only one character per player');
    const avatar = {
      set(x, y, z, yaw) { avatar.at = { x, y, z, yaw }; },
      character: { play(clip) { avatar.clip = clip; } },
      remove() { people.delete(id); },
    };
    people.set(id, avatar);
    return avatar;
  };
  const cast = createOccupants({ world, me, owner: 'ada', make });
  return { cast, people, world };
}

test('a settled resident occupies a cushion, not floor or doorway navigation', () => {
  const { cast, people, world } = setup();
  assert.equal(cast.mine, people.get('ben'));
  cast.setPeers([], false);
  const owner = people.get('ada');
  assert.equal(owner.clip, 'sit');
  assert.equal(cast.canSit(seat), false);
  assert.equal(cast.canSit({ key: 'chair#1' }), true);
  world.seats = [];
  cast.reconcile();
  assert.equal(owner.clip, 'idle');
  assert.equal(cast.canSit(seat), true);
  assert.equal(people.size, 2);
});

test('online elsewhere, visiting and offline switch without a duplicate resident', () => {
  const { cast, people } = setup();
  cast.setPeers([], true);
  assert.equal(people.size, 1);
  const ada = { id: 'ada', x: 4, z: 6, yaw: Math.PI, mode: 'idle' };
  cast.setPeers([ada, { ...ada, id: 'ben' }, ada], true);
  assert.equal(people.size, 2);
  assert.equal(cast.canSit(seat), true);
  const owner = people.get('ada');
  assert.equal(owner.at.x, 4);
  cast.setPeers([{ ...ada, x: 5, mode: 'walk' }], true);
  cast.update(0.075);
  assert.equal(owner.at.x, 4.5);
  cast.update(0.15);
  assert.equal(owner.at.x, 5);
  cast.setPeers([], false);
  assert.equal(people.size, 2);
  assert.equal(people.get('ada').clip, 'sit');
  cast.setPeers([], true);
  assert.equal(people.has('ada'), false);
});

test('a disconnected owner does not take a seat from a live visitor or duplicate a local owner', () => {
  const { cast, people } = setup();
  cast.setPeers([], false, seat);
  assert.equal(people.get('ada').clip, 'idle');
  assert.equal(cast.canSit(seat), true);
  const own = setup('ada');
  own.cast.setPeers([], false);
  assert.equal(own.people.size, 1);
  assert.equal(own.cast.canSit(seat), true);
});


test('a visitor stays on the saved chair during previews and follows the next committed layout', () => {
  const { cast, people, world } = setup('ada');
  const sitting = [{ id: 'ben', seat: seat.key, x: seat.x, z: seat.z, yaw: seat.yaw, mode: 'idle' }];
  cast.setPeers(sitting, true);
  const visitor = people.get('ben');
  assert.equal(visitor.clip, 'sit');
  // A presence heartbeat can land while the owner has picked up the chair.
  world.editMode = true;
  world.seats = [];
  cast.setPeers(sitting, true);
  assert.equal(visitor.clip, 'sit', 'a preview must not unseat a visitor');
  world.editMode = false;
  world.seats = [{ ...seat, x: 7, yaw: Math.PI }];
  cast.reconcile();
  assert.deepEqual(visitor.at, { x: 7, y: 0, z: seat.z, yaw: Math.PI });
  cast.setPeers(sitting, true); // last pre-save heartbeat
  cast.update(0.2);
  assert.equal(visitor.at.x, 7);
  world.seats = [];
  cast.reconcile();
  assert.equal(visitor.clip, 'idle');
});

test('a parked resident yields to a visitor whose seat was granted before the owner left', () => {
  const { cast, people } = setup();
  cast.setPeers([], false);
  cast.setPeers([], false, seat);
  assert.equal(people.get('ada').clip, 'idle');
  assert.equal(cast.canSit(seat), true);
});
