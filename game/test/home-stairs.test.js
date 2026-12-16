import test from 'node:test';
import assert from 'node:assert/strict';
import { buildEstate, estatePlans } from '../src/game/estate.js';
import { ITEMS } from '../src/game/catalog.js';
import { defaultHome } from '../src/game/home.js';
import { buildNav, seatsOf, spawnOf, levelY } from '../src/home/grid.js';
import { createController } from '../src/home/controller.js';
import { createOccupants } from '../src/home/occupants.js';

function visit(t, home, sharedSeats = false) {
  const keyboard = new EventTarget();
  let ctl;
  t.after(() => ctl?.dispose());
  for (const name of ['addEventListener', 'removeEventListener']) {
    const old = globalThis[name];
    globalThis[name] = keyboard[name].bind(keyboard);
    t.after(() => { if (old) globalThis[name] = old; else delete globalThis[name]; });
  }
  const key = (key, type = 'keydown') => keyboard.dispatchEvent(Object.assign(new Event(type), { key }));
  const exits = [], blocked = [], poses = [];
  const world = {
    canvas: { style: {} }, rig: { forward: () => ({ x: 0, z: -1 }) },
    pick: () => world.hit, setMarker() {}, setHover() {}, emit() {},
    setHome(next) { world.home = next; world.nav = buildNav(next); world.seats = seatsOf(next); },
    setLevel(level) { world.level = level; },
  };
  world.setHome(home);
  const avatar = { set(x, y, z) { poses.push({ x, y, z }); }, character: { play() {} } };
  ctl = createController({ world, avatar, start: spawnOf(home), sharedSeats, onExit: () => exits.push(ctl.position), onBlocked: e => blocked.push(e.reason) });
  const tap = hit => { world.hit = hit; ctl.tap({}); };
  const tick = (n = 300) => { for (let i = 0; i < n; i++) ctl.update(1 / 30); };
  return { ctl, world, tap, tick, key, exits, blocked, poses };
}

for (const kind of ['garden', 'yard']) test(`walk through a linked ${kind} door, stay inside the plot and leave only through the front door`, t => {
  const home = defaultHome(), [room] = home.spaces;
  home.objects = [];
  room.openings.push({ wall: 'w', at: 5, width: 2, kind: 'door', to: 'out' });
  home.spaces.push({ ...room, kind, id: 'out', origin: [-6, 0], size: [6, 8], openings: [{ wall: 'e', at: 5, width: 2, kind: 'door', to: 'main' }] });
  const { ctl, tap, key, tick, exits, blocked } = visit(t, home);
  tap({ space: 'out', cell: [5, 1] }); tick();
  assert.ok(Math.abs(ctl.position.x + 0.5) < 0.06 && Math.abs(ctl.position.z - 1.5) < 0.06);
  key('w'); tick(); key('w', 'keyup');
  assert.ok(ctl.position.z > 0);
  tap({ space: 'main', cell: [5, 7] }); tick();
  assert.ok(ctl.position.x > 5);
  assert.deepEqual(exits, []);
  tap({ ground: { x: 5, z: 8.7 } }); tick();
  assert.equal(exits.length, 1);
  assert.deepEqual(blocked, []);
});

test('remote walkers switch floors without interpolating through the wrong room; seats use their own height', () => {
  const home = defaultHome();
  const seat = { key: 'high#0', x: 2, z: 3, y: levelY(1) + 0.5, yaw: 0, level: 1, approach: [2, 4] };
  const world = { home, seats: [seat] }, at = {};
  const cast = createOccupants({ world, me: 'ada', owner: 'ada', make: id => ({
    set(x, y, z) { at[id] = [x, y, z]; }, character: { play() {} },
  }) });
  const pose = { id: 'ben', x: 4, z: 6, yaw: 0, mode: 'walk' };
  cast.setPeers([pose], true);
  assert.deepEqual(at.ben, [4, 0, 6]);
  cast.setPeers([{ ...pose, level: 1, x: 7 }], true);
  assert.deepEqual(at.ben, [7, levelY(1), 6]);
  cast.setPeers([{ ...pose, level: 1, seat: seat.key }], true);
  assert.deepEqual(at.ben, [2, levelY(1), 3]);
  assert.equal(cast.canSit(seat), false);
  cast.setPeers([pose], true);
  assert.deepEqual(at.ben, [4, 0, 6]);
});


function build(stages, option = 0) {
  const owned = new Set(ITEMS.map(i => i.id));
  let home = defaultHome();
  for (let i = 0; i < stages; i++) {
    const plan = estatePlans(home, owned).filter(p => p.available)[option];
    const result = buildEstate(home, plan.id, owned);
    assert.ok(result.ok, result.error);
    home = result.home;
  }
  return home;
}

function duplex(t) {
  const home = build(3);
  home.objects.push({ uid: 'high', kind: 'furniture', ref: 'wooden-chair', space: home.spaces[3].id, at: [6, 4], rot: 0 });
  return visit(t, home);
}

test('click walks to the stairs, climbs in view, sits upstairs and returns by E at the landing', t => {
  const { world, ctl, poses, key, tick, tap, exits, blocked } = duplex(t);
  const [up, down] = world.nav.stairs;
  key('e'); tick(); // away from the stairs
  assert.equal(ctl.state().level, 0);
  tap({ stair: up }); tick(10);
  assert.equal(ctl.state().mode, 'walk');
  assert.equal(ctl.state().level, 0);
  tick();
  assert.ok(poses.some(p => p.y > 0 && p.y < levelY(1)));
  assert.equal(ctl.state().level, 1);
  assert.equal(world.level, 1);
  assert.deepEqual(ctl.position, { x: 2.5, z: 5.5, y: levelY(1) });
  assert.equal(ctl.nearbyStair, down);
  tap({ object: 'high' }); tick();
  assert.equal(ctl.state().mode, 'sitting');
  assert.equal(ctl.position.y, levelY(1));
  tap({ space: up.to.space, cell: [2, 5] }); tick();
  key('e'); tick();
  assert.equal(ctl.state().level, 0);
  assert.equal(world.level, 0);
  assert.deepEqual(ctl.position, { x: 2.5, z: 5.5, y: 0 });
  assert.deepEqual(exits, []);
  assert.deepEqual(blocked, []);
});

test('edit preview never relocates the player; a discarded floor restores the ground entrance', t => {
  const { world, ctl, tick, tap, blocked } = duplex(t);
  tap({ stair: world.nav.stairs[0] }); tick();
  assert.equal(ctl.state().level, 1);
  ctl.setPaused(true);
  world.setLevel(0);
  tick();
  assert.equal(ctl.state().level, 1);
  ctl.setPaused(false);
  ctl.reconcile();
  assert.equal(world.level, 1);
  world.setHome(defaultHome());
  assert.equal(ctl.reconcile(), true);
  assert.equal(ctl.state().level, 0);
  assert.deepEqual(ctl.position, { x: 5, z: 7.5, y: 0 });
  assert.deepEqual(blocked, []);
});

for (const option of [0, 1]) test(`all linked rooms and landings in castle ${option + 1} can be reached and left on foot`, t => {
  const home = build(7, option), { ctl, world, tap, tick, exits, blocked } = visit(t, home);
  const levels = [0, 1, 2, 3, 2, 1, 0];
  for (const [i, level] of levels.entries()) {
    assert.equal(ctl.state().level, level);
    for (const s of home.spaces.filter(s => s.level === level)) {
      const cell = [Math.floor(s.size[0] / 2), 2];
      tap({ space: s.id, cell }); tick(500);
      const { x, z } = ctl.position;
      assert.equal(world.nav.spaceAt(level, Math.floor(x), Math.floor(z))?.id, s.id);
    }
    if (i === levels.length - 1) break;
    const stair = world.nav.stairs.find(s => s.from.level === level && s.to.level === levels[i + 1]);
    const { x, z } = stair.from;
    assert.equal(world.nav.free(level, Math.floor(x), Math.floor(z)), false);
    assert.ok(world.nav.canLand(level, x, z + 1));
    tap({ stair }); tick(500);
  }
  assert.equal(ctl.state().level, 0);
  assert.deepEqual(exits, []);
  assert.deepEqual(blocked, []);
});

test('a click on the near lip crosses the connecting door, but not a distant click outside the front step', t => {
  const home = build(1), { ctl, tap, tick, exits } = visit(t, home);
  tap({ space: 'main', cell: [0, 5], ground: { x: 0.1, z: 5.5 } }); tick();
  assert.ok(ctl.position.x < 0);
  tap({ space: home.spaces[1].id, cell: [5, 5], ground: { x: -0.1, z: 5.5 } }); tick();
  assert.ok(ctl.position.x > 0);
  tap({ ground: { x: 5, z: 9.6 } }); tick();
  assert.deepEqual(exits, []);
});

test('the upstairs landing, not an isolated floor pocket, determines claimable seats', () => {
  const home = build(3), space = home.spaces[3].id;
  const piece = (uid, ref, at) => ({ uid, ref, kind: 'furniture', space, at, rot: 0 });
  home.objects = [piece('isolated', 'wooden-chair', [8, 2])];
  for (let z = 0; z < 8; z++) home.objects.push(piece('wall-' + z, 'chest', [6, z]));
  assert.equal(seatsOf(home)[0].approach, null);
  home.objects.pop();
  assert.ok(seatsOf(home)[0].approach);
});

test('refresh during a climb stops at a valid landing instead of keeping the old route', t => {
  const { world, ctl, tap, tick, blocked } = duplex(t);
  tap({ stair: world.nav.stairs[0] });
  for (let i = 0; i < 100 && !ctl.position.y; i++) tick(1);
  assert.ok(ctl.position.y > 0 && ctl.position.y < levelY(1));
  world.setHome(structuredClone(world.home));
  assert.ok(ctl.reconcile());
  tick();
  assert.deepEqual(ctl.position, { x: 2.5, y: 0, z: 5.5 });
  assert.deepEqual(blocked, []);
});

test('a shared chair follows its saved floor and releases before taking the stairs', t => {
  const home = build(3);
  const { ctl, world, tap, tick } = visit(t, home, true);
  tap({ object: 'armchair' }); tick();
  assert.equal(ctl.state().seatRequest, 'armchair#0');
  ctl.resolveSeat('armchair#0', true);
  tick();
  assert.equal(ctl.state().mode, 'sitting');
  const next = structuredClone(home);
  next.objects.find(o => o.uid === 'armchair').space = next.spaces[3].id;
  world.setHome(next);
  ctl.reconcile();
  assert.equal(ctl.state().level, 1);
  assert.equal(ctl.state().mode, 'sitting');
  assert.equal(world.level, 1);
  tap({ stair: world.nav.stairs.find(s => s.from.level === 1) }); tick();
  assert.equal(ctl.state().seat, null);
  assert.equal(ctl.state().level, 0);
});
