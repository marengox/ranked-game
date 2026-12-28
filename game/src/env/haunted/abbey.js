// The abbey. Eight cells per world unit on the walls, sixteen for the lead
// and jewels of the rose. Local +z is always the courtyard side.
import { sculpt, hash, pick } from '../../home/art/lib/furniture-b.js';
import { foot, slab, edge, brass, gold, iron, mint, course } from './court.js';

const blocks = ['#51435e', '#564865', '#493e59', '#413654', '#60506b'];
const lead = '#251c42';

// The apse is whole, the two transepts have lost their roofs, and the
// curtain walls have been reduced to uneven teeth of stone.
export function ruin(heights, openings = []) {
  const s = sculpt(-32, 0, -4, 32, Math.max(...heights) * 4 + 2, 7);
  for (let n = 0; n < heights.length; n++) {
    const x = n * 8 - 32, h = heights[n] * 4;
    s.box(x, 0, -4, x + 8, h, 3, foot);
    s.box(x, h - 1, -4, x + 8, h, 4, '#7c718d');
    if (hash(x, h) < 0.45) s.box(x + 1, h, -2, x + 6, h + 1, 3, '#435357');
  }
  for (let y = 0; y < s.grid.h - 2; y += 4) {
    for (let x = -32; x < 32;) {
      const w = 6 + Math.floor(hash(x, y) * 6);
      const c = pick(blocks, hash(y, x, 7));
      for (let i = x; i < x + w - 1; i++) {
        if (!s.at(i, y, 2)) continue;
        const top = !s.at(i, y + 4, 2);
        s.box(i, y, 3, i + 1, y + 3, 4, c);
        if (top || hash(x, y, 4) < 0.28) s.dot(i, y + 2, 3, slab);
        if (top && hash(i, y) < 0.1) s.dot(i, y + 3, 3, 0);
      }
      x += w;
    }
  }
  s.box(-32, 0, -4, 32, 3, 6, foot).box(-32, 3, -4, 32, 4, 6, slab);
  for (const [cx, width, base] of openings) {
    // Voussoirs step inwards from the springing line, with a second
    // moulding proud of the front face and a brass key at the point.
    const rise = Math.round(width * 1.4), spring = base + Math.round(width * 1.65);
    for (let j = base; j < spring + rise; j++) {
      const v = Math.max(0, j - spring) / rise;
      const w = Math.max(1, Math.round(width * (Math.sqrt(4 - 3 * v * v) - 1)));
      s.box(cx - w, j, -4, cx + w, j + 1, 7, 0);
      for (const d of [-1, 1]) {
        const x = cx + d * w - (d < 0 ? 1 : 0);
        s.box(x, j, 2, x + 1, j + 1, 5, iron);
        for (let k = 1; k <= 3; k++) {
          const a = x + d * k;
          s.box(a, j, 2, a + 1, j + 1, k === 2 ? 6 : 5, k === 2 ? (j % 5 ? edge : slab) : slab);
        }
      }
    }
    const y = spring + rise;
    s.box(cx - 2, y - 2, 3, cx + 2, y + 2, 6, brass).box(cx - 1, y - 1, 6, cx + 1, y + 2, 7, gold);
    s.box(cx - width - 3, base - 2, 1, cx + width + 3, base, 7, slab);
    s.box(cx - width - 2, base - 1, 1, cx + width + 2, base, 7, edge);
  }
  return s;
}

export function rose() {
  const s = sculpt(-33, 0, -2, 33, 100, 3);
  const petals = ['#8163f2', '#69eed3', '#638aee', '#b665da'];
  for (let y = 0; y < 100; y++) for (let x = -33; x < 33; x++) {
    const u = x + 0.5, v = y - 40, r = Math.hypot(u, v);
    const t = Math.atan2(v, u) * 6 / Math.PI, blade = Math.abs(t - Math.round(t)) * r;
    let c = lead;
    if (r < 12) {
      // Moon, new star, and the midnight blue of the inner oculus.
      const crescent = Math.hypot(u + 1, v) < 10 && Math.hypot(u - 3, v - 3) > 8;
      const star = Math.abs(u - 4) * 1.5 + Math.abs(v - 3) < 4;
      c = star ? '#fff4ad' : crescent ? (u + v < -9 ? '#72dcca' : '#d6fff1') : '#4c438f';
    } else if (r < 15) c = r < 13.5 ? '#ffbe60' : lead;
    else if (r < 27) {
      if (blade < 0.48 * r - 1 && blade + Math.abs(r - 21) < 11) {
        c = blade + Math.abs(r - 21) < 4 ? '#c3fff2' : petals[(Math.round(t) + 8) % 4];
      }
    } else if (r < 30) c = r < 29 ? lead : mint;
    else {
      const a = Math.abs(u), pane = Math.floor(a / 8);
      const facet = Math.abs(a % 8 - 4) * 2 + Math.abs(y % 16 - 8);
      if (a % 8 > 1 && Math.abs(facet - 8) > 1) {
        c = facet < 4 ? '#d298ee' : facet < 8 ? '#635bcf' : pane % 2 ? '#315f96' : '#4cbebd';
      }
    }
    // Raised lead and individual sunk pieces of glass. The enclosing
    // arch masks the square shoulders on both sides of the window.
    if (y > 53 && Math.abs(u) > 34 * (Math.sqrt(4 - 3 * ((y - 53) / 47) ** 2) - 1)) continue;
    s.box(x, y, -2, x + 1, y + 1, c === lead ? 2 : 0, c);
  }
  return s;
}

export function buttress(height) {
  const s = sculpt(-7, 0, -7, 7, height + 1, 7);
  course(s, 7, 4, 0, 3, foot);
  course(s, 7, 4, 3, 2, slab);
  course(s, 6, 3, 5, 2, edge);
  course(s, 5, 3, 7, height - 11, '#534762');
  s.box(-2, 7, 4, 2, height - 4, 5, foot);
  for (const x of [-4, 2]) s.box(x, 7, 3, x + 2, height - 4, 5, slab);
  for (let y = 10; y < height - 6; y += 8) course(s, 5, 3, y, 1, '#453651');
  course(s, 5, 2, height - 6, 1, brass);
  course(s, 6, 3, height - 5, 2, foot);
  course(s, 7, 3, height - 3, 2, slab);
  course(s, 7, 3, height - 1, 1, edge);
  s.box(-1, height - 8, 5, 1, height - 4, 6, brass);
  s.box(-2, height - 7, 5, 2, height - 5, 6, gold);
  return s;
}

// The hanging bell glimpsed through the broken arch.
export function bell() {
  const s = sculpt(-12, 0, -12, 12, 46, 12);
  course(s, 2, 1, 0, 6, '#e39142');
  course(s, 12, 7, 5, 2, '#603444');
  course(s, 12, 7, 7, 2, gold);
  course(s, 10, 6, 9, 3, '#945137');
  course(s, 9, 5, 12, 7, brass);
  course(s, 8, 4, 19, 4, '#d89443');
  course(s, 7, 4, 23, 2, gold);
  course(s, 5, 2, 25, 2, '#965438');
  s.box(-2, 27, -2, 2, 46, 2, iron).box(-4, 28, -3, 4, 31, 3, brass);
  s.box(-1, 12, 9, 1, 19, 10, gold).box(-2, 15, 9, 2, 17, 10, gold);
  return s;
}
