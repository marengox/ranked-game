import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { defaultAppearance, colorHex } from '../src/game/appearance.js';
import { createTravelVisual } from '../src/village/travel-visual.js';
import { VOXEL } from '../src/voxel/contract.js';
import { createVillageActors } from '../src/village/actors.js';

const me = { id: 'self', x: 0, z: 0, yaw: 0, mode: 'idle' };
const peers = Array.from({ length: 499 }, (_, i) => ({
  id: `walker${i}`, x: 1 + i % 25, z: Math.floor(i / 25), yaw: i / 100, mode: 'idle',
}));

function square(t, options = {}) {
  const previous = globalThis.document, labels = [];
  globalThis.document = { createElement: () => ({ getContext: () => ({
    measureText: name => ({ width: name.length * 12 }),
    beginPath() {}, roundRect() {}, fill() {}, fillText(name) { labels.push(name); },
  }) }) };
  t.after(() => { if (previous === undefined) delete globalThis.document; else globalThis.document = previous; });
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 10, 10);
  const players = peers.map(({ id }) => ({ id, name: id }));
  const actors = createVillageActors({ scene, camera, players, me: me.id, ...options });
  actors.update(0, me);
  t.after(() => actors.dispose());
  return { actors, scene, labels };
}

function instance(mesh, id) {
  const index = mesh.userData.ids.indexOf(id);
  assert.ok(index >= 0 && index < mesh.count, `${id} in ${mesh.name}`);
  const matrix = new THREE.Matrix4();
  mesh.getMatrixAt(index, matrix);
  return matrix;
}

function tint(mesh, id) {
  const color = new THREE.Color();
  mesh.getColorAt(mesh.userData.ids.indexOf(id), color);
  return `#${color.getHexString()}`;
}

test('499 remotes plus me: every identity has one voxel figure, with saved skin, hair, clothes and yaw', t => {
  const last = peers.at(-1), look = { ...defaultAppearance('ada'), skin: 's10', hairColor: 'teal' };
  const game = { appearances: { [last.id]: look }, loadouts: { [last.id]: { torso: 'rag-tunic' } } };
  const { actors, scene, labels } = square(t, { game });
  actors.setPeers([me, ...peers, last]);
  actors.update(0, me);
  const skin = scene.getObjectByName('crowd:skin'), tunic = scene.getObjectByName('crowd:tunic');
  const hair = scene.getObjectByName('crowd:hair');
  const detailed = scene.children.filter(o => o.getObjectByName('hips'));
  assert.ok(skin.isInstancedMesh && skin.count > 490);
  assert.equal(tunic.count, skin.count);
  assert.equal(skin.userData.ids.length, skin.count);
  assert.ok(labels.includes('walker0'));
  assert.equal(labels.length, detailed.length - 1);
  assert.deepEqual([...labels, ...skin.userData.ids].sort(), peers.map(p => p.id).sort());
  assert.deepEqual(actors.counts(), { total: 500, local: 1, peers: 499, detailed: detailed.length, instanced: skin.count });
  for (const id of skin.userData.ids) {
    const pose = peers[Number(id.slice(6))];
    const e = instance(skin, id).elements;
    assert.equal(e[12], pose.x);
    assert.equal(e[14], pose.z);
    assert.ok(Math.abs(e[8] - Math.sin(pose.yaw)) < 1e-6);
    assert.ok(Math.abs(e[0] - Math.cos(pose.yaw)) < 1e-6);
    assert.equal(tint(skin, id), colorHex('skin', (game.appearances[id] ?? defaultAppearance(id)).skin));
  }
  assert.equal(tint(hair, last.id), colorHex('hairColor', look.hairColor));
  assert.equal(tint(tunic, last.id), '#b49d6e');
  const version = skin.instanceMatrix.version, order = skin.userData.ids.slice();
  actors.setPeers([...peers].reverse());
  actors.update(0.1, me);
  assert.deepEqual(skin.userData.ids, order);
  assert.equal(skin.instanceMatrix.version, version, 'stationary crowd needs no upload');
  assert.equal(labels.length, detailed.length - 1);
  const freed = new Map();
  scene.traverse(o => {
    if (o.isInstancedMesh) for (const resource of [o, o.geometry, o.material]) {
      if (freed.has(resource)) continue;
      freed.set(resource, 0);
      resource.addEventListener('dispose', () => freed.set(resource, freed.get(resource) + 1));
    }
  });
  actors.setPeers([]);
  assert.deepEqual(actors.counts(), { total: 1, local: 1, peers: 0, detailed: 1, instanced: 0 });
  actors.dispose();
  actors.dispose();
  assert.equal(scene.children.length, 0);
  assert.ok(freed.size > 0);
  for (const count of freed.values()) assert.equal(count, 1);
  assert.equal(actors.counts().total, 0);
});

test('batch steps follow the rendered pose, take the short turn, swing feet, and survive removals and rejoins', t => {
  const district = { height: x => x >= 25.25 ? 2 : 1, ground: () => 'road' };
  const { actors, scene } = square(t, { district });
  const rest = peers.slice(0, 30), far = { ...peers[49], yaw: Math.PI - 0.1 };
  actors.setPeers([...rest, far]);
  const skin = scene.getObjectByName('crowd:skin'), boots = scene.getObjectByName('crowd:leg');
  const boot = instance(boots, far.id);
  const next = { ...far, x: 26, yaw: -Math.PI + 0.1, mode: 'walk' };
  actors.setPeers([next, ...rest]);
  actors.update(0.075, me);
  const halfway = instance(skin, far.id).elements;
  assert.equal(halfway[12], 25.5);
  assert.ok(halfway[13] > 1 && halfway[13] < 2);
  assert.ok(halfway[0] < -0.99);
  assert.notEqual(instance(boots, far.id).elements[5], boot.elements[5]);
  actors.setPeers([next, ...rest.slice(1)]);
  actors.update(0.075, me);
  assert.equal(instance(skin, far.id).elements[12], next.x);
  actors.setPeers(rest);
  assert.ok(!skin.userData.ids.includes(far.id));
  actors.setPeers([...rest, far]);
  assert.equal(instance(skin, far.id).elements[12], 25);
  assert.equal(instance(skin, far.id).elements[13], 1);
  actors.update(0.5, { ...me, x: 25, z: 1 });
  assert.ok(!skin.userData.ids.includes(far.id), 'new closest arrival gets a full rig');
  assert.equal(actors.counts().total, rest.length + 2);
});

test('detailed travel follows the surface, labels follow real riders and borrowed visuals are released', t => {
  const district = { height: () => -0.5, ground: () => 'water' };
  const { actors, scene } = square(t, { createTravelVisual, district, reducedMotion: true });
  const peer = peers[0];
  actors.setPeers([{ ...peer, travel: 'boat' }]);
  const [self, remote] = scene.children;
  const marker = remote.getObjectByProperty('isSprite', true);
  const high = marker.position.y;
  const shadow = o => o.children.find(c => c.geometry?.type === 'CircleGeometry');
  const skiff = remote.getObjectByName('skiff');
  assert.ok(skiff.visible);
  assert.equal(remote.position.y, -0.5);
  assert.equal(shadow(remote).visible, false);
  actors.setPeers([{ ...peer, travel: 'swim', x: 2, mode: 'walk' }]);
  actors.update(0.15, { ...me, travel: 'boat', x: 1, mode: 'walk' });
  const boat = self.getObjectByName('skiff');
  assert.ok(boat.visible && !skiff.visible);
  assert.ok(Math.abs(marker.position.y - high + 23 * VOXEL) < 1e-7);
  assert.equal(shadow(remote).visible, false);
  actors.setPeers([{ ...peer, travel: 'mount' }]);
  actors.update(0.15, me);
  const mount = remote.getObjectByName('horse');
  assert.ok(mount.visible && !boat.visible);
  assert.ok(Math.abs(marker.position.y - high - 21 * VOXEL) < 1e-7);
  assert.equal(shadow(remote).visible, true);
  actors.setPeers([]);
  assert.equal(mount.parent, null);
  assert.equal(skiff.parent, null);
  actors.dispose();
  assert.equal(boat.parent, null);
});

test('batched travellers have a skiff, a mount or a swimming wake with the right rider height, and can dismount', t => {
  const { actors, scene } = square(t);
  const rest = peers.slice(0, 25);
  const riders = ['boat', 'mount', 'swim'].map((travel, i) => ({ ...peers[45 + i], travel }));
  actors.setPeers([...rest, ...riders]);
  actors.update(0.1, me);
  const skin = scene.getObjectByName('crowd:skin');
  for (const { id, x, travel } of riders) {
    const mesh = scene.getObjectByName('crowd:' + travel);
    assert.equal(instance(mesh, id).elements[12], x);
    const offset = { boat: 1, mount: 22, swim: -22 }[travel] * VOXEL;
    assert.ok(Math.abs(instance(skin, id).elements[13] - offset) < 1e-6);
  }
  actors.setPeers([...rest, ...peers.slice(45, 48)]);
  actors.update(0.1, me);
  for (const { id, travel } of riders) {
    assert.equal(scene.getObjectByName('crowd:' + travel).visible, false);
    assert.equal(instance(skin, id).elements[13], 0);
  }
});

test('overview: 500 walking, no rig churn at ties, no per-player draw or colour upload', t => {
  const { actors, scene, labels } = square(t);
  const samples = peers.map(p => ({ ...p, mode: 'walk' }));
  actors.setPeers(samples);
  const skin = scene.getObjectByName('crowd:skin'), initial = skin.instanceColor.version;
  const visible = labels.slice();
  for (let i = 0; i < 5; i++) {
    for (const p of samples) p.x += 0.125;
    actors.setPeers(samples.reverse());
    for (let f = 0; f < 18; f++) actors.update(1 / 120, me);
  }
  assert.equal(skin.instanceColor.version, initial);
  assert.deepEqual(labels, visible);
  const rigs = new Map(scene.children.map(root => [root.userData.playerId, root]));
  for (const { id, x } of samples) {
    const at = rigs.get(id)?.position.x ?? instance(skin, id).elements[12];
    assert.ok(Math.abs(at - x) < 1e-5, `${id} at ${at} instead of ${x}`);
  }
  let batches = 0;
  scene.traverseVisible(o => { if (o.isInstancedMesh) batches++; });
  assert.ok(batches <= 8);
  actors.update(0.5, { ...me, x: 18, z: 16 });
  assert.equal(labels.length, visible.length + 1, 'spread full rig builds across frames on a large focus change');
  assert.equal(actors.counts().total, 500);
});

test('batch growth releases superseded meshes; shrinking to a small scene restores all rigs', t => {
  const { actors, scene } = square(t);
  actors.setPeers(peers.slice(0, 12));
  const small = scene.getObjectByName('crowd:skin');
  let releases = 0;
  small.addEventListener('dispose', () => releases++);
  actors.setPeers(peers);
  assert.equal(releases, 1);
  assert.notEqual(small, scene.getObjectByName('crowd:skin'));
  actors.setPeers(peers.slice(0, 3));
  assert.equal(scene.getObjectByName('crowd:skin'), undefined);
  assert.deepEqual(actors.counts(), { total: 4, local: 1, peers: 3, detailed: 4, instanced: 0 });
});

// Delay the real mesher's reply across animation frames and snapshot changes.
// Checking scene membership (not elapsed test time) catches an inline build even on fast machines.
function delayedOutfits(t) {
  const previous = globalThis.Worker;
  const requests = [];
  let worker, stopped = 0;
  globalThis.Worker = class {
    constructor() { worker = this; }
    postMessage(data) { requests.push(structuredClone(data)); }
    terminate() { stopped++; }
  };
  t.after(() => { if (previous === undefined) delete globalThis.Worker; else globalThis.Worker = previous; });
  return {
    requests,
    async finish() {
      const { bakeOutfit } = await import('../src/voxel/rig/outfit.js');
      const { outfit, transfer } = bakeOutfit(requests.shift());
      worker.onmessage({ data: structuredClone(outfit, { transfer }) });
    },
    stopped: () => stopped,
  };
}

test('approaching the square never meshes a new outfit in the walk frame; promote at the current feet', async t => {
  const jobs = delayedOutfits(t);
  const far = peers.map(p => ({ ...p, x: 50 + p.x }));
  const look = defaultAppearance('ada'), game = { appearances: { walker0: look } };
  const { actors, scene, labels } = square(t, { game });
  actors.setPeers(far);
  const skin = scene.getObjectByName('crowd:skin');
  const here = { ...me, x: 51 };
  actors.update(0.5, here);
  assert.deepEqual(labels, [], 'the arriving neighbour stays in the moving batch until its outfit is ready');
  assert.equal(jobs.requests.length, 1);
  const id = jobs.requests[0].player;
  assert.equal(id, 'walker0');
  assert.deepEqual(jobs.requests[0].appearance, look);
  far[0] = { ...far[0], mode: 'walk', x: 52 };
  actors.setPeers(far);
  actors.update(0.075, here);
  assert.equal(instance(skin, id).elements[12], 51.5);
  assert.equal(actors.counts().total, 500);
  await jobs.finish();
  actors.update(0.03, here);
  const rig = scene.children.find(root => root.userData.playerId === id);
  assert.ok(rig?.getObjectByName('head:mesh'));
  assert.ok(Math.abs(rig.position.x - 51.7) < 1e-6);
  assert.deepEqual(labels, [id]);
  assert.ok(!skin.userData.ids.includes(id));
  assert.deepEqual(actors.counts(), { total: 500, local: 1, peers: 499, detailed: 2, instanced: 498 });
  actors.dispose();
  assert.equal(jobs.stopped(), 1);
});

test('a late outfit cannot bring back a departure or replace a new arrival with the same ID', async t => {
  const jobs = delayedOutfits(t);
  const far = peers.slice(0, 8).map(p => ({ ...p, x: p.x + 50 }));
  const { actors, scene, labels } = square(t);
  actors.setPeers(far);
  const here = { ...me, x: 51 };
  actors.update(0.5, here);
  assert.equal(jobs.requests.length, 1);
  actors.setPeers([]);
  actors.setPeers(far);
  await jobs.finish();
  actors.update(0.01, here);
  assert.deepEqual(labels, []);
  assert.equal(scene.getObjectByName('crowd:skin').count, far.length);
  assert.equal(jobs.requests.length, 1, 'the new arrival gets its own request');
  await jobs.finish();
  actors.update(0.01, here);
  assert.deepEqual(labels, ['walker0']);
  assert.equal(actors.counts().total, far.length + 1);
});
