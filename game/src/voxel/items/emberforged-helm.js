// Emberforged Helm (head, rare): a black-iron great helm with a glowing visor slit, breath vents, bronze rivets, an obsidian crest
// and two swept-back horns whose tips are still hot. Voxel version of assets/items/emberforged-helm.js, with one change: the slit
// is a real opening, so the player's eyes (and Cleo's glasses) show through it and the helm never makes anyone anonymous. It hides
// the hair above the hat line; the nape and the sideburns of the low hair still hang out under its rim. The back has a lava crack
// down the spine of the helm. The horns are an attached model on the crown, their tips flicker.
import { frame, FORGE } from './lib/vox-art-sets-warm.js';
import { skull, ears } from '../body/anatomy.js';
import { grow, union } from '../body/space.js';

const dome = union(grow(skull, 1.8), grow(ears, 1.3));
const SLIT_Y0 = 33, SLIT_Y1 = 36;               // the eye slit: rows 33..35, exactly the eyes (the brows are hidden under the brow band)
const inSlit = (x, y, z) => z > 6 && y >= SLIT_Y0 && y < SLIT_Y1 && Math.abs(x) <= 6;
// the helm: down to y 27 at the front (the faceplate), y 30.5 at the sides and back (the nape stays free)
const helm = (x, y, z) => dome(x, y, z) <= 0 && y >= (z > 5 ? 27 : 30.5);

function headGrid() {
  const f = frame('head'), g = f.grid();
  const front = (x, y, z) => helm(x, y, z) && !helm(x, y, z + 1);
  f.fillWhere(g, 'forge', helm);
  // the faceplate: a lighter plate below the slit, with two columns of breath vents and a strong chin
  f.fillWhere(g, 'plate', (x, y, z) => helm(x, y, z) && z > 4.5 && y < SLIT_Y0);
  f.fillWhere(g, 'plate', (x, y, z) => helm(x, y, z) && y < 33 && Math.abs(x) > 8.3);                   // cheek plates run back past the ears
  for (const x of [-4, -3, 3, 4]) for (const y of [28.5, 29.5, 30.5]) if (x === -4 || x === 3) f.dot(g, 'visor', x, y, 10.5);
  // a brow band and obsidian dome: the dome above the brow is glassy, with the crest on top
  f.fillWhere(g, 'plate', (x, y, z) => helm(x, y, z) && y >= SLIT_Y1 && y < SLIT_Y1 + 2);
  f.fillWhere(g, 'obsid', (x, y, z) => helm(x, y, z) && y >= SLIT_Y1 + 4 && (z < 6 || y >= 41));
  // open the slit (the eyes show through) and light its lower lip
  f.fillWhere(g, 0, inSlit);
  f.fillWhere(g, 'ember', (x, y, z) => z > 6 && y >= SLIT_Y0 - 1 && y < SLIT_Y0 && Math.abs(x) <= 6 && helm(x, y, z));
  // a brow ledge one voxel proud over the slit, studded with bronze rivets (it hoods the eyes)
  f.fillWhere(g, 'steel2', (x, y, z) => z > 10.9 && z < 12 && y >= SLIT_Y1 && y < SLIT_Y1 + 2 && Math.abs(x) <= 7);
  for (const x of [-6, -3, 0, 3, 6]) f.dot(g, 'hot', x, SLIT_Y1 + 0.5, 11.5);
  for (const x of [-9, 9]) f.dot(g, 'hot', x, SLIT_Y1 + 0.5, 9.5);
  // cheek plates run back past the ears, with a bronze rivet each
  f.fillWhere(g, 'steel2', (x, y, z) => helm(x, y, z) && y < 32 && y >= 29 && Math.abs(x) > 9.5 && z > -2);
  // the crest: an obsidian fin along the top of the skull, three wide, swept back and tallest above the nape
  f.fillWhere(g, 'obsid', (x, y, z) => Math.abs(x) <= 1 && z > -9.5 && z < 9.5 && y >= 44 && y < 45.6 + 4.2 * Math.sin(((z + 9.5) / 19) * Math.PI) ** 1.2 * (z < 0 ? 1 : 0.8) && helm(x, 43.5, z));
  f.fillWhere(g, 'obsid', (x, y, z) => Math.abs(x) === 0 && z > -9.5 && z < 9.5 && y >= 44 && y < 45.6 + 4.2 * Math.sin(((z + 9.5) / 19) * Math.PI) ** 1.2 * (z < 0 ? 1 : 0.8) + 0.9 && helm(x, 43.5, z));
  // the back: an obsidian cap over the iron, a lava crack down the spine of the helm
  const crackX = (y) => [0, 0, 1, 1, 0, -1, -1, 0, 0, 1][Math.floor(y - 31) % 10] ?? 0;
  for (let y = 31.5; y < 42; y++) {
    f.dot(g, 'magma', crackX(y), y, -9.5); f.dot(g, 'ember', crackX(y) + 1, y, -9.5);
  }
  return g;
}

// the horns: from the temples out, up and back, as stacked blocks like Ben's hair spikes (cheap and clean at game distance).
// Boxes in the anchor's frame (x > 0 is the left horn, y 0 = the top of the skull, z < 0 is back); the tips end in a small
// flame, a part of its own that flickers (scale and sway; reduced motion keeps the rest pose).
const HORN = [
  [8, -8, -2.5, 12, -2, 2.5, 'obsid'], [11, -5, -3, 15, 0, 1.5, 'obsid'], [14, -2, -3.5, 17, 3, 0.5, 'obsid'],
  [14, 3, -4.5, 16.5, 6, -0.5, 'obsid'], [13, 6, -6, 15.5, 8, -2.5, 'obsid'], [12, 8, -7.5, 14.5, 10, -4.5, 'ember'],
];
const TIP = [13.25, 10, -6]; // the flame's base, on the last block
const W = 36, H = 28, D = 26, OX = W / 2, OY = 14, OZ = 14;
function hornsGrid(kit) {
  const g = kit.grid(W, H, D);
  for (const s of [-1, 1]) for (const [x0, y0, z0, x1, y1, z1, mat] of HORN) {
    const xa = s > 0 ? x0 : -x1, xb = s > 0 ? x1 : -x0;
    kit.fill(g, mat, kit.Box(OX + xa, OY + y0, OZ + z0, OX + xb, OY + y1, OZ + z1));
  }
  return g;
}
function flameGrid(kit) {
  const g = kit.grid(3, 5, 3);
  kit.fill(g, 'ember', kit.Box(0, 0, 0, 3, 1, 3));
  kit.fill(g, 'magma', kit.Box(0, 1, 1, 3, 2, 2)); kit.fill(g, 'magma', kit.Box(1, 1, 0, 2, 2, 3));
  kit.fill(g, 'magma', kit.Box(1, 2, 1, 2, 4, 2));
  return g;
}
const horns = (kit) => ({
  parts: {
    horns: { grid: hornsGrid(kit), pivot: [OX, OY, OZ], at: [0, 0, 0] },
    flameL: { grid: flameGrid(kit), pivot: [1.5, 0, 1.5], at: [TIP[0], TIP[1], TIP[2]], parent: 'horns' },
    flameR: { grid: flameGrid(kit), pivot: [1.5, 0, 1.5], at: [-TIP[0], TIP[1], TIP[2]], parent: 'horns' },
  },
});

export default {
  id: 'emberforged-helm',
  hides: { hair: 'top' },
  ramps: { ...FORGE },
  worn: { head: headGrid },
  attached: { anchor: 'crown', model: horns },
  // the tip flames flicker: two out-of-step beats stretch them and lean them a little
  animate(parts, { time }) {
    for (const [name, ph] of [['flameL', 0], ['flameR', 2.1]]) {
      const p = parts[name]; if (!p) continue;
      p.scale.y = 1 + 0.32 * Math.sin(time * 9 + ph) + 0.14 * Math.sin(time * 15.5 + ph * 1.7);
      p.rotation.z = 0.18 * Math.sin(time * 6.3 + ph); p.rotation.x = 0.14 * Math.sin(time * 5.1 + ph * 2);
    }
  },
};
