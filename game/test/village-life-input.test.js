import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, Group, Mesh, MeshBasicMaterial, PerspectiveCamera, Vector3 } from 'three';
import { createVillageInput } from '../src/village/input.js';

function setup(t) {
  const keys = new EventTarget(), canvas = new EventTarget();
  canvas.ownerDocument = { defaultView: keys };
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 600 });
  const camera = new PerspectiveCamera(60, 4 / 3, 0.1, 100);
  camera.position.set(0, 10, 12);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const district = {
    spawn: { x: 0, z: 4, yaw: Math.PI }, homes: [],
    ground: (x, z) => z >= 8 ? 'water' : 'grass',
    clear: (x, z) => Math.hypot(x - 4, z - 1) > 0.5,
  };
  const people = new Group();
  const keeper = new Group();
  const person = { id: 'v-keeper', x: 0, z: -3, radius: 2 };
  keeper.userData.interactionId = person.id;
  keeper.position.set(person.x, 0, person.z);
  const body = new Mesh(new BoxGeometry(1, 2, 1), new MeshBasicMaterial());
  body.position.y = 1;
  keeper.add(body);
  people.add(keeper);
  people.updateMatrixWorld();
  const used = [], opened = [];
  let panel = false, racing = false;
  const life = {
    roots: [people],
    target: id => id === person.id ? person : null,
    nearby: p => Math.hypot(p.x - person.x, p.z - person.z) <= person.radius ? person : null,
    use(target) { used.push(target); },
    open(page) { opened.push(page); panel = true; },
    get busy() { return panel; },
    get running() { return racing; },
    cancel() { const was = racing; racing = false; return was; },
  };
  const input = createVillageInput({ canvas, camera, district, life,
    onExit: () => opened.push('exit') });
  t.after(() => { input.dispose(); body.geometry.dispose(); body.material.dispose(); });
  const key = (key, type = 'keydown') => keys.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { key }));
  function walk(n = 1) {
    let pose;
    while (n-- > 0) pose = input.update(0.1);
    return pose;
  }
  function click() {
    const p = new Vector3(person.x, 1, person.z).project(camera);
    input.tap({ button: 0, clientX: (p.x + 1) * 400, clientY: (1 - p.y) * 300 });
  }
  return { input, key, walk, used, opened, person, click, close: () => { panel = false; }, run: () => { racing = true; } };
}

test('E uses a nearby resident, never proximity alone; click walks to that specific resident once', t => {
  const { input, key, walk, used, person, click } = setup(t);
  key('w'); walk(15); key('w', 'keyup');
  assert.equal(input.nearby(), person);
  assert.equal(used.length, 0);
  key('e');
  assert.deepEqual(used, [person]);
  input.travelTo({ x: 0, z: 4 });
  click(); walk(2);
  assert.equal(used.length, 1);
  walk(28);
  assert.deepEqual(used, [person, person]);
});

test('modal shortcuts cancel a held walk, block background input, and Escape leaves the activity first', t => {
  const { opened, walk, key, run, close, click, used } = setup(t);
  key('w'); const first = walk();
  key('m'); key('s'); click();
  assert.equal(walk(10).z, first.z);
  close();
  assert.equal(walk().mode, 'idle');
  key('j'); close();
  assert.deepEqual(opened, ['map', 'journal']);
  run(); click(); walk(25);
  assert.equal(used.length, 0, 'a finish-line click should not reopen the start panel');
  key('Escape');
  assert.deepEqual(opened, ['map', 'journal']);
  key('Escape');
  assert.equal(opened.at(-1), 'exit');
});

test('movement commits travel at rest, across shores, on E and when returning to a known dry Gate', t => {
  const { input, walk, key } = setup(t);
  assert.equal(input.ride(), true);
  assert.equal(walk().travel, 'mount');
  key('e');
  assert.ok(!walk().travel);
  input.ride();
  key('s'); const swim = walk(6); key('s', 'keyup');
  assert.equal(swim.travel, 'swim');
  assert.equal(walk().mode, 'idle');
  assert.equal(input.travelTo({ x: 4, z: 1 }), false);
  assert.equal(input.travelTo({ x: 0, z: 6, yaw: 0 }), true);
  assert.equal(walk().travel, undefined);
  assert.equal(input.launchBoat({ x: 0, z: 6 }), true);
  assert.equal(walk().travel, 'boat');
  key('e'); assert.equal(walk().travel, 'swim');
  input.travelTo({ x: 2, z: 0 });
  assert.equal(walk().travel, undefined);
});
