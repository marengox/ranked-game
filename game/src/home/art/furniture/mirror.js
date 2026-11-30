// Mirror (wall 1x1): an oval wall mirror in a gilded frame with a small crest on top, pale bluish glass with two soft
// diagonal reflections, and a little four-point glint that blinks across it now and then. OWNER: home-art-furniture-b.
// Parts: mirror (static), glint (scales in and out).
import { sculpt, assemble, Ell, PAL } from '../lib/furniture-b.js';

const G = ['#e8b842', '#c48c24', '#8a5a10'];

function build() {
  const s = sculpt(0, 0, 0, 32, 32, 6);
  const oval = (rx, ry, cy = 15.5) => (x, y, z) => ((x - 16) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
  s.fill(G[0], (x, y, z) => z < 4 && oval(11.5, 14)(x, y));
  s.fill(G[1], (x, y, z) => z < 4 && oval(10, 12.4)(x, y));
  s.fill(G[2], (x, y, z) => z < 4 && oval(9.1, 11.4)(x, y));
  s.fill(0, (x, y, z) => z >= 3 && oval(9.1, 11.4)(x, y));                       // the glass sits one voxel below the frame
  s.fill('#bfe0ea', (x, y, z) => z < 3 && oval(9.1, 11.4)(x, y));
  // glass: a lighter top, then two diagonal reflections
  const glass = (cur) => cur === '#bfe0ea' || cur === '#d2edf4';
  s.paint((x, y, z, cur) => (glass(cur) ? '#d2edf4' : null), (x, y, z) => z >= 2 && y > 20);
  s.paint((x, y, z, cur) => (glass(cur) ? '#eefbff' : null), (x, y, z) => z >= 2 && Math.abs((x - 16) + (y - 15) * 0.9 + 3) < 1.1 && y < 24 && y > 7);
  s.paint((x, y, z, cur) => (glass(cur) ? '#eefbff' : null), (x, y, z) => z >= 2 && Math.abs((x - 16) + (y - 15) * 0.9 - 2.5) < 0.6 && y < 21 && y > 10);
  // crest on top and a little foot
  s.fill(G[0], Ell(16, 30, 1.6, 3.6, 2.2, 1.6)); s.fill(G[1], Ell(16, 30, 2.4, 1.6, 1.2, 1.6));
  s.fill(G[1], Ell(16, 1.5, 1.6, 3, 1.4, 1.6));
  const gl = sculpt(0, 0, 0, 32, 32, 6);
  const w = '#ffffff';
  gl.box(11, 21, 3, 12, 25, 4, w); gl.box(9, 22, 3, 14, 23, 4, w); gl.box(10, 21, 3, 13, 22, 4, w); gl.box(10, 23, 3, 13, 24, 4, w);
  return assemble([16, 0], { mirror: { s }, glint: { s: gl, pivot: [11.5, 23, 3], parent: 'mirror' } }, { animate });
}
// A glint every ~5 s: it grows, holds a beat and shrinks away. Reduced motion: a still, small glint.
function animate(p, { t, reduced }) {
  if (!p.glint) return;
  const k = reduced ? 0.7 : Math.max(0, Math.sin(((t % 5) / 5) * Math.PI * 2 - 1.2)) ** 3;
  p.glint.scale.setScalar(Math.max(0.001, k)); p.glint.visible = k > 0.08;
}

export default { id: 'mirror', build, animate };
