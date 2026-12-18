// Multi-footprint architectural staircase builder (delegates to art/stairs/ kit).
// Preserves art group.userData (kind, footprint, entry, exit, path) and tags userData.stair
// on the root and every descendant mesh so raycasting hits any child cleanly.
import { buildStairArt, disposeStairArt } from './art/stairs/index.js';

export { disposeStairArt };

export function buildStair(THREE, flight) {
  const up = flight.to.level > flight.from.level;
  const obj = buildStairArt(THREE, { ...flight, up, flight });
  obj.name = up ? 'stairs:up' : 'stairs:down';
  obj.userData.stair = flight;
  obj.traverse((child) => {
    child.userData.stair = flight;
  });
  return obj;
}
