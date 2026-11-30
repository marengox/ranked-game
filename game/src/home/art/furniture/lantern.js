// Lantern (floor 1x1): a chunky iron-framed glass lantern standing on the floor, with a ring handle on top and a
// glowing flame behind the panes. OWNER: home-art-furniture-b. Parts: cage (static iron), glass (panes, glow), flame.
import { sculpt, assemble, flame, flicker, glow, wobble, Cyl, Torus, Box, PAL, mix } from '../lib/furniture-b.js';

const I = PAL.iron;

function build() {
  const s = sculpt(0, 0, 0, 32, 48, 32);
  const x0 = 8, x1 = 24, z0 = 8, z1 = 24, yb = 3, yt = 27;
  // foot plate with four feet, corner posts, top rail, a pyramid roof, cap and ring handle
  s.box(x0 - 1, 0, z0 - 1, x1 + 1, 3, z1 + 1, I.dk);
  s.box(x0 - 2, 0, z0 - 2, x0 + 1, 2, z0 + 1, I.md); s.box(x1 - 1, 0, z0 - 2, x1 + 2, 2, z0 + 1, I.md);
  s.box(x0 - 2, 0, z1 - 1, x0 + 1, 2, z1 + 2, I.md); s.box(x1 - 1, 0, z1 - 1, x1 + 2, 2, z1 + 2, I.md);
  for (const [px, pz] of [[x0, z0], [x1 - 2, z0], [x0, z1 - 2], [x1 - 2, z1 - 2]]) s.box(px, 3, pz, px + 2, yt, pz + 2, I.md);
  s.box(x0 - 1, yt, z0 - 1, x1 + 1, yt + 2, z1 + 1, I.dk);                         // top rail
  for (let i = 0; i < 6; i++) s.box(x0 + i, yt + 2 + i, z0 + i, x1 - i, yt + 3 + i, z1 - i, i % 2 ? I.lt : I.md); // roof, stepped
  s.box(14, yt + 8, 14, 18, yt + 10, 18, I.dk);
  s.fill(I.lt, Torus('z', 16, yt + 14, 16, 3.6, 0.9));                              // handle ring
  s.box(15, yt + 10, 15, 17, yt + 11, 17, I.md);
  // glass panes: one slab per side inside the posts, lit amber, with a bright flame-shaped spot
  const g = sculpt(0, 0, 0, 32, 32, 32);
  const amber = '#f2b04a', amberHi = '#ffd878', amberLo = '#e0883a';
  const pane = (xa, za, xb, zb) => g.box(xa, yb, za, xb, yt, zb, amber);
  pane(x0 + 2, z1 - 1, x1 - 2, z1); pane(x0 + 2, z0, x1 - 2, z0 + 1); pane(x0, z0 + 2, x0 + 1, z1 - 2); pane(x1 - 1, z0 + 2, x1, z1 - 2);
  g.box(x0 + 2, yb, z0 + 1, x1 - 2, yb + 1, z1 - 1, amberLo);                       // lit floor of the lantern
  g.box(x0 + 2, yt - 1, z0 + 1, x1 - 2, yt, z1 - 1, amberLo);
  // flame behind the glass, drawn on the front and back panes (a pale teardrop)
  const spot = (xc, zFace) => {
    for (let y = yb + 5; y < yb + 18; y++) {
      const t = (y - (yb + 5)) / 13, w = Math.round(2.6 * Math.sin(Math.PI * Math.pow(t, 0.6)));
      for (let x = xc - w; x <= xc + w - 1; x++) g.dot(x, y, zFace, t < 0.45 ? '#fff4b8' : amberHi);
    }
  };
  spot(16, z1 - 1); spot(16, z0);
  const fl = flame(sculpt(0, 8, 0, 32, 24, 32), 16, 9, 16, 11, 2.2);
  return assemble([16, 16], { cage: { s }, glass: { s: g, parent: 'cage', pivot: [16, 0, 16] }, flame: { s: fl, parent: 'cage', pivot: [16, 9, 16] } }, { animate });
}
function animate(p, { t, reduced }) {
  const k = reduced ? 0.5 : wobble(t, 0.55);
  glow(p.glass, '#ffb850', 0.42 + 0.18 * k);
  flicker(p.flame, t, reduced, { ph: 0.55, amp: 0.1 }); glow(p.flame, '#ffa860', 0.3);
}

export default {
  id: 'lantern',
  build,
  animate,
  light: { color: '#ffbe66', intensity: 1.5, distance: 160, at: [0, 15, 0] },
};
