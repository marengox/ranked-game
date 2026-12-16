// The village in world cells. Camera, lights, weather
// and the visible ground are all driven by the same local walking pose.
import * as THREE from 'three';
import { createPrecip } from '../env/meadow/weather.js';
import { skyLook, blendLook } from '../home/sky-look.js';
import { createCameraRig } from '../home/camera-rig.js';
import { MAX_ORBIT } from './visibility.js';
import { createAtmosphere } from './atmosphere.js';
import { createTerrain } from './terrain.js';
import { createSward } from './art/sward.js';
import { createHarbour } from './art/harbour.js';
import { createForest } from './art/forest.js';

const radians = THREE.MathUtils.degToRad;
const heading = radians(21);
const lookOf = sky => sky?.look ?? skyLook(sky ?? {});

export function createVillageView({ canvas, district, spawn = district.spawn, sky, reducedMotion = false }) {
  const scene = new THREE.Scene();
  const atmosphere = createAtmosphere(scene, { district, reducedMotion });
  const terrain = createTerrain(scene, district);

  // Look slightly past the walker, not at the ground under their feet. The
  // diagonal keeps the doorway to one side of the fountain at spawn.
  const camera = new THREE.PerspectiveCamera(47, 1, 0.1, 144);
  const forest = createForest({ district, camera });
  const sward = createSward({ district, camera });
  const harbour = createHarbour();
  scene.add(forest.root, sward.root, harbour.root);
  const focus = new THREE.Vector3(spawn.x, district.height(spawn.x, spawn.z), spawn.z);
  const rig = createCameraRig({ THREE, camera, dom: canvas, reducedMotion, maxDistance: MAX_ORBIT });
  rig.controls.keys = false; // E opens the door.
  rig.set({ target: focus, distance: 14.5, polar: radians(54), azimuth: heading });

  const rain = createPrecip(THREE, { kind: 'rain', count: 1300, box: [36, 12, 32], center: [0, 0, 0] });
  const snow = createPrecip(THREE, { kind: 'snow', count: 1600, box: [36, 12, 32], center: [0, 0, 0] });
  scene.add(rain.mesh, snow.mesh);
  const rainColor = [0.76, 0.87, 1], snowColor = [1, 1, 1];
  let look = lookOf(sky), targetLook = look, from = look, blend = 1, time = 0;

  function setSky(next, { refresh = false } = {}) {
    // Regional looks already blend across space and time. Fade a new report
    // or a change of sky source, not every step or tick within the same one.
    if (refresh || !sky?.look || !next?.look) {
      from = look;
      blend = reducedMotion ? 1 : 0;
    }
    sky = next;
    targetLook = lookOf(next);
  }

  function resize(width, height) {
    camera.aspect = width / height;
    camera.fov = 47 + 8 * THREE.MathUtils.clamp(1 - camera.aspect, 0, 0.5);
    camera.updateProjectionMatrix();
  }

  function update(dt, pose) {
    // Don't fly across unexplored terrain or stream intermediate towns on a map jump.
    const jump = (pose.x - focus.x) ** 2 + (pose.z - focus.z) ** 2 > 16;
    focus.set(pose.x, district.height(pose.x, pose.z), pose.z);
    if (jump) rig.snap(focus);
    rig.update(dt, focus);
    // Keep a low orbit above the uphill face when looking back down a slope.
    const eye = camera.position, target = rig.state().target;
    const dx = eye.x - target.x, dz = eye.z - target.z;
    let lift = 0;
    const steps = Math.ceil(Math.hypot(dx, dz) * 2);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const base = district.height(target.x + t * dx, target.z + t * dz);
      const sight = target.y + 0.8 + (eye.y - target.y - 0.8) * t;
      lift = Math.max(lift, (base + 0.36 - sight) / Math.max(t, 0.28));
    }
    if (lift > 0) {
      eye.y += lift;
      camera.lookAt(target);
    }
    camera.rotateX(radians(12.5)); // Leave room for the street above the walker at any heading.
    camera.updateMatrixWorld();
    terrain.follow(focus.x, focus.z);
    forest.update(focus);
    sward.update(focus);

    blend = Math.min(1, blend + dt / 1.8);
    look = blend === 1 ? targetLook : blendLook(from, targetLook, blend);
    atmosphere.update(dt, focus, look);
    if (!reducedMotion) {
      time += dt;
      rain.u.uCenter.value.copy(focus);
      snow.u.uCenter.value.copy(focus);
      rain.set(look.rain, time, 1.6 + 2 * look.storm, rainColor, 0.75);
      snow.set(look.snow, time, 0.5, snowColor, 0.85);
    }
    return look;
  }

  function dispose() {
    forest.dispose();
    sward.dispose();
    harbour.dispose();
    terrain.dispose();
    rig.dispose();
    atmosphere.dispose();
    for (const fx of [rain, snow]) { fx.geometry.dispose(); fx.material.dispose(); }
    scene.clear();
  }

  function addScenery(root) {
    atmosphere.shade(root);
    scene.add(root);
  }

  update(0, spawn);
  atmosphere.shade(scene);
  return {
    scene, camera, addScenery, pickGround: terrain.pick, onTap: rig.onTap, update, resize, setSky, dispose,
    invalidateShadows: atmosphere.invalidateShadows,
  };
}
