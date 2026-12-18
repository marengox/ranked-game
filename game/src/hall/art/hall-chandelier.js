// Hall chandelier (hall, ceiling 2x2, hangs 48 below its pivot): a wrought-iron wagon wheel. A ceiling plate and a
// chain of alternating links down to a spider ring, four chains out to the rim, a chunky iron rim with four crossed spokes and a
// hub with a gold-tipped drop finial; eight brass drip pans with cream candles whose flames flicker (still under
// reduced motion). It lights the hall. OWNER: hall-art-fittings.
// Ceiling convention: the pivot (y = 0) is the top centre of the chain, where it meets the ceiling; everything hangs
// below it (y in -48..0), centred on the 2x2 footprint. Parts: chandelier (static), flame0..flame7 (pivot at the wick).
import { sculpt, assemble, flicker, glow } from '../../home/art/lib/furniture-b.js';

const IRD = '#2c2e48', IRM = '#3d4768', IRL = '#5f6a88';
const BRASS = '#c77621', GOLD = '#ffb739', SHINE = '#ffec8f', WAX = '#fff1c7', WAXS = '#ffe2bc';
const FL = { in: '#fff2a8', mid: '#ffc238', out: '#ff8a22' };
const C = 32, RIM_Y = -38, RIM_R = 21, SPIDER_Y = -17, N = 8;
// candle positions on the rim, between the spokes (whole voxels)
export const CANDLES = Array.from({ length: N }, (_, i) => { const a = (i + 0.5) * (Math.PI * 2 / N); return [Math.round(C + Math.cos(a) * RIM_R), Math.round(C + Math.sin(a) * RIM_R)]; });
const WICK = RIM_Y + 13;
// round things on a 2-voxel lattice in x and z: chunky steps, a quarter of the faces
const Qxz = (f) => (x, y, z) => f(Math.floor(x / 2) * 2 + 1, y, Math.floor(z / 2) * 2 + 1);
const ring = (y0, y1, r0, r1) => Qxz((x, y, z) => y >= y0 && y < y1 && (x - C) ** 2 + (z - C) ** 2 >= r0 * r0 && (x - C) ** 2 + (z - C) ** 2 <= r1 * r1);
const disc = (y0, y1, r) => ring(y0, y1, -1, r);

function build() {
  const s = sculpt(0, -48, 0, 64, 0, 64);
  // ceiling plate and the hook
  s.fill(IRM, disc(-2, 0, 5)); s.fill(IRL, disc(-1, 0, 3)); s.box(C - 1, -4, C - 1, C + 1, -2, C + 1, IRD);
  // the main chain: links alternating between the x-y and z-y planes
  for (let k = 0, y = -4; y > SPIDER_Y + 2; k++, y -= 4) {
    if (k % 2) { s.box(C - 1, y - 5, C - 2, C + 1, y, C + 2, IRM); s.box(C - 1, y - 4, C - 1, C + 1, y - 1, C + 1, 0); }
    else { s.box(C - 2, y - 5, C - 1, C + 2, y, C + 1, IRL); s.box(C - 1, y - 4, C - 1, C + 1, y - 1, C + 1, 0); }
  }
  // spider ring and four chains down to the rim, in the x-y and z-y planes, as alternating links
  s.fill(IRM, ring(SPIDER_Y - 2, SPIDER_Y, 1.5, 4)); s.fill(IRL, ring(SPIDER_Y - 1, SPIDER_Y, 1.5, 4));
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const L = 6;
    for (let i = 0; i < L; i++) {
      const t = (i + 0.5) / L, r = 4 + t * (RIM_R - 5), y = Math.round(SPIDER_Y - 2 - t * (SPIDER_Y - 2 - RIM_Y - 1)), x = Math.round(C + dx * r), z = Math.round(C + dz * r);
      if (dx) s.box(x - 1, y - 2, z, x + 1, y + 2, z + 1, i % 2 ? IRM : IRL); else s.box(x, y - 2, z - 1, x + 1, y + 2, z + 1, i % 2 ? IRM : IRL);
    }
  }
  // the wheel: a chunky rim lit on top, eight spokes, a hub with a brass band
  s.fill(IRM, ring(RIM_Y - 1, RIM_Y + 1, RIM_R - 2.5, RIM_R + 1.5)); s.fill(IRL, ring(RIM_Y, RIM_Y + 1, RIM_R - 2.5, RIM_R + 1.5));
  // four spokes crossing at the hub (the chains land on their ends)
  s.box(C - RIM_R, RIM_Y - 1, C - 1, C + RIM_R, RIM_Y + 1, C + 1, IRM); s.box(C - 1, RIM_Y - 1, C - RIM_R, C + 1, RIM_Y + 1, C + RIM_R, IRM);
  s.box(C - RIM_R, RIM_Y, C - 1, C + RIM_R, RIM_Y + 1, C, IRL); s.box(C - 1, RIM_Y, C - RIM_R, C, RIM_Y + 1, C + RIM_R, IRL);
  s.box(C - 4, RIM_Y - 3, C - 4, C + 4, RIM_Y + 3, C + 4, IRD); s.box(C - 4, RIM_Y + 2, C - 4, C + 4, RIM_Y + 3, C + 4, IRL);
  s.box(C - 5, RIM_Y - 1, C - 5, C + 5, RIM_Y + 1, C + 5, BRASS); s.box(C - 5, RIM_Y, C - 5, C + 5, RIM_Y + 1, C + 5, GOLD);
  // the drop finial: stepped iron, a gold knob
  s.box(C - 2, RIM_Y - 6, C - 2, C + 2, RIM_Y - 3, C + 2, IRM); s.box(C - 1, -45, C - 1, C + 1, RIM_Y - 6, C + 1, IRL);
  s.box(C - 2, -48, C - 2, C + 2, -45, C + 2, GOLD); s.box(C - 2, -46, C - 2, C - 1, -45, C - 1, SHINE);
  // drip pans, cups and candles
  for (const [px, pz] of CANDLES) {
    s.box(px - 2, RIM_Y + 1, pz - 2, px + 2, RIM_Y + 3, pz + 2, GOLD);
    s.box(px - 1, RIM_Y + 3, pz - 1, px + 1, WICK, pz + 1, WAX); s.box(px, RIM_Y + 3, pz - 1, px + 1, WICK, pz + 1, WAXS);
  }
  const parts = { chandelier: { s } };
  // pixel flames: pale core, yellow body, an orange tip
  CANDLES.forEach(([px, pz], i) => {
    const f = sculpt(px - 1, WICK, pz - 1, px + 1, WICK + 7, pz + 1);
    f.box(px - 1, WICK, pz - 1, px + 1, WICK + 2, pz + 1, FL.in); f.box(px - 1, WICK + 2, pz - 1, px + 1, WICK + 5, pz + 1, FL.mid);
    f.box(px - 1, WICK + 5, pz - 1, px, WICK + 7, pz, FL.out);
    parts['flame' + i] = { s: f, parent: 'chandelier', pivot: [px, WICK, pz] };
  });
  return assemble([C, C], parts, { animate });
}
function animate(p, { t, reduced }) {
  for (let i = 0; i < N; i++) { flicker(p['flame' + i], t, reduced, { ph: i * 0.31, amp: 0.18, lean: 0.08 }); glow(p['flame' + i], '#ffa860', 0.3); }
}

export default {
  id: 'hall-chandelier',
  build,
  animate,
  light: { color: '#ffbe6a', intensity: 2.6, distance: 360, at: [0, -26, 0] },
};
