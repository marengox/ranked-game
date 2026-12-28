// Haunted tower environment (season 1, Oct-Dec): a ruined tower's courtyard seen as a diorama, following the sky.
// setSky({ phase, daylight, weather, intensity }) blends four palettes (night under a big moon with purple fog, wisps and
// bats; a warm dawn; a pale hazy day; a cool dusk) by daylight (look.js), then draws the weather its own way: slanted
// rain with ripples and puddle glints, snow settling on the graves, a thicker purple mist, lightning in the tower window
// (weather.js). setColorScheme('dark'|'light') stays as the fallback: night / day.
// Solid voxel masonry and inlay (scenery.js); only the sky and effects use painted sprites.
import { createTextures } from './textures.js';
import { rng } from './kit.js';
import { buildCourt } from './scenery.js';
import { graves, lanternSpots } from './relics.js';
import { timeLook, weatherLook, weatherTargets, hex, clamp, ease, WEATHERS as WEATHER_KINDS } from './look.js';
import * as SP from './skypaint.js';
import { createWeather } from './weather.js';
import { toCanvas } from '../../pixel/engine.js';
import { combatLayout } from '../combat.js';

// textures whose night and day paintings differ: blended in the shader by the daylight (setSky), not swapped
const DUAL = new Set(['horizon', 'batA', 'batB']);
const MAP_FRAG = `#ifdef USE_MAP
  vec4 sampledDiffuseColor = mix( texture2D( map, vMapUv ), texture2D( tMap2, vMapUv ), uMix );
  diffuseColor *= sampledDiffuseColor;
#endif`;
const C0 = { x: 0, y: 4, z: 14 }; // the default camera: sun and moon are placed by their direction from here
const dirFromCamera = (az, el, dist = 58) => [C0.x + Math.sin(az) * Math.cos(el) * dist, C0.y + Math.sin(el) * dist, C0.z - Math.cos(az) * Math.cos(el) * dist];

// ---- layout (world units, ground y = 0) ----
const CZ = -1.5, WR = 9.5;                 // centre z and inscribed radius of the old curtain
// Combat stage (src/env/combat.js): the boss stands on the dais at the middle of the crypt floor, in front of the window, and the heroes' plinths
// stand on a ring round it (the scene moves them, stage.plinths, to where each player is). Nothing else stands inside RING.r + 1.2 of the dais.
export function createEnvironment({ THREE, renderer, scene, colorScheme = 'dark', reducedMotion = false, quality = 'high' }) {
  const root = new THREE.Group();
  root.name = 'haunted';
  const layout = combatLayout({ x: 0, z: -1.0, boss: 0.7 });
  const dais = { ...layout.boss, radius: 2.2 };
  const tex = createTextures(THREE);
  const lowQ = quality === 'low';
  const geos = [], mats = [], swaps = []; // swaps: [material, prop, textureName]; DUAL textures also carry their daylight painting (see addDual)
  const mixU = { value: 0 }; // 0 = night paintings, 1 = day paintings

  // toon steps: 4 bands, a pixel-art friendly light ramp
  const gradient = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255]), 4, 1, THREE.RGBAFormat);
  const setGradient = (g) => { const d = gradient.image.data; g.forEach((v, i) => { d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = Math.round(v * 255); }); gradient.needsUpdate = true; };
  gradient.magFilter = gradient.minFilter = THREE.NearestFilter; gradient.generateMipmaps = false;

  const track = (m) => { mats.push(m); return m; };
  const basic = (name, o = {}) => { const m = track(new THREE.MeshBasicMaterial(o)); if (name) swaps.push([m, 'map', name]); return m; };
  const mesh = (g, m, parent = root) => { geos.push(g); const o = new THREE.Mesh(g, m); parent.add(o); return o; };

  // ================= sky, moon =================
  // the dome is a small dithered gradient redrawn when the sky changes (look.js ramp); stars and clouds are layers (weather.js)
  const skyData = new Uint8Array(SP.SKY_W * SP.SKY_H * 4), skyTex = new THREE.DataTexture(skyData, SP.SKY_W, SP.SKY_H, THREE.RGBAFormat);
  skyTex.colorSpace = THREE.SRGBColorSpace; skyTex.magFilter = skyTex.minFilter = THREE.NearestFilter; skyTex.generateMipmaps = false; skyTex.wrapS = THREE.RepeatWrapping;
  const skyMat = track(new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false, depthWrite: false }));
  const sky = mesh(new THREE.SphereGeometry(70, 32, 16), skyMat); sky.renderOrder = -100; sky.frustumCulled = false;
  const sunTex = new THREE.CanvasTexture(toCanvas(SP.sun())); sunTex.magFilter = sunTex.minFilter = THREE.NearestFilter; sunTex.generateMipmaps = false; sunTex.colorSpace = THREE.SRGBColorSpace;
  // sun and moon sit beyond the skyline ring, so the hills and the tower wall cover them when they are low
  const moonMat = track(new THREE.SpriteMaterial({ map: tex.get('moon', 'dark'), fog: false, depthWrite: false, transparent: true }));
  const moon = new THREE.Sprite(moonMat); moon.scale.set(14, 14, 1); moon.renderOrder = -40; root.add(moon);
  const sunMat = track(new THREE.SpriteMaterial({ map: sunTex, fog: false, depthWrite: false, transparent: true }));
  const sun = new THREE.Sprite(sunMat); sun.scale.set(18, 18, 1); sun.renderOrder = -41; root.add(sun);
  moon.position.set(...dirFromCamera(0.157, 0.052));

  // weather layers: clouds, stars, rain, snow, ripples, puddles, lightning, snow on the stone
  const weather = createWeather(THREE, { root, renderer, gradient, reducedMotion, lowQ, geos, mats });

  // Far below the stepped edge of the courtyard the void melts into mist.
  const skirtMat = basic(null, { color: 0x2a2062, fog: false });
  const skirt = mesh(new THREE.PlaneGeometry(115, 115).rotateX(-Math.PI / 2), skirtMat);
  skirt.position.y = -1.5;

  // distant skyline: misty hills, dead trees and ruined spires all around
  const horizonMat = basic('horizon', { transparent: true, alphaTest: 0.5, fog: false, side: THREE.BackSide });
  const horizon = mesh(new THREE.CylinderGeometry(46, 46, 30, 64, 1, true), horizonMat); horizon.position.set(0, 11, CZ); horizon.renderOrder = -50;

  const { plinths, lamps, trees, candles: candleSpots, wallMat, floorMat, treeMat, ironMat, winMat, runeMat } =
    buildCourt(THREE, { root, geos, track, weather, layout, glow: tex.get('glow') });
  // soft dark backdrop behind the boss so a purple or ghostly boss reads against the glass
  const shadeMat = track(new THREE.SpriteMaterial({ color: 0x000000, transparent: true, depthWrite: false, fog: false, opacity: 0.6 })); swaps.push([shadeMat, 'map', 'glow']);
  const shade = new THREE.Sprite(shadeMat); shade.position.set(layout.boss.x * 0.8, 2.8, CZ - WR + 0.8); shade.scale.set(7.5, 8, 1); shade.renderOrder = 2; root.add(shade);
  const lights = lamps.map(([x, , z]) => {
    const light = new THREE.PointLight(0xffa83a, 14, 10, 1.6);
    light.position.set(x, 2.1, z + 0.2);
    root.add(light);
    return light;
  });

  // ================= flames + lamplight =================
  const flameMat = track(new THREE.PointsMaterial({ size: 0.34, transparent: true, alphaTest: 0.4, depthWrite: false, sizeAttenuation: true })); swaps.push([flameMat, 'map', 'flame0']);
  const flameG = new THREE.BufferGeometry(); geos.push(flameG);
  flameG.setAttribute('position', new THREE.Float32BufferAttribute(candleSpots.flatMap(([x, y, z, h]) => [x, y + h + 0.1, z]), 3));
  const flames = new THREE.Points(flameG, flameMat); flames.frustumCulled = false; root.add(flames);
  const haloMat = track(new THREE.PointsMaterial({ size: 1.3, color: 0xffa83a, transparent: true, opacity: 0.4, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, fog: false })); swaps.push([haloMat, 'map', 'glow']);
  const haloG = new THREE.BufferGeometry(); geos.push(haloG);
  haloG.setAttribute('position', new THREE.Float32BufferAttribute([...candleSpots.flatMap(([x, y, z, h]) => [x, y + h + 0.15, z]), ...lamps.flat()], 3));
  const halos = new THREE.Points(haloG, haloMat); halos.frustumCulled = false; root.add(halos);
  // ================= wisps (ghost fire) rising among the graves =================
  const nWisp = lowQ ? 10 : 22, wr = rng(77), wisp = [];
  for (let i = 0; i < nWisp; i++) { const g = i % 2 === 1 ? ['', Math.sin(i) * 4.4, dais.z + 1 + Math.cos(i * 1.7) * 3] : graves[i % graves.length]; wisp.push({ x: g[1] + (wr() - 0.5) * 2, z: g[2] + (wr() - 0.5) * 2, ph: wr() * 10, sp: 0.18 + wr() * 0.18, sw: 0.2 + wr() * 0.4 }); }
  const wispG = new THREE.BufferGeometry(); geos.push(wispG);
  const wispPos = new Float32Array(nWisp * 3), wispCol = new Float32Array(nWisp * 3);
  wispG.setAttribute('position', new THREE.BufferAttribute(wispPos, 3)); wispG.setAttribute('color', new THREE.BufferAttribute(wispCol, 3));
  const wispMat = track(new THREE.PointsMaterial({ size: 1.0, vertexColors: true, transparent: true, alphaTest: 0.05, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, fog: false })); swaps.push([wispMat, 'map', 'wispA']);
  const wisps = new THREE.Points(wispG, wispMat); wisps.frustumCulled = false; root.add(wisps);

  // dust motes
  const nMote = lowQ ? 30 : 70, mr = rng(3), motes = [];
  for (let i = 0; i < nMote; i++) motes.push({ x: (mr() - 0.5) * 18, y: mr() * 6, z: -9 + mr() * 14, ph: mr() * 6.28, sp: 0.05 + mr() * 0.1 });
  const moteG = new THREE.BufferGeometry(); geos.push(moteG);
  const motePos = new Float32Array(nMote * 3); moteG.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
  const moteMat = track(new THREE.PointsMaterial({ size: 0.07, color: 0xc8b8ff, transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true }));
  const moteObj = new THREE.Points(moteG, moteMat); moteObj.frustumCulled = false; root.add(moteObj);

  // ================= bats =================
  const batMats = [track(new THREE.SpriteMaterial({ fog: false })), track(new THREE.SpriteMaterial({ fog: false }))];
  swaps.push([batMats[0], 'map', 'batA'], [batMats[1], 'map', 'batB']);
  const bats = [[-5.4, 4.9, -7, 2.3, 0.38, 0], [5.6, 3.9, -8, 2.0, 0.31, 2.4]].map(([cx, cy, cz, rr, sp, ph], i) => {
    const s = new THREE.Sprite(batMats[0]); s.scale.set(0.8, 0.5, 1); root.add(s); return { s, cx, cy, cz, rr, sp, ph, i };
  });

  // ================= fog layers, light shafts, window halo =================
  // the first four drift all the time; the last three only thicken the mist in fog weather
  const fogLayers = [['fog1', 0.1, 5, 0.02, 0.003, 0], ['fog2', 0.35, 6, -0.015, 0.006, 0], ['fog3', 0.7, 7, 0.01, -0.004, 0], ['fog1', 1.2, 8, -0.008, 0.005, 0],
    ['fog2', 1.9, 6, 0.012, -0.004, 0.9], ['fog3', 2.7, 5, -0.01, 0.005, 0.75], ['fog1', 3.6, 6, 0.008, 0.003, 0.6]].map(([name, y, rep, vx, vz, only], i) => {
    const t = tex.get(name, 'dark').clone(); t.needsUpdate = true; t.repeat.set(rep, rep);
    const m = track(new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, opacity: 0.3, side: THREE.DoubleSide }));
    const g = new THREE.PlaneGeometry(30, 30); g.rotateX(-Math.PI / 2);
    const o = mesh(g, m); o.position.set(0, y, CZ); o.renderOrder = 4 + i; return { m, t, vx, vz, o, only };
  });
  const beamMats = [];
  for (const [xt, xb, wt, col] of [[-0.9, -2.6, 1.0, 0x6af0b0], [0.2, 0.4, 1.8, 0xb08cff], [1.1, 2.9, 1.1, 0x9a70ff]]) {
    const m = track(new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.2, side: THREE.DoubleSide, color: col, fog: false })); swaps.push([m, 'map', 'beam']); beamMats.push(m);
    const zt = CZ - WR + 0.9, zb = dais.z + 2.4, yt = 6.0, yb = 0.2, wb = wt * 2.2, g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([xt - wt, yt, zt, xt + wt, yt, zt, xb + wb, yb, zb, xt - wt, yt, zt, xb + wb, yb, zb, xb - wb, yb, zb], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0, 0], 2));
    g.computeVertexNormals(); mesh(g, m).renderOrder = 6;
  }
  const haloWin = new THREE.Sprite(track(new THREE.SpriteMaterial({ color: 0x9a70ff, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }))); swaps.push([haloWin.material, 'map', 'glow']);
  haloWin.position.set(0, 5.0, CZ - WR + 1.2); haloWin.scale.set(11, 13, 1); root.add(haloWin);

  // ================= lights =================
  const hemi = new THREE.HemisphereLight(0xffffff, 0x000000, 1); root.add(hemi);
  const key = new THREE.DirectionalLight(0xffffff, 1); key.position.set(-5, 10, 9); root.add(key);
  const rim = new THREE.DirectionalLight(0xffffff, 1); rim.position.set(7, 6, -10); root.add(rim);
  const winLight = new THREE.PointLight(0x9a70ff, 30, 16, 1.5); winLight.position.set(0, 4.2, CZ - WR + 2); root.add(winLight);
  const stageLight = new THREE.PointLight(0xffc890, 34, 13, 1.3); stageLight.position.set(-1.5, 4.2, 3.2); root.add(stageLight);
  const daisLight = new THREE.PointLight(0x58f0a4, 8, 7, 1.6); daisLight.position.set(dais.x, 1.6, dais.z + 1); root.add(daisLight);

  const fog = new THREE.FogExp2(0x2a2062, 0.028);
  const prevFog = scene?.fog ?? null;

  // ================= textures: night and day paintings blended in the shader =================
  // (a material with a DUAL texture keeps the night painting in `map` and gets the day painting as tMap2)
  const addDual = (m, name) => {
    const u = { tMap2: { value: tex.get(name, 'light') }, uMix: mixU };
    m.onBeforeCompile = (sh) => { Object.assign(sh.uniforms, u); sh.fragmentShader = 'uniform sampler2D tMap2;\nuniform float uMix;\n' + sh.fragmentShader.replace('#include <map_fragment>', MAP_FRAG); };
    m.customProgramCacheKey = () => 'haunted-dual';
  };
  for (const [m, prop, name] of swaps) { m[prop] = tex.get(name, 'dark'); if (DUAL.has(name)) addDual(m, name); }
  for (const g of graves) weather.addGrave(g[0], g[1], g[2], g[4]);
  weather.finish();

  // ================= the sky: eased state -> look -> everything =================
  // st is what is on screen, tg what setSky asked for; the weather amounts, daylight and dawn/dusk lean ease toward it.
  const st = { d: 0, e: 0.5, cloud: 0.12, rain: 0, snow: 0, fog: 0, storm: 0, wet: 0, acc: 0 }, tg = { ...st };
  let look = null, dirty = true, skyGiven = false, lastT = 0, flameFrame = -1, winBase = 22, lastFlash = -1, skyKey = '';
  const lerp3 = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  const BOLT_SKY = [196, 180, 255];
  const baked = { night: [42, 32, 98], day: [180, 166, 192] }; // the mist painted into the skyline texture's foot

  const sunSpot = (d, e) => { // camera-relative direction: rises right of the tower at dawn, sets further right at dusk, high at noon
    const lowAz = 0.3 - 0.1 * e, k = d < 0.35 ? d / 0.35 : (d - 0.35) / 0.65;
    return d < 0.35 ? [lowAz, -0.2 + 0.14 * k] : [lowAz + (0.2 - lowAz) * k, -0.06 + 0.165 * k];
  };

  const white = new THREE.Color(0xffffff);
  const applyLook = (fl) => {
    const l = look;
    mixU.value = clamp((st.d - 0.2) / 0.7);
    fog.color.setHex(hex(l.fog)); fog.density = l.fogD;
    if (scene?.background?.isColor) scene.background.setHex(hex(l.fog));
    skirtMat.color.setHex(hex(l.fog));
    const mid = [baked.night[0] + (baked.day[0] - baked.night[0]) * mixU.value, baked.night[1] + (baked.day[1] - baked.night[1]) * mixU.value, baked.night[2] + (baked.day[2] - baked.night[2]) * mixU.value];
    horizonMat.color.setRGB(clamp(l.fog[0] / mid[0], 0.3, 1.8), clamp(l.fog[1] / mid[1], 0.3, 1.8), clamp(l.fog[2] / mid[2], 0.3, 1.8));
    setGradient(l.grad);
    hemi.color.setHex(hex(lerp3(l.hemiSky, BOLT_SKY, fl * 0.6))); hemi.groundColor.setHex(hex(l.hemiGnd)); hemi.intensity = l.hemiI + fl * 1.6;
    key.color.setHex(hex(lerp3(l.key, BOLT_SKY, fl * 0.7))); key.intensity = l.keyI + fl * 1.4; rim.color.setHex(hex(l.rim)); rim.intensity = l.rimI;
    winLight.color.setHex(hex(l.win)); winBase = l.winI + fl * 240;
    stageLight.color.setHex(hex(l.stage)); stageLight.intensity = l.stageI; daisLight.intensity = l.daisI + fl * 6;
    wallMat.color.setHex(hex(l.wall)); shadeMat.opacity = l.shade; shadeMat.color.setHex(hex(l.shadeCol));
    winMat.color.setScalar(l.glass + fl * 1.5); haloWin.material.opacity = l.halo + fl * 0.6; haloWin.visible = haloWin.material.opacity > 0.005;
    for (const m of beamMats) { m.opacity = l.beams + fl * 0.12; m.visible = m.opacity > 0.004; }
    treeMat.color.setHex(hex(l.tree)).lerp(white, 0.48); ironMat.color.setHex(hex(l.iron)).lerp(white, 0.58);
    wisps.visible = l.wisp > 0.02; wispMat.opacity = l.wisp;
    moteMat.color.setHex(hex(l.mote)); moteMat.opacity = l.moteOp;
    lights.forEach((lt) => { lt.userData.base = l.lantern; });
    { const dry = 1 - 0.2 * Math.min(1, st.wet); floorMat.color.setRGB(l.ground[0] / 255 * dry, l.ground[1] / 255 * dry, l.ground[2] / 255 * dry); }
    // sun and moon
    const [saz, sel] = sunSpot(st.d, st.e);
    sun.position.set(...dirFromCamera(saz, sel)); sunMat.opacity = l.sun; sunMat.color.setHex(hex(l.sunCol)); sun.visible = l.sun > 0.01;
    moonMat.opacity = l.moon; moonMat.color.setHex(hex(l.moonCol)); moon.visible = l.moon > 0.01;
    const bv = st.d < 0.7 && st.rain < 0.45 && st.snow < 0.5; for (const b of bats) b.s.visible = bv;
    // dome gradient (a lightning flash washes it)
    const ramp = fl > 0.01 ? l.ramp.map((c) => lerp3(c, BOLT_SKY, fl * (0.25 + 0.4 * (c === l.ramp[5] ? 1 : 0.5)))) : l.ramp, below = l.below;
    const k = [...ramp, ...below].map((c) => hex(c)).join(',');
    if (k !== skyKey) { skyKey = k; SP.paintSkyGradient(skyData, ramp, below); skyTex.needsUpdate = true; }
  };
  const compute = () => { look = weatherLook(timeLook(st.d, st.e), st); };

  const setSkyState = (sky, snap) => {
    const phase = ['night', 'dawn', 'day', 'dusk'].includes(sky?.phase) ? sky.phase : null;
    const dl = Number.isFinite(sky?.daylight) ? sky.daylight : { night: 0, dawn: 0.45, day: 1, dusk: 0.4 }[phase ?? 'night'];
    tg.d = clamp(dl); if (phase === 'dawn') tg.e = 1; else if (phase === 'dusk') tg.e = 0;
    Object.assign(tg, weatherTargets(WEATHER_KINDS.includes(sky?.weather) ? sky.weather : 'clear', sky?.intensity));
    if (snap) { Object.assign(st, tg); st.wet = tg.rain > 0.15 ? 0.6 + 0.4 * tg.rain : 0; st.acc = tg.snow > 0.15 ? Math.min(1, 0.55 + tg.snow * 0.5) : 0; }
    dirty = true;
    if (snap) { compute(); applyLook(0); dirty = false; lastFlash = 0; }
  };

  // ================= api =================
  const api = {
    root, fog,
    get background() { return look ? hex(look.fog) : 0x2a2062; },
    stage: {
      players: layout.players, plinths,  // the scene mutates players[i] and moves plinths[i] (a Group at the plinth's centre on the ground) when it knows where each player is
      boss: layout.boss, pad: dais.radius + 0.05,
      // the raid (combat.js raidSeats): off the dais, inside the wall's ledge, round the graves
      raid: {
        min: dais.radius + 0.8, max: WR + 1.5,
        fits: (x, z) => Math.hypot(x, z - CZ) <= WR - 1.35, // inside the wall and its foot ledge
        obstacles: [
          ...graves.map(([, x, z, , s]) => ({ x, z, r: 0.95 * s })),
          // Allow 0.35 units beyond the overhangs at head height.
          ...lanternSpots.map(([x, z]) => ({ x, z, r: 1.1 })),
          ...trees.map(([x, , z, , s]) => ({ x, z, r: 1.7 * s + 0.35 })),
        ],
      },
      camera: { target: { x: 0, y: 1.9, z: layout.boss.z }, distance: 15, minDistance: 8, maxDistance: 21, minPolar: 0.7, maxPolar: 1.44, minAzimuth: -1.15, maxAzimuth: 1.15, polar: 1.0 },
    },
    // sky = { phase, daylight, weather, intensity } (docs/ranked-game.md "Sky"); the first call snaps, later ones blend
    setSky(sky) { setSkyState(sky, !skyGiven); skyGiven = true; },
    // fallback: dark = night, light = day
    setColorScheme(next) { const light = next === 'light'; setSkyState({ phase: light ? 'day' : 'night', daylight: light ? 1 : 0, weather: 'clear', intensity: 0 }, !skyGiven); },
    strike(hold) { weather.strike(hold); },
    flash() { return weather.flash(); }, // dev: the current lightning flash level 0..1 // dev: trigger a lightning flash now
    update(dt, t) { lastT = t; step(dt, t); },
    dispose() {
      root.traverse(o => { if (o.isInstancedMesh) o.dispose(); });
      for (const g of new Set(geos)) g.dispose();
      for (const m of new Set(mats)) m.dispose();
      for (const f of fogLayers) f.t.dispose();
      weather.dispose(); skyTex.dispose(); sunTex.dispose(); gradient.dispose(); tex.dispose();
      if (scene && scene.fog === fog) scene.fog = prevFog;
      root.removeFromParent();
    },
  };
  const step = (dt, tIn) => {
    const t = reducedMotion || !Number.isFinite(tIn) ? 0 : tIn;
    // ease the sky state toward what setSky asked for
    let moved = false;
    const go = (key, rate) => { const n = ease(st[key], tg[key], dt, rate); if (n !== st[key]) { st[key] = n; moved = true; } };
    go('d', 0.9); go('e', 0.9); for (const k of ['cloud', 'rain', 'snow', 'fog', 'storm']) go(k, 1.1);
    st.wet = clamp(st.wet + dt * (tg.rain > 0.15 ? 0.12 : -0.008)); st.acc = clamp(st.acc + dt * (tg.snow > 0.15 ? 0.03 * tg.snow : tg.rain > 0.15 ? -0.05 : -0.006));
    if (moved || dirty || !look) { compute(); dirty = false; lastFlash = -1; }
    weather.update(dt, tIn, st, look);
    const fl = weather.flash();
    if (fl !== lastFlash || moved) { lastFlash = fl; applyLook(fl); }
    for (const f of fogLayers) f.m.color.setHex(hex(look.tint));
    fogLayers.forEach((f, i) => { f.m.opacity = f.only ? 0.5 * st.fog * f.only : look.fogOp * (i === 3 ? 0.7 : 1); f.o.visible = f.m.opacity > 0.01; });
    // candle + lantern flicker
    const ff = reducedMotion ? 0 : ((Math.floor(t * 8) % 2) + 2) % 2;
    if (ff !== flameFrame) { flameFrame = ff; flameMat.map = tex.get('flame' + ff, 'dark'); flameMat.needsUpdate = true; wispMat.map = tex.get(ff ? 'wispB' : 'wispA', 'dark'); wispMat.needsUpdate = true; }
    lights.forEach((l, i) => { const b = l.userData.base ?? look.lantern; l.intensity = b * (1 + (reducedMotion ? 0 : 0.12 * Math.sin(t * 9 + i * 2) + 0.07 * Math.sin(t * 23 + i))); });
    haloMat.opacity = 0.4 + (reducedMotion ? 0 : 0.06 * Math.sin(t * 7));
    // rune pulse and window shimmer
    runeMat.color.setScalar(reducedMotion ? 0.85 : 0.7 + 0.25 * Math.sin(t * 1.6));
    winLight.intensity = reducedMotion ? winBase : winBase * (0.92 + 0.08 * Math.sin(t * 1.3));
    if (!reducedMotion) for (const f of fogLayers) { f.t.offset.x = (t * f.vx) % 1; f.t.offset.y = (t * f.vz) % 1; }
    // wisps
    for (let i = 0; i < nWisp; i++) {
      const w = wisp[i], life = ((t * w.sp + w.ph) % 1 + 1) % 1, fade = Math.sin(life * Math.PI);
      wispPos[i * 3] = w.x + Math.sin(t * 0.7 + w.ph) * w.sw; wispPos[i * 3 + 1] = 0.3 + life * 2.8; wispPos[i * 3 + 2] = w.z + Math.cos(t * 0.5 + w.ph) * w.sw;
      const f = reducedMotion ? 0.8 : fade; wispCol[i * 3] = f * 0.4; wispCol[i * 3 + 1] = f * 1.1; wispCol[i * 3 + 2] = f * 0.6;
    }
    wispG.attributes.position.needsUpdate = true; wispG.attributes.color.needsUpdate = true;
    for (let i = 0; i < nMote; i++) { const m = motes[i]; motePos[i * 3] = m.x + Math.sin(t * m.sp * 4 + m.ph) * 0.6; motePos[i * 3 + 1] = (m.y + t * m.sp) % 6; motePos[i * 3 + 2] = m.z + Math.cos(t * m.sp * 3 + m.ph) * 0.5; }
    moteG.attributes.position.needsUpdate = true;
    // bats
    for (const b of bats) {
      const a = t * b.sp + b.ph, x = b.cx + Math.cos(a) * b.rr, z = b.cz + Math.sin(a) * b.rr * 0.6;
      b.s.position.set(x, b.cy + Math.sin(a * 2.3) * 0.35, z);
      b.s.scale.x = (Math.sign(-Math.sin(a)) || 1) * 0.8;
      b.s.material = batMats[reducedMotion ? 0 : ((Math.floor(t * 7 + b.i) % 2) + 2) % 2];
    }
  };

  // initial state: the fallback scheme, until setSky says otherwise
  if (scene) { scene.fog = fog; }
  setSkyState(colorScheme === 'light' ? { phase: 'day', daylight: 1 } : { phase: 'night', daylight: 0 }, true);
  void lastT;
  return api;
}
