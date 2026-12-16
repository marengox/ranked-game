import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { defaultAppearance } from '../src/game/appearance.js';
import { createVillageActors } from '../src/village/actors.js';

const idle = { x: 2, z: -3, yaw: 0, mode: 'idle' };
const peer = { ...idle, id: 'cleo', x: -2, yaw: Math.PI - 0.1 };

function village(t, game = {}, district) {
  // Only the name texture needs a canvas. Exercise the real scene graph and voxel rig without WebGL.
  const labels = [], previous = globalThis.document;
  globalThis.document = { createElement(tag) {
    assert.equal(tag, 'canvas');
    return { getContext: () => ({
      measureText: (name) => ({ width: name.length * 20 }),
      beginPath() {}, roundRect() {}, fill() {}, fillText(name) { labels.push(name); },
    }) };
  } };
  t.after(() => { if (previous === undefined) delete globalThis.document; else globalThis.document = previous; });
  const scene = new THREE.Scene();
  const names = new Map([['ben', 'Ben'], ['cleo', 'Cleo'], ['ada', 'Ada']]);
  const actors = createVillageActors({ scene, district, names, me: 'ben', game, reducedMotion: true });
  t.after(() => actors.dispose());
  return { actors, scene, labels, names };
}

test('village: only the local rig until a snapshot, feet follow input immediately, reduced gait returns to still idle', async (t) => {
  const { actors, scene, labels } = village(t);
  await actors.ready;
  actors.update(0, idle);
  assert.equal(scene.children.length, 1);
  const [me] = scene.children;
  assert.deepEqual(me.position.toArray(), [2, 0, -3]);
  const leg = me.getObjectByName('legR'), rest = leg.rotation.x;
  const hips = me.getObjectByName('hips'), level = hips.position.y;
  actors.update(0.2, { ...idle, x: 2.8, yaw: 1, mode: 'walk' });
  assert.deepEqual(me.position.toArray(), [2.8, 0, -3]);
  assert.equal(me.rotation.y, 1);
  assert.notEqual(leg.rotation.x, rest);
  assert.equal(hips.position.y, level, 'no bouncing under reduced motion');
  actors.update(0.2, idle);
  assert.equal(leg.rotation.x, rest);
  assert.deepEqual(labels, []);
});

test('a neighbour arriving before the board gets their name without rebuilding their rig', t => {
  const { actors, scene, labels, names } = village(t);
  actors.setPeers([{ ...peer, id: 'wren' }]);
  const remote = scene.children[1];
  const marker = remote.getObjectByProperty('isSprite', true);
  let freed = 0;
  marker.material.map.addEventListener('dispose', () => freed++);
  names.set('wren', 'Wren');
  actors.syncNames();
  actors.syncNames();
  assert.equal(scene.children[1], remote);
  assert.equal(marker.parent, null);
  assert.equal(freed, 1);
  assert.deepEqual(labels, ['Player', 'Wren']);
});

function shadowOn(root, surface) {
  const shadow = root.children.find(o => o.geometry?.type === 'CircleGeometry');
  const y = shadow.getWorldPosition(new THREE.Vector3()).y;
  assert.ok(y > surface && y < surface + 0.03, `shadow at ${y} over surface ${surface}`);
}

test('steps follow rendered feet, not the next peer sample; shadows stay on the current tread', t => {
  const district = {
    height: (x, z) => z < 0 && x >= 1 ? 3.25 : 1.5,
    ground: () => 'rock',
  };
  const { actors, scene } = village(t, {}, district);
  const start = { ...idle, x: 0.5 }, step = { ...start, x: 1.5, mode: 'walk' };
  actors.setPeers([{ ...start, id: peer.id }]);
  const [local, remote] = scene.children;
  assert.equal(remote.position.y, 1.5);
  actors.update(0, start);
  assert.equal(local.position.y, 1.5);
  actors.setPeers([{ ...step, id: peer.id }]);
  actors.update(0.05, step);
  assert.equal(remote.position.y, 1.5);
  shadowOn(remote, 1.50);
  assert.ok(local.position.y > 1.5 && local.position.y < 3.25);
  shadowOn(local, 3.25);
  actors.update(0.05, step);
  assert.ok(remote.position.y > 1.5 && remote.position.y < 3.25);
  shadowOn(remote, 3.25);
  for (let i = 0; i < 30; i++) actors.update(1 / 30, step);
  for (const root of scene.children) assert.equal(root.position.y, 3.25);
  actors.update(1 / 60, start);
  assert.ok(local.position.y > 1.5 && local.position.y < 3.25);
  shadowOn(local, 1.50);
  assert.deepEqual(Object.keys(step), ['x', 'z', 'yaw', 'mode']);
});

test('both rigs stand ankle-deep in the stream with shadows on its surface', t => {
  const district = { height: () => -0.5, ground: () => 'water' };
  const { actors, scene } = village(t, {}, district);
  actors.setPeers([peer]);
  actors.update(0, idle);
  for (const root of scene.children) {
    assert.ok(root.position.y < -0.5 && root.position.y >= -0.8);
    shadowOn(root, -0.50);
  }
});

test('village: local and remote rigs wear the saved appearance rather than their player defaults', (t) => {
  const look = { ...defaultAppearance('ada'), hair: 'bald' };
  const { actors, scene } = village(t, { appearances: { ben: look, cleo: look } });
  actors.setPeers([peer, { ...idle, id: 'ada' }]);
  const [ben, cleo, ada] = scene.children.map(o => o.getObjectByName('head:mesh').geometry.attributes.position.array);
  assert.deepEqual(ben, cleo);
  assert.notDeepEqual(cleo, ada);
});

test('village: peer starts at its feet, moves between samples, takes the short turn across π and stops at target', (t) => {
  const { actors, scene } = village(t);
  actors.setPeers([peer]);
  actors.update(0, idle);
  const remote = scene.children[1];
  assert.deepEqual(remote.position.toArray(), [-2, 0, -3]);
  const turn = { ...peer, x: -1, z: -2, yaw: -Math.PI + 0.1, mode: 'walk' };
  actors.setPeers([turn]);
  actors.update(0.05, idle);
  assert.ok(remote.position.x > -2 && remote.position.x < -1);
  assert.ok(remote.position.z > -3 && remote.position.z < -2);
  assert.ok(Math.cos(remote.rotation.y) < -0.99);
  actors.update(1, idle);
  assert.deepEqual(remote.position.toArray(), [-1, 0, -2]);
  assert.ok(Math.abs(Math.sin(remote.rotation.y - turn.yaw)) < 1e-8);
  actors.update(1, idle);
  assert.deepEqual(remote.position.toArray(), [-1, 0, -2]);
});

test('village: snapshot values are sampled, repeats do not restart interpolation, reconnect spawns afresh', (t) => {
  const { actors, scene } = village(t);
  const sample = { ...peer };
  actors.setPeers([sample]);
  const remote = scene.children[1];
  sample.x += 0.6;
  sample.mode = 'walk';
  actors.setPeers([sample]);
  actors.update(0.075, idle);
  assert.ok(Math.abs(remote.position.x - (peer.x + 0.3)) < 1e-8);
  actors.setPeers([sample]);
  sample.x = 10;
  actors.update(0.075, idle);
  assert.equal(remote.position.x, peer.x + 0.6);
  actors.setPeers([]);
  actors.setPeers([sample]);
  assert.equal(scene.children[1].position.x, 10);
  assert.notEqual(scene.children[1], remote);
});

test('village: dedupe by id, reuse rig and nameplate, release departed peers and shared resources exactly once', (t) => {
  const { actors, scene, labels } = village(t);
  const other = { ...idle, id: 'ada' };
  actors.setPeers([{ ...idle, id: 'ben' }, peer, other, peer]);
  actors.update(0, idle);
  assert.equal(scene.children.length, 3);
  const [me, cleo, ada] = scene.children;
  const marker = cleo.getObjectByProperty('isSprite', true);
  const shadow = me.children.find(o => o.geometry?.type === 'CircleGeometry');
  assert.ok(shadow.material.transparent && shadow.material.opacity < 0.3);
  assert.equal(me.getObjectByProperty('isSprite', true), undefined);
  const freed = [];
  for (const [key, resource] of Object.entries({
    body: cleo.getObjectByName('head:mesh').geometry, label: marker.material, map: marker.material.map,
    ground: shadow.geometry, shade: shadow.material,
  })) resource.addEventListener('dispose', () => freed.push(key));

  actors.setPeers([other, { ...peer, x: 1 }]);
  actors.update(0.1, idle);
  assert.equal(cleo.parent, scene);
  assert.equal(ada.parent, scene);
  assert.deepEqual(labels, ['Cleo', 'Ada']);
  assert.deepEqual(freed, []);
  actors.setPeers([other]);
  assert.equal(cleo.parent, null);
  assert.deepEqual(freed.sort(), ['body', 'label', 'map']);
  actors.setPeers([]);
  assert.equal(ada.parent, null);
  assert.equal(scene.children.length, 1);
  actors.dispose();
  actors.dispose();
  actors.setPeers([peer]);
  assert.equal(scene.children.length, 0);
  assert.deepEqual(freed.sort(), ['body', 'ground', 'label', 'map', 'shade']);
});
