// How a Sky (docs/ranked-game.md "Sky": { phase, daylight, weather, intensity, scheme }) looks inside a home: the colours of the window's sky, the
// ambient and sun light of the room, how strongly lamps and the fireplace count, and what falls outside. Pure numbers (colours are 0xRRGGBB
// integers), so it is tested in node (test/home-sky.test.js); the world blends from the current look to the next one (blendLook) and applies it,
// sky-view.js paints it. OWNER: home-fixes.
//
//   skyLook(sky) -> Look           (a missing or partial sky is a clear day)
//   blendLook(a, b, k) -> Look     k 0..1: a towards b (colours in RGB, numbers, vectors)
//   Look = {
//     top, horizon,                       the window's sky gradient (top of the pane, at the horizon)
//     bg,                                 what the canvas is cleared with (outside the room)
//     hemi: { sky, ground, intensity },   ambient light
//     sun: { color, intensity, at: [x, y, z] },  the directional light: the sun, at night the moon; at = where it stands (towards the room's middle)
//     lamp: { gain, warm, reach },        lamps and the fireplace: intensity multiplier, how far they tint towards fire orange (0..1), distance multiplier
//     night, twilight, cover,             0..1: how night it is (from daylight), how much of a dawn / dusk it is, how overcast
//     stars, disc, discAt: [x, y], moon,  stars' strength, the sun / moon disc's strength and place in the pane (0..1, y down), 1 when it is the moon
//     rain, snow, fog, storm,             how strongly each falls / hangs (0..1); storm adds thunder flashes
//   }
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
export function mixColor(a, b, t) {
  const k = clamp01(t);
  const r = mix((a >> 16) & 255, (b >> 16) & 255, k), g = mix((a >> 8) & 255, (b >> 8) & 255, k), bl = mix(a & 255, b & 255, k);
  return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(bl);
}
const scaleColor = (c, f) => mixColor(0, c, f);

const NIGHT = { top: 0x080b22, horizon: 0x1b2350 };
const DAY = { top: 0x5b9fe4, horizon: 0xd2eaf8 };
const TWILIGHT = { dawn: { top: 0x5a6cb4, horizon: 0xf4a874 }, dusk: { top: 0x3b3a8c, horizon: 0xf0865a } };
const GREY = { night: 0x151823, day: 0x9aa6b4 };
// how overcast each weather is at full strength
const COVER = { clear: 0, cloudy: 0.6, rain: 0.75, snow: 0.65, fog: 0.8, storm: 0.95 };
// where the disc sits in the pane (x, y; y down): a low sun in the east at dawn, high at noon, low in the west at dusk; the moon high
const DISC = { dawn: [0.22, 0.66], day: [0.62, 0.2], dusk: [0.8, 0.66], night: [0.7, 0.24] };
// where the directional light stands: its x runs east-west, so a dawn sun comes from the east (+x) and a dusk sun from the west (-x)
const SUN_X = { dawn: 8, day: -5, dusk: -8, night: -4 };

export function skyLook(sky = {}) {
  const phase = ['night', 'dawn', 'day', 'dusk'].includes(sky.phase) ? sky.phase : (sky.daylight ?? 1) > 0.5 ? 'day' : 'night';
  const d = clamp01(Number.isFinite(sky.daylight) ? sky.daylight : phase === 'night' ? 0 : phase === 'day' ? 1 : 0.35);
  const kind = COVER[sky.weather] !== undefined ? sky.weather : 'clear';
  const strength = clamp01(Number.isFinite(sky.intensity) ? sky.intensity : kind === 'clear' ? 0 : 0.7);
  const cover = COVER[kind] * strength;
  const night = 1 - smooth(0, 0.45, d);
  const twilight = phase === 'dawn' || phase === 'dusk' ? smooth(0, 0.25, d) * (1 - smooth(0.5, 0.85, d)) : 0;

  // the window's sky: night, towards the twilight colours, towards day; overcast greys it
  const tw = TWILIGHT[phase];
  let top = mixColor(NIGHT.top, DAY.top, smooth(0.05, 0.7, d)), horizon = mixColor(NIGHT.horizon, DAY.horizon, smooth(0.05, 0.7, d)); // the sky's own blend: slower than the light's
  if (tw) { top = mixColor(top, tw.top, twilight); horizon = mixColor(horizon, tw.horizon, twilight); }
  const grey = mixColor(GREY.night, GREY.day, 1 - night);
  const grey$ = Math.min(1, cover * 1.15);
  top = mixColor(top, grey, grey$); horizon = mixColor(horizon, mixColor(grey, 0xffffff, 0.12 * (1 - night)), grey$);
  const bg = scaleColor(mixColor(top, horizon, 0.4), 0.88);

  // the room's light
  const warmSky = tw ? twilight : 0;
  let hemiSky = mixColor(0x93a0e0, 0xfff5e4, 1 - night), hemiGround = mixColor(0x3a3052, 0xcdb99f, 1 - night);
  hemiSky = mixColor(hemiSky, 0xffc8a0, warmSky * 0.55);
  hemiSky = mixColor(hemiSky, mixColor(grey, 0xffffff, 0.45), cover * 0.3);
  hemiGround = mixColor(hemiGround, grey, cover * 0.15);
  const snowLift = kind === 'snow' ? 0.1 * strength : 0; // snow throws the light back up
  const hemiK = (mix(0.62, 1.7, 1 - night) - warmSky * 0.18) * (1 - 0.14 * cover) * (1 + snowLift);
  const sunColor = mixColor(mixColor(0x8da0ff, 0xfff1d2, 1 - night), 0xffa662, warmSky * 0.8);
  const sunK = mix(0.3, 1.35, 1 - night) * (1 - warmSky * 0.3) * (1 - 0.7 * cover);
  const elevation = 4 + 7 * smooth(0.15, 0.9, d);
  const sunAt = [SUN_X[phase] ?? -5, elevation, phase === 'dawn' || phase === 'dusk' ? 4 : 7];
  // lamps: weak in daylight, strong at night, and more so under a dark sky; warmer and reaching further after dark
  const lamp = { gain: mix(0.4, 1.7, night) * (1 + 0.3 * cover * (1 - night * 0.5)), warm: clamp01(night * 0.4 + twilight * 0.2), reach: 1 + 0.4 * night + 0.1 * twilight };

  const rain = kind === 'rain' ? strength : kind === 'storm' ? Math.max(0.7, strength) : 0;
  const snow = kind === 'snow' ? strength : 0, fog = kind === 'fog' ? strength : 0, storm = kind === 'storm' ? strength : 0;
  const moon = phase === 'night' ? 1 : 0; // dawn and dusk keep their low sun until it is gone; the moon takes over with the night
  const discBase = DISC[phase] ?? DISC.day;
  return {
    top, horizon, bg,
    hemi: { sky: hemiSky, ground: hemiGround, intensity: hemiK },
    sun: { color: sunColor, intensity: sunK, at: sunAt },
    lamp, night, twilight, cover,
    stars: clamp01((night - 0.55) * 2.2) * (1 - cover * 0.92) * (1 - fog * 0.5),
    disc: (moon ? 0.9 : smooth(0.02, 0.2, d)) * (1 - clamp01(cover * 1.3)),
    discAt: [discBase[0], discBase[1]],
    moon, rain, snow, fog, storm,
  };
}

const NUM = ['night', 'twilight', 'cover', 'stars', 'disc', 'moon', 'rain', 'snow', 'fog', 'storm'];
const COLORS = ['top', 'horizon', 'bg'];
export function blendLook(a, b, k) {
  const t = clamp01(k);
  if (t >= 1) return structuredClone(b);
  const out = {};
  for (const c of COLORS) out[c] = mixColor(a[c], b[c], t);
  for (const n of NUM) out[n] = mix(a[n], b[n], t);
  out.hemi = { sky: mixColor(a.hemi.sky, b.hemi.sky, t), ground: mixColor(a.hemi.ground, b.hemi.ground, t), intensity: mix(a.hemi.intensity, b.hemi.intensity, t) };
  out.sun = { color: mixColor(a.sun.color, b.sun.color, t), intensity: mix(a.sun.intensity, b.sun.intensity, t), at: a.sun.at.map((v, i) => mix(v, b.sun.at[i], t)) };
  out.lamp = { gain: mix(a.lamp.gain, b.lamp.gain, t), warm: mix(a.lamp.warm, b.lamp.warm, t), reach: mix(a.lamp.reach, b.lamp.reach, t) };
  out.discAt = [mix(a.discAt[0], b.discAt[0], t), mix(a.discAt[1], b.discAt[1], t)];
  return out;
}

// The look of the page's old two-state scheme (a host that only has 'dark' | 'light'): night and a clear day.
export const schemeSky = (scheme) => (scheme === 'light' ? { phase: 'day', daylight: 1, weather: 'clear', intensity: 0, scheme: 'light' } : { phase: 'night', daylight: 0, weather: 'clear', intensity: 0, scheme: 'dark' });
