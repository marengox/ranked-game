import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Raycaster, Scene, Vector3 } from 'three';
import { createDistrict } from '../src/world/district.js';
import { createVillageArt } from '../src/village/art/index.js';
import { createVillageInput } from '../src/village/input.js';
import { createTerrain } from '../src/village/terrain.js';

function near(value, expected) {
  assert.ok(Math.abs(value - expected) < 1e-6, `${value} vs ${expected}`);
}

// Use real terrain: a raised north-south crossing on a chunk seam and an even-length east-west deck.
for (const [seed, axis] of [['beech', 'z'], ['fir', 'x']]) {
  test(`${seed}: visible boards, water, rail collision and a tap agree after streaming`, t => {
    const district = createDistrict({ seed, addresses: [{ id: 'last', slot: 123 }] });
    const b = district.bridges.find(span => span.width === 2 && span.axis === axis);
    assert.ok(b);
    const at = (along, across, y = b.y) => axis === 'x'
      ? new Vector3(b.x + along, y, b.z + across) : new Vector3(b.x + across, y, b.z + along);
    const scene = new Scene(), terrain = createTerrain(scene, district);
    const art = createVillageArt({ district });
    t.after(art.dispose);
    function follow(x, z) {
      terrain.follow(x, z);
      art.update(0, { x, z });
      art.root.updateMatrixWorld();
    }
    follow(b.x, b.z);
    const trestle = () => art.root.children.find(m => m.name === 'trestle' && m.position.equals(at(0, 0)));
    const mesh = trestle();
    const position = mesh.geometry.attributes.position, p = new Vector3();
    let inner = Infinity, outer = 0, first = Infinity, last = -Infinity;
    for (let i = 0; i < position.count; i++) {
      p.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld).sub(mesh.position);
      const across = Math.abs(axis === 'x' ? p.z : p.x);
      inner = Math.min(inner, across);
      outer = Math.max(outer, across);
      first = Math.min(first, p[axis]);
      last = Math.max(last, p[axis]);
    }
    near(first, -b.length / 2);
    near(last, b.length / 2);
    near(inner, b.width / 2);
    near(outer, inner + 12 / 32);
    for (const side of [-1, 1]) {
      for (const distance of [inner, outer]) {
        const { x, z } = at(0, side * distance);
        assert.ok(!district.clear(x, z));
      }
    }

    const target = at(0.27, 0.36);
    const down = new Raycaster(at(0.27, 0.36, 10), new Vector3(0, -1, 0));
    const [deck, water] = down.intersectObjects(scene.children);
    const below = district.site(target.x, target.z).below;
    assert.equal(below.surface, 'water');
    near(water.point.y, below.y);
    near(deck.point.y, b.y);
    near(terrain.pick(down).y, b.y);
    const under = new Raycaster(at(0.27, 0.36, b.y - 0.2), new Vector3(0, -1, 0));
    near(terrain.pick(under).y, below.y);

    let detached = 0, released = 0;
    deck.object.geometry.addEventListener('dispose', () => detached++);
    mesh.geometry.addEventListener('dispose', () => released++);
    follow(700, -900);
    assert.equal(terrain.pick(down), null);
    assert.equal(mesh.parent, null);
    assert.equal(detached, 1);
    assert.equal(released, 0, 'reuse timber for this span size');
    follow(b.x, b.z);
    assert.equal(trestle().geometry, mesh.geometry);
    near(terrain.pick(down).y, b.y);

    // The oblique tap would land beyond the intended point if it hit the water.
    const canvas = { ownerDocument: { defaultView: new EventTarget() },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }) };
    const camera = new PerspectiveCamera(55, 4 / 3, 0.1, 100);
    camera.position.copy(at(-8, 0, 9));
    camera.lookAt(target);
    camera.updateMatrixWorld();
    const input = createVillageInput({ canvas, camera, district, art: art.root,
      pickGround: terrain.pick, spawn: at(-b.length / 2 - 0.5, 0) });
    t.after(input.dispose);
    input.tap({ button: 0, clientX: 400, clientY: 300 });
    let pose;
    for (let i = 0; i < 90; i++) {
      pose = input.update(1 / 30);
      assert.notEqual(district.ground(pose.x, pose.z), 'water');
    }
    near(pose.x, target.x);
    near(pose.z, target.z);
    assert.equal(pose.mode, 'idle');
    terrain.dispose();
    assert.equal(scene.children.length, 0);
    assert.equal(terrain.pick(down), null);
    art.dispose();
    assert.equal(released, 1);
  });
}
