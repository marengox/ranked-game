// Volcano sky looks (pure data, no three.js). Four keyframes the environment blends by daylight (phaseWeights in ../meadow/skystate.js):
// night = the lava-lit cavern, day = the crater rim in ash daylight, dawn = rose-gold light over the crater with the lava still strong,
// dusk = a blood-orange sky and red-lit ash. Colours are [r, g, b] in 0..1 (sRGB). Weather (ash fall, haze, storm) is applied on top.
import { rgb } from '../meadow/skystate.js';

const K = (o) => ({
  bg: rgb(o.bg), fog: rgb(o.fog[0]), fogRange: [o.fog[1], o.fog[2]], haze: rgb(o.haze),
  hemi: [rgb(o.hemi[0]), rgb(o.hemi[1]), o.hemi[2]], key: [rgb(o.key[0]), o.key[1], o.key[2]], points: [rgb(o.points[0]), o.points[1]],
  stage: o.stage, emberA: o.emberA, smoke: [rgb(o.smoke[0]), o.smoke[1]], glowA: o.glowA, grade: o.grade,
  sunGlow: [rgb(o.sunGlow[0]), o.sunGlow[1], o.sunGlow[2]], // colour, strength, [x, y, z] of the glow behind the crater
});
export const KEYS = {
  night: K({
    bg: 0x0c0610, fog: [0x0e0710, 12, 36], haze: 0x4a3036, hemi: [0x8a78a8, 0x4a2a2c, 1.05], key: [0xd8c0d8, 1.1, [-5, 9, 8]], points: [0xff7a24, 16], stage: 1.65,
    emberA: 1, smoke: [0x5a4a60, 0.2], glowA: 0.16, grade: [1, 1, 1], sunGlow: [0xff7a30, 0, [0, 6, -60]],
  }),
  dawn: K({
    bg: 0xf0b49c, fog: [0xe0a89c, 16, 48], haze: 0xd8a89c, hemi: [0xffd8cc, 0x8a6a88, 1.5], key: [0xffb878, 1.9, [-9, 5, 6]], points: [0xff8a30, 11], stage: 1.3,
    emberA: 0.95, smoke: [0xa88898, 0.34], glowA: 0.13, grade: [1.1, 1.02, 0.98], sunGlow: [0xffc070, 0.75, [-26, 7, -60]],
  }),
  day: K({
    bg: 0xe8bca0, fog: [0xe6b89e, 20, 56], haze: 0xc8a898, hemi: [0xfff0e0, 0xb89a88, 1.6], key: [0xfff4e6, 2.2, [-6, 12, 7]], points: [0xff9a40, 7], stage: 1.12,
    emberA: 0.8, smoke: [0x9a8690, 0.4], glowA: 0.1, grade: [1, 1, 1], sunGlow: [0xffe8b0, 0.3, [16, 15, -60]],
  }),
  dusk: K({
    bg: 0xb0504c, fog: [0xb0584e, 15, 44], haze: 0x9a5a58, hemi: [0xffa890, 0x5a3a5e, 1.25], key: [0xff7a44, 1.75, [9, 4, 6]], points: [0xff6a20, 13], stage: 1.3,
    emberA: 1, smoke: [0x8a5a66, 0.32], glowA: 0.15, grade: [1.15, 0.96, 0.92], sunGlow: [0xff6a30, 0.85, [26, 6, -60]],
  }),
};
// colours of the falling ash by phase [night, dawn, day, dusk]: rain = dark streaks, snow = pale drifting flakes
export const ASH = { rain: [[0.34, 0.28, 0.3], [0.62, 0.5, 0.5], [0.4, 0.36, 0.38], [0.5, 0.32, 0.32]], snow: [[0.9, 0.78, 0.74], [0.97, 0.9, 0.86], [0.93, 0.89, 0.88], [0.98, 0.78, 0.7]] };
