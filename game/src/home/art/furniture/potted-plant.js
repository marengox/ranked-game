// Potted plant (floor 1x1): a terracotta pot with a banded rim and a bushy plant of five broad leaves on stems, a
// raised one and four low ones, with lighter midribs. The leaves sway a little. OWNER: home-art-furniture-b.
// Parts: pot (static), leaf0..leaf4 (pivot at the foot of the stems).
import { sculpt, assemble, Cyl, Taper, Blade, PAL, lighten } from '../lib/furniture-b.js';

const C = PAL.clay, L = PAL.leaf, FOOT = [16, 13, 16];
const GREENS = [L.md, '#5aaa4c', '#46923e', '#62b252', '#4e9a44'];
// [azimuth (deg), elevation (deg), length, stem rise, stem out, half width]: four low leaves round a raised one
const LEAVES = [[20, 48, 13, 8, 2.5, 4.2], [92, 20, 12.5, 6, 4.5, 4.4], [164, 24, 12.5, 6, 4.5, 4.4], [236, 18, 12, 6, 4.5, 4.2], [308, 22, 12.5, 6, 4.5, 4.3]];
const N = LEAVES.length;

function build() {
  const pot = sculpt(0, 0, 0, 32, 15, 32);
  pot.fill(C.md, Cyl('y', 16, 16, 7, 0, 10));
  pot.fill(C.lt, Cyl('y', 16, 16, 8.6, 10, 14));
  pot.paint(C.dk, (x, y) => y >= 10 && y < 11);                                      // a darker band under the rim
  pot.fill(0, Cyl('y', 16, 16, 7.2, 13, 14));
  pot.fill(PAL.soil, Cyl('y', 16, 16, 7.2, 12, 13));
  const parts = { pot: { s: pot } };
  LEAVES.forEach(([az, el, len, rise, out, hw], i) => {
    const th = az * Math.PI / 180, phi = el * Math.PI / 180, ct = Math.cos(th), st = Math.sin(th);
    const P1 = [16 + ct * out, 13 + rise, 16 + st * out];
    const d = [ct * Math.cos(phi), Math.sin(phi), st * Math.cos(phi)], n = [-ct * Math.sin(phi), Math.cos(phi), -st * Math.sin(phi)];
    const s = sculpt(0, 12, 0, 32, 46, 32), green = GREENS[i % GREENS.length];
    s.fill(L.dk, Taper(FOOT, P1, 0.9));
    s.fill(green, Blade(P1, d, n, len, hw, 0.85));
    const tip = [P1[0] + d[0] * len * 0.82, P1[1] + d[1] * len * 0.82, P1[2] + d[2] * len * 0.82];
    s.paint(lighten(green, 0.22), (x, y, z) => Taper(P1, tip, 0.55)(x, y, z) && (y - P1[1]) > -0.5);   // midrib
    parts['leaf' + i] = { s, pivot: FOOT, parent: 'pot' };
  });
  return assemble([16, 16], parts, { animate });
}
function animate(p, { t, reduced }) {
  if (reduced) return;
  for (let i = 0; i < N; i++) {
    const j = p['leaf' + i]; if (!j) continue;
    j.rotation.z = Math.sin(t * 0.8 + i * 1.3) * 0.022; j.rotation.x = Math.cos(t * 0.65 + i * 0.9) * 0.018;
  }
}

export default { id: 'potted-plant', build, animate };
