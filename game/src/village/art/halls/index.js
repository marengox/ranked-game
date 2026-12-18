// Landmark hall exteriors: The Amber Bell (every village), Swallow Guild Hall and The Map Room (capital).
// Each art module returns sculpt volumes { frame, roof, lights } at `scale`, centred on its footprint with the
// door on +Z. buildHallExterior(kind) bakes them once, like venues.js does for the workshops: body (opaque),
// canopy (the roof, faded on its own), panes (emissive glass and lantern cores) and the cutaway walls.
// OWNER: Nitocris (art). Placement, collision, interaction and fading belong to the Village runtime.
import * as THREE from 'three';
import { toGeometry } from '../../../voxel/engine.js';
import { tavern } from './tavern.js';
import { guildHall } from './guild.js';
import { mapRoom } from './library.js';

const builders = { tavern, guild: guildHall, library: mapRoom };
export const HALL_KINDS = Object.freeze(Object.keys(builders));
export const HALL_NAMES = Object.freeze({ tavern: 'The Amber Bell', guild: 'Swallow Guild Hall', library: 'The Map Room' });

export function hallArt(kind) {
  const build = builders[kind];
  if (!build) throw new Error(`Unknown hall exterior: ${kind}`);
  return build();
}

function bake(volume, scale) {
  if (!volume) return null;
  return toGeometry(THREE, volume.grid, { scale, origin: volume.min.map((n) => -n), outline: false, ao: false, eps: 0 });
}

// -> { body, canopy, panes: BufferGeometry, walls: Box3[], top: Box3, doorZ, door, footprint } in local hall units
export function buildHallExterior(kind) {
  const { frame, roof, lights, scale, doorZ, door, footprint, cutawayBoxes = [] } = hallArt(kind);
  const body = bake(frame, scale), canopy = bake(roof, scale), panes = bake(lights, scale);
  const walls = cutawayBoxes.map(([x0, y0, z0, x1, y1, z1]) => new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1)));
  let top = null;
  if (canopy) { canopy.computeBoundingBox(); top = canopy.boundingBox.clone(); }
  return { body, canopy, panes, walls, top, doorZ, door, footprint };
}
