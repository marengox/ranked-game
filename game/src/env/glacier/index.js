// Frozen Peak. All the solid art is static voxel geometry. Time and
// weather drive the sky, light, glowing ice, tree sway and particle clocks.
import { combatLayout } from '../combat.js';
import { rankPlinths } from '../plinths.js';
import { buildLandscape } from './landscape.js';
import { PLATE_R, PED } from './floe.js';
import { rng } from './geometry.js';
import { bakeTextures } from './textures.js';
import { createSky } from './sky.js';
import { createSnow, createGlints } from './fx.js';
import { createWeather } from './weather.js';
import { timeLook, weatherLook, weatherTargets, flakeAmount, hex, clamp, ease, WEATHERS } from './look.js';

export function createEnvironment({ THREE, renderer, scene, camera, colorScheme = 'dark', reducedMotion = false, quality = 'high' }) {
  const low = quality === 'low';
  const root = new THREE.Group(); root.name = 'glacier';
  const layout = combatLayout({ x: 0, z: 0, boss: PED.h });
  const plinths = rankPlinths(THREE, 'glacier', layout.plinths);
  const tex = bakeTextures(THREE);
  const own = new Set();
  const keep = o => { own.add(o); return o; };
  const sway = { value: new THREE.Vector2(0, reducedMotion ? 0 : 1) };

  // ----- sky -----
  const sky = createSky(THREE, { camera, tex, reducedMotion });
  root.add(sky.root);

  // ----- lights -----
  const hemi = new THREE.HemisphereLight(0xffffff, 0xffffff, 1);
  const sun = new THREE.DirectionalLight(0xffffff, 1); sun.position.set(-5, 9, 7);
  const glow = new THREE.PointLight(0x4cc4ec, 0, 10, 2); glow.position.set(layout.boss.x - 0.4, 2.6, layout.boss.z + 1.6);
  root.add(hemi, sun, sun.target, glow);

  const landscape = buildLandscape(THREE, root, plinths, tex.shadow, keep, low, sway);
  const { glints, obstacles, crystal, fall, rune } = landscape;

  // ----- ambient effects -----
  const uT = { value: reducedMotion ? 14 : 0 }, uPx = { value: Math.min(2, globalThis.devicePixelRatio || 1) };
  const FLAKES = low ? 1400 : 3600;
  const snow = createSnow(THREE, { count: FLAKES, uT, uPx });
  const rg = rng(31);
  for (let i = 0; i < 26; i++) { const a = rg() * 6.28, rr = Math.sqrt(rg()) * (PLATE_R - 0.5); glints.push({ x: Math.sin(a) * rr, y: 0.03, z: Math.cos(a) * rr, big: false }); }
  const glint = createGlints(THREE, { points: glints, uT, uPx });
  root.add(snow.object, glint.object);
  const weather = createWeather(THREE, { root, renderer, reducedMotion, low });

  // ----- the sky: eased state -> look -> everything -----
  // st is what is on screen, tg what setSky asked for; daylight, the dawn/dusk lean and the weather amounts ease toward it.
  const fog = new THREE.Fog(0x2e5070, 36, 108);
  const st = { d: 0, e: 0.5, cloud: 0.1, rain: 0, snow: 0, fog: 0, storm: 0 }, tg = { ...st };
  let look = null, dirty = true, skyGiven = false, lastFlash = -1, fallClock = 0, driftClock = 0;
  const base = { crystal: 0, fall: 0, rune: 0, glow: 0 };
  const lerp3 = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  const rgbOf = (c3) => [c3[0] / 255, c3[1] / 255, c3[2] / 255];
  const windOf = () => clamp(0.35 * st.snow + st.storm + 0.3 * st.rain + 0.2 * st.fog);

  const applyLook = (fl) => {
    const l = look;
    const day = clamp((st.d - 0.2) / 0.7);
    landscape.light(day);
    fog.color.setHex(hex(l.fog)); fog.near = l.fogNear; fog.far = l.fogFar;
    if (scene?.background?.isColor) scene.background.setHex(hex(l.fog));
    hemi.color.setHex(hex(lerp3(l.hemiSky, [214, 228, 255], fl * 0.5))); hemi.groundColor.setHex(hex(l.hemiGnd)); hemi.intensity = l.hemiI + fl * 1.3;
    sun.color.setHex(hex(l.dir)); sun.intensity = l.dirI + fl * 0.9;
    base.glow = l.glow; base.crystal = l.crystal; base.fall = l.fall; base.rune = l.rune;
    glow.intensity = l.glow; crystal.emissiveIntensity = l.crystal; fall.emissiveIntensity = l.fall; rune.emissiveIntensity = l.rune;
    const fa = flakeAmount(st);
    snow.material.uniforms.uCol.value.setRGB(...rgbOf(l.snow), THREE.SRGBColorSpace);
    glint.material.uniforms.uCol.value.setRGB(...rgbOf(l.glint), THREE.SRGBColorSpace); glint.material.uniforms.uK.value = l.glintK * (1 - 0.7 * st.fog);
    glint.material.blending = day < 0.55 ? THREE.AdditiveBlending : THREE.NormalBlending;
    snow.object.geometry.setDrawRange(0, Math.max(0, Math.floor(FLAKES * fa * (reducedMotion ? 0.6 : 1))));
    snow.material.uniforms.uA.value = 0.55 + 0.45 * fa; snow.material.uniforms.uSize.value = 1 + 0.7 * st.snow + 0.5 * st.storm;
    sky.setLook(l, st, fl);
  };
  const compute = () => { look = weatherLook(timeLook(st.d, st.e), st); };
  const setSkyState = (sky, snap) => {
    const phase = ['night', 'dawn', 'day', 'dusk'].includes(sky?.phase) ? sky.phase : null;
    const dl = Number.isFinite(sky?.daylight) ? sky.daylight : { night: 0, dawn: 0.45, day: 1, dusk: 0.4 }[phase ?? 'night'];
    tg.d = clamp(dl); if (phase === 'dawn') tg.e = 1; else if (phase === 'dusk') tg.e = 0;
    Object.assign(tg, weatherTargets(WEATHERS.includes(sky?.weather) ? sky.weather : 'clear', sky?.intensity));
    dirty = true;
    if (snap) { Object.assign(st, tg); compute(); applyLook(0); dirty = false; lastFlash = 0; }
  };

  // ----- api -----
  const api = {
    root, fog,
    get background() { return look ? hex(look.fog) : 0x2e5070; },
    stage: {
      players: layout.players, plinths,
      boss: layout.boss, pad: PED.stepR + 0.05,
      raid: { min: PED.stepR + 0.85, max: PLATE_R, fits: (x, z) => Math.hypot(x, z) <= PLATE_R - 0.7, obstacles }, // the raid (combat.js raidSeats): on the plate, off the pedestal's step and the crystals
      // Centred on the fight: the scene offsets the view for the HUD (scene.setInsets), so environments stay HUD-agnostic.
      camera: { target: { x: 0, y: 1.5, z: 0 }, distance: 15, minDistance: 7, maxDistance: 20, polar: 1.0, minPolar: 0.7, maxPolar: 1.5, minAzimuth: -0.95, maxAzimuth: 0.95 },
    },
    // sky = { phase, daylight, weather, intensity } (docs/ranked-game.md "Sky"); the first call snaps, later ones blend
    setSky(sky) { setSkyState(sky, !skyGiven); skyGiven = true; },
    // fallback: dark = night, light = day
    setColorScheme(s) { const light = s === 'light'; setSkyState({ phase: light ? 'day' : 'night', daylight: light ? 1 : 0, weather: 'clear', intensity: 0 }, !skyGiven); },
    strike(hold) { weather.strike(hold); }, // dev: trigger a sheet-lightning flash now (hold: seconds to keep it lit)
    flash() { return weather.flash(); },
    update(dt, t) {
      let moved = false;
      const go = (key, rate) => { const n = ease(st[key], tg[key], dt, rate); if (n !== st[key]) { st[key] = n; moved = true; } };
      go('d', 0.9); go('e', 0.9); for (const k of ['cloud', 'rain', 'snow', 'fog', 'storm']) go(k, 1.1);
      if (moved || dirty || !look) { compute(); dirty = false; lastFlash = -1; }
      const wind = windOf();
      sky.update(dt);
      weather.update(dt, reducedMotion ? 0 : t, st, look, wind);
      const fl = weather.flash();
      if (fl !== lastFlash || moved) { lastFlash = fl; applyLook(fl); }
      if (reducedMotion) return;
      uT.value = t; sway.value.x = t;
      const fa = flakeAmount(st);
      fallClock += dt * (0.55 + 0.7 * fa + 0.5 * st.storm); driftClock += dt * (1 + 5 * wind);
      snow.material.uniforms.uFall.value = fallClock; snow.material.uniforms.uDrift.value = driftClock;
      crystal.emissiveIntensity = base.crystal * (0.85 + 0.15 * Math.sin(t * 1.3));
      rune.emissiveIntensity = base.rune * (0.75 + 0.25 * Math.sin(t * 2));
      fall.emissiveIntensity = base.fall * (0.9 + 0.1 * Math.sin(t * 0.8 + 1));
      glow.intensity = base.glow * (0.9 + 0.1 * Math.sin(t * 2.3));
    },
    dispose() {
      sky.dispose(); snow.dispose(); glint.dispose(); weather.dispose();
      for (const o of own) o.dispose?.();
      for (const v of Object.values(tex)) for (const t of Array.isArray(v) ? v : [v]) t.dispose();
      root.removeFromParent();
    },
  };
  if (scene) { scene.fog = fog; }
  setSkyState(colorScheme === 'light' ? { phase: 'day', daylight: 1 } : { phase: 'night', daylight: 0 }, true);
  return api;
}
