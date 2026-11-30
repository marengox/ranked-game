// Window (wall 1x1): a white-painted frame with a cross of glazing bars, a sill and a lintel, looking out on a soft
// daytime sky (a blue-to-pale gradient, low blue hills, two puffy clouds that drift slowly behind the bars).
// OWNER: home-art-furniture-b. Parts: frame (static: frame, bars, sky, hills), cloud0, cloud1 (drift).
import { sculpt, assemble, Ell, PAL } from '../lib/furniture-b.js';

const F = ['#f1e9d8', '#d9cdb4', '#b8aa8c'];                                   // painted wood: lit, base, shade
const SKY = ['#74b0e8', '#86bcec', '#98c8f0', '#aad4f2', '#bcdff4', '#cde8f6', '#dcf0f8', '#e8f6fa'];  // top to the horizon, 20 rows in 8 bands

function build() {
  const s = sculpt(0, 0, 0, 32, 32, 10);
  // frame 26 x 26 (x 3..29, y 3..29), opening x 6..26, y 6..26; the sky sits 2 voxels deep
  s.box(3, 3, 0, 29, 29, 5, F[1]);
  s.box(6, 6, 2, 26, 26, 5, 0);                                              // opening, 3 voxels deep
  s.box(3, 28, 0, 29, 29, 5, F[0]); s.box(3, 3, 0, 4, 29, 5, F[0]);          // lit edges (top, left)
  s.box(28, 3, 0, 29, 29, 5, F[2]); s.box(3, 3, 0, 29, 4, 5, F[2]);          // shaded edges (right, bottom)
  s.box(2, 29, 0, 30, 31, 7, F[0]); s.box(2, 30, 0, 30, 31, 7, F[1]);        // lintel
  s.box(1, 1, 0, 31, 4, 9, F[0]); s.box(1, 1, 0, 31, 2, 9, F[2]); s.box(1, 3, 0, 31, 4, 9, '#fffaf0');   // sill
  // sky and hills
  for (let y = 6; y < 26; y++) s.box(6, y, 0, 26, y + 1, 2, SKY[Math.min(7, Math.floor((25 - y) * 8 / 20))]);
  const hill = (x) => 7 + Math.round(1.6 * Math.sin(x * 0.45 + 0.8) + 1.2 * Math.sin(x * 0.17));
  for (let x = 6; x < 26; x++) { const h = hill(x); s.box(x, 6, 1, x + 1, h, 2, '#7ea4b0'); s.dot(x, h - 1, 1, '#8fb6bc'); }
  // glazing bars: a cross 2 voxels wide, standing proud of the sky
  s.box(15, 6, 2, 17, 26, 5, F[0]); s.box(6, 15, 2, 26, 17, 5, F[0]);
  s.box(16, 6, 2, 17, 26, 5, F[1]); s.box(6, 15, 2, 26, 16, 5, F[1]);
  const mk = (cx, cy, k) => {                                                 // a puffy cloud: three overlapping puffs on a flat base
    const c = sculpt(0, 0, 0, 32, 32, 10);
    for (const [dx, dy, rx, ry] of [[0, 0.6, 3.2, 1.9], [3.2, -0.2, 2.6, 1.4], [-3, -0.3, 2.4, 1.3], [1, 1.6, 2, 1.4]]) c.fill('#ffffff', Ell(cx + dx * k, cy + dy * k, 1, rx * k, ry * k, 0.9));
    c.paint('#e2eef8', (x, y) => y < cy - 0.6 * k);
    return c;
  };
  return assemble([16, 0], {
    frame: { s },
    cloud0: { s: mk(12, 21, 1), pivot: [16, 0, 1], parent: 'frame' },
    cloud1: { s: mk(21, 15, 0.8), pivot: [16, 0, 1], parent: 'frame' },
  }, { animate });
}
// The clouds drift slowly behind the bars and wrap out of sight at the glass edge; the part is clipped by the frame itself.
function animate(p, { t, reduced }) {
  const drift = (j, amp, ph) => { if (!j) return; j.userData.restX ??= j.position.x; j.position.x = j.userData.restX + (reduced ? 0 : Math.sin(t * ph[0] + ph[1]) * amp / 32); };
  drift(p.cloud0, 3.5, [0.12, 0]); drift(p.cloud1, 3, [0.09, 2]);
}

// sky: where the world puts the real sky (src/home/sky-view.js) over the painted one: the opening, x 6..26, y 6..26, in front of the painted sky (z = 2
// voxels) and behind the glazing bars. origin: the model's centre column (assemble([16, 0])).
export default { id: 'window', build, animate, sky: { x: [6, 26], y: [6, 26], z: 2.04, origin: [16] } };
