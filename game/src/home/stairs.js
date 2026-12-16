// One solid tile, a walkable landing directly south, and a matching hatch above.
// Use the actual treads and balustrade as the click target, not a proxy volume.
import { Grid3, fill, Box, toGeometry } from '../voxel/engine.js';
import { STOREY } from '../game/home.js';

export function buildStair(THREE, flight) {
  const up = flight.to.level > flight.from.level;
  const h = 16 * STOREY, g = Grid3(16, up ? h : 15, 16);
  const wood = '#704633', oak = '#ca8a50', brass = '#ffd46c', runner = '#a23644';
  if (up) {
    for (let i = 0; i < 8; i++) {
      const y = (i + 1) * h / 8, z = 14 - i * 2;
      fill(g, wood, Box(1, 0, z, 15, y, z + 2));
      fill(g, oak, Box(1, y - 1, z, 15, y, z + 2));
      fill(g, runner, Box(5, y - 6, z, 11, y, z + 2));
      fill(g, brass, Box(5, y - 1, z + 1, 11, y, z + 2));
    }
  } else {
    fill(g, '#271e31', Box(0, 0, 0, 16, 1, 16));
    for (let i = 0; i < 4; i++) {
      fill(g, ['#493036', '#785045', '#ac7149', oak][i], Box(2, 1, 3 + i * 3, 14, 2, 5 + i * 3));
    }
    fill(g, wood, Box(0, 10, 0, 16, 12, 2));
  }
  for (const x of [0, 14]) {
    for (const z of [0, 13]) {
      const top = up && !z ? h : 13;
      fill(g, wood, Box(x, 0, z, x + 2, top, z + 2));
      fill(g, brass, Box(x, top - 2, z, x + 2, top, z + 2));
    }
    if (!up) fill(g, wood, Box(x, 10, 0, x + 2, 12, 15));
  }
  const geo = toGeometry(THREE, g, { scale: 1 / 16, origin: [8, 0, 8], outline: false });
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh.name = up ? 'stairs:up' : 'stairs:down';
  mesh.userData.stair = flight;
  return mesh;
}
