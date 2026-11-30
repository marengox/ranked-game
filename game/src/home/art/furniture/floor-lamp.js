// Floor lamp (floor 1x1): a round iron-and-brass foot, a slim pole with a knop, and a big cream drum shade that glows,
// with a small flame inside showing at the open top. OWNER: home-art-furniture-b.
// Parts: stand (static), shade (glows, emissive pulse), flame (flickers).
import { sculpt, assemble, flame, flicker, glow, wobble, Cyl, PAL } from '../lib/furniture-b.js';

const B = PAL.brass, SH = '#f2dca0';

function build() {
  const s = sculpt(0, 0, 0, 32, 52, 32);
  s.fill(PAL.iron.md, Cyl('y', 16, 16, 7.5, 0, 2)); s.fill(PAL.iron.lt, Cyl('y', 16, 16, 5.5, 2, 3.5)); s.fill(B.md, Cyl('y', 16, 16, 3.2, 3, 6));
  s.box(15, 6, 15, 17, 50, 17, B.md);
  s.fill(B.lt, Cyl('y', 16, 16, 2.6, 17, 20)); s.fill(B.lt, Cyl('y', 16, 16, 2.2, 33, 35));
  s.fill(B.dk, Cyl('y', 16, 16, 3, 48, 50)); // spider under the shade
  // the shade: a truncated cone shell, brass rim bands, open top
  const sh = sculpt(0, 46, 0, 32, 72, 32);
  const R = (y) => (y < 58 ? 9.4 : 8.6);                                           // a drum that narrows once
  const outer = (x, y, z) => y >= 48 && y < 68 && (x - 16) ** 2 + (z - 16) ** 2 <= R(y) ** 2;
  const inner = (x, y, z) => y >= 47 && y < 69 && (x - 16) ** 2 + (z - 16) ** 2 <= (R(y) - 1.4) ** 2;
  sh.fill(SH, (x, y, z) => outer(x, y, z) && !inner(x, y, z));
  sh.paint(B.md, (x, y) => y < 49);
  sh.paint(B.lt, (x, y) => y >= 67);
  const fl = flame(sculpt(0, 56, 0, 32, 68, 32), 16, 56, 16, 9, 2.4);
  return assemble([16, 16], { stand: { s }, shade: { s: sh, parent: 'stand', pivot: [16, 48, 16] }, flame: { s: fl, parent: 'stand', pivot: [16, 56, 16] } }, { animate });
}
function animate(p, { t, reduced }) {
  const k = reduced ? 0.5 : wobble(t, 0.2);
  glow(p.shade, '#ffd890', 0.42 + 0.12 * k);
  flicker(p.flame, t, reduced, { ph: 0.2, amp: 0.1, lean: 0.04 }); glow(p.flame, '#ffa860', 0.3);
}

export default {
  id: 'floor-lamp',
  build,
  animate,
  light: { color: '#ffd28a', intensity: 1.8, distance: 220, at: [0, 60, 0] },
};
