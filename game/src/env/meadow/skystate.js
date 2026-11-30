// Meadow sky state: pure maths (no three.js). Maps a Sky ({ phase, daylight, weather, intensity }, docs/ranked-game.md "Sky")
// to blend weights and to the look keyframes (night, dawn, day, dusk) the environment mixes. Colours are [r, g, b] in 0..1 (sRGB).
export const clamp01 = (x) => Math.min(1, Math.max(0, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const sstep = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const rgb = (h) => { const n = typeof h === 'string' ? parseInt(h.slice(1), 16) : h; return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };

// daylight 0..1 (+ which twilight, dawn 0 / dusk 1) -> weights of the four looks. Twilight peaks at daylight 0.4.
export function phaseWeights(d, k) {
  const a = sstep(0, 0.4, d), b = sstep(0.4, 0.85, d);
  const night = 1 - a, twi = a * (1 - b), day = a * b;
  return { night, dawn: twi * (1 - k), day, dusk: twi * k, twi };
}

// weighted sum of equally shaped trees of numbers / arrays
export function mixTree(trees, ws) {
  const go = (nodes) => (typeof nodes[0] === 'number' ? nodes.reduce((s, n, i) => s + n * ws[i], 0) : nodes[0].map((_, j) => go(nodes.map((n) => n[j]))));
  return go(trees);
}

// what each weather kind does: cloud cover, rain, snow, fog, storm (all 0..1)
export function weatherTargets(kind, intensity) {
  const i = clamp01(Number.isFinite(intensity) ? intensity : 0.7), T = { cloud: 0, rain: 0, snow: 0, fog: 0, storm: 0 };
  if (kind === 'cloudy') T.cloud = 0.35 + 0.65 * i;
  else if (kind === 'rain') { T.cloud = 0.65 + 0.3 * i; T.rain = i; }
  else if (kind === 'storm') { T.cloud = 0.85 + 0.15 * i; T.rain = 0.5 + 0.5 * i; T.storm = i; }
  else if (kind === 'snow') { T.cloud = 0.55 + 0.35 * i; T.snow = i; }
  else if (kind === 'fog') { T.cloud = 0.3; T.fog = i; }
  return T;
}

// Looks. sky: 7 bands zenith -> horizon (the fog and background take the last one).
const L = (hemiSky, hemiGround, hemiN, sunC, sunN, sunPos, rimC, rimN) => ({ hemi: [rgb(hemiSky), rgb(hemiGround), hemiN], sun: [rgb(sunC), sunN, sunPos], rim: [rgb(rimC), rimN] });
export const KEYS = {
  night: {
    sky: ['#040a1e', '#071130', '#0b1a42', '#12295a', '#1c4472', '#2a5f78', '#2f6a78'].map(rgb),
    ...L(0x8fb0e4, 0x2c5668, 3.4, 0xa8c4ff, 0.9, [-4, 9, 6], 0x9cbcff, 1.1),
    grade: [1, 1, 1], cloud: [1, 1, 1], glow: rgb('#5fb0b4'), glowN: 0, sunPos: [18, -40, -84],
  },
  dawn: { // cool lavender shadows, peach and gold light from the left, pink-gold horizon
    sky: ['#232a68', '#3e3f86', '#6a5aa0', '#b072a6', '#e88e90', '#ffb68a', '#ffd9a8'].map(rgb),
    ...L(0xffe6d4, 0x7f93b8, 2.8, 0xffc27a, 1.6, [-9, 4.2, 6], 0xb49cff, 0.55),
    grade: [1.16, 1.08, 1.0], cloud: [1, 0.8, 0.78], glow: rgb('#ffcf7a'), glowN: 0.85, sunPos: [-36, 9, -84],
  },
  day: {
    sky: ['#4fa8ea', '#69b9f0', '#84c8f4', '#a0d6f7', '#bde3fa', '#d6eefb', '#e8f6fb'].map(rgb),
    ...L(0xdff2ff, 0x9ad28a, 2.5, 0xfff0cc, 1.25, [-5, 9, 7], 0x9cbcff, 0),
    grade: [1, 1, 1], cloud: [1, 1, 1], glow: rgb('#fff3b0'), glowN: 0.12, sunPos: [18, 16, -84],
  },
  dusk: { // warm orange-red light from the right, violet shadows and a fiery horizon
    sky: ['#1a1552', '#38236a', '#68307a', '#a63c7c', '#de5a6a', '#ff8c4c', '#f7a864'].map(rgb),
    ...L(0xffd8cc, 0x6a58a8, 2.6, 0xff9460, 1.45, [9, 3.8, 5], 0xff6aa8, 0.8),
    grade: [1.3, 1.04, 0.94], cloud: [1, 0.62, 0.52], glow: rgb('#ff7a3a'), glowN: 0.95, sunPos: [38, 8, -84],
  },
};
export const ORDER = ['night', 'dawn', 'day', 'dusk'];

// the sky as the viewer's sun/moon see it: lamps are on when it is dark (or very dark weather)
export const lampLevel = (d, cloud, storm) => Math.max(1 - sstep(0.18, 0.62, d), 0.55 * sstep(0.6, 1, cloud + 0.4 * storm));
