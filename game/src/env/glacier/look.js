// The frozen peak's look for a Sky (docs/ranked-game.md "Sky"): four palettes (night, dawn, day, dusk) blended by
// daylight, then bent by the weather. Pure maths on plain numbers (no three.js), tested under node
// (test/glacier-look.test.js). Colours are [r, g, b] in 0..255 (sRGB), blended in sRGB like the pixel art.

const c = (h) => [(h >> 16) & 255, (h >> 8) & 255, h & 255];
const cs = (s) => c(parseInt(s.slice(1), 16));
export const hex = (a) => (Math.round(Math.min(255, Math.max(0, a[0]))) << 16) | (Math.round(Math.min(255, Math.max(0, a[1]))) << 8) | Math.round(Math.min(255, Math.max(0, a[2])));
export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const ease = (v, target, dt, rate) => (Math.abs(target - v) < 1e-4 ? target : v + (target - v) * (1 - Math.exp(-dt * rate)));

export const ANCHORS = {
  night: {
    ramp: ['#040818', '#060d22', '#09142e', '#0d1b3a', '#122546', '#193152', '#223f60', '#2e5070'].map(cs),
    fog: c(0x2e5070), haze: c(0x3a5478), fogNear: 36, fogFar: 108,
    hemiSky: c(0xe4ecff), hemiGnd: c(0x8f9cc8), hemiI: 1.7, dir: c(0xeef3ff), dirI: 1.5, glow: 7, crystal: 0.6, fall: 0.5, rune: 1,
    snow: c(0xe4f2ff), glint: c(0xd8fbff), ink: c(0x050e24), glintK: 1,
    sun: 0, sunCol: c(0xfff4d0), glare: 0, moon: 1, stars: 1, aurora: 1, cloudSprite: 0, cloudTint: c(0x7088c0), cloudLight: c(0x4a6a9a), cloudShadow: c(0x14244a),
  },
  dawn: {
    ramp: ['#26357c', '#3a4a96', '#5a5ea8', '#8a72b4', '#c488b0', '#f0a4a8', '#ffc0a0', '#ffdcb8'].map(cs),
    fog: c(0xf0d4cc), haze: c(0xe8d4d4), fogNear: 44, fogFar: 170,
    hemiSky: c(0xffe4ea), hemiGnd: c(0xc4b0dc), hemiI: 1.4, dir: c(0xffc8a8), dirI: 1.15, glow: 0, crystal: 0.3, fall: 0.22, rune: 0.55,
    snow: c(0xfff2ee), glint: c(0xffe8e0), ink: c(0x3a3470), glintK: 1,
    sun: 1, sunCol: c(0xffd2a0), glare: 0.9, moon: 0.18, stars: 0.12, aurora: 0, cloudSprite: 0.85, cloudTint: c(0xffc8c0), cloudLight: c(0xffd0c4), cloudShadow: c(0x9a7ca8),
  },
  day: {
    ramp: ['#2a74d4', '#3684e0', '#4a98ec', '#60aef4', '#7ac2f8', '#98d4fb', '#b8e4fd', '#d8f2ff'].map(cs),
    fog: c(0xcde8fb), haze: c(0xdce8f4), fogNear: 48, fogFar: 190,
    hemiSky: c(0xffffff), hemiGnd: c(0xeaf3ff), hemiI: 1.55, dir: c(0xffffff), dirI: 1.2, glow: 0, crystal: 0.16, fall: 0.12, rune: 0.35,
    snow: c(0xffffff), glint: c(0xffffff), ink: c(0x1c3c70), glintK: 1,
    sun: 1, sunCol: c(0xffffff), glare: 1, moon: 0, stars: 0, aurora: 0, cloudSprite: 1, cloudTint: c(0xffffff), cloudLight: c(0xf4f8ff), cloudShadow: c(0xa4bcdc),
  },
  dusk: {
    ramp: ['#141a52', '#222a6a', '#3a3a82', '#5c4890', '#8a5aa0', '#c46c9c', '#f0849a', '#ffa890'].map(cs),
    fog: c(0x8a78b0), haze: c(0x8c80b4), fogNear: 40, fogFar: 140,
    hemiSky: c(0xc8b4f4), hemiGnd: c(0x6272b8), hemiI: 1.35, dir: c(0xff9c88), dirI: 1.1, glow: 3, crystal: 0.42, fall: 0.3, rune: 0.75,
    snow: c(0xf4e8ff), glint: c(0xfff0f4), ink: c(0x1a1a52), glintK: 1,
    sun: 1, sunCol: c(0xff9a70), glare: 0.8, moon: 0.45, stars: 0.4, aurora: 0, cloudSprite: 0.7, cloudTint: c(0xf09a9c), cloudLight: c(0xf49a9c), cloudShadow: c(0x3c3068),
  },
};

const lerpAny = (a, b, k) => (typeof a === 'number' ? a + (b - a) * k : a.map((v, i) => lerpAny(v, b[i], k)));
export const mixLook = (a, b, k) => Object.fromEntries(Object.keys(a).map((key) => [key, lerpAny(a[key], b[key], k)]));

// Daylight 0..1 -> palette. Twilight (dawn or dusk by `dawnness`) peaks at daylight 0.4.
export function timeLook(daylight, dawnness) {
  const d = clamp(daylight), twi = mixLook(ANCHORS.dusk, ANCHORS.dawn, clamp(dawnness));
  return d < 0.4 ? mixLook(ANCHORS.night, twi, d / 0.4) : mixLook(twi, ANCHORS.day, (d - 0.4) / 0.6);
}

export const WEATHERS = ['clear', 'cloudy', 'rain', 'snow', 'fog', 'storm'];
// Amounts (0..1) each weather kind asks for at intensity i. `snow` is real snowfall; the glacier always has a light
// flurry (see flakeAmount), `rain` is sleet here.
export function weatherTargets(kind, intensity) {
  const i = clamp(Number.isFinite(intensity) ? intensity : 0.7);
  const t = { cloud: 0.1, rain: 0, snow: 0, fog: 0, storm: 0 };
  switch (kind) {
    case 'cloudy': t.cloud = 0.45 + 0.5 * i; break;
    case 'rain': t.cloud = 0.65 + 0.3 * i; t.rain = 0.25 + 0.75 * i; break;
    case 'snow': t.cloud = 0.65 + 0.3 * i; t.snow = 0.2 + 0.8 * i; break;
    case 'fog': t.cloud = 0.3 + 0.3 * i; t.fog = 0.25 + 0.75 * i; break;
    case 'storm': t.cloud = 0.9 + 0.1 * i; t.snow = 0.5 + 0.5 * i; t.storm = 0.3 + 0.7 * i; break;
    default: break;
  }
  return t;
}
// how much of the flake system is on: a light flurry always, thick in snow and storm, thin sleet in rain, none in fog
export const flakeAmount = (w) => clamp(Math.max(0.2 * (1 - 0.85 * w.fog), w.snow, 0.4 * w.rain));

export function weatherLook(look, w) {
  const l = mixLook(look, look, 0), over = clamp(0.8 * w.cloud + 0.9 * w.fog + 0.15 * (w.rain + w.snow));
  const toward = (col, to, k) => lerpAny(col, to, k);
  l.haze = lerpAny(l.haze, [0, 0, 0], 0.42 * w.storm + 0.2 * w.rain); // storm and sleet skies are slate, not milk
  l.ramp = l.ramp.map((col, i) => lerpAny(lerpAny(toward(col, l.haze, over * (0.45 + 0.55 * (i / 7))), [0, 0, 0], 0.16 * w.cloud * w.cloud + 0.2 * w.storm), look.fog, w.fog * 0.9 * (0.55 + 0.45 * (i / 7))));
  l.fog = lerpAny(toward(l.fog, l.haze, 0.8 * w.fog + 0.25 * w.cloud * (1 - w.fog)), [0, 0, 0], 0.1 * w.storm);
  const wx = clamp(w.rain + w.snow + 0.6 * w.storm);
  const kf = clamp(1.15 * w.fog); // white-out: at full fog the far plane is closer than the back of the stage
  l.fogNear = l.fogNear * (1 - 0.45 * wx) * (1 - kf) + 2 * kf; l.fogFar = l.fogFar * (1 - 0.4 * wx) * (1 - kf) + 26 * kf;
  l.hemiI *= 1 - 0.2 * w.cloud - 0.1 * w.fog - 0.3 * w.storm - 0.1 * w.rain; l.dirI *= (1 - 0.55 * w.cloud) * (1 - 0.35 * w.fog) * (1 - 0.35 * w.storm);
  l.hemiSky = toward(l.hemiSky, l.haze, 0.25 * over); l.dir = toward(l.dir, l.haze, 0.3 * over);
  l.crystal *= 1 + 0.6 * w.fog; l.fall *= 1 + 0.3 * w.fog;
  l.sun *= Math.pow(1 - 0.93 * w.cloud, 1.2) * (1 - 0.9 * w.fog); l.glare *= Math.pow(1 - 0.95 * w.cloud, 1.3) * (1 - w.fog);
  l.moon *= Math.pow(1 - 0.9 * w.cloud, 1.3) * (1 - 0.9 * w.fog); l.stars *= clamp(1 - 1.5 * w.cloud - 0.8 * w.fog);
  l.aurora *= clamp(1 - Math.max(0, w.cloud - 0.1) * 3) * (1 - w.fog) * (1 - 0.8 * (w.rain + w.snow));
  l.cloudSprite *= clamp(1 - 1.4 * w.cloud) * (1 - w.fog); l.glintK *= 1 + 1.6 * w.rain + 0.5 * w.fog;
  l.cloudLight = lerpAny(lerpAny(l.cloudLight, l.haze, 0.3 * w.fog), l.haze, 0.6 * w.storm + 0.35 * w.rain); l.cloudShadow = lerpAny(l.cloudShadow, [0, 0, 0], 0.5 * w.storm + 0.2 * w.rain);
  return l;
}
