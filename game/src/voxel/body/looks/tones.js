// Colours of an appearance, as voxel materials. Pure (no DOM, no three.js).
//   skinTone(id)       the skin and every colour derived from it (neck, inner ear, nose, cheeks, mouth, lids, freckles, scars, ...)
//   hairShades(id)     the hair's material (a pixel-engine ramp key when the palette colour is one of the old identities'
//                      ramps, so Ben, Cleo and Ada keep their hand-tuned shading; a '#hex' otherwise) and its darker shades
//   eyeColor / eyewearColor   the palette hexes
// The default skin (s3) is the 'skin' ramp itself and keeps the colours the 2D-derived body always had, so the three
// default looks are unchanged; every other tone is derived from its palette hex by the same proportions.
import { RAMPS, hexRamp } from '../../engine.js';
import { PALETTES, colorHex } from '../../../game/appearance.js';

const toRgb = (h) => { const n = parseInt(h.slice(1, 7), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const toHex = (c) => '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
export const mix = (a, b, t) => { const x = toRgb(a), y = toRgb(b); return toHex(x.map((v, i) => v + (y[i] - v) * t)); };
export const scale = (h, k) => toHex(toRgb(h).map((v, i) => v * k[i]));
export const lum = (h) => { const [r, g, b] = toRgb(h); return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255; };

const DEFAULT_SKIN = 's3';
const cache = new Map();
export function skinTone(id = DEFAULT_SKIN) {
  const hex = colorHex('skin', id);
  if (!hex) throw new Error('skinTone: unknown skin ' + id);
  if (cache.has(id)) return cache.get(id);
  const L = lum(hex), light = L > 0.55, dark = L < 0.35, deep = L < 0.26;
  const mouth = deep ? mix(hex, '#d0807a', 0.72) : dark ? mix(hex, '#c06a64', 0.7) : mix(hex, '#8c2a24', 0.45 + 0.35 * Math.min(1, Math.max(0, (L - 0.15) / 0.75)));
  const t = {
    id, hex,
    skin: id === DEFAULT_SKIN ? 'skin' : hex,                  // the body's material
    neck: id === DEFAULT_SKIN ? '#d99a6c' : scale(hex, [0.89, 0.81, 0.77]),
    earIn: id === DEFAULT_SKIN ? '#cf8a60' : scale(hex, [0.85, 0.73, 0.68]),
    nose: id === DEFAULT_SKIN ? '#e4a478' : scale(hex, [0.93, 0.86, 0.84]),
    cheek: id === DEFAULT_SKIN ? '#f6a08a' : scale(hex, [1.01, 0.85, 0.97]),
    mouth: id === DEFAULT_SKIN ? '#a8403a' : mouth,
    mouthD: id === DEFAULT_SKIN ? '#7a2a22' : deep ? mix(mouth, '#4a1c18', 0.3) : mix(mouth, dark ? '#0e0404' : '#2a0e0c', dark ? 0.7 : 0.38),   // the deepest tones: lips lighter than the skin, never a line that vanishes in it
    // the eyes on a dark tone: the lash and pupil near black, the iris lifted until it shows, a white that stays white
    lash: dark ? '#050308' : '#1c1430',
    // the iris must stand out from the skin: when its luma is within 0.12 of the skin's, push it away (lighter on a darker skin,
    // darker on a lighter one); an iris that already shows (every palette colour on the default tone) is untouched
    irisLift: (iris) => {
      if (Math.abs(lum(iris) - L) >= 0.12) return iris;
      const to = L < 0.55 ? '#f4ead8' : '#0c0810';
      for (let k = 0.1; k <= 0.8; k += 0.05) { const c = mix(iris, to, k); if (Math.abs(lum(c) - L) >= 0.14) return c; }
      return mix(iris, to, 0.8);
    },
    // a dark tone: a lighter row under each eye (the lower lid) so the eye stands out from the face
    rim: dark ? mix(hex, '#f0d4b8', deep ? 0.3 : 0.24) : null,
    dark,
    lid: scale(hex, [0.84, 0.74, 0.7]),                         // a heavy eyelid: skin in shade
    freckle: dark ? mix(hex, '#b07a44', 0.5) : mix(hex, '#6a3a1c', light ? 0.5 : 0.55),
    blush: dark ? mix(hex, '#d8505a', 0.36) : mix(hex, '#ff5a6a', light ? 0.42 : 0.5),
    scar: dark ? mix(hex, '#f0c4b4', 0.6) : mix(hex, '#b84a4c', 0.6),
    mark: dark ? '#120a06' : '#2a1810',
    stubble: dark ? mix(hex, '#000000', 0.28) : mix(hex, '#1a1010', 0.28),
  };
  cache.set(id, t);
  return t;
}

// the palette hairs that have a hand-tuned pixel-engine ramp
const HAIR_RAMPS = { ginger: 'hairR', ink: 'inkhair', blond: 'blond' };
export function hairShades(id) {
  const hex = colorHex('hairColor', id);
  if (!hex) throw new Error('hairShades: unknown hair colour ' + id);
  const key = HAIR_RAMPS[id], ramp = key ? RAMPS[key] : hexRamp(hex);
  // edge: the shade that stands out from the hair (a tie, a band): the dark one on light hair, the highlight on dark hair
  return { id, hex, mat: key ?? hex, hi: ramp[0], base: ramp[1], mid: ramp[2], dark: ramp[3], edge: lum(ramp[1]) > 0.4 ? ramp[3] : ramp[0] };
}
export const eyeHex = (id) => colorHex('eyeColor', id) ?? PALETTES.eyeColor[0].hex;
export const eyewearHex = (id) => colorHex('eyewearColor', id) ?? PALETTES.eyewearColor[0].hex;
