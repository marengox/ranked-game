// Shared helpers and palettes for the raid-boss drops of the haunted tower and the frozen peak (lich, gatekeeper, echo,
// colossus, sphinx, hydra). Pure: no DOM, no three.js. Palettes match the voxel bosses (src/voxel/bosses/lib/).
import { P, AND } from './kit.js';

// ---- boss palettes: [highlight, base, mid, shadow, outline] ----
export const PAL = Object.freeze({
  // Lich: purple robe, green soul-fire, bone
  lichGreen: ['#eafff2', '#82f6b6', '#40c884', '#1f8c5c', '#07281c'],
  lichGlass: ['#f2fff8', '#b8f4d4', '#7cd8aa', '#4aa882', '#0b2a22'],
  lichRobe: ['#a58aee', '#6e50c6', '#563ea0', '#3c2c7a', '#0c0824'],
  lichBone: ['#fffaf0', '#ece5d2', '#c9bfa6', '#9b8f74', '#2a2214'],
  // Gatekeeper: blue-grey iron, gold keys, lantern orange
  ironL: ['#c0c6dc', '#8086a0', '#656b84', '#474c64', '#0a0a16'],
  ironD: ['#6a708a', '#474c64', '#383c52', '#272a3c', '#06060c'],
  keyGold: ['#fff6b8', '#f2c94c', '#d09c2a', '#9a6a14', '#2e1d06'],
  lantern: ['#fff8d0', '#ffd04a', '#f0a020', '#b06008', '#301604'],
  // Echo: lavender wraith, dark void, green eyes
  echoL: ['#ffffff', '#efe9ff', '#c9bcf2', '#9888d2', '#25134c'],
  echoD: ['#f4ecff', '#c6b2f8', '#9a84de', '#6652b8', '#150b36'],
  echoVoid: ['#2a1f4c', '#0e0820', '#0e0820', '#070312', '#000000'],
  echoGreen: ['#f0fff6', '#8cffc0', '#46dc98', '#1fa070', '#062a1c'],
  // Colossus: blue ice, frost white, grey rock, cyan eyes
  iceBlue: ['#a8dcf6', '#5aa4d8', '#4282c0', '#2e62a0', '#0a1c44'],
  iceDeep: ['#7cc0ec', '#4282c0', '#3468a8', '#264c88', '#0a1c44'],
  frost: ['#ffffff', '#e4f8ff', '#b8e6fa', '#88c4e8', '#0e2850'],
  rock: ['#b4b0c0', '#7e7a92', '#625e78', '#48445c', '#14121e'],
  eyeCyan: ['#ffffff', '#b6fbff', '#7ff6ff', '#3cc4e0', '#0a1a40'],
  // Sphinx: gold and lapis (the Sphinx's crystal mane and cyan gems)
  gold: ['#fff6b8', '#f2c94c', '#d09c2a', '#9a6a14', '#2e1d06'],
  lapis: ['#8fb0ff', '#3a62d8', '#2a46b0', '#1c3084', '#080f3a'],
  // Hydra: teal scales, ice-white horns
  scale: ['#d8fff4', '#5ccfc0', '#38a4b0', '#267a94', '#061c3c'],
  scale2: ['#bff4ec', '#46b8b0', '#2e909e', '#1e6684', '#061c3c'],
  belly: ['#ffffff', '#e8fff8', '#c0eee0', '#90ccc4', '#0a2a48'],
});

// ---- a frame of reference along a held object ----
// axis(o, u): points are (t, s): t along the unit direction u (from the fist toward the tip), s across it (to the viewer's right
// of u). Returns helpers that produce shape tests, so a sword or a hammer can be drawn upright and then turned.
export function axis(o, u) {
  const n = Math.hypot(u[0], u[1]), ux = u[0] / n, uy = u[1] / n, vx = -uy, vy = ux;
  const q = (t, s) => [o[0] + ux * t + vx * s, o[1] + uy * t + vy * s];
  return {
    q, u: [ux, uy],
    // a box from t0..t1 and s0..s1 (turned)
    box: (t0, t1, s0, s1) => P([q(t0, s0), q(t1, s0), q(t1, s1), q(t0, s1)]),
    // a polygon given in (t, s) pairs
    poly: (pts) => P(pts.map(([t, s]) => q(t, s))),
    // a shape given as a test in (t, s) space (an ellipse, a box): sampled at the pixel centre
    local: (test) => (x, y) => { const dx = x - o[0], dy = y - o[1]; return test(dx * ux + dy * uy, dx * vx + dy * vy); },
  };
}

// A (t, s) ellipse test for axis().local
export const ell = (ct, cs, rt, rs) => (t, s) => ((t - ct) / rt) ** 2 + ((s - cs) / rs) ** 2 <= 1;
export const rect = (t0, t1, s0, s1) => (t, s) => t >= t0 && t < t1 && s >= s0 && s < s1;
export const ORT = (...f) => (t, s) => f.some((g) => g(t, s));

// ---- hand-placed pixel pictures ----
// stamp(g, rows, ox, oy, map): rows of characters, one per pixel; map[char] is the material ('.' and ' ' are empty).
export function stamp(g, rows, ox, oy, map) {
  rows.forEach((row, j) => [...row].forEach((ch, i) => {
    const m = map[ch];
    const x = ox + i, y = oy + j;
    if (m && x >= 0 && y >= 0 && x < g.w && y < g.h) g.m[y * g.w + x] = m;
  }));
}
// paint(over, rows, ox, oy, colours): the same for final colour overrides ([x, y, '#hex'] pairs pushed onto over).
export function paint(over, rows, ox, oy, colours) {
  rows.forEach((row, j) => [...row].forEach((ch, i) => { if (colours[ch]) over.push([ox + i, oy + j, colours[ch]]); }));
}
