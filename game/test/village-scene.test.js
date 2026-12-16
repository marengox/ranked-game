import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { createVillageView } from '../src/village/view.js';
import { createDistrict } from '../src/world/district.js';
import { worldSkyAt } from '../src/world/weather.js';
import { createVillageArt } from '../src/village/art/index.js';
import { createVillageInput } from '../src/village/input.js';
import { skyLook } from '../src/home/sky-look.js';

const spawn = { x: 0, z: 4, yaw: Math.PI };
function surface() {
  const canvas = new EventTarget();
  canvas.ownerDocument = { defaultView: new EventTarget() };
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1280, height: 720 });
  return canvas;
}
function district(ground = () => 'cobble') {
  return { spawn, height: () => 0, woods: { treesIn: () => [], plantsIn: () => [] }, bounds: { minX: -7000, maxX: 7000, minZ: -24, maxZ: 16 }, ground };
}

test('spawn frames the walker, fountain and unobstructed door, with the street still visible', () => {
  const view = createVillageView({ canvas: surface(), district: district() });
  const project = (x, y, z) => new Vector3(x, y, z).project(view.camera);
  for (const [w, h] of [[1280, 720], [1024, 768], [1920, 1080], [960, 960]]) {
    view.resize(w, h);
    view.update(0, spawn);
    const feet = project(0, 0, 4), head = project(0, 1.4, 4);
    assert.ok(Math.abs(feet.x) < 0.05 && feet.y > -0.75 && feet.y < -0.3);
    assert.ok((head.y - feet.y) * h / 2 > 60, 'readable voxel character');
    const fountain = project(0, 2.59, 0), door = project(0, 1, -6);
    assert.ok(head.y < project(0, 0, 0).y && fountain.y < 0.65);
    assert.ok(door.x - fountain.x > 0.07 && door.x < 0.8, 'door clear of fountain');
    assert.ok(project(0, 7.125, -11).y < 1, 'roof in frame');
    assert.ok(project(-14, 1, -6).x > -1, 'another house along the street');
  }
  view.dispose();
});

test('the Village wheel frames the full Challenger skyline from its Gate and the square', t => {
  const district = createDistrict({ addresses: [{ id: 'ada', slot: 0, stage: 7 }] });
  const canvas = surface(), view = createVillageView({ canvas, district, reducedMotion: true });
  const { camera } = view;
  const art = createVillageArt({ district, camera });
  t.after(() => { art.dispose(); view.dispose(); });
  const castle = art.root.getObjectByName('challenger');
  const vertices = castle.geometry.attributes.position, point = new Vector3();
  view.resize(1440, 900);
  canvas.dispatchEvent(Object.assign(new Event('wheel'), { deltaY: 1200 }));
  for (const pose of [district.spawn, district.homes[0].gate]) {
    view.update(0.1, pose);
    const feet = new Vector3(pose.x, district.height(pose.x, pose.z), pose.z);
    assert.ok(Math.abs(camera.position.distanceTo(feet) - 34) < 1e-6);
    assert.ok(Math.abs(feet.project(camera).y) < 0.8);
    let top = -Infinity;
    for (let i = 0; i < vertices.count; i++) {
      point.fromBufferAttribute(vertices, i).applyMatrix4(castle.matrix).project(camera);
      top = Math.max(top, point.y);
    }
    assert.ok(top > 0.5 && top < 0.9, 'leave sky above the banner: ' + top);
  }
});

test('ground follows the camera in bounded batches; travel and disposal release the old buffers', () => {
  let samples = 0;
  const view = createVillageView({ canvas: surface(), reducedMotion: true, district: district((x, z) => {
    assert.equal(x - Math.floor(x), 0.5);
    assert.equal(z - Math.floor(z), 0.5);
    samples++;
    return ['water', 'grass', 'path', 'cobble'][Math.abs(Math.floor(z)) % 4];
  }) });
  const tiles = () => view.scene.children.filter(o => o.isMesh && o.receiveShadow);
  const start = samples;
  assert.ok(start > 0 && start < 72000);
  assert.ok(tiles().length > 0 && tiles().length < 125);
  view.update(0.02, spawn);
  assert.equal(samples, start);
  const old = tiles();
  let freed = 0;
  for (const tile of old) tile.geometry.addEventListener('dispose', () => freed++);
  const gate = { x: 6006, z: -3 };
  view.update(0.02, gate);
  assert.ok(Math.abs(new Vector3(gate.x, 0, gate.z).project(view.camera).x) < 0.01);
  assert.equal(freed, old.length);
  assert.ok(Math.abs(tiles().length - old.length) < 10);
  assert.ok(samples <= 2.1 * start);
  const { material } = tiles()[0];
  const released = [];
  for (const resource of [material, material.map]) resource.addEventListener('dispose', () => released.push(resource));
  view.dispose();
  assert.equal(released.length, 2);
  assert.equal(view.scene.children.length, 0);
});

test('shared regional look wins over local sky; transitions snap only for reduced motion', () => {
  const night = skyLook({ phase: 'night', weather: 'rain', intensity: 1 });
  for (const reducedMotion of [true, false]) {
    const view = createVillageView({ canvas: surface(), district: district(), reducedMotion, sky: { phase: 'day' } });
    const day = view.update(0, spawn);
    view.setSky({ phase: 'day', look: night });
    const first = view.update(0.05, spawn);
    assert.equal(first.night === night.night, reducedMotion);
    assert.ok(first.night > day.night);
    assert.equal(view.update(2, spawn).horizon, night.horizon);
    assert.notEqual(view.scene.fog.color.getHex(), night.horizon, 'outdoor haze is independent from windows');
    assert.ok(view.scene.fog.color.b > view.scene.fog.color.r);
    assert.equal(view.scene.children.find(o => o.isDirectionalLight).castShadow, true);
    view.dispose();
  }
});

test('opposite walks render the same regional weather on the first frame together', t => {
  const snapshot = {
    at: Date.parse('2026-12-15T20:00:00Z'), sun: { lat: 38, lon: -122 },
    hq: { weather: 'rain', intensity: 0.9 },
    regions: [{ x: 0, z: 28, weather: 'snow', intensity: 0.9 }],
  };
  const sample = (z, ms) => worldSkyAt(snapshot, 0, z, ms);
  for (const start of [4, 20]) {
    const view = createVillageView({ canvas: surface(), district: district(), sky: sample(start, 0) });
    t.after(view.dispose);
    // Walk four cells per second, then keep receiving clock ticks on the bridge.
    for (let i = 1; i <= 120; i++) {
      const z = start + (12 - start) * i / 120;
      const sky = sample(z, i * 1000 / 60);
      view.setSky(sky);
      const look = view.update(1 / 60, { ...spawn, z });
      assert.equal(look.rain, sky.look.rain);
      assert.equal(look.snow, sky.look.snow);
    }
    for (let ms = 2500; ms <= 4000; ms += 500) {
      const sky = sample(12, ms);
      view.setSky(sky);
      assert.deepEqual(view.update(0.5, { ...spawn, z: 12 }), sky.look);
    }
  }
});

test('a new regional report fades once, even while walking and receiving clock ticks', t => {
  const rain = { look: skyLook({ weather: 'rain', intensity: 1 }) };
  const snow = { look: skyLook({ weather: 'snow', intensity: 1 }) };
  const lighter = { look: skyLook({ weather: 'snow', intensity: 0.8 }) };
  for (const reducedMotion of [false, true]) {
    const view = createVillageView({ canvas: surface(), district: district(), sky: rain, reducedMotion });
    t.after(view.dispose);
    view.setSky(snow, { refresh: true });
    const first = view.update(0.5, spawn);
    if (reducedMotion) assert.deepEqual(first, snow.look);
    else assert.ok(first.snow > 0 && first.snow < 1 && first.rain > 0);

    const moved = { ...spawn, z: 6 };
    view.setSky(lighter);
    const mid = view.update(0.5, moved);
    if (reducedMotion) assert.deepEqual(mid, lighter.look);
    else assert.ok(mid.rain > 0 && mid.rain < first.rain && mid.snow < lighter.look.snow);
    view.setSky(lighter);
    view.update(0.5, moved);
    view.setSky(lighter);
    assert.deepEqual(view.update(0.3, moved), lighter.look);
  }
});

test('from the square, clicking the real front door walks around the fountain before entering', t => {
  const district = createDistrict({ addresses: [{ id: 'ada', slot: 0 }, { id: 'ben', slot: 1 }] });
  const canvas = surface(), entered = [];
  const view = createVillageView({ canvas, district });
  view.resize(1280, 720);
  const { scene, camera } = view;
  const art = createVillageArt({ district, camera });
  view.addScenery(art.root);
  scene.updateMatrixWorld();
  const input = createVillageInput({ canvas, camera, district, art: art.root, pickGround: view.pickGround, onEnter: id => entered.push(id) });
  view.onTap(input.tap);
  t.after(() => { input.dispose(); art.dispose(); view.dispose(); });
  assert.equal(input.nearby(), null);
  const { door } = district.homes[0];
  const p = new Vector3(door.x, 1, door.z - 1).project(camera);
  for (const type of ['pointerdown', 'pointerup']) {
    canvas.dispatchEvent(Object.assign(new Event(type), {
      button: 0, pointerId: 1, clientX: 640 * (1 + p.x), clientY: 360 * (1 - p.y),
    }));
  }
  for (let i = 0; i < 300; i++) {
    const pose = input.update(1 / 60);
    view.update(1 / 60, pose);
    assert.ok(district.clear(pose.x, pose.z));
    if (entered.length) assert.ok(Math.hypot(pose.x - door.x, pose.z - door.z) < 0.01);
  }
  assert.equal(input.nearby()?.id, 'ada');
  assert.deepEqual(entered, ['ada']);
});

test('drag orbits and tilts, wheel zooms; neither a drag nor E steals a click or changes heading on entry', t => {
  const canvas = surface();
  const view = createVillageView({ canvas, district: district(), reducedMotion: true });
  t.after(view.dispose);
  const taps = [];
  view.onTap(p => taps.push(p));
  const send = (type, x, y) => canvas.dispatchEvent(Object.assign(new Event(type), {
    button: 0, pointerId: 1, clientX: x, clientY: y,
  }));
  const start = view.camera.position.clone();
  send('pointerdown', 320, 360);
  send('pointermove', 520, 420);
  send('pointerup', 520, 420);
  view.update(0.1, spawn);
  const orbit = view.camera.position.clone();
  assert.ok(Math.abs(orbit.x - start.x) > 5 && Math.abs(orbit.y - start.y) > 1);
  assert.equal(taps.length, 0);
  const wheel = Object.assign(new Event('wheel', { cancelable: true }), { deltaY: -450 });
  canvas.dispatchEvent(wheel);
  view.update(0.1, spawn);
  assert.ok(wheel.defaultPrevented);
  const zoom = view.camera.position.clone(), feet = new Vector3(0, 0, 4);
  assert.ok(zoom.distanceTo(feet) < orbit.distanceTo(feet) * 0.8);
  canvas.ownerDocument.defaultView.dispatchEvent(Object.assign(new Event('keydown'), { key: 'e' }));
  view.update(0.1, spawn);
  assert.ok(zoom.distanceTo(view.camera.position) < 1e-6);
  send('pointerdown', 320, 360);
  send('pointerup', 320, 360);
  assert.equal(taps.length, 1);
});

test('travel snaps a distant landing into frame and a changed street recasts shadows without moving the sun', () => {
  const view = createVillageView({ canvas: surface(), district: district() });
  const sun = view.scene.children.find(child => child.isDirectionalLight);
  sun.shadow.needsUpdate = false;
  view.update(1 / 120, spawn);
  assert.equal(sun.shadow.needsUpdate, false);
  view.invalidateShadows();
  view.update(1 / 120, spawn);
  assert.equal(sun.shadow.needsUpdate, true);
  const gate = { x: 201, z: -180 };
  view.update(1 / 120, gate);
  const feet = new Vector3(gate.x, 0, gate.z).project(view.camera);
  assert.ok(Math.abs(feet.x) < 0.05 && feet.y > -0.75 && feet.y < -0.3);
  view.dispose();
});
