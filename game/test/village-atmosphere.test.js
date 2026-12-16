import test from 'node:test';
import assert from 'node:assert/strict';
import { Color, Fog, Group, Matrix4, Scene, Vector3, WebGLRenderTarget } from 'three';
import { skyLook, blendLook } from '../src/home/sky-look.js';
import { createDistrict } from '../src/world/district.js';
import { createAtmosphere } from '../src/village/atmosphere.js';

const day = skyLook(), dusk = skyLook({ phase: 'dusk' }), night = skyLook({ phase: 'night' });
const focus = new Vector3(0, 0, 4);

test('clear foreground, golden key and blue fill follow the regional look into twilight and moonlight', t => {
  const scene = new Scene();
  const air = createAtmosphere(scene);
  t.after(air.dispose);
  const sun = scene.children.find(o => o.isDirectionalLight);
  const fill = scene.children.find(o => o.isHemisphereLight);
  air.update(0, focus, day);
  assert.ok(scene.fog.near >= 32 && scene.fog.far >= 88, 'first trees clear, depth past the saddle');
  assert.ok(sun.color.r > sun.color.b && fill.color.b > fill.color.r);
  assert.ok(sun.intensity > fill.intensity);
  const noonElevation = sun.position.y;
  const gold = sun.color.b;
  air.update(1, focus, dusk);
  assert.ok(sun.position.y < noonElevation && sun.color.b < gold);
  assert.ok(fill.color.b > fill.color.g && fill.color.r > fill.color.g);
  const sunset = blendLook(dusk, night, 0.5);
  air.update(1, focus, sunset);
  assert.notEqual(scene.fog.color.getHex(), sunset.horizon);
  assert.ok(scene.fog.color.b > scene.fog.color.r, 'cool silhouettes even in peach light');
  assert.equal(scene.background, scene.fog.color);
  air.update(1, focus, night);
  assert.ok(sun.color.b > sun.color.r && sun.intensity > 0 && fill.intensity > sun.intensity);
});

test('cloud softens the cached shadow; only travel and changing light direction invalidate it', t => {
  const scene = new Scene();
  const air = createAtmosphere(scene);
  t.after(air.dispose);
  const sun = scene.children.find(o => o.isDirectionalLight);
  const { shadow } = sun;
  air.update(0, focus, day);
  assert.ok(sun.castShadow && shadow.needsUpdate && !shadow.autoUpdate);
  const { intensity, radius } = shadow;
  const far = scene.fog.far;
  shadow.needsUpdate = false; // as after rendering
  air.update(0.1, new Vector3(0.25, 0, 4.5), skyLook({ weather: 'fog', intensity: 1 }));
  assert.ok(shadow.intensity < intensity && shadow.radius > radius);
  assert.ok(scene.fog.far < far && scene.fog.near < scene.fog.far);
  assert.equal(shadow.needsUpdate, false);
  const gate = new Vector3(6006, 16.5, -3);
  air.update(0.1, gate, day);
  assert.ok(shadow.needsUpdate && sun.target.position.distanceTo(gate) < 4);
  shadow.needsUpdate = false;
  air.update(0.1, gate, dusk);
  assert.ok(shadow.needsUpdate);
});

test('mist follows real shorelines in both axes in a bounded batch; reduced motion freezes it and omits motes', t => {
  const district = createDistrict({ seed: 'brook' });
  const scene = new Scene();
  const air = createAtmosphere(scene, { reducedMotion: true, district });
  t.after(air.dispose);
  const mist = scene.children.find(o => o.isInstancedMesh);
  assert.ok(!scene.children.some(o => o.isPoints));
  for (const [x, z] of [[0, 5], [-45, 12], [-45, 55], [0, 55]]) {
    air.update(2, new Vector3(x, 0, z), dusk);
    const position = new Vector3(), matrix = new Matrix4();
    let curls = 0;
    for (let i = 0; i < mist.count; i++) {
      mist.getMatrixAt(i, matrix);
      position.setFromMatrixPosition(matrix);
      assert.ok(Math.hypot(position.x - x, position.z - z) < 52);
      assert.ok(Math.abs(position.y - district.height(position.x, position.z) - 0.28) < 0.001);
      assert.equal(district.ground(position.x, position.z), 'water');
      curls++;
    }
    assert.ok(curls > 0 && mist.count < 64);
  }
  const version = mist.instanceMatrix.version;
  air.update(5, new Vector3(0.1, 0, 55), day);
  assert.equal(mist.instanceMatrix.version, version);
  assert.equal(mist.material.uniforms.time.value, 0);
  air.update(1, new Vector3(0, 8, -68), day);
  assert.equal(mist.visible, false, 'no floating mist at the saddle');
});

test('rain hides the fireflies; disposal releases GPU resources and restores the host scene', () => {
  const scene = new Scene(), host = new Group();
  const background = new Color(0x123456), fog = new Fog(0x654321, 4, 8);
  scene.add(host);
  scene.background = background;
  scene.fog = fog;
  const air = createAtmosphere(scene, { district: createDistrict() });
  const motes = scene.children.find(o => o.isPoints);
  air.update(1, focus, dusk);
  assert.ok(motes.visible && motes.material.uniforms.time.value > 0);
  air.update(1, focus, skyLook({ weather: 'rain', intensity: 1 }));
  assert.equal(motes.visible, false);

  const sun = scene.children.find(o => o.isDirectionalLight);
  sun.shadow.map = new WebGLRenderTarget(1, 1);
  const pending = new Set([sun.shadow.map]);
  for (const object of scene.children) {
    if (object.isInstancedMesh) pending.add(object);
    if (object.geometry) pending.add(object.geometry).add(object.material);
  }
  for (const resource of pending) resource.addEventListener('dispose', () => pending.delete(resource));
  air.dispose();
  assert.equal(pending.size, 0);
  assert.equal(scene.background, background);
  assert.equal(scene.fog, fog);
  assert.deepEqual(scene.children, [host]);
});
