// The combat and scenery coordinates shared by the voxel field and its effects.
import { combatLayout } from '../combat.js';

export const PPU = 32; // water texture
// Combat stage (src/env/combat.js): the boss stands on its own mossy pedestal at the middle of the clearing and the heroes' plinths on a ring round it
// (the scene moves them: stage.plinths). The cobbled path runs up from the camera to the ring; the pond, whose empty islet stays behind the fight, lies
// beyond it. Nothing tall stands within KEEP of the pedestal.
export const KEEP = 5.9;
export const LAYOUT = combatLayout({ x: 0, z: 0.9, boss: 0.42 });
export const DAIS = { x: LAYOUT.boss.x, z: LAYOUT.boss.z, rx: 1.3, rz: 1.2, h: LAYOUT.boss.y }; // the boss's pedestal
export const POND = { x: 0, z: -9.6, r: 3.6 };
export const ISLET = { x: 0, z: -9.35, r: 1.8, h: 0.5 }; // low: not the boss's stage, just a green island behind the fight

// Path: polyline of [x, z, halfWidth]; main route from the camera side up to the ring, and a side trail to the cottage.
export const PATH = [[-7.5, 15, 0.95], [-4.6, 10.2, 0.9], [-0.9, 8.2, 0.85], [0.2, 6.9, 0.8]]; // ends at the ring
export const TRAIL = [[-4.6, 10.2, 0.5], [-7.2, 5.2, 0.5], [-8.4, 0.4, 0.45], [-7.6, -4.2, 0.42]];

export const HOUSE = { x: -8.6, z: -8.2, rot: 0.35 };
export const FENCE = { x0: -11.2, x1: -6.9, z: -2.9 };
export const SIGN = { x: -6.5, z: 3.4, rot: 0.55 };
export const LAMPS = [{ x: -7.4, z: -1.2 }, { x: 7.2, z: -1.2 }];

export function distToPoly(poly, x, z) {
  let best = 1e9;
  for (let i = 0; i < poly.length - 1; i++) {
    const [ax, az] = poly[i], [bx, bz] = poly[i + 1], dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    best = Math.min(best, Math.hypot(x - (ax + dx * t), z - (az + dz * t)));
  }
  return best;
}

// Where nothing tall may stand: the stage (plinths, pedestal and the space between them), the pond, the paths, the buildings, and the sight line of the default camera.
export function blocked(x, z, pad = 0) {
  if (Math.hypot(x - DAIS.x, z - DAIS.z) < KEEP + pad) return true; // the ring: the pedestal, the plinths and the space round them
  if (Math.hypot(x - POND.x, z - POND.z) < POND.r + 1.4 + pad) return true;
  if (distToPoly(PATH, x, z) < 1.8 + pad || distToPoly(TRAIL, x, z) < 1.4 + pad) return true;
  if (Math.hypot(x - HOUSE.x, z - HOUSE.z) < 3 + pad) return true;
  if (z < -14 && z > -22 && Math.abs(x) < 5.5) return true; // calm backdrop behind the pond
  if (Math.abs(z - FENCE.z) < 1 + pad && x > FENCE.x0 - 1 && x < FENCE.x1 + 1) return true;
  if (Math.hypot(x - SIGN.x, z - SIGN.z) < 1.2 + pad) return true;
  for (const l of LAMPS) if (Math.hypot(x - l.x, z - l.z) < 1 + pad) return true;
  return false;
}
