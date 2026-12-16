// Landed catch — two mackerel laid head to tail on the cross-stacked boxes.
import { sculpt, assemble } from '../../../home/art/lib/furniture-b.js';

const honey = '#D99A51', rim = '#F3BB63', oak = '#B07548', gap = '#553736';
const teal = '#39928A', fin = '#216566', silver = '#AECFD4', ivory = '#FFF1CC', ink = '#273549';

export function build() {
  const s = sculpt(-22, 0, -18, 26, 37, 18);
  const b = s.box;

  // Flush battens interrupt the slat shadows; the deeper gap sits under the lip.
  function crate(x, y, z, w, d, turned) {
    const plank = (u, h, v, a, k, c, color) => turned
      ? b(x+v, y+h, z+u, x+c, y+k, z+a, color)
      : b(x+u, y+h, z+v, x+a, y+k, z+c, color);
    plank(0, 0, 0, w, 13, d, gap);
    plank(0, 0, 0, w, 4, d, oak);
    plank(0, 5, 0, w, 8, d, honey);
    for (const u of [3, w-7]) plank(u, 0, 0, u+4, 10, d, '#81513E');
    plank(0, 10, 0, w, 13, d, rim);
    plank(0, 10, d/2-5, w, 12, d/2+5, gap);
  }
  crate(-21, 0, -18, 36, 32, true);
  crate(-20, 13, -16, 46, 30, false);
  b(-18, 25, -14, 24, 26, 12, ink);

  function mackerel(x, z, dir) {
    const cut = (a, low, end, high, color) => {
      const left = x + dir * a, right = x + dir * end;
      b(Math.min(left, right), low, z-4, Math.max(left, right), high, z+4, color);
    };
    cut(0, 28, 5, 32, silver);
    cut(3, 26, 24, 33, silver);
    cut(24, 27, 29, 32, silver);
    cut(3, 32, 24, 35, teal);
    cut(6, 28, 29, 30, ivory);
    cut(5, 30, 8, 33, ink);
    cut(15, 35, 22, 37, fin);
    cut(29, 29, 34, 32, teal);
    cut(33, 27, 36, 35, fin);
    cut(36, 27, 39, 30, fin);
    cut(36, 32, 39, 35, fin);
  }
  mackerel(-22, 6, 1);
  mackerel(25, -8, -1);

  // A scarlet cork with an ivory belt.
  b(18, 26, 2, 26, 34, 10, '#D94735');
  b(18, 29, 2, 26, 31, 10, ivory);
  return assemble([0, 0], { detail: { s } });
}

export default { id: 'fishbox', build };
