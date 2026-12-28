// Static geometry only. Repeated forms share a greedy mesh; only the
// plinths have to travel independently once combat starts.
import { toGeometry } from '../../voxel/engine.js';
import { fork } from '../../village/art/canopy/fork.js';
import { canopyGeometry } from '../canopy.js';
import { rankPlinths } from '../plinths.js';
import { courtyard, altar } from './court.js';
import { ruin, bell, buttress, rose } from './abbey.js';
import { graves, lanternSpots, grave, lantern, rail, votive, ivy } from './relics.js';

export function buildCourt(THREE, { root, geos, track, weather, layout, glow }) {
  const lambert = () => track(new THREE.MeshLambertMaterial({ vertexColors: true }));
  const lit = () => track(new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }));
  const wallMat = lambert(), floorMat = lambert(), stone = lambert(), treeMat = lambert(), ironMat = lambert();
  const winMat = lit(), runeMat = lit();
  const geometry = (s, units = 16, shade = 0.32, ao = true) => toGeometry(THREE, s.grid, {
    scale: 1 / units, origin: s.min.map(v => -v), outline: false, eps: 0, ao, aoStrength: 0.65, shade,
  });
  // [x, y, z, yaw, scale, vertical scale]
  function put(name, g, material, placements, parent = root) {
    const o = placements.length === 1 ? new THREE.Mesh(g, material) : new THREE.InstancedMesh(g, material, placements.length);
    const pose = new THREE.Object3D();
    placements.forEach(([x, y, z, yaw = 0, k = 1, h = k], i) => {
      pose.position.set(x, y, z);
      pose.rotation.y = yaw;
      pose.scale.set(k, h, k);
      pose.updateMatrix();
      if (o.isInstancedMesh) o.setMatrixAt(i, pose.matrix);
      else o.applyMatrix4(pose.matrix);
    });
    o.name = name;
    geos.push(g);
    parent.add(o);
    return o;
  }

  const plinths = rankPlinths(THREE, 'haunted', layout.plinths);
  const shadowMat = track(new THREE.MeshBasicMaterial({ map: glow, transparent: true, depthWrite: false, color: 0x0b0523, opacity: 0.9 }));
  const shadow = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  for (const p of plinths) {
    root.add(p);
    const podium = p.children[0];
    geos.push(podium.geometry);
    track(podium.material);
    put('Podium shadow', shadow, shadowMat, [[0, 0.012, 0.06, 0, 3.8]], p).renderOrder = 1;
  }

  const { x, z, y } = layout.boss;
  put('Moon court', geometry(courtyard(), 8, 0.12, false), floorMat, [[x, 0, z]]);
  const { stone: base, enamel } = altar();
  const seat = [[x, 0, z, 0, 1, y * 16 / 11]];
  put('Reliquary', geometry(base), stone, seat);
  put('Enamel', geometry(enamel, 16, 0, false), runeMat, seat);

  // The back wall and two diagonal wings meet at the big corner piers.
  const a = Math.PI / 4;
  const masonry = (name, rows, at, openings) => put(name, geometry(ruin(rows, openings), 8, 0.4, false), wallMat, [at]);
  masonry('Apse', [11, 14, 15, 16, 15, 14, 12, 9], [0, 0, -11], [[0, 16, 5]]);
  masonry('Lady chapel', [5, 9, 10, 11, 10, 11, 12, 11], [-6.75, 0, -8.25, a], [[-10, 8, 5], [12, 8, 5]]);
  masonry('Belfry', [6, 4, 7, 10, 11, 11, 10, 8], [6.75, 0, -8.25, -a], [[6, 10, 4]]);
  masonry('West curtain', [1, 2, 2, 3, 5, 4, 5, 6], [-9.5, 0, -1.5, 2 * a]);
  masonry('East curtain', [7, 6, 4, 2, 3, 2, 1, 2], [9.5, 0, -1.5, -2 * a]);
  const panes = [[0, 5 / 8, -11]];
  for (const dx of [-10, 12]) {
    const offset = dx / 8 * Math.SQRT1_2;
    panes.push([-6.75 + offset, 5 / 8, -8.25 - offset, a, 0.5]);
  }
  put('Sisters of the new moon', geometry(rose(), 16, 0.12, false), winMat, panes);
  put('Passing bell', geometry(bell()), stone, [[7.28, 1.52, -7.72, -a]]);

  const piers = [
    [-3.85, -10.75, a / 2, 6.8], [3.85, -10.75, -a / 2, 4.5],
    [-9.25, -5.45, 1.5 * a, 3.8], [9.25, -5.45, -1.5 * a, 5.6],
    [-9.25, 2.5, 2 * a, 1.5], [9.25, 2.5, -2 * a, 1.85],
  ];
  put('Flying piers', geometry(buttress(40), 8), wallMat, piers.map(([u, v, yaw, h]) => [u, 0, v, yaw, 1, h / 5]));
  for (const [u, v, yaw, h] of piers) weather.lump(u, h, v, 1.3, 0.12, 1.3, yaw);
  put('Trailing ivy', geometry(ivy()), stone, piers.map(([u, v, yaw, h]) =>
    [u + 0.8 * Math.sin(yaw), h, v + 0.8 * Math.cos(yaw), yaw, 1.35, Math.min(1.5, h / 2)]));
  // The four-unit sections span three units on each axis, end to end.
  const span = 3 * Math.SQRT2 / 4;
  put('Churchyard rails', geometry(rail()), ironMat, [
    [-8.1, 0, 4, -a, span], [-5.1, 0, 7, -a, span], [8.1, 0, 4, a, span], [5.1, 0, 7, a, span],
  ]);

  const trees = [[-8.75, 0, -2.7, 0, 0.93], [8.78, 0, -3.1, 2.4, 0.76], [6, 0, -10.6, -1, 1.25], [-10.2, 0, 1.2, 0.6, 1.3]];
  put('Cemetery yews', canopyGeometry(THREE, fork, 4.5), treeMat, trees);
  for (const kind of ['tomb', 'cross', 'obelisk']) {
    const group = graves.filter(g => g[0] === kind);
    put(kind, geometry(grave(kind)), stone, group.map(([, u, v, yaw, k]) => [u, 0, v, yaw, k]));
  }

  const { post, glow: glass } = lantern();
  const posts = lanternSpots.map(([u, v]) => [u, 0, v, u > 0 ? Math.PI : 0]);
  put('Watch lights', geometry(post), ironMat, posts);
  put('Lantern panes', geometry(glass, 16, 0, false), lit(), posts);
  const lamps = lanternSpots.map(([u, v]) => [u - Math.sign(u) * 7 / 16, 34.5 / 16, v]);
  for (const [u, , v] of lamps) weather.cone(u, 2.5, v, 0.56, 0.3, 0.56);

  // Clusters of wax on the first tread. Leave gaps on the axes so
  // that the front clasps and the symbols on the riser remain visible.
  const candles = [];
  for (const d of [-1, 1]) for (const e of [-1, 1]) {
    for (const [u, v, h] of [[32, 2, 8], [32, 5, 5], [21, 24, 6], [23, 22, 11], [25, 20, 8], [3, 32, 6], [6, 32, 9]]) {
      candles.push([x + u * d / 16, y * 3 / 11, z + v * e / 16, h / 32]);
    }
  }
  const wax = votive();
  put('Votive candles', geometry(wax, 32), stone, candles.map(([u, h, v, k]) => [u, h, v, 0, 1, k * 32 / wax.grid.h]));
  // Narrow drifts on the ledges; the centre and the candles remain bare.
  for (const sign of [-1, 1]) {
    weather.lump(x, y * 7 / 11, z + sign * 1.75, 0.48, 0.06, 0.17);
    weather.lump(x + sign * 1.75, y * 7 / 11, z, 0.18, 0.045, 0.54);
    weather.lump(x + sign * 2, y * 3 / 11, z + sign * 0.68, 0.16, 0.05, 0.28);
  }
  put('Contact shadows', shadow, shadowMat, [
    [x, 0.014, z, 0, 8.3],
    ...graves.map(([, u, v, yaw, k]) => [u, 0.012, v, yaw, 2.45 * k]),
    ...lanternSpots.map(([u, v]) => [u, 0.012, v, 0, 1.9]),
    ...piers.map(([u, v]) => [u, 0.012, v, 0, 4.1]),
    ...trees.map(([u, , v]) => [u, 0.012, v, 0, 2.7]),
  ]).renderOrder = 1;

  return { plinths, candles, lamps, trees, wallMat, floorMat, treeMat, ironMat, winMat, runeMat };
}
