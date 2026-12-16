import test from 'node:test';
import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import * as THREE from 'three';
import { createCameraRig } from '../src/home/camera-rig.js';
const { Group, Mesh, BoxGeometry, MeshBasicMaterial, PerspectiveCamera, Vector3 } = THREE;
import { rayPlaneY } from '../src/home/grid.js';
import { createDistrict } from '../src/world/district.js';
import { createVillageInput } from '../src/village/input.js';

const home = { id: 'ada', gate: { x: 0, z: -3, yaw: Math.PI }, door: { x: 0, z: -6 } };
const square = {
  spawn: { x: 0, z: 4, yaw: Math.PI },
  homes: [home],
  clear: (x, z) => Math.abs(x) < 9 && z >= -6.5 && z < 9 && Math.hypot(x, z) > 1.74 && Math.hypot(x - 4, z - 4) > 0.66,
};

// The real projection and picking math, with a canvas-sized event target instead of WebGL.
function play(t, { district = square, spawn, fromHome, pickGround } = {}) {
  const canvas = new EventTarget(), keys = new EventTarget();
  canvas.ownerDocument = { defaultView: keys };
  const rect = { left: 20, top: 45, width: 800, height: 600 };
  canvas.getBoundingClientRect = () => rect;
  const camera = new PerspectiveCamera(60, 4 / 3, 0.1, 200);
  const rig = createCameraRig({ THREE, camera, dom: canvas });
  camera.position.set(0, 15, 15);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();

  const art = new Group();
  for (const { id, center = { x: 0, z: -11 } } of district.homes) {
    const mesh = new Mesh(new BoxGeometry(8, 5, 8), new MeshBasicMaterial());
    mesh.position.set(center.x, (center.y ?? 0) + 2.5, center.z);
    mesh.userData.homeId = id;
    art.add(mesh);
    t.after(() => { mesh.geometry.dispose(); mesh.material.dispose(); });
  }
  art.updateMatrixWorld();
  const entries = [], exits = [];
  const input = createVillageInput({ canvas, camera, district, spawn, art, fromHome, pickGround,
    onEnter: (id) => entries.push(id), onExit: () => exits.push(true) });
  rig.onTap(input.tap);
  t.after(input.dispose);
  t.after(rig.dispose);

  const key = (key, type = 'keydown', options) => {
    const event = Object.assign(new Event(type, { cancelable: true }), { key }, options);
    keys.dispatchEvent(event);
    return event.defaultPrevented;
  };
  function press(x, z, y = 0, gesture = () => {}) {
    const p = new Vector3(x, y, z).project(camera);
    const clientX = rect.left + (1 + p.x) * rect.width / 2, clientY = rect.top + (1 - p.y) * rect.height / 2;
    const send = (type, dx = 0) => canvas.dispatchEvent(Object.assign(new Event(type),
      { clientX: clientX + dx, clientY, button: 0, pointerId: 7 }));
    send('pointerdown');
    gesture(send);
    send('pointerup');
  }
  function run(frames = 120, dt = 1 / 30) {
    let pose;
    for (let i = 0; i < frames; i++) {
      pose = input.update(dt);
      assert.ok(district.clear(pose.x, pose.z), `blocked at ${pose.x},${pose.z}`);
    }
    return pose;
  }
  return { input, rig, keys, key, art, camera, canvas, entries, exits, press, run };
}

function at(pose, x, z) {
  assert.ok(Math.hypot(pose.x - x, pose.z - z) < 1e-5, `expected ${x},${z}; got ${pose.x},${pose.z}`);
}

test('WASD and arrows track the camera, normalize diagonals, and stop on blur', (t) => {
  const { camera, run, key, keys } = play(t);
  assert.equal(key('w', 'keydown', { metaKey: true }), false);
  at(run(1), 0, 4);
  assert.ok(key('W'));
  const forward = run(3);
  assert.equal(forward.mode, 'walk');
  at(forward, 0, 3.6);
  camera.position.set(15, 15, 0);
  camera.lookAt(0, 0, 0);
  key('ArrowRight');
  const diagonal = run(3);
  at(diagonal, -0.4 / Math.SQRT2, 3.6 - 0.4 / Math.SQRT2);
  keys.dispatchEvent(new Event('blur'));
  assert.equal(run().mode, 'idle');
  at(run(1), diagonal.x, diagonal.z);
});

test('keyboard cannot tunnel through the fountain, tree or wall even after a frame stall', (t) => {
  const { run, key } = play(t);
  key('ArrowUp');
  const fountain = run(10, 2);
  assert.ok(fountain.z > 1.74 && fountain.z < 1.8);
  key('ArrowUp', 'keyup');
  key('s');
  const wall = run(120);
  assert.ok(wall.z > 8.9 && wall.z < 9);
  const other = play(t);
  other.key('d');
  const tree = other.run(10, 2);
  assert.ok(tree.x > 3.27 && tree.x < 3.35);
});

test('ground taps walk around solids to exact points; proximity alone never enters', (t) => {
  const { run, press, input, entries, key } = play(t);
  press(7.2, 4);
  at(run(), 7.2, 4);
  press(0, 4);
  at(run(), 0, 4);
  press(0, -3);
  at(run(), 0, -3);
  assert.equal(input.nearby()?.id, 'ada');
  assert.deepEqual(entries, []);
  key('e');
  key('e', 'keydown', { repeat: true });
  assert.deepEqual(entries, [], 'E walks from the gate instead of teleporting');
  at(run(8, 0.1), 0, -6);
  run(2, 0.1);
  assert.ok(input.crossing.open > 0 && input.crossing.open < 1);
  assert.deepEqual(entries, []);
  run(4, 0.1);
  assert.equal(input.crossing.open, 1);
  assert.ok(input.crossing.pose.z < -6, 'the avatar steps into the recess');
  run();
  assert.deepEqual(entries, ['ada']);
  input.cancelExit();
  assert.equal(input.crossing, null);
  assert.equal(input.nearby(), home);
});

test('terrain taps use the nearest tread, reset ray distance and never project a sky miss onto the street', t => {
  let height = 5;
  const pickGround = ({ ray, far }) => {
    assert.equal(far, Infinity, 'previous pick must not clip this ray');
    return height == null ? null : rayPlaneY(ray.origin, ray.direction, height);
  };
  const { press, run, entries } = play(t, { pickGround });
  press(0, -7, 3); // A rise in front of the facade hides the house.
  at(run(), 0, -10 / 3);
  height = null;
  press(6, 2);
  at(run(), 0, -10 / 3);
  assert.deepEqual(entries, []);
  height = -0.5;
  press(-5.25, 2, height);
  at(run(), -5.25, 2);
  height = 0;
  press(0, -7, 1);
  at(run(), 0, -6);
  assert.deepEqual(entries, ['ada']);
});

test('a rear wall is neither a doorway nor a tap on the land beyond; front entry routes around the house', t => {
  const district = {
    ...square,
    spawn: { x: 0, z: -17, yaw: 0 },
    clear: (x, z) => Math.abs(x) >= 4.3 || z >= -6.7 || z <= -15.3,
  };
  const { camera, press, run, entries, key } = play(t, { district });
  camera.position.set(0, 6, -25);
  camera.lookAt(0, 1, -15);
  camera.updateMatrixWorld();
  key('e');
  press(0, -15, 4); // At street level the ray would reach open ground beyond the wall.
  at(run(180), 0, -17);
  assert.deepEqual(entries, []);
  camera.position.set(0, 15, 15);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  press(0, -7, 1);
  at(run(240), 0, -6);
  assert.deepEqual(entries, ['ada']);
});

function lot(front, y) {
  const center = { x: 27, y, z: -32 };
  const point = (depth, side = 0) => ({
    x: center.x + front.x * depth + front.z * side,
    z: center.z + front.z * depth - front.x * side,
  });
  const gate = { ...point(8), yaw: Math.atan2(-front.x, -front.z) };
  const house = { id: 'hill', center, front, gate, door: point(5) };
  const district = {
    spawn: point(10), homes: [house],
    clear: (x, z) => Math.max(Math.abs(x - center.x), Math.abs(z - center.z)) >= 4.3,
  };
  function visit(t, options) {
    const game = play(t, { district, pickGround: ({ ray }) => rayPlaneY(ray.origin, ray.direction, y), ...options });
    function lookFrom({ x, z }) {
      game.camera.position.set(x, y + 6, z);
      game.camera.lookAt(center.x, y + 1, center.z);
      game.camera.updateMatrixWorld();
    }
    lookFrom(point(16));
    return { ...game, lookFrom };
  }
  return { point, house, visit };
}

function facing({ yaw }, { x, z }) {
  assert.ok(Math.hypot(Math.sin(yaw) - x, Math.cos(yaw) - z) < 1e-6, `unexpected yaw: ${yaw}`);
}

for (const [name, x, z, y] of [
  ['east', 1, 0, 6], ['west', -1, 0, -3], ['north', 0, -1, 4], ['south', 0, 1, -4],
]) {
  test(`${name} front: gate prompt, E, entry and exit keep presence outside the wall`, t => {
    const { point, house, visit } = lot({ x, z }, y);
    const { gate, door } = house;
    const side = visit(t, { spawn: point(7, 1.5) });
    side.key('e');
    side.run();
    assert.equal(side.input.nearby(), null);
    assert.deepEqual(side.entries, []);

    const enter = visit(t, { spawn: point(8, 0.5) });
    assert.equal(enter.input.nearby(), house);
    enter.key('e');
    const landing = enter.run(8, 0.1);
    at(landing, door.x, door.z);
    facing(landing, { x: -x, z: -z });
    assert.equal(enter.input.crossing.open, 0);
    const waiting = enter.run();
    at(waiting, door.x, door.z);
    assert.deepEqual(Object.keys(waiting), ['x', 'z', 'yaw', 'mode']);
    const inside = point(3.55);
    at(enter.input.crossing.pose, inside.x, inside.z);
    facing(enter.input.crossing.pose, { x: -x, z: -z });
    assert.deepEqual(enter.entries, [house.id]);

    const exit = visit(t, { fromHome: house.id });
    at(exit.input.crossing.pose, inside.x, inside.z);
    facing(exit.input.crossing.pose, house.front);
    const start = exit.run(1, 0);
    facing(start, { x: -x, z: -z }); // Initial presence at the gate; publish the turn when the walk ends.
    const outside = exit.run(6, 0.1);
    at(outside, gate.x, gate.z);
    const porch = point(5.95);
    at(exit.input.crossing.pose, porch.x, porch.z);
    assert.ok(exit.input.crossing.open > 0 && exit.input.crossing.open < 1);
    const done = exit.run();
    at(done, gate.x, gate.z);
    facing(done, house.front);
    assert.equal(exit.input.crossing, null);
  });

  test(`${name} front: taps respect rear walls and the elevated two-cell opening`, t => {
    const { point, house, visit } = lot({ x, z }, y);
    const { art, entries, lookFrom, press, run, input } = visit(t);
    lookFrom(point(-16));
    const back = point(-4);
    press(back.x, back.z, y + 4);
    const spawn = point(10);
    at(run(), spawn.x, spawn.z);
    assert.deepEqual(entries, []);

    lookFrom(point(16));
    const panel = point(4);
    press(panel.x, panel.z, y + 3);
    at(run(), house.door.x, house.door.z);
    assert.deepEqual(entries, [house.id]);
    input.cancelExit();
    art.clear(); // A gap between the open leaves, no physical mesh to hit.
    press(panel.x, panel.z, y + 2.25);
    at(run(), house.door.x, house.door.z);
    const jamb = point(4, -1.2);
    press(jamb.x, jamb.z, y + 1);
    at(run(), house.door.x, house.door.z);
    assert.deepEqual(entries, [house.id], 'no fallback above or beside the opening');
    const edge = point(4, 0.8);
    press(edge.x, edge.z, y + 1);
    run();
    assert.deepEqual(entries, [house.id, house.id]);
  });
}

test('a cutaway lets a tap through the doorway reach visible ground behind the house', t => {
  const { point, house, visit } = lot({ x: 1, z: 0 }, 4);
  const { art, camera, press, run, entries } = visit(t, { spawn: point(-10) });
  art.children[0].raycast = () => false;
  art.userData.canPickHome = id => id !== house.id;
  const eye = point(16), target = point(-8);
  camera.position.set(eye.x, 7, eye.z);
  camera.lookAt(target.x, 4, target.z);
  camera.updateMatrixWorld();
  press(target.x, target.z, 4);
  at(run(300), target.x, target.z);
  assert.deepEqual(entries, []);
});

test('walking and tapping wade through water, climb steps and cross the settlement bounds around real solids', t => {
  const district = {
    ...square, homes: [],
    bounds: { minX: -1, maxX: 1, minZ: 3, maxZ: 5 },
    ground: (x) => x < 2 ? 'water' : 'snow',
    height: (x) => Math.max(0, Math.floor(x) - 1),
    clear: (x, z) => Math.hypot(x - 4, z - 4) > 0.66,
  };
  const { key, run, press } = play(t, { district, pickGround: () => ({ x: 8, z: 4, y: 7, t: 15 }) });
  key('d');
  const wading = run(3, 0.1);
  assert.ok(wading.x > 0 && wading.x < 1.2);
  key('d', 'keyup');
  press(8, 4, 7);
  const next = run(1, 0.1);
  assert.ok(next.x > wading.x && next.x < wading.x + 0.4);
  const arrival = run();
  at(arrival, 8, 4);
  assert.deepEqual(Object.keys(arrival), ['x', 'z', 'yaw', 'mode']);
  key('d');
  at(run(3, 0.1), 9.2, 4);
});

test('a physical house tap walks to the doorstep and enters once', (t) => {
  const { press, run, entries } = play(t);
  press(0, -7, 3);
  assert.equal(run(1).mode, 'walk');
  assert.deepEqual(entries, []);
  at(run(), 0, -6);
  assert.deepEqual(entries, ['ada']);
});

test('a peer at the gate does not block ground picking or walking through to the wall', (t) => {
  const { press, run, key, entries, art } = play(t);
  // Just as in the Village, actors share the scene, not the static scenery group.
  const peer = new Mesh(new BoxGeometry(1, 2, 1), new MeshBasicMaterial());
  peer.position.set(0, 1, -3);
  const scene = new Group();
  scene.add(art, peer);
  scene.updateMatrixWorld();
  t.after(() => { peer.geometry.dispose(); peer.material.dispose(); });
  press(0, -3);
  at(run(), 0, -3);
  key('w');
  const pose = run();
  assert.ok(pose.z < -6.4 && pose.z >= -6.5);
  assert.deepEqual(entries, []);
});

test('generated district: walk from the street to each gate and enter the matching home', t => {
  const addresses = Array.from({ length: 5 }, (_, slot) => ({ id: String(slot), slot }));
  const district = createDistrict({ addresses });
  const visited = [];
  for (const { id, gate, door, front = { x: 0, z: 1 }, slot } of district.homes) {
    // Start on the local street, not an offscreen tap across the entire district.
    const spawn = slot === 0 ? district.spawn : { x: gate.x + 2 * front.z, z: gate.z - 2 * front.x };
    assert.ok(district.clear(spawn.x, spawn.z));
    const y = district.height(gate.x, gate.z);
    const { press, run, entries, camera, input } = play(t, {
      district, spawn, pickGround: ({ ray }) => rayPlaneY(ray.origin, ray.direction, y),
    });
    camera.position.set(gate.x + 8 * front.x, y + 12, gate.z + 8 * front.z);
    camera.lookAt(gate.x, y, gate.z);
    camera.updateMatrixWorld();
    assert.equal(input.nearby(), null);
    press(gate.x, gate.z, y);
    at(run(), gate.x, gate.z);
    assert.equal(input.nearby()?.id, id);
    input.enter();
    at(run(20, 0.1), door.x, door.z);
    assert.deepEqual(entries, [id]);
    visited.push(...entries);
  }
  assert.deepEqual(visited, addresses.map(a => a.id));
});

test('a new ground tap, keyboard, blur or Escape cancels a pending entry', (t) => {
  const { press, run, entries, key, exits, keys } = play(t);
  key('e');
  for (const interrupt of [
    () => press(0, 4),
    () => { key('a'); key('a', 'keyup'); },
    () => keys.dispatchEvent(new Event('blur')),
    () => key('Escape'),
  ]) {
    press(0, -7, 3);
    assert.equal(run(2).mode, 'walk');
    interrupt();
    assert.equal(run().mode, 'idle');
  }
  assert.deepEqual(exits, [true]);
  assert.deepEqual(entries, []);
});

test('drag out and back, canceled pointers and unmounted controls cannot navigate', (t) => {
  const { press, run, entries, exits, input, rig, keys, canvas, key } = play(t);
  press(0, -7, 3, (send) => send('pointermove', 40));
  press(2, 4, 0, (send) => send('pointercancel'));
  at(run(), 0, 4);
  input.dispose();
  rig.dispose();
  for (const name of ['keydown', 'keyup', 'blur']) assert.equal(getEventListeners(keys, name).length, 0);
  for (const name of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'lostpointercapture']) assert.equal(getEventListeners(canvas, name).length, 0);
  press(0, -7, 3);
  key('Escape');
  assert.deepEqual(entries, []);
  assert.deepEqual(exits, []);
});

test('no entry across a blocked approach, even at a gate', (t) => {
  const district = { ...square, clear: (x, z) => square.clear(x, z) && Math.abs(z + 4) > 0.3 };
  const { run, input, press, entries, key } = play(t, { district, spawn: home.gate });
  assert.equal(input.nearby(), null);
  key('e');
  press(0, -7, 3);
  run();
  assert.deepEqual(entries, []);
});

test('leaving a Home walks out of that open door and shuts it at the matching gate', t => {
  const { input, entries, run } = play(t, { spawn: home.gate, fromHome: home.id });
  run(1, 0);
  assert.equal(input.crossing.id, home.id);
  assert.equal(input.crossing.open, 1);
  assert.ok(input.crossing.pose.z < -7);
  run(6, 0.1);
  assert.ok(input.crossing.pose.z > -6 && input.crossing.pose.z < -3);
  at(run(), 0, -3);
  assert.equal(input.crossing, null);
  assert.deepEqual(entries, []);
});
