// Verdant Wings (back, legendary, meadow season winner): the 24x24 inventory icon.
import { iconGrid, bake } from './lib/kit.js';
import { bez3, mix } from './lib/art-legendary.js';

const LEAD = '#06180e';

const RAMPS = { lead: ['#0f3a26', '#0a2a1a', '#0a2a1a', '#08200f', LEAD] };

const WHITE = '#ffffff';

// pane colours by cell index along the wing, upper (leading) side and lower side: emerald at the root, lime, then gold at the tip
const UP = ['#0e9a58', '#22bc62', '#6fd44a', '#c0e444', '#f4d83c', '#ffb23a'];

const DN = ['#0a8a84', '#16ae7c', '#42c880', '#9ede58', '#f0e050', '#ffc84e'];

// One wing, painted into a map "x,y" -> { pane, col } (pane: a string id; the glass shows through the lead frame
// and lines, which the render pass adds). s = { root, c1, c2, tip, w (half width at the belly), cells, slant, topK, botK, shade, back }.
function wing(map, s, mirror = false, size = 48) {
  const axis = s.axis ?? 24, X = (x) => (mirror ? 2 * axis - x : x);
  const N = 64;
  const raw = bez3(s.root, s.c1, s.c2, s.tip, N).map((p) => ({ x: X(p.x), y: p.y, t: p.t }));
  let L = 0;
  const cum = [0];
  for (let i = 1; i <= N; i++) { L += Math.hypot(raw[i].x - raw[i - 1].x, raw[i].y - raw[i - 1].y); cum.push(L); }
  const smp = raw.map((p, i) => {
    const a = raw[Math.max(0, i - 1)], b = raw[Math.min(N, i + 1)], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1;
    return { x: p.x, y: p.y, t: p.t, nx: -dy / d, ny: dx / d, s: cum[i] };
  });
  const mid = smp[N >> 1], upSign = mid.ny < 0 ? 1 : -1; // d * upSign > 0: the leading (upper) edge
  const cells = Math.max(2, Math.round(s.cells * 0.6));
  const tag = (mirror ? 'm' : 'p') + s.root[0] + ',' + s.root[1] + (s.back ? 'b' : '');
  const halfAt = (t, up) => s.w * Math.sin(Math.PI * Math.min(1, t * 1.02)) ** 0.8 * (up ? s.topK : s.botK);
  // seeds of the panes, in (arc length, signed distance from the midrib): a staggered double row, like cut glass
  const seeds = [];
  for (let i = 0; i < cells; i++) for (const sgn of [1, -1]) {
    const t = Math.min(0.9, (i + 0.55 + (sgn < 0 ? 0.35 : 0)) / (cells + 0.35)), p = smp[Math.round(t * N)], up = sgn * upSign > 0;
    seeds.push({ s: p.s, d: sgn * 0.56 * halfAt(t, up) * 1.05, i, up, t });
  }
  for (let y = 0; y < size; y++) for (let x = 0; x < (s.size ?? size); x++) {
    const cx = x + 0.5, cy = y + 0.5;
    let best = 1e9, b = null;
    for (const p of smp) { const d2 = (cx - p.x) ** 2 + (cy - p.y) ** 2; if (d2 < best) { best = d2; b = p; } }
    const d = (cx - b.x) * b.nx + (cy - b.y) * b.ny, up = d * upSign > 0;
    const half = halfAt(b.t, up);
    if (Math.abs(d) > half && !(b.t < 0.03 && best < 2.6)) continue;
    if (b.t > 0.995 || (b.t < 0.005 && best > 2.6)) continue;
    const key = x + ',' + y;
    if (Math.abs(d) < 0.8) { map.set(key, s.back ? { pane: 'rib', col: '#d9a838', lit: '#ffe39a', shd: '#8a5a14' } : { pane: 'rib', col: '#f2cc44', lit: '#fff4a8', shd: '#a8741a' }); continue; }
    let d1 = 1e9, d2 = 1e9, near = null;
    for (const q of seeds) {
      const dd = Math.hypot((b.s - q.s) * 0.9, d - q.d);
      if (dd < d1) { d2 = d1; d1 = dd; near = q; } else if (dd < d2) d2 = dd;
    }
    if (d2 - d1 < 1.0 && b.t > 0.06) { map.set(key, { pane: 'lead' }); continue; }
    // emerald at the root, lime in the middle, gold at the tip; the upper row lighter, the lower row deeper
    let col = (near.up ? UP : DN)[Math.max(0, Math.min(5, Math.round((near.t - 0.15) * 7.2)))];
    col = near.up ? mix(col, '#fff3a0', 0.08) : mix(col, '#064a3a', 0.12);
    if (s.back) col = mix(col, '#58d2c8', 0.3);
    if (s.shade) col = mix(col, LEAD, s.shade);
    map.set(key, { pane: tag + ':' + near.i + (near.up ? 'u' : 'd'), col });
  }
}

// the glass of one layer -> a lead-only grid to bake (outline, frame) plus the pane colours as overrides
function paintGlass(g, map, carve) {
  if (carve) for (const key of [...map.keys()]) { const [x, y] = key.split(',').map(Number); if (carve(x + 0.5, y + 0.5)) map.delete(key); }
  const has = (x, y) => map.has(x + ',' + y), pane = (x, y) => map.get(x + ',' + y)?.pane ?? null;
  const out = [], size = new Map();
  for (const v of map.values()) size.set(v.pane, (size.get(v.pane) ?? 0) + 1);
  for (const [key, v] of map) {
    const [x, y] = key.split(',').map(Number);
    g.m[y * g.w + x] = 'lead';
    // the rim of the whole wing is lead too
    if (!(has(x - 1, y) && has(x + 1, y) && has(x, y - 1) && has(x, y + 1))) { out.push([x, y, '#0c2c1a']); continue; }
    if (v.pane === 'lead') { out.push([x, y, '#0c2c1a']); continue; }
    const p = v.pane, lit = pane(x, y - 1) !== p || pane(x - 1, y) !== p, shd = pane(x, y + 1) !== p || pane(x + 1, y) !== p;
    let col = v.col;
    if (p === 'rib') col = lit && !shd ? v.lit : shd && !lit ? v.shd : col;
    else if (lit && !shd) col = mix(col, WHITE, 0.4);
    else if (shd && !lit) col = mix(col, '#06301f', 0.34);
    // a bright glint in the top-left corner of the bigger panes
    if (p !== 'rib' && size.get(p) >= 16 && pane(x, y - 1) !== p && pane(x - 1, y) !== p) col = mix(col, WHITE, 0.8);
    out.push([x, y, col]);
  }
  return out;
}

const U = { cells: 6, slant: 0.85, topK: 1, botK: 1.15 };

export default {
  id: 'verdant-wings',
  icon: (() => {
    const g = iconGrid(), map = new Map();
    // a spread pair seen from behind: two big upper leaves and two small lower ones, root at the spine
    const up = { ...U, axis: 12, size: 24, cells: 4, slant: 0.7, w: 4.6, root: [14.2, 16.5], c1: [17, 12], c2: [19.5, 7], tip: [22.4, 1.8] };
    const dn = { ...U, axis: 12, size: 24, cells: 3, slant: 0.7, w: 2.8, root: [14.2, 18.5], c1: [17, 20], c2: [19, 21], tip: [21.6, 22.6] };
    wing(map, up, false, 24); wing(map, dn, false, 24); wing(map, up, true, 24); wing(map, dn, true, 24);
    const over = paintGlass(g, map);
    return bake(g, over, RAMPS);
  })(),
};
