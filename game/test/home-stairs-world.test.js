// Real Home cutaway, camera, geometry and raycaster. Replace GPU, sky canvas
// and Vite art registries in memory (as in live-ui.test.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { defaultHome, STOREY } from '../src/game/home.js';
import { buildEstate, estatePlans } from '../src/game/estate.js';
import { ITEMS } from '../src/game/catalog.js';

const moduleUrl = source => 'data:text/javascript;base64,' + Buffer.from(source).toString('base64');
async function withImports(file, imports) {
  const url = new URL('../src/home/' + file, import.meta.url);
  const source = await readFile(url, 'utf8');
  return moduleUrl(source.replace(/from '([^']+)'/g, (_, name) => `from '${imports[name] ?? new URL(name, url).href}'`));
}

async function headlessWorld(t, home) {
  const three = import.meta.resolve('three');
  const rooms = await withImports('rooms.js', {
    './art/styles/index.js': moduleUrl('export const floorStyle = () => null, wallStyle = () => null;'),
  });
  const { createWorld } = await import(await withImports('world.js', {
    three: moduleUrl(`export * from '${three}';
      export class WebGLRenderer {
        setPixelRatio() {} setSize() {} setAnimationLoop() {} dispose() {}
        render(scene, camera) { scene.updateMatrixWorld(); camera.updateMatrixWorld(); }
      }`),
    './rooms.js': rooms,
    './sky-view.js': moduleUrl('export const createSkyView = () => ({ set() {}, update() { return 0; }, dispose() {} });'),
    './props.js': moduleUrl(`export const createProps = ({ THREE }) => ({
      seatSpecs() {}, dispose() {}, build() {
        const group = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
        return { group, dispose() { group.geometry.dispose(); group.material.dispose(); } };
      },
    });`),
  }));
  const win = new EventTarget();
  const canvas = Object.assign(new EventTarget(), {
    ownerDocument: { defaultView: win }, clientWidth: 1200, clientHeight: 800,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1200, height: 800 }),
  });
  const mocks = {
    window: win, addEventListener: win.addEventListener.bind(win), removeEventListener: win.removeEventListener.bind(win),
    requestAnimationFrame() { return 1; }, cancelAnimationFrame() {},
  };
  let world;
  t.after(() => world?.dispose());
  for (const [key, mock] of Object.entries(mocks)) {
    const old = globalThis[key];
    globalThis[key] = mock;
    t.after(() => { if (old === undefined) delete globalThis[key]; else globalThis[key] = old; });
  }
  world = createWorld({ canvas, container: canvas, home, reducedMotion: true });
  await world.ready;
  return world;
}

test('the wider Village orbit does not change Home zoom or room framing limits', async t => {
  const { rig, canvas } = await headlessWorld(t, defaultHome());
  rig.set({ distance: 34 });
  assert.equal(rig.state().distance, 22);
  assert.equal(rig.fit(20, 20, STOREY, 1), 22);
  canvas.dispatchEvent(Object.assign(new Event('wheel'), { deltaY: -2000 }));
  assert.equal(rig.state().distance, 4.5);
  canvas.dispatchEvent(Object.assign(new Event('wheel'), { deltaY: 2000 }));
  assert.equal(rig.state().distance, 22);
});

test('only the visible floor can be picked and drawn, including stair meshes, furniture and avatars', async t => {
  const owned = new Set(ITEMS.map(i => i.id));
  let home = defaultHome();
  for (let i = 0; i < 3; i++) home = buildEstate(home, estatePlans(home, owned).find(p => p.available).id, owned).home;
  const upper = home.spaces[3].id;
  home.objects = ['main', upper].map(space => ({ uid: space, space, kind: 'furniture', ref: 'wooden-chair', at: [6, 4], rot: 0 }));
  const world = await headlessWorld(t, home);
  const avatar = world.addCharacter({ root: new THREE.Group() });
  avatar.set(1, STOREY, 1, 0);
  const pick = (x, y, z) => {
    world.camera.updateMatrixWorld();
    const p = world.project(x, y, z);
    return world.pick(p.x, p.y);
  };
  for (const level of [0, 1, 0]) {
    world.setLevel(level);
    const room = level ? upper : 'main', base = level * STOREY;
    world.frameRoom(room);
    assert.equal(world.level, level);
    assert.equal(avatar.holder.visible, level === 1);
    assert.equal(world.objectEntry(upper).group.visible, level === 1);
    assert.equal(world.scene.getObjectByName('space:' + upper).parent.visible, level === 1);
    assert.equal(pick(6.5, base + 0.4, 4.5).object, room);
    assert.equal(pick(4.5, base, 5.5).space, room);
    assert.equal(pick(5, base + 1.5, 0).wallSpace, room);
    const hit = pick(2.5, base + (level ? 0.1 : 1.5), 4.5);
    assert.equal(hit.stair?.to.level, 1 - level);
  }
  world.setEditMode(true);
  world.setLevel(1);
  world.frameRoom(upper);
  assert.equal(pick(2.5, STOREY, 4.5).stair, null);
  assert.equal(pick(2.5, STOREY, 4.5).space, upper);
  world.setHome(defaultHome());
  assert.equal(world.level, 0);
  assert.equal(avatar.holder.visible, false);
});
