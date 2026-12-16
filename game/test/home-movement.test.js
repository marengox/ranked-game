// Real editor, controller, seat art and navigation with a headless world and in-memory saves.
import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultHome } from '../src/game/home.js';
import { createEditor } from '../src/home/edit/editor.js';
import { createController } from '../src/home/controller.js';
import { buildNav, findPath, levelY, nearestFree, ownerSpot, seatsOf, spawnOf } from '../src/home/grid.js';
import armchair from '../src/home/art/furniture/armchair.js';
import chair from '../src/home/art/furniture/wooden-chair.js';
import sofa from '../src/home/art/furniture/sofa.js';

const art = (ref) => ({ armchair: armchair.seat, 'wooden-chair': chair.seat, sofa: sofa.seats })[ref];
const floor = (x, z) => ({ space: 'main', cell: [x, z] });

function visit(t, { home = defaultHome(), start = spawnOf(home), canSit, sharedSeats, extra } = {}) {
  const keys = new EventTarget();
  let ctl;
  t.after(() => ctl?.dispose());
  for (const name of ['addEventListener', 'removeEventListener']) {
    const old = globalThis[name];
    globalThis[name] = keys[name].bind(keys);
    t.after(() => { if (old) globalThis[name] = old; else delete globalThis[name]; });
  }
  const key = (key, type = 'keydown', repeat = false) => keys.dispatchEvent(Object.assign(new Event(type), { key, repeat }));
  const blocked = [], exits = [];
  const world = {
    rig: { forward: () => ({ x: 0, z: -1 }) }, canvas: { style: {} },
    pick: () => world.hit, setMarker() {}, setHover() {}, emit() {},
    setHome(next) {
      world.home = next;
      world.nav = buildNav(next, { extra }); // even the old parked-avatar hint must not block paths
      world.seats = seatsOf(next, art);
    },
    setEditMode(on) {
      ctl.setPaused(on);
      if (!on) ctl.reconcile();
    },
  };
  world.setHome(home);
  const avatar = { set(x, y, z, yaw) { avatar.pose = [x, y, z, yaw]; }, character: { play() {} } };
  ctl = createController({ world, avatar, start, canSit, sharedSeats, onExit: () => exits.push(ctl.position), onBlocked: ({ reason }) => blocked.push(reason) });
  const editor = createEditor({ world, client: { save: async (home) => ({ home }) } });
  const tap = (hit) => { world.hit = hit; ctl.tap({}); };
  const tick = (frames = 300) => { for (let i = 0; i < frames; i++) ctl.update(1 / 60); };
  const sit = () => {
    tap({ object: 'armchair' }); tick();
    assert.equal(ctl.state().mode, 'sitting');
    assert.equal(ctl.state().seat.key, 'armchair#0');
  };
  const grounded = () => {
    const { mode, seat, x, z } = ctl.state(), level = start.level ?? 0;
    assert.equal(mode, 'idle');
    assert.equal(seat, null);
    assert.ok(world.nav.free(level, Math.floor(x), Math.floor(z)));
    assert.ok(world.nav.clear(level, x, z));
    assert.deepEqual(avatar.pose.slice(0, 3), [x, levelY(level), z]);
  };
  return { ctl, world, avatar, editor, key, tap, tick, sit, grounded, blocked, exits };
}

test('a visiting player cannot take the offline owner’s seat, but can sit when it is released', (t) => {
  const home = defaultHome();
  let occupied = ownerSpot(home, seatsOf(home, art)).seat.key;
  const { ctl, tap, tick, sit, blocked } = visit(t, { home, canSit: (s) => s.key !== occupied });
  const before = ctl.state();
  tap({ object: 'armchair' }); tick();
  assert.deepEqual(ctl.state(), before);
  assert.deepEqual(blocked, ['seat-occupied']);
  occupied = null;
  sit();
});

test('a seat claimed during the walk stays occupied; the late arrival stops beside it', (t) => {
  let taken = false;
  const { ctl, tap, tick, grounded, blocked } = visit(t, { canSit: () => !taken });
  tap({ object: 'armchair' }); tick(10);
  assert.equal(ctl.state().mode, 'walk');
  taken = true; tick();
  grounded();
  assert.deepEqual(blocked, ['seat-occupied']);
  assert.ok(Math.hypot(ctl.position.x - 6.5, ctl.position.z - 3.5) < 0.06);
});

const cushion = 'armchair#0';
const beside = { x: 6.5, z: 3.5 };

test('shared seats request only on arrival, stay beside a rejected cushion and allow immediate retry', (t) => {
  const { ctl, tap, tick, key, grounded, blocked, avatar } = visit(t, { sharedSeats: true });
  tap({ object: 'armchair' }); tick(10);
  assert.equal(ctl.state().mode, 'walk');
  assert.equal(ctl.state().seatRequest, null);
  ctl.resolveSeat(cushion, true); // still walking
  tick();
  grounded();
  assert.equal(avatar.clip, 'idle');
  assert.equal(ctl.state().seatRequest, cushion);
  const waiting = ctl.position;
  assert.ok(Math.hypot(waiting.x - beside.x, waiting.z - beside.z) < 0.06);
  ctl.resolveSeat('chair#0', true);
  ctl.resolveSeat('chair#0', false);
  assert.equal(ctl.state().seatRequest, cushion);
  ctl.resolveSeat(cushion, false);
  ctl.resolveSeat(cushion, true); tick();
  grounded();
  assert.deepEqual(ctl.position, waiting);
  assert.equal(ctl.state().seatRequest, null);
  assert.deepEqual(blocked, ['seat-occupied']);

  tap({ object: 'armchair' });
  grounded();
  assert.equal(ctl.state().seatRequest, cushion);
  ctl.resolveSeat(cushion, true);
  assert.equal(ctl.state().seatRequest, null);
  assert.equal(ctl.state().seat.key, cushion);
  assert.equal(ctl.state().mode, 'sit-down');
  tick(15); ctl.resolveSeat(cushion, true); tick(15);
  assert.equal(ctl.state().mode, 'sitting');
  ctl.resolveSeat('chair#0', false);
  key('Escape'); tick(15); ctl.resolveSeat(cushion, true);
  assert.equal(ctl.state().mode, 'stand-up');
  assert.equal(ctl.state().seat.key, cushion);
  tick(40);
  grounded();
});

test('shared seats ignore late replies after new movement, escape, pause, layout change or disposal', (t) => {
  const { ctl, world, tap, tick, key, grounded, blocked } = visit(t, { start: beside, sharedSeats: true });
  function interrupt(action) {
    tap({ object: 'armchair' });
    assert.equal(ctl.state().seatRequest, cushion);
    action();
    assert.equal(ctl.state().seatRequest, null);
    ctl.resolveSeat(cushion, true);
    ctl.resolveSeat(cushion, false);
    assert.equal(ctl.state().seat, null);
    assert.deepEqual(blocked, []);
  }
  interrupt(() => key('Escape'));
  interrupt(() => { ctl.setPaused(true); ctl.setPaused(false); });
  interrupt(() => { world.setHome(defaultHome()); ctl.reconcile(); });
  interrupt(() => key('w')); // reply before the next frame
  tick(12); key('w', 'keyup');
  assert.ok(ctl.position.z < 3.1);
  ctl.teleport(beside.x, beside.z);
  interrupt(() => tap(floor(2, 4))); tick();
  assert.ok(Math.hypot(ctl.position.x - 2.5, ctl.position.z - 4.5) < 0.06);
  ctl.teleport(beside.x, beside.z);
  interrupt(() => ctl.dispose());
  grounded();
});

test('a shared seat can be revoked even if the current chair is still locally available', (t) => {
  const { ctl, tap, tick, grounded } = visit(t, { start: beside, sharedSeats: true });
  tap({ object: 'armchair' });
  ctl.resolveSeat(cushion, true); tick();
  assert.equal(ctl.state().mode, 'sitting');
  ctl.resolveSeat(cushion, false);
  ctl.resolveSeat(cushion, true); tick();
  grounded();
  assert.deepEqual(ctl.position, { ...beside, y: 0 });
  assert.equal(ctl.state().seatRequest, null);
});


test('a shared seat rebinds after a save, then revocation interrupts standing and uses the latest landing', (t) => {
  const { ctl, world, tap, tick, grounded } = visit(t, { start: beside, sharedSeats: true });
  tap({ object: 'armchair' });
  ctl.resolveSeat(cushion, true); tick(5);
  world.setHome(defaultHome());
  assert.ok(ctl.reconcile());
  assert.equal(ctl.state().seat, world.seats.find(s => s.key === cushion));
  assert.equal(ctl.state().mode, 'sitting');
  tap(floor(1, 3)); tick(29);
  assert.equal(ctl.state().mode, 'stand-up');
  world.setHome({ ...world.home, objects: [...world.home.objects, stool([6, 3])] });
  ctl.resolveSeat(cushion, false);
  grounded();
  tick();
  assert.deepEqual(ctl.position, { x: 7.5, y: 0, z: 2.5 });
});


test('neither tap nor keyboard treats a parked avatar as scenery', (t) => {
  const home = { ...defaultHome(), objects: [] }, owner = ownerSpot(home, []);
  const { ctl, tap, tick, key } = visit(t, { home, start: { x: owner.x, z: owner.z + 1, level: 0 }, extra: [owner] });
  tap(floor(Math.floor(owner.x), Math.floor(owner.z))); tick();
  assert.ok(Math.hypot(ctl.position.x - owner.x, ctl.position.z - owner.z) < 0.06);
  key('s'); tick(24); key('s', 'keyup');
  key('w'); tick(24);
  assert.ok(Math.hypot(ctl.position.x - owner.x, ctl.position.z - owner.z) < 0.06);
});

test('removing the occupied chair only releases the player on Save, not preview or Discard', async (t) => {
  const { ctl, editor, tick, sit, grounded } = visit(t);
  sit();
  const before = ctl.state();
  editor.start(); editor.select('armchair'); editor.remove(); tick();
  assert.deepEqual(ctl.state(), before);
  editor.cancel(); tick();
  assert.deepEqual(ctl.state(), before);
  editor.start(); editor.select('armchair'); editor.remove();
  assert.ok(await editor.save()); tick();
  grounded();
  assert.ok(Math.hypot(ctl.position.x - before.x, ctl.position.z - before.z) < 1.5);
});

test('saving a spare chair across the old approach keeps the sitter and changes the departure', async (t) => {
  const { ctl, world, editor, key, tick, sit, grounded } = visit(t);
  sit();
  assert.deepEqual(ctl.position, { x: 7.375, y: 0, z: 3.5 });
  editor.start(); editor.beginMove('chair');
  assert.ok(editor.commit(floor(6, 3)));
  assert.ok(await editor.save());
  assert.equal(ctl.state().mode, 'sitting');
  key('Escape'); tick(60);
  grounded();
  assert.deepEqual(ctl.position, { x: 7.5, y: 0, z: 2.5 });
  key('w'); tick(36);
  assert.ok(ctl.position.z < 1.1);
  assert.ok(world.nav.clear(0, ctl.position.x, ctl.position.z));
});

const stool = ([x, z]) => ({ kind: 'furniture', ref: 'stool', uid: `stool-${x}-${z}`, space: 'main', at: [x, z], rot: 0 });

test('a click on the right cushion requests it even when the ray reaches the floor on the left', (t) => {
  const home = { ...defaultHome(), objects: [{ ...stool([3, 3]), ref: 'sofa', uid: 'sofa' }] };
  const { world, ctl, tick } = visit(t, { home, sharedSeats: true });
  // The two seat centres as seen from the entrance. The right click hits the floor behind the left cushion.
  world.project = (x) => x < 4 ? { x: 761, y: 349 } : { x: 801, y: 366 };
  world.hit = { object: 'sofa', ground: { x: 3.838, z: 2.934 } };
  ctl.tap({ clientX: 801, clientY: 366 }); tick();
  assert.equal(ctl.state().seatRequest, 'sofa#1');
  ctl.resolveSeat('sofa#1', true); tick();
  assert.equal(ctl.state().seat, world.seats[1]);
});

test('rebinds the same sofa cushion after a move and turn during sit-down', (t) => {
  const home = { ...defaultHome(), objects: [{ ...stool([4, 3]), ref: 'sofa', uid: 'sofa' }] };
  const { world, ctl, avatar, tick } = visit(t, { home, start: { x: 5.5, z: 4.5 }, canSit: (s) => s.key !== 'sofa#0' });
  world.project = (x, y, z) => ({ x, y: z });
  world.hit = { object: 'sofa', ground: { x: 5.5, z: 3.5 } };
  ctl.tap({ clientX: 5.5, clientY: 3.5 }); tick(5);
  assert.equal(ctl.state().mode, 'sit-down');
  world.setHome({ ...home, objects: [{ ...home.objects[0], at: [1, 1], rot: 1 }] });
  assert.ok(ctl.reconcile()); tick();
  const target = world.seats[1];
  assert.equal(ctl.state().mode, 'sitting');
  assert.equal(ctl.state().seat, target);
  assert.deepEqual(avatar.pose, [target.x, 0, target.z, target.yaw]);
  assert.equal(avatar.clip, 'sit');
});

test('an interrupted stand-up discards the old walk and lands at the current approach', (t) => {
  const { world, ctl, sit, tap, tick, grounded } = visit(t);
  sit(); tap(floor(1, 3)); tick(29);
  assert.equal(ctl.state().mode, 'stand-up');
  world.setHome({ ...world.home, objects: [...world.home.objects, stool([6, 3])] });
  assert.ok(ctl.reconcile()); tick();
  grounded();
  assert.deepEqual(ctl.position, { x: 7.5, y: 0, z: 2.5 });
});

test('seat with no approach releases onto nearby floor with a route out, not an isolated pocket', (t) => {
  const { world, ctl, sit, tick, grounded } = visit(t);
  sit();
  const ring = [[6, 3], [7, 2], [8, 3], [7, 4], [5, 4], [6, 5]];
  world.setHome({ ...world.home, objects: [...world.home.objects, ...ring.map(stool)] });
  assert.ok(ctl.reconcile()); tick();
  grounded();
  assert.ok(findPath(world.nav, 0, ctl.position, [4, 7]));
  assert.ok(Math.hypot(ctl.position.x - 7.375, ctl.position.z - 3.5) < 2);
});

test('a new obstruction beside a walk clips the disc, not its centre; cancel the route on the same floor', (t) => {
  const home = defaultHome();
  home.spaces[0].level = 1;
  const { world, ctl, tap, tick, grounded } = visit(t, { home, start: { x: 2.9, z: 2.5, level: 1 } });
  tap(floor(2, 6)); tick(2);
  world.setHome({ ...home, objects: [...home.objects, stool([3, 2])] });
  assert.ok(world.nav.free(1, 2, 2));
  assert.ok(!world.nav.clear(1, ctl.position.x, ctl.position.z));
  assert.ok(ctl.reconcile()); tick();
  grounded();
  assert.deepEqual(ctl.position, { x: 2.5, y: levelY(1), z: 2.5 });
});

test('nearest landing considers actual distance, not just the first square ring', () => {
  const cells = [[2, 3], [2, 4], [3, 2], [3, 3], [3, 4], [4, 2], [4, 3], [4, 4]];
  const nav = buildNav({ ...defaultHome(), objects: cells.map(stool) });
  const p = nearestFree(nav, 0, 3.99, 3.95);
  assert.deepEqual(p, { x: 5.5, z: 3.5 });
});

test('a full floor reports no safe landing without moving, changing the home or retaining a ghost seat', (t) => {
  const { world, ctl, sit, tick, key, grounded, blocked } = visit(t);
  sit();
  const before = ctl.position, original = world.home;
  const full = { ...original, objects: Array.from({ length: 80 }, (_, i) => stool([i % 10, Math.floor(i / 10)])) };
  world.setHome(full);
  assert.equal(ctl.reconcile(), false);
  key('w'); tick(); key('w', 'keyup');
  assert.deepEqual(ctl.position, before);
  assert.equal(ctl.state().seat, null);
  assert.deepEqual(blocked, ['no-safe-cell']);
  assert.equal(world.home.objects.length, 80);
  world.setHome(original);
  assert.ok(ctl.reconcile());
  grounded();
});

test('a claim at rebind releases the sitter; unoccupied arrivals also finish at the world’s maximum frame step', (t) => {
  let taken = false;
  const { ctl, tap, grounded, avatar } = visit(t, { canSit: () => !taken, start: { x: 6.5, z: 5.625, level: 0 } });
  tap({ object: 'armchair' });
  for (let i = 0; i < 40; i++) ctl.update(0.1);
  assert.equal(ctl.state().mode, 'sitting');
  assert.equal(avatar.clip, 'sit');
  taken = true;
  assert.ok(ctl.reconcile());
  grounded();
  assert.deepEqual(ctl.position, { x: 6.5, y: 0, z: 3.5 });
});

test('closing the front approach into a pocket keeps the sitter but selects a reachable exit', (t) => {
  const { world, ctl, sit, tick, key, grounded } = visit(t);
  sit();
  const blockers = [[5, 3], [6, 2], [6, 4]];
  world.setHome({ ...world.home, objects: [...world.home.objects, ...blockers.map(stool)] });
  assert.ok(world.nav.free(0, 6, 3));
  assert.ok(ctl.reconcile());
  assert.equal(ctl.state().mode, 'sitting');
  key('Escape'); tick(60);
  grounded();
  assert.ok(findPath(world.nav, 0, ctl.position, [4, 7]));
});

test('at rest a saved object cannot cover the avatar, but a preview leaves it in place', async (t) => {
  const { ctl, editor, tick, grounded } = visit(t, { start: { x: 2.5, z: 2.5, level: 0 } });
  editor.start(); editor.beginMove('chair');
  assert.ok(editor.commit(floor(2, 2))); tick();
  assert.deepEqual(ctl.position, { x: 2.5, y: 0, z: 2.5 });
  assert.ok(await editor.save());
  grounded();
  assert.equal(Math.hypot(ctl.position.x - 2.5, ctl.position.z - 2.5), 1);
});

test('losing the room during a stand-up does not send the player through a wall into a disconnected room', (t) => {
  const { world, ctl, sit, tap, tick, blocked } = visit(t);
  sit(); tap(floor(1, 3)); tick(29);
  const before = ctl.position;
  world.setHome({ ...world.home, spaces: [{ ...world.home.spaces[0], id: 'other', origin: [10, 0] }], objects: [] });
  assert.equal(ctl.reconcile(), false);
  tick();
  assert.deepEqual(ctl.position, before);
  assert.deepEqual(blocked, ['no-safe-cell']);
});

const outside = { ground: { x: 5, z: 8.7 } };

test('a canceled click exit lets a seated player land inside, use the room and try again', (t) => {
  const { ctl, sit, tap, tick, exits, grounded } = visit(t);
  sit();
  const seated = ctl.state();
  ctl.cancelExit();
  assert.deepEqual(ctl.state(), seated);
  tap(outside); tick();
  assert.equal(exits.length, 1);
  assert.ok(exits[0].z > 8, 'stand up and cross the threshold before leaving');
  assert.ok(ctl.cancelExit());
  grounded();
  assert.deepEqual(ctl.position, { x: 5, y: 0, z: 7.5 });
  tap(floor(2, 4)); tick(10);
  const walking = ctl.state();
  assert.equal(walking.mode, 'walk');
  ctl.cancelExit();
  assert.deepEqual(ctl.state(), walking);
  tick();
  assert.ok(Math.hypot(ctl.position.x - 2.5, ctl.position.z - 4.5) < 0.06);
  tap(outside); tick();
  assert.equal(exits.length, 2);
});

test('a canceled keyboard exit returns through the matching door and needs a fresh key press', (t) => {
  const home = defaultHome();
  home.spaces[0].openings.push({ wall: 'e', at: 2, width: 1, kind: 'door', to: null });
  const { ctl, key, tick, exits, grounded } = visit(t, { home, start: { x: 9.5, z: 2.5 } });
  key('d'); tick(120);
  assert.equal(exits.length, 1);
  assert.deepEqual(ctl.position, exits[0], 'stop while navigation is pending');
  assert.ok(ctl.cancelExit());
  grounded();
  const landing = { x: 9.5, y: 0, z: 2.5 };
  assert.deepEqual(ctl.position, landing);
  key('d', 'keydown', true); tick(120);
  assert.deepEqual(ctl.position, landing);
  assert.equal(exits.length, 1);
  key('d', 'keyup'); key('d'); tick(120);
  assert.equal(exits.length, 2);
});

test('cancelExit uses a clear part of the current doorway if the centre is covered during travel', (t) => {
  const { ctl, world, tap, tick, exits, grounded } = visit(t);
  tap(outside); tick();
  assert.equal(exits.length, 1);
  world.setHome({ ...world.home, objects: [...world.home.objects, stool([5, 7])] });
  ctl.reconcile();
  assert.ok(ctl.cancelExit());
  grounded();
  assert.deepEqual(ctl.position, { x: 4.5, y: 0, z: 7.5 });
});

test('cancelExit reports a lost doorway without inventing a landing or firing twice', (t) => {
  const { ctl, world, tap, tick, exits, blocked } = visit(t);
  tap(outside); tick();
  assert.equal(exits.length, 1);
  const before = ctl.position;
  world.setHome({ ...world.home, spaces: [{ ...world.home.spaces[0], openings: [] }] });
  ctl.reconcile();
  assert.equal(ctl.cancelExit(), false);
  ctl.cancelExit(); tick();
  assert.deepEqual(ctl.position, before);
  assert.deepEqual(blocked, ['no-safe-cell']);
  assert.equal(exits.length, 1);
});

test('cancelExit matches the door crossed, not an aligned door in another room', (t) => {
  const home = defaultHome();
  home.spaces.push({ ...home.spaces[0], id: 'south', origin: [0, 10] });
  const { ctl, key, tick, exits, grounded } = visit(t, { home, start: { x: 5, z: 17.5 } });
  key('s'); tick(60);
  assert.equal(exits.length, 1);
  assert.ok(exits[0].z > 18);
  assert.ok(ctl.cancelExit());
  grounded();
  assert.deepEqual(ctl.position, { x: 5, y: 0, z: 17.5 });
});
