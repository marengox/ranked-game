// Flower box (wall 1x1): a wooden window-box with plank sides, two iron straps and two brackets, full of soil, leaves
// and flowers in five colours, with a few trailing sprigs over the front. OWNER: home-art-furniture-b.
import { sculpt, assemble, Ell, Taper, PAL, hash, pick } from '../lib/furniture-b.js';

const W = PAL.wood, L = PAL.leaf, BLOOM = ['#e8505a', '#f6d34a', '#f08ab0', '#f4f0e8', '#9a7ae8', '#f08a3a'];

function build() {
  const s = sculpt(0, 0, 0, 32, 32, 14);
  // brackets: small triangles under the trough, flat on the wall
  for (const bx of [5, 25]) for (let i = 0; i < 5; i++) s.box(bx, 1 + i, 0, bx + 2, 2 + i, 2 + 2 * i, W.dk);
  s.box(1, 6, 0, 31, 14, 11, W.md);                                   // trough
  s.box(1, 6, 9, 31, 14, 11, W.lt);                                   // front board
  s.box(1, 13, 9, 31, 14, 11, W.pl);                                  // its lit top edge
  s.box(1, 6, 9, 31, 7, 11, W.dk);
  for (const sx of [7, 23]) s.box(sx, 6, 11, sx + 2, 14, 12, PAL.iron.md);   // straps
  s.box(2, 12, 1, 30, 13, 9, PAL.soil);                               // soil
  // leaf mounds
  for (const cx of [6, 11, 16, 21, 26]) s.fill(L.md, Ell(cx, 14, 5, 4, 2.4, 3.4));
  s.paint((x, y, z, cur) => (cur === L.md && z > 6 ? L.dk : null), (x, y) => y < 14);
  // flowers on stems
  const spec = [[5, 22, 4], [10, 19, 6], [15, 24, 3], [20, 20, 6], [25, 23, 4], [8, 25, 2], [13, 17, 7], [18, 18, 5], [23, 26, 3], [28, 20, 6]];
  spec.forEach(([x, top, z], i) => {
    s.box(x, 13, z, x + 1, top, z + 1, L.dk);
    const c = pick(BLOOM, hash(i, 4, 1)), r = i % 3 === 0 ? 2 : 1;
    s.box(x - r, top, z, x + 1 + r, top + 1, z + 1, c); s.box(x, top - r, z, x + 1, top + 1 + r, z + 1, c);
    s.box(x - 1, top - 1, z, x + 2, top + 2, z + 1, c);
    s.dot(x, top, z + 1, '#fff0a0');
  });
  // sprigs hanging over the front
  for (const [x, n] of [[4, 5], [12, 3], [19, 6], [27, 4]]) s.box(x, 13 - n, 11, x + 1, 14, 12, L.md);
  return assemble([16, 0], { box: { s } });
}

export default { id: 'flower-box', build };
