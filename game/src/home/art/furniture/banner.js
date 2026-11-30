// Banner (wall 1x2): a wooden rod with gold finials and a hanging crimson cloth with a swallow tail, a gold border, a
// gold star on a gold chevron, and two tassels. The cloth sways a little. OWNER: home-art-furniture-b.
// Parts: rod (static: rod, finials, loops), cloth (pivot at the rod), tassels (pivot at the rod).
import { sculpt, assemble, Cyl, Ell, Star, PAL } from '../lib/furniture-b.js';

const RED = '#a8323e', REDD = '#8a2430', GOLD = '#e8b844', GOLDD = '#c48c24';
const tail = (x) => 5 + Math.round(11 * (1 - Math.min(1, Math.abs(x - 16) / 9.5)));    // the swallow-tail edge: lowest at the sides

function build() {
  const rod = sculpt(0, 0, 0, 32, 64, 8);
  rod.fill(PAL.wood.md, Cyl('x', 59, 4, 1.6, 3, 29));
  rod.fill(PAL.wood.lt, Cyl('x', 59.6, 4.4, 0.6, 3, 29));
  for (const x of [2, 30]) { rod.fill(GOLD, Ell(x, 59, 4, 2.4, 2.4, 2.4)); }
  rod.box(0, 0, 0, 0, 0, 0, 0);
  const cloth = sculpt(0, 0, 0, 32, 64, 8);
  for (let x = 6; x < 26; x++) cloth.box(x, tail(x), 2, x + 1, 58, 4, RED);
  for (let x = 6; x < 26; x += 5) cloth.box(x, 56, 4, x + 3, 61, 5, REDD);          // loops over the rod
  cloth.paint(GOLD, (x, y, z) => z >= 3 && (x < 8 || x >= 24 || y >= 55));         // border
  for (let x = 6; x < 26; x++) { cloth.dot(x, tail(x), 2, GOLDD); cloth.dot(x, tail(x), 3, GOLDD); }
  cloth.box(6, 10, 3, 8, 55, 4, GOLD); cloth.box(24, 10, 3, 26, 55, 4, GOLD);
  // the emblem: a star over a chevron, raised one voxel
  const star = Star(16, 40, 8, 3.6, 5);
  cloth.fill(GOLD, (x, y, z) => z >= 4 && z < 5 && star(x, y));
  for (let i = 0; i < 9; i++) { const x = 16 - 8 + i, y = 22 + Math.abs(i - 4) * -1 + 4; cloth.box(x, y, 4, x + 1, y + 2, 5, GOLD); cloth.box(16 + 8 - i - 1, y, 4, 16 + 8 - i, y + 2, 5, GOLD); }
  cloth.fill(GOLDD, (x, y, z) => z >= 4 && z < 5 && star(x, y) && x > 17 && y < 41);
  const tass = sculpt(0, 0, 0, 32, 64, 8);
  for (const x of [7, 24]) { tass.box(x, 2, 3, x + 1, 9, 4, GOLDD); tass.fill(GOLD, Ell(x + 0.5, 3, 3.5, 1.8, 2.2, 1.6)); }
  const piv = [16, 59, 4];
  return assemble([16, 0], {
    rod: { s: rod },
    cloth: { s: cloth, pivot: piv, parent: 'rod' },
    tassels: { s: tass, pivot: piv, parent: 'rod' },
  }, { animate });
}
function animate(p, { t, reduced }) {
  if (reduced) return;
  if (p.cloth) { p.cloth.rotation.x = Math.sin(t * 1.1) * 0.03; p.cloth.rotation.z = Math.sin(t * 0.7 + 1) * 0.01; }
  if (p.tassels) { p.tassels.rotation.x = Math.sin(t * 1.1 - 0.5) * 0.05; }
}

export default { id: 'banner', build, animate };
