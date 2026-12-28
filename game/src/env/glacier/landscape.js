import { toGeometry } from '../../voxel/engine.js';
import { canopyGeometry } from '../canopy.js';
import { blue } from '../../village/art/canopy/blue.js';
import { rime } from '../../village/art/canopy/rime.js';
import { spire } from '../../village/art/canopy/spire.js';
import { rng } from './geometry.js';
import { floe, shelf, altar, PED } from './floe.js';
import { basin, stream, peak, crag, snowbank, icefall, shard, waystone } from './scenery.js';

const SNOW = -0.875; // floor of the valley around the raised shelf

export function buildLandscape(THREE, root, plinths, shadowMap, keep, low, sway) {
  const material = (emissive = 0) => keep(new THREE.MeshLambertMaterial({ vertexColors: true, emissive }));
  const stone = material(), crystal = material(0x087496), fall = material(0x0a6482), rune = material(0xffffff);
  // Keep the night pulse in the turquoise channels and warm pins. Don't
  // flood the granite shadows with an emissive wash.
  rune.onBeforeCompile = sh => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', `
      float enamel = smoothstep(0.34, 0.64, max(vColor.g - vColor.r, vColor.r - vColor.b));
      totalEmissiveRadiance *= vColor.rgb * enamel * 0.72;`);
  };
  const voxel = (s, scale, ao = false) => keep(toGeometry(THREE, s.grid, {
    origin: s.min.map(v => -v), scale, outline: false, eps: 0, ao, shade: 0.46,
  }));
  const place = (name, geo, mat, y = 0) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = name;
    mesh.position.y = y;
    root.add(mesh);
    return mesh;
  };
  const stamp = (x, y, z, w, h, d, yaw = 0, tilt = 0) => new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt * 0.7, yaw, tilt)),
    new THREE.Vector3(w, h, d),
  );
  const instances = (name, geo, mat, transforms) => {
    const mesh = keep(new THREE.InstancedMesh(geo, mat, transforms.length));
    mesh.name = name;
    transforms.forEach((m, i) => mesh.setMatrixAt(i, m));
    root.add(mesh);
  };

  place('Snowfield', voxel(basin(), 2), stone, SNOW);
  place('Frozen stream', voxel(stream(), 1 / 4), stone, SNOW);
  place('Blue ice', voxel(shelf(), 1 / 8), stone, -3 / 16);
  place('Cracked floe', voxel(floe(), 1 / 16), stone);
  place('Compass', voxel(altar(), 1 / 16, true), rune).scale.y = PED.h / (10 / 16);

  // The same contact decal follows each podium as the scene moves it.
  const contact = keep(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
  const shade = keep(new THREE.MeshBasicMaterial({ map: shadowMap, transparent: true, depthWrite: false }));
  const shadows = [];
  const shadow = (x, y, z, w, d) => shadows.push(stamp(x + w * 0.04, y + 0.007, z - d * 0.04, w, 1, d));
  for (const group of plinths) {
    group.traverse(o => { if (o.isMesh) { keep(o.geometry); keep(o.material); } });
    const foot = new THREE.Mesh(contact, shade);
    foot.scale.set(2.85, 1, 2.65);
    foot.position.set(0.08, 0.008, -0.07);
    group.add(foot);
    root.add(group);
  }

  const distant = rng(145);
  for (const seed of [1, 2]) {
    const range = [];
    const n = low ? 5 : 8;
    for (let i = 0; i < n; i++) {
      const a = ((i + 0.2 * distant()) / (n - 1) - 0.5) * 4.6;
      const radius = seed === 1 ? 31 : 55;
      const k = radius / 30;
      range.push(stamp(radius * Math.sin(a), -3, -radius * Math.cos(a), k, k * (0.55 + distant() * 0.7), k, -a));
    }
    instances('Summits', voxel(peak(seed), 0.85), stone, range);
  }

  const cliffs = [
    [-5.3, -10.4, 6.2, 5.5, 3.9], [-7.8, -8.6, 3.8, 4.8, 3.9], [-3.2, -9.7, 2.5, 3.4, 2.8],
    [-9.6, -6.9, 4, 3.3, 4.3], [-10.8, -4.7, 4.1, 2.1, 4],
    [7.9, -10.2, 6.1, 4.8, 4], [9.7, -7.5, 4.2, 3.8, 4.1], [5.7, -10.7, 4.6, 2.6, 4.2],
    [10.6, -4.3, 4.4, 2.5, 3.8], [3.3, -10.6, 3.3, 1.8, 3.2],
    [-12.8, -0.4, 5.3, 3, 4.7], [13.9, 0.6, 6.6, 3.3, 5.4],
    [-15.2, -12.2, 8, 6, 7.9], [15, -10, 8.4, 6.7, 9.4],
  ];
  const rocks = [
    [-7.9, -4.1, 2.2, 2.3, 2.1], [-7.6, -2.7, 1.6, 1.6, 1.3], [-8, -1.8, 1.2, 1.2, 1.3],
    [7.7, -3.3, 1.7, 1.5, 1.4], [7.9, -1.6, 2.2, 1.9, 2.5], [8.9, -0.7, 1.6, 1.1, 2.1],
    [-6.3, -5.4, 1.8, 1.7, 1.5], [6.9, -5.8, 1.8, 1.8, 1.6], [3.1, -7.7, 1.8, 1.6, 1.6],
    [-3.2, -7.3, 1.3, 1.3, 1.2], [7.4, 1.8, 1.2, 1.5, 1.1], [7.6, 2.3, 0.8, 1.2, 0.7],
    [-6.9, 3.5, 1.3, 1.4, 1.2], [-6.3, 4.1, 0.9, 1.1, 0.8], [5.8, 5, 1.4, 1.3, 1.2],
  ];
  for (const [seed, list] of [[1, cliffs], [8, rocks]]) {
    instances('Blue granite', voxel(crag(seed), 1), stone, list.map(([x, z, w, h, d]) => {
      shadow(x, SNOW, z, w * 1.8, d * 1.5);
      return stamp(x, SNOW, z, w / 22, h / 18, d / 18);
    }));
  }
  const cascade = place('Frozen falls', voxel(icefall(), 1 / 8, true), fall);
  cascade.position.set(-5.2, SNOW, -8.65);
  cascade.rotation.y = 0.12;
  cascade.scale.y = 0.86;
  const sentinel = place('Waystone', voxel(waystone(), 1 / 11, true), rune);
  sentinel.position.set(3.73, SNOW, -8.45);
  sentinel.rotation.y = -0.18;
  shadow(3.73, SNOW, -8.45, 4.2, 3.4);

  const banks = [], wind = rng(9);
  for (let i = 0; i < 30; i++) {
    const a = i * Math.PI * 2 / 30, radius = 8.1 + wind() * 0.64;
    const h = (Math.cos(a) > 0.4 ? 0.65 : 0.8) + wind() * 0.4;
    banks.push(stamp(radius * Math.sin(a), SNOW, radius * Math.cos(a), 1.15 + wind(), h, 0.82 + wind() * 0.57, a));
  }
  for (const [x, z, k] of [[-5.9, -7.4, 1.3], [-4.2, -7.5, 1.1], [-2.7, -8.1, 1.6], [1.5, -9.3, 1.3], [5.3, -8, 1.5]]) {
    banks.push(stamp(x, SNOW, z, 1.6 * k, k * 1.1, 1.7, x));
  }
  instances('Snowdrifts', voxel(snowbank(), 1 / 8), stone, banks);

  // The conifers use the village's snow-covered branch clusters. Sway runs
  // on the GPU in model space; the foot stays pinned even at large scales.
  const needles = material();
  needles.onBeforeCompile = sh => {
    sh.uniforms.uSway = sway;
    sh.vertexShader = 'uniform vec2 uSway;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      float ph = instanceMatrix[3].x * 0.7 + instanceMatrix[3].z * 0.5;
      transformed.x += sin(uSway.x * 0.9 + ph) * uSway.y * position.y * position.y * 0.006;
      transformed.z += cos(uSway.x * 0.7 + ph * 1.3) * uSway.y * position.y * position.y * 0.004;`);
  };
  const forest = [
    [rime, [[-7.7, -2, 4.1], [-6.7, -5.1, 3.8], [-2.7, -8.7, 3.3], [7.25, -2.8, 4.1], [8.5, -3.8, 3.3], [2.4, -8.7, 3.1]]],
    [blue, [[-8.6, -3.2, 5.3], [8, -5.8, 5], [9.8, -1, 4.2], [-9.6, -0.6, 3.7]]],
    [spire, [[-8.3, -5.5, 5.6], [-2, -10, 3.5], [8.8, -5, 5.6], [2.6, -9.2, 2.7]]],
  ];
  if (!low) for (let i = 0; i < 24; i++) {
    if (Math.abs(i - 12) < 2) continue; // notch of open sky behind the boss
    const a = (i - 12) * 0.17, r = 12 + distant() * 4;
    forest[i % 3][1].push([Math.sin(a) * r, -Math.cos(a) * r, 2.6 + distant() * 3]);
  }
  for (const [species, trees] of forest) {
    instances('Pines', keep(canopyGeometry(THREE, species, 4)), needles, trees.map(([x, z, h]) => {
      shadow(x, SNOW, z, h * 0.7, h * 0.48);
      return stamp(x, SNOW, z, h / 4, h / 4, h / 4, distant() * 6.28);
    }));
  }

  const shards = [], glints = [], obstacles = [];
  const cluster = (cx0, cz, items, onPlate = true) => {
    // Preserve the original centres and clearance radii used by raidSeats.
    const cx = Math.sign(cx0) * Math.min(Math.abs(cx0), 0.55 * (13.4 - cz) - 1.5);
    obstacles.push({ x: cx, z: cz, r: 0.6 + Math.max(...items.map(([dx, dz, , w]) => Math.hypot(dx, dz) + w)) });
    for (const [dx, dz, h, w, tilt] of items) {
      const x = cx + dx, z = cz + dz;
      const base = onPlate && Math.hypot(x, z) <= 7.25 ? 0 : SNOW;
      const m = stamp(x, base - 0.04, z, w / 6, h / 30, w / 6, 0, tilt);
      shards.push(m);
      shadow(x, base, z, w * 4.3, w * 3.4);
      const tip = new THREE.Vector3(-1, 30, 0).applyMatrix4(m);
      glints.push({ x: tip.x, y: tip.y, z: tip.z, big: true });
    }
  };
  cluster(4.5, -6.4, [[0, 0, 2.1, 0.46, 0.12], [0.62, 0.34, 1.35, 0.34, -0.2], [-0.52, 0.4, 0.95, 0.28, 0.25]]);
  cluster(-5.1, -6.2, [[0, 0, 1.7, 0.4, -0.1], [-0.55, 0.3, 1.0, 0.3, 0.22], [0.5, 0.35, 0.8, 0.26, -0.2]]);
  cluster(-7.2, -7.4, [[0, 0, 2.7, 0.55, 0.06], [0.7, 0.2, 1.8, 0.42, -0.16], [-0.7, 0.3, 1.2, 0.34, 0.22]], false);
  cluster(-4.9, 5.2, [[0, 0, 0.42, 0.12, 0.2], [0.25, 0.1, 0.28, 0.09, -0.3]]);
  cluster(4.3, 5.4, [[0, 0, 0.5, 0.14, -0.15], [-0.22, 0.08, 0.3, 0.1, 0.3], [0.2, 0.12, 0.22, 0.08, 0.1]]);
  cluster(-6.0, 4.2, [[0, 0, 0.36, 0.11, 0.1]]);
  cluster(-6.5, 1.9, [[0, 0, 1.0, 0.28, 0.14], [0.38, 0.2, 0.6, 0.22, -0.2]]);
  cluster(6.6, -2.4, [[0, 0, 1.2, 0.32, -0.12], [-0.42, 0.25, 0.75, 0.24, 0.2], [0.35, 0.3, 0.55, 0.2, -0.25]]);
  cluster(-7.6, -3.4, [[0, 0, 2.2, 0.46, 0.1], [0.7, 0.3, 1.4, 0.36, -0.2], [-0.6, 0.2, 0.9, 0.28, 0.2]], false);
  cluster(7.8, -4.6, [[0, 0, 2.6, 0.5, -0.08], [-0.8, 0.2, 1.5, 0.36, 0.2], [0.7, 0.4, 1.1, 0.3, -0.22]], false);
  // right-hand counterweight to the waterfall: a tall frozen spire cluster
  cluster(5.6, -8.6, [[0, 0, 4.4, 0.85, -0.05], [-1.0, 0.5, 3.0, 0.68, 0.14], [1.0, 0.6, 2.4, 0.6, -0.16], [0.2, 1.0, 1.5, 0.45, 0.08]], false);
  instances('Turquoise spires', voxel(shard(), 1), crystal, shards);
  instances('Contact shadows', contact, shade, shadows);
  const moonlight = new THREE.Color(0x93b0e5);
  const daylight = new THREE.Color(0xffffff);
  return {
    obstacles, glints, crystal, fall, rune,
    light(day) {
      stone.color.copy(moonlight).lerp(daylight, day);
      for (const mat of [crystal, fall, rune, needles]) mat.color.copy(stone.color);
    },
  };
}
