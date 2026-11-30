// Wall clock (wall 1x1): a round walnut case with a brass bezel, a cream dial with twelve hour marks, dark hour and
// minute hands and a thin red second hand, a brass boss in the middle. The hands show the real local time.
// OWNER: home-art-furniture-b. Parts: clock (static), hour, minute, second (pivot at the centre of the dial).
// Reduced motion: no second hand, and the other hands move once a minute.
import { sculpt, assemble, Cyl, PAL } from '../lib/furniture-b.js';

const CX = 16, CY = 16, B = PAL.brass;

function build() {
  const s = sculpt(0, 0, 0, 32, 32, 9);
  s.fill(PAL.walnut.md, Cyl('z', CX, CY, 14, 0, 3));
  s.fill(PAL.walnut.lt, Cyl('z', CX, CY, 13.2, 2, 3));
  s.fill(B.md, Cyl('z', CX, CY, 12.6, 3, 5)); s.fill(B.lt, Cyl('z', CX, CY, 12.2, 4, 5));
  s.fill(0, Cyl('z', CX, CY, 11, 3, 5));                                       // the dial sits inside the bezel
  s.fill('#f6eed4', Cyl('z', CX, CY, 11, 2, 4));
  s.paint((x, y, z, cur) => (cur === '#f6eed4' && z >= 3 ? '#e6d8b4' : null), (x, y) => Math.hypot(x - CX, y - CY) > 9.8);  // a slightly darker rim round the dial
  // hour marks: twelve, the quarters bigger
  for (let h = 0; h < 12; h++) {
    const a = h * Math.PI / 6, r = 8.4, x = Math.round(CX + Math.sin(a) * r), y = Math.round(CY + Math.cos(a) * r), big = h % 3 === 0;
    if (big) s.box(x - 1, y - 1, 3, x + 1, y + 1, 4, '#3a2a20'); else s.dot(x, y, 3, '#3a2a20');
  }
  s.fill(B.md, Cyl('z', CX, CY, 2.2, 7, 9)); s.fill(B.lt, Cyl('z', CX, CY, 1.2, 8, 9));
  // hands: grids drawn pointing up (12 o'clock), pivot at the centre
  const hand = (len, wd, tail, col, z0, z1, x0 = CX - wd / 2) => {
    const h = sculpt(0, 0, 0, 32, 32, 9);
    h.box(x0, CY - tail, z0, x0 + wd, CY + len, z1, col);
    return h;
  };
  const hour = hand(7, 2, 2, '#2a2028', 4, 5), minute = hand(10, 2, 2, '#2a2028', 5, 6), sec = hand(10, 1, 3, '#d8323a', 6, 7, CX);
  hour.box(CX - 2, CY + 4, 4, CX + 2, CY + 6, 5, '#2a2028');                       // the hour hand's spade
  const piv = [CX, CY, 5];
  return assemble([16, 0], {
    clock: { s },
    hour: { s: hour, pivot: piv, parent: 'clock' },
    minute: { s: minute, pivot: piv, parent: 'clock' },
    second: { s: sec, pivot: [CX + 0.5, CY, 6], parent: 'clock' },
  }, { animate });
}
// Idempotent: absolute angles from the wall clock every call (clockwise = negative z rotation, seen from the room).
function animate(p, { reduced } = {}) {
  const d = new Date(), s = reduced ? 0 : d.getSeconds() + d.getMilliseconds() / 1000, m = d.getMinutes() + s / 60, h = (d.getHours() % 12) + m / 60;
  if (p.hour) p.hour.rotation.z = -h / 12 * Math.PI * 2;
  if (p.minute) p.minute.rotation.z = -m / 60 * Math.PI * 2;
  if (p.second) { p.second.rotation.z = -s / 60 * Math.PI * 2; p.second.visible = !reduced; }
}

export default { id: 'wall-clock', build, animate };
