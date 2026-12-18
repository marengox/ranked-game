import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createDistrict } from '../src/world/district.js';
import { createRoutine } from '../src/world/villagers.js';
import { createVillagers } from '../src/village/villagers.js';

const hour = 3_600_000;
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
function venue(kind, x, z, village = 0) {
  return { id: village ? `${kind}-${village}` : kind, kind, name: `The ${kind}`, village,
    x, y: 0, z, center: { x, y: 0, z: z - 1.5 }, front: { x: 0, z: 1 } };
}
const guild = venue('guild', 10, 2);
function village() {
  const fountain = { x: 0, z: 0, radius: 1.5 };
  return {
    seed: 'mint', villages: [fountain], spawn: { x: 0, z: 4 }, fountain, venues: [guild],
    height: (x, z) => z < 0 ? 0.25 : 0,
    ground: (x, z) => x > 4 && x < 8 && z > 4 ? 'water' : 'path',
    clear: (x, z) => Math.hypot(x, z) > 1.75 && !(x > 4 && x < 8 && z > -3 && z <= 4),
    discoveries: [{ id: 'post', name: 'Crane Post', x: -30, z: 0 }],
  };
}

test('the same solar day on rejoin, regardless of frame history or local timezone', () => {
  const a = createRoutine(village(), guild);
  const b = createRoutine(village(), guild);
  const east = createRoutine(village(), guild, 45);
  const phases = new Set();
  for (let i = 0; i < 1440; i++) {
    const stamp = i * 60_000 + (i % 60) * 1000;
    const pose = a(stamp);
    phases.add(pose.phase);
    assert.deepEqual(pose, b(stamp + 24 * hour));
    assert.deepEqual(pose, east(stamp - 3 * hour));
  }
  assert.deepEqual(phases, new Set(['work', 'leisure', 'rest', 'walk']));
  assert.equal(a(10 * hour).phase, 'work');
  assert.equal(a(2 * hour).phase, 'rest');
  assert.ok(distance(a(10 * hour), a(2 * hour)) > 1);
});

test('continuous routes around buildings and water, even across shift and day boundaries', () => {
  const district = village(), at = createRoutine(district, guild);
  let furthestNorth = Infinity, reachedSquare = false;
  for (let h = 0; h < 24; h++) {
    let previous = at(h * hour - 120000);
    for (let ms = -119950; ms <= 120000; ms += 50) {
      const pose = at(h * hour + ms);
      assert.ok(distance(previous, pose) <= 0.151, `jump at ${h}h + ${ms}ms`);
      assert.ok(Number.isFinite(pose.yaw));
      assert.ok(district.clear(pose.x, pose.z));
      assert.notEqual(district.ground(pose.x, pose.z), 'water');
      furthestNorth = Math.min(furthestNorth, pose.z);
      if (pose.phase === 'leisure' && distance(pose, district.fountain) < 3.5) reachedSquare = true;
      previous = pose;
    }
  }
  assert.ok(furthestNorth <= -3 && reachedSquare, 'actually went around the wall');
});

function mount(t, district, extra) {
  let time = 10 * hour;
  const scene = new THREE.Scene();
  const people = createVillagers({ district, scene, camera: new THREE.PerspectiveCamera(), now: () => time, ...extra });
  t.after(() => people.dispose());
  function update(at, pose = district.spawn) {
    time = at;
    people.update(0.02, pose, { night: 0 });
  }
  return { people, scene, update };
}

test('a local, clickable cast, not player rigs or a per-frame district scan', t => {
  const district = village();
  for (let i = 1; i <= 500; i++) {
    district.villages.push({ x: i * 140, z: 0 });
    district.venues.push(venue('guild', i * 140 + 4, 0, i));
  }
  const { scene, people, update } = mount(t, district);
  const targets = people.targets;
  update(10 * hour);
  const guide = targets.find(p => p.id === 'villager-guild');
  assert.ok(guide && guide.name);
  assert.ok(targets.length < 5);
  assert.equal(people.nearby(guide), guide);
  assert.equal(people.nearby({ x: 50, z: 50 }), null);
  let meshes = 0, disposed = 0;
  const resources = new Set();
  scene.traverse(o => {
    if (!o.isMesh) return;
    meshes++;
    resources.add(o.geometry);
    resources.add(o.material);
  });
  for (const r of resources) r.addEventListener('dispose', () => disposed++);
  assert.ok(meshes > 1 && meshes <= targets.length * 8);
  assert.ok(scene.getObjectByName(guide.name)?.userData.interactionId === guide.id);
  update(10 * hour, district.villages[500]);
  assert.equal(people.targets, targets);
  assert.ok(!targets.includes(guide));
  assert.ok(targets.some(p => p.id === 'villager-guild-500' && p.name !== guide.name));
  assert.equal(people.use(guide), false);
  people.dispose();
  people.dispose();
  assert.equal(resources.size, disposed);
  assert.equal(scene.children.length, 0);
  assert.equal(targets.length, 0);
  update(10 * hour);
  assert.equal(targets.length, 0);
});

function conversation(t, district) {
  const previous = globalThis.document;
  globalThis.document = { createElement(tag) {
    const children = [];
    return { tag, children, setAttribute() {}, append(...nodes) { children.push(...nodes); }, addEventListener(type, fn) { this[type] = fn; } };
  } };
  t.after(() => { if (previous === undefined) delete globalThis.document; else globalThis.document = previous; });
  const events = [];
  let panel;
  const world = mount(t, district, {
    openPanel(data) {
      panel = data;
      return () => { events.push('close'); data.onClose?.(); };
    },
    visitVenue(v) { events.push(v); },
    notify(text) { events.push(text); },
  });
  function all(el) { return [el, ...el.children.flatMap(all)]; }
  return { ...world, events, get panel() { return panel; },
    text: () => all(panel.content).map(el => el.textContent).join(' '),
    button: re => all(panel.content).find(el => el.tag === 'button' && re.test(el.textContent)),
  };
}

test('talk in range; work, local directions, discovery and the venue handoff stay distinct', t => {
  const ui = conversation(t, village()), { people, update, events } = ui;
  update(10 * hour);
  const guide = people.targets.find(p => p.id === 'villager-guild');
  assert.equal(people.use(guide), false);
  update(10 * hour, guild);
  assert.equal(people.use(guide), true);
  assert.equal(ui.panel.title, guide.name);
  assert.match(ui.text(), /morning/i);
  assert.match(ui.text(), /The guild/);
  ui.button(/rumour/i).click();
  assert.match(ui.text(), /Crane Post/);
  assert.match(ui.text(), /west/);
  ui.button(/circuit/i).click();
  assert.deepEqual(events, ['close', guild]);

  update(2 * hour, guild);
  update(2 * hour, { ...guide });
  assert.equal(people.use(guide), true);
  assert.match(ui.text(), /rest/i);
  assert.ok(!ui.button(/circuit/i), 'cannot start a race at someone’s lodgings');
  ui.button(/where/i).click();
  assert.match(ui.text(), /The guild/);
});

test('an unattended counter cannot be activated remotely from an old conversation', t => {
  const ui = conversation(t, village());
  ui.update(10 * hour, guild);
  ui.people.use(ui.people.nearby(guild));
  const race = ui.button(/circuit/i);
  ui.update(2 * hour, guild);
  race.click();
  assert.ok(!ui.events.includes(guild));
});

test('every establishment has a named, distinct voxel host and a working handoff', t => {
  const district = createDistrict({ seed: 'demo' });
  const roles = ['guild', 'market', 'stable', 'forge', 'harbour', 'tavern', 'library'];
  const staffed = district.venues.filter(v => v.kind !== 'fair');
  assert.deepEqual(new Set(staffed.map(v => v.kind)), new Set(roles));
  const ui = conversation(t, district);
  const names = new Set(), heights = new Set(), openings = new Set();
  for (const v of staffed) {
    const at = createRoutine(district, v);
    const working = Array.from({ length: 24 }, (_, i) => i * hour).find(ms => at(ms).phase === 'work');
    ui.update(working, v);
    const host = ui.people.targets.find(p => p.id === `villager-${v.id}`);
    assert.ok(host && distance(host, v) < 1.5);
    const model = ui.scene.getObjectByName(host.name);
    const size = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3());
    assert.ok(size.y > 1.25 && size.y < 1.9);
    assert.equal(host.y, district.height(host.x, host.z));
    heights.add(Math.round(size.y * 32));
    names.add(host.name);
    assert.equal(ui.people.use(host), true);
    openings.add(ui.text());
    ui.button(/./).click();
    assert.equal(ui.events.at(-1), v);
  }
  assert.equal(names.size, roles.length);
  assert.equal(openings.size, roles.length);
  assert.ok(heights.size > 3, 'distinct hats and silhouettes');
  for (let h = 0; h < 24; h++) {
    ui.update(h * hour, district.spawn);
    assert.ok(ui.people.targets.some(p => distance(p, district.spawn) < 7));
  }
});

test('walks the real pier to the quay, never standing in the sea or on a bollard', () => {
  const district = createDistrict({ seed: 'demo' });
  const harbour = district.venues.find(v => v.kind === 'harbour');
  const at = createRoutine(district, harbour);
  const places = new Set();
  for (let i = 0; i < 1200; i++) {
    const pose = at(9.5 * hour + i * 100);
    const ground = district.ground(pose.x, pose.z);
    assert.ok(district.clear(pose.x, pose.z));
    assert.notEqual(ground, 'water');
    places.add(ground);
  }
  assert.ok(places.has('plank') && places.has('cobble'));
});

test('reduced motion keeps people grounded and still at rest, but preserves shared walks', t => {
  const district = village();
  const { people, update, scene } = mount(t, district, { reducedMotion: true });
  const at = createRoutine(district, guild);
  update(2 * hour);
  const host = people.targets.find(t => t.id === 'villager-guild');
  const figure = scene.getObjectByName(host.name);
  function still() { return figure.children.map(mesh => mesh.quaternion.toArray()); }
  const rest = still();
  update(2 * hour + 1250);
  assert.deepEqual(still(), rest);
  for (let i = 0; i < 600; i++) {
    const time = 12.5 * hour + i * 100;
    update(time);
    assert.equal(distance(host, at(time)), 0);
  }
});

test('a resident walking out of view does not leave a frozen copy behind', t => {
  const { people, scene, update } = mount(t, village());
  const viewer = { x: -16, z: 2 };
  update(10 * hour, viewer);
  const host = people.targets.find(p => p.id === 'villager-guild');
  assert.ok(host);
  update(2 * hour, viewer);
  assert.ok(!people.targets.includes(host));
  assert.ok(!scene.getObjectByName(host.name));
  update(10 * hour, viewer);
  assert.equal(people.targets.filter(p => p.id === host.id).length, 1);
});

test('the lamplighter rests on a cushion, then tends the fountain by night', t => {
  const district = village();
  district.venues = [];
  district.height = () => 0;
  const { scene, people, update } = mount(t, district, { reducedMotion: true });
  update(10 * hour);
  const [lumi] = people.targets;
  assert.ok(lumi && distance(lumi, district.spawn) < 7);
  const figure = scene.getObjectByName(lumi.name);
  const size = () => new THREE.Box3().setFromObject(figure).getSize(new THREE.Vector3()).y;
  const seated = size();
  const start = { ...lumi };
  update(20 * hour);
  assert.ok(distance(start, lumi) > 1);
  assert.ok(size() > seated + 0.1);
  const ids = new THREE.Raycaster(new THREE.Vector3(lumi.x, lumi.y + 0.7, lumi.z + 2),
    new THREE.Vector3(0, 0, -1)).intersectObject(people.root);
  assert.ok(ids.length);
  let part = ids[0].object;
  while (part && !part.userData.interactionId) part = part.parent;
  assert.equal(part?.userData.interactionId, lumi.id);
});

test('a home and its porch are never shortcuts to the square', () => {
  const district = createDistrict({ seed: 'demo', addresses: [{ id: 'resident', slot: 0 }] });
  const { center } = district.homes[0];
  const guild = venue('guild', center.x, center.z - 6);
  const at = createRoutine(district, guild);
  assert.equal(createRoutine(district, venue('guild', center.x, center.z)), null);
  let wentAround = false, reachedSquare = false;
  for (let ms = 0; ms < 120_000; ms += 25) {
    const pose = at(12.5 * hour + ms);
    assert.ok(district.clear(pose.x, pose.z));
    assert.notEqual(district.ground(pose.x, pose.z), 'water');
    if (Math.abs(pose.x - center.x) > 5.25) wentAround = true;
    if (distance(district.fountain, pose) < 3.5) reachedSquare = true;
  }
  assert.ok(wentAround && reachedSquare);
});

test('on a cut-off bank the keeper stays local without surveying the whole district', () => {
  const district = village();
  let samples = 0;
  district.clear = x => { samples++; return x < 4 || x > 6; };
  district.ground = () => 'path';
  const at = createRoutine(district, guild);
  assert.ok(samples < 50_000, `surveyed ${samples} points for one outing`);
  const before = samples;
  assert.ok(distance(at(12.5 * hour), guild) > 2, 'find a quieter local spot than the counter');
  for (let ms = 0; ms < 120_000; ms += 50) {
    assert.ok(at(12.5 * hour + ms).x >= 6);
  }
  assert.equal(samples, before, 'sampling a walk never pathfinds again');
});
