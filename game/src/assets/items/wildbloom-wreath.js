// Wildbloom Wreath (head, rare): the 24x24 inventory icon.
import { iconGrid, bake, fill, E, P, R, OR } from './lib/kit.js';
import { WILD } from './lib/art-sets-warm.js';

// a flower centred on pixel (x, y): size 5 = round bloom, 3 = plus, 2 = bud. Petals in one material, a sun-yellow heart.
function flower(g, over, mat, x, y, size) {
  const cx = Math.floor(x), cy = Math.floor(y);
  if (size >= 5) { fill(g, mat, OR(R(cx - 1, cy - 2, cx + 2, cy + 3), R(cx - 2, cy - 1, cx + 3, cy + 2))); over.push([cx, cy, '#ffd34d'], [cx - 1, cy - 1, '#ffffff']); }
  else if (size >= 3) { fill(g, mat, OR(R(cx - 1, cy, cx + 2, cy + 1), R(cx, cy - 1, cx + 1, cy + 2))); over.push([cx, cy, '#ffd34d']); }
  else fill(g, mat, R(cx, cy, cx + 2, cy + 2));
}

// the garland on a ring: vine band + pointed leaves along it (all leaning the same way round) + flowers
function garland(g, over, at, tilt, { flowers, phis, all = false }) {
  const vis = phis.map((phi) => ({ phi, ...at(phi) })).filter((p) => all || p.d > -0.2).sort((a, b) => a.d - b.d);
  for (const p of vis) fill(g, 'deep', E(p.x, p.y, 2.2, 1.35));
  vis.forEach((p, i) => {
    const s = Math.abs(p.tx) < 0.35 ? (p.x < at(0).x ? -1 : 1) : Math.sign(p.tx);
    const key = i % 2 ? 'leaf' : 'leaf2';
    fill(g, key, P([[p.x - 1.1 * s, p.y - 0.4], [p.x + 0.4 * s, p.y - 1.4], [p.x + 3.8 * s, p.y - 3.2 - tilt], [p.x + 1.8 * s, p.y - 0.1]])); // upper leaf
    if (i % 2) fill(g, 'leaf3', P([[p.x - 0.6 * s, p.y + 0.6], [p.x + 2.8 * s, p.y + 1.2], [p.x + 3.6 * s, p.y + 2.4], [p.x + 0.4 * s, p.y + 1.6]])); // short lower leaf
  });
  for (const [phi, mat, size] of flowers.map((f) => [...f, at(f[0]).d]).sort((a, b) => a[3] - b[3])) {
    const p = at(phi); if (p.d < 0.1 && !all) continue;
    flower(g, over, mat, p.x, p.y - 0.4, all || p.d > 0.55 ? size : size >= 5 ? 3 : 2);
  }
}

export default {
  id: 'wildbloom-wreath',
  icon: (() => {
    const g = iconGrid(), over = [];
    const at = (phi) => { const a = (phi * Math.PI) / 180, a2 = ((phi + 1) * Math.PI) / 180; const x = 12 + 8.4 * Math.sin(a), y = 13.5 + 4.6 * Math.cos(a); return { x, y, d: Math.cos(a), tx: 8.4 * (Math.sin(a2) - Math.sin(a)) }; };
    const phis = []; for (let p = 0; p < 360; p += 15) phis.push(p);
    garland(g, over, at, 0.4, { phis, all: true, flowers: [[180, 'violet', 3], [-75, 'daisy', 5], [75, 'daisy', 5], [0, 'bloom', 5]] });
    return bake(g, over, { ...WILD, leaf3: WILD.leaf, leaf4: WILD.leaf });
  })(),
};
