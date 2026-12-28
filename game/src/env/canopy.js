// The same species as the village forest, scaled to the arena's sightlines.
// Build once per species; the environment instances and disposes the geometry.
import { toGeometry } from '../voxel/engine.js';

export function canopyGeometry(THREE, species, height) {
  const { grid, pivot } = species().parts.tree;
  return toGeometry(THREE, grid, { origin: pivot, scale: height / grid.h, outline: false, ao: false, eps: 0 });
}
