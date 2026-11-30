// Potted tree (floor 1x1): a blue glazed pot with a gold band, a gently bent trunk and a round, clumpy crown of
// five overlapping blobs in four greens, with a few pink blossoms. The crown sways a little. OWNER: home-art-furniture-b.
// Parts: pot (static pot and trunk), crown (pivot at the top of the trunk).
import { sculpt, assemble, Cyl, Taper, PAL, hash } from '../lib/furniture-b.js';

const BLOBS = [[16, 53, 16, 9.6], [10, 47, 15, 6.6], [22, 48, 17, 6.8], [13, 59, 12, 6], [19, 58, 20, 5.6]];
// The crown is built from 2 x 2 x 2 voxel clumps (chunky leaf clusters keep the triangle count down).
const snap = (v) => Math.floor(v / 2) * 2 + 1;
const inCrown = (x, y, z) => { const a = snap(x), b = snap(y), c = snap(z); return BLOBS.some(([cx, cy, cz, r]) => (a - cx) ** 2 + (b - cy) ** 2 + (c - cz) ** 2 <= r * r); };

function build() {
  const pot = sculpt(0, 0, 0, 32, 40, 32);
  pot.fill('#4a6a9c', Cyl('y', 16, 16, 8.5, 0, 11));
  pot.fill('#6a8ac0', Cyl('y', 16, 16, 9.5, 11, 15));
  pot.paint((x, y, z, cur) => (cur === '#4a6a9c' ? PAL.brass.lt : null), (x, y) => y >= 6 && y < 8);
  pot.fill(0, Cyl('y', 16, 16, 8.2, 14, 15));
  pot.fill(PAL.soil, Cyl('y', 16, 16, 8.2, 13, 14));
  const trunk = Taper([16, 13, 16], [16.5, 26, 16], 2.6, 2.2), t2 = Taper([16.5, 26, 16], [15.5, 40, 16], 2.2, 1.8);
  pot.fill('#7a5232', (x, y, z) => trunk(x, y, z) || t2(x, y, z));
  pot.paint((x, y, z, cur) => (cur === '#7a5232' ? '#5e3a22' : null), (x, y) => x > 16.6 && y > 13 && y < 41);
  const crown = sculpt(0, 38, 0, 32, 72, 32);
  const band = (x, y, z) => {                                                       // lit from above and the left: four clean tones
    const t = (snap(y) - 44) / 24 - (snap(x) - 16) / 70 + (16 - snap(z)) / 90;
    return t < 0.12 ? '#2f6e34' : t < 0.4 ? '#3f8a3e' : t < 0.7 ? '#4e9a44' : '#6cbc52';
  };
  crown.fill('#4e9a44', inCrown);
  crown.paint((x, y, z) => band(x + 0.5, y + 0.5, z + 0.5), () => true);
  // blossoms: march out from the middle of the crown along fixed directions and stick a flower on the surface
  const dirs = [[1, 0.5, 1], [-1, 0.4, 1], [0.2, 1, 1], [1, 0.9, -0.2], [-0.8, 0.8, 0.6], [0.6, -0.1, 1.1], [-1, 0, 0.1], [0.3, 0.8, -1]];
  for (const [i, d] of dirs.entries()) {
    const m = Math.hypot(...d); let p = [16, 54, 16], last = null;
    for (let k = 0; k < 40; k++) { const q = p.map((v, a) => v + (d[a] / m) * 0.5); if (!inCrown(...q)) break; p = q; last = q; }
    if (!last) continue;
    const [fx, fy, fz] = last.map(Math.floor);
    for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) crown.dot(fx + dx - 0, fy + dy, fz + 1, hash(i, 2) > 0.5 ? '#f4a0c0' : '#f8c8d8');
    crown.dot(fx, fy, fz + 2, '#fff0a0');
  }
  return assemble([16, 16], { pot: { s: pot }, crown: { s: crown, pivot: [16, 40, 16], parent: 'pot' } }, { animate });
}
function animate(p, { t, reduced }) {
  if (reduced || !p.crown) return;
  p.crown.rotation.z = Math.sin(t * 0.7) * 0.016; p.crown.rotation.x = Math.cos(t * 0.55) * 0.012;
}

export default { id: 'potted-tree', build, animate };
