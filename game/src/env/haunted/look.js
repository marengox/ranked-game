// The haunted tower's look for a Sky (docs/ranked-game.md "Sky"): four hand-picked time-of-day palettes (night, dawn,
// day, dusk) blended by daylight, then bent by the weather. Pure maths on plain numbers, no three.js, so it is tested
// under node (test/haunted-look.test.js). Colours are [r, g, b] in 0..255 (sRGB), blended in sRGB like the pixel art.

const c = (h) => [(h >> 16) & 255, (h >> 8) & 255, h & 255];
const cs = (s) => c(parseInt(s.slice(1), 16));
export const hex = (a) => (Math.round(Math.min(255, Math.max(0, a[0]))) << 16) | (Math.round(Math.min(255, Math.max(0, a[1]))) << 8) | Math.round(Math.min(255, Math.max(0, a[2])));
export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const ease = (v, target, dt, rate) => (Math.abs(target - v) < 1e-4 ? target : v + (target - v) * (1 - Math.exp(-dt * rate)));

// Every look field is a number, a colour or an array of colours.
export const ANCHORS = {
  night: {
    ramp: ['#05040c', '#0b0820', '#140e38', '#201650', '#2e2270', '#3e2f88'].map(cs), below: ['#3a2c80', '#2f2470', '#2a2062'].map(cs),
    fog: c(0x2a2062), fogD: 0.028, hemiSky: c(0x7664d0), hemiGnd: c(0x120a24), hemiI: 1.15, key: c(0xbdb4ff), keyI: 2.0, rim: c(0x78e8c8), rimI: 1.1,
    win: c(0x9a70ff), winI: 22, stage: c(0xffc890), stageI: 24, daisI: 8, lantern: 12, wall: c(0xd9d9d9), ground: c(0xffffff), shade: 0.88, shadeCol: c(0x000000),
    tint: c(0x9a80e8), fogOp: 0.55, glass: 0.55, halo: 0.14, beams: 0.1, sun: 0, sunCol: c(0xfff0c0), moon: 0.9, moonCol: c(0xffffff), stars: 1, wisp: 1,
    tree: c(0x241f3c), iron: c(0x1a1628), mote: c(0xc8b8ff), moteOp: 0.7, grad: [0.4, 0.62, 0.84, 1], cloudLight: c(0x5a4a98), cloudShadow: c(0x1a1238), snow: c(0xe8e4ff),
  },
  dawn: {
    ramp: ['#4a4682', '#6a62a0', '#9c80b0', '#d890a8', '#f8a890', '#ffcc98'].map(cs), below: ['#ffcc98', '#e0b0b0', '#c4a8bc'].map(cs),
    fog: c(0xc4a8bc), fogD: 0.026, hemiSky: c(0xe0c4d8), hemiGnd: c(0x3a3858), hemiI: 0.78, key: c(0xffc090), keyI: 1.15, rim: c(0xffe0b0), rimI: 0.3,
    win: c(0x9a70ff), winI: 5, stage: c(0xffd2a8), stageI: 14, daisI: 3, lantern: 9, wall: c(0xdad2d6), ground: c(0xffeeee), shade: 0.7, shadeCol: c(0xf0e0f0),
    tint: c(0xe4c8dc), fogOp: 0.38, glass: 0.5, halo: 0.1, beams: 0.09, sun: 1, sunCol: c(0xffd9a0), moon: 0.15, moonCol: c(0xffe6e0), stars: 0.08, wisp: 0.45,
    tree: c(0x3a3652), iron: c(0x2c2a42), mote: c(0xffe8d0), moteOp: 0.5, grad: [0.5, 0.7, 0.88, 1], cloudLight: c(0xffc8b0), cloudShadow: c(0x8a6a9c), snow: c(0xfff4f4),
  },
  day: {
    ramp: ['#5a7ab8', '#7a98c8', '#9cb2d4', '#bccade', '#d4d8e6', '#e6e4ec'].map(cs), below: ['#e6e4ec', '#d4d4e2', '#c4c8d8'].map(cs),
    fog: c(0xc8cce0), fogD: 0.02, hemiSky: c(0xdce6ff), hemiGnd: c(0x4a4a6e), hemiI: 1.0, key: c(0xfff0d8), keyI: 1.4, rim: c(0xffffff), rimI: 0,
    win: c(0x9a70ff), winI: 3, stage: c(0xfff0d8), stageI: 10, daisI: 2, lantern: 6, wall: c(0xe2e2e6), ground: c(0xffffff), shade: 0.55, shadeCol: c(0xeaf0f8),
    tint: c(0xe6e8f6), fogOp: 0.22, glass: 0.52, halo: 0.06, beams: 0.06, sun: 1, sunCol: c(0xfffbe6), moon: 0, moonCol: c(0xffffff), stars: 0, wisp: 0.25,
    tree: c(0x3a4058), iron: c(0x2c3046), mote: c(0xffffff), moteOp: 0.45, grad: [0.55, 0.75, 0.9, 1], cloudLight: c(0xeef0fa), cloudShadow: c(0x9aa2c4), snow: c(0xffffff),
  },
  dusk: {
    ramp: ['#12103a', '#241a58', '#46286e', '#7c3a7c', '#c8546e', '#f88858'].map(cs), below: ['#f88858', '#a8486a', '#6a4a8a'].map(cs),
    fog: c(0x6a4a8a), fogD: 0.028, hemiSky: c(0x9a80d0), hemiGnd: c(0x1a1030), hemiI: 0.85, key: c(0xff9870), keyI: 1.15, rim: c(0x78e8c8), rimI: 0.6,
    win: c(0x9a70ff), winI: 12, stage: c(0xffc890), stageI: 20, daisI: 6, lantern: 11, wall: c(0xbea8cd), ground: c(0xd8c0e8), shade: 0.8, shadeCol: c(0x20102c),
    tint: c(0xb890d8), fogOp: 0.46, glass: 0.55, halo: 0.12, beams: 0.1, sun: 0.9, sunCol: c(0xff9a60), moon: 0.55, moonCol: c(0xe8d8ff), stars: 0.45, wisp: 0.85,
    tree: c(0x2c2444), iron: c(0x1e1a30), mote: c(0xe0c0ff), moteOp: 0.65, grad: [0.42, 0.64, 0.86, 1], cloudLight: c(0xf08a70), cloudShadow: c(0x3a2858), snow: c(0xf2e8ff),
  },
};

const lerpAny = (a, b, k) => (typeof a === 'number' ? a + (b - a) * k : a.map((v, i) => lerpAny(v, b[i], k)));
export const mixLook = (a, b, k) => Object.fromEntries(Object.keys(a).map((key) => [key, lerpAny(a[key], b[key], k)]));

// Daylight 0..1 -> the blended palette. Twilight (both dawn and dusk) peaks at daylight 0.4 and is the warm dawn palette
// when dawnness is 1 and the cool dusk palette when it is 0.
export function timeLook(daylight, dawnness) {
  const d = clamp(daylight), twi = mixLook(ANCHORS.dusk, ANCHORS.dawn, clamp(dawnness));
  return d < 0.4 ? mixLook(ANCHORS.night, twi, d / 0.4) : mixLook(twi, ANCHORS.day, (d - 0.4) / 0.6);
}

export const WEATHERS = ['clear', 'cloudy', 'rain', 'snow', 'fog', 'storm'];
// What each weather kind asks for at intensity i, each as 0..1 amounts (these get eased toward, never jumped to).
export function weatherTargets(kind, intensity) {
  const i = clamp(Number.isFinite(intensity) ? intensity : 0.7);
  const t = { cloud: 0.12, rain: 0, snow: 0, fog: 0, storm: 0 };
  switch (kind) {
    case 'cloudy': t.cloud = 0.45 + 0.5 * i; break;
    case 'rain': t.cloud = 0.65 + 0.3 * i; t.rain = 0.25 + 0.75 * i; break;
    case 'snow': t.cloud = 0.65 + 0.3 * i; t.snow = 0.2 + 0.8 * i; break;
    case 'fog': t.cloud = 0.3 + 0.3 * i; t.fog = 0.2 + 0.8 * i; break;
    case 'storm': t.cloud = 0.9 + 0.1 * i; t.rain = 0.6 + 0.4 * i; t.storm = 0.3 + 0.7 * i; break;
    default: break;
  }
  return t;
}

// Bend a time-of-day look by the (eased) weather amounts: overcast greys the sky and dims the lights, fog thickens the
// purple mist, rain and snow add a little of both. Returns a new look.
export function weatherLook(look, w) {
  const l = mixLook(look, look, 0), ovc = clamp(0.75 * w.cloud + 0.5 * w.fog + 0.15 * w.rain);
  const grey = (col, k) => lerpAny(col, l.fog, k);
  l.ramp = l.ramp.map((col, i) => lerpAny(grey(col, ovc * (0.55 + 0.45 * (i / 5))), [0, 0, 0], 0.18 * w.cloud * w.cloud + 0.1 * w.storm));
  l.below = l.below.map((col) => grey(col, ovc * 0.4));
  l.cloudLight = lerpAny(l.cloudLight, l.fog, 0.25 * w.fog); l.cloudShadow = lerpAny(l.cloudShadow, [0, 0, 0], 0.25 * w.storm);
  const dim = 1 - 0.28 * w.cloud - 0.08 * w.rain - 0.1 * w.storm;
  l.hemiI *= 1 - 0.1 * w.cloud; l.keyI *= dim * (1 - 0.15 * w.fog); l.rimI *= 1 - 0.6 * w.cloud; l.stageI *= 1 + 0.12 * w.fog;
  l.sun *= Math.pow(1 - 0.92 * w.cloud, 1.2) * (1 - 0.8 * w.fog); l.moon *= Math.pow(1 - 0.9 * w.cloud, 1.3) * (1 - 0.8 * w.fog); l.stars *= clamp(1 - 1.4 * w.cloud - 0.6 * w.fog);
  l.beams *= 1 - 0.85 * w.cloud;
  l.fogD *= 1 + 1.7 * w.fog + 0.45 * (w.rain + w.snow) + 0.25 * w.storm;
  l.fogOp = clamp(l.fogOp + 0.38 * w.fog + 0.08 * w.rain + 0.1 * w.snow, 0, 0.95);
  l.fog = lerpAny(l.fog, [l.fog[0] * 0.92 + 14, l.fog[1] * 0.86, l.fog[2] * 1.05 + 10], 0.8 * w.fog);
  l.tint = lerpAny(l.tint, [Math.min(255, l.tint[0] * 0.95 + 8), l.tint[1] * 0.88, Math.min(255, l.tint[2] * 1.02 + 6)], 0.7 * w.fog);
  l.wisp *= 1 + 0.35 * w.fog; l.moteOp *= 1 - 0.7 * (w.rain + w.snow > 0 ? 1 : 0) * clamp(w.rain + w.snow);
  return l;
}
