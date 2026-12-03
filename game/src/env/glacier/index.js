// Frozen peak (glacier): the 3D diorama for the Jan-Mar season. A snow-covered ice-floe plate with a three-step podium
// and the boss dais, backed by a frozen waterfall cliff, frosted pines, ice crystals, faceted peaks, falling snow, and
// a sky that follows the clock and the weather: setSky({ phase, daylight, weather, intensity }) blends night (stars, moon,
// an aurora on clear nights), a rosy dawn, a bright cold day and a violet dusk by daylight (look.js), then adds the weather
// its own way: heavy snowfall and blown snow, sleet for rain, white-out fog, blizzard storms with sheet lightning
// (weather.js, fx.js). setColorScheme('dark'|'light') stays as the fallback: night / day.
// Pixel textures are baked with src/pixel/engine.js.
import { PAL } from './palette.js';
import { bakeTextures } from './textures.js';
import { createSky } from './sky.js';
import { createSnow, createGlints } from './fx.js';
import { createWeather } from './weather.js';
import { timeLook, weatherLook, weatherTargets, flakeAmount, hex, clamp, ease, WEATHERS } from './look.js';
import { rng, flat, jitter, boxUV, hull, transform, hash3 } from './geometry.js';
import { PLATE_R, groundY, terrain, peak, pineGeometry, crystalGeometry, boulderGeometry, driftGeometry, podiumGeometry } from './shapes.js';
import { combatLayout, PLINTH } from '../combat.js';

// Stage layout (world units, y = 0 is the plate top; the camera looks from +z). Combat stage (src/env/combat.js): the boss stands on its rune pedestal
// at the middle of the plate and the heroes' rank plinths on a ring round it (the scene moves them: stage.plinths). Nothing else stands within about
// 5.8 units of the middle (the plate is 7.4 across to its edge).
const PED = { r: 1.25, h: 0.6, stepR: 1.55, stepH: 0.25 }; // the boss's pedestal: a low stone step and the round rune platform
const LAYOUT = combatLayout({ x: 0, z: 0, boss: PED.h });
const PLINTHS = LAYOUT.plinths; // 1st, 2nd, 3rd: centre x and z, top height h
const BOSS = LAYOUT.boss;

// textures are baked in a night and a day painting: materials keep the night one in `map` and get the day one as tMap2,
// blended in the shader by the daylight (see addDual)
const MAP_FRAG = `#ifdef USE_MAP
  vec4 sampledDiffuseColor = mix( texture2D( map, vMapUv ), texture2D( tMap2, vMapUv ), uMix );
  diffuseColor *= sampledDiffuseColor;
#endif`;
const EM_FRAG = `#ifdef USE_EMISSIVEMAP
  vec4 emissiveColor = mix( texture2D( emissiveMap, vEmissiveMapUv ), texture2D( tEm2, vEmissiveMapUv ), uMix );
  totalEmissiveRadiance *= emissiveColor.rgb;
#endif`;

export function createEnvironment({ THREE, renderer, scene, camera, colorScheme = 'dark', reducedMotion = false, quality = 'high' }) {
  const low = quality === 'low';
  const root = new THREE.Group(); root.name = 'glacier';
  const tex = { dark: bakeTextures(THREE, 'dark'), light: bakeTextures(THREE, 'light') };
  const rep = (key, x, y) => { for (const s of ['dark', 'light']) tex[s][key].repeat.set(x, y); };
  rep('iceSide', 22, 0.5); rep('stone', 8, 1);
  const own = [];
  const keep = (o) => { own.push(o); return o; };

  const gradientMap = keep(new THREE.DataTexture(new Uint8Array([0, 118, 206]), 3, 1, THREE.RedFormat));
  gradientMap.minFilter = gradientMap.magFilter = THREE.NearestFilter; gradientMap.needsUpdate = true;

  // ----- materials: a toon material per texture; setColorScheme swaps the maps -----
  const swaps = []; // [material, mapKey, emissiveKey?]
  const mixU = { value: 0 }; // 0 = night paintings, 1 = day paintings
  const toon = (key, opts = {}, emKey) => {
    const m = keep(new THREE.MeshToonMaterial({ gradientMap, map: tex.dark[key], ...opts }));
    if (emKey) m.emissiveMap = tex.dark[emKey];
    swaps.push([m, key, emKey]); return m;
  };
  const toonArray = (keys) => keys.map((k) => (Array.isArray(k) ? toon(k[0], k[1]) : toon(k)));
  const inkMats = [];
  const ink = (opts = {}) => { const m = keep(new THREE.MeshBasicMaterial({ color: PAL.dark.ink, side: THREE.BackSide, ...opts })); inkMats.push(m); return m; };
  const sway = { value: new THREE.Vector2(0, reducedMotion ? 0 : 1) };
  const swayify = (m) => {
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uSway = sway;
      sh.vertexShader = 'uniform vec2 uSway;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float ph = instanceMatrix[3].x * 0.7 + instanceMatrix[3].z * 0.5;
        #else
          float ph = 0.0;
        #endif
        float hh = max(position.y, 0.0);
        transformed.x += sin(uSway.x * 0.9 + ph) * uSway.y * hh * hh * 0.022;
        transformed.z += cos(uSway.x * 0.7 + ph * 1.3) * uSway.y * hh * hh * 0.015;`);
    };
    m.customProgramCacheKey = () => 'glacier-sway';
    return m;
  };

  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), V = new THREE.Vector3(), S = new THREE.Vector3();
  const mat = (x, y, z, sx, sy, sz, ry = 0, rx = 0, rz = 0) => new THREE.Matrix4().compose(V.set(x, y, z), Q.setFromEuler(E.set(rx, ry, rz)), S.set(sx, sy, sz));
  const instanced = (geo, material, list, order = 0) => {
    const m = new THREE.InstancedMesh(geo, material, list.length);
    list.forEach((mm, i) => m.setMatrixAt(i, mm)); m.instanceMatrix.needsUpdate = true; m.frustumCulled = false; m.renderOrder = order;
    return m;
  };

  // ----- sky -----
  const sky = createSky(THREE, { camera, tex, reducedMotion });
  root.add(sky.root);

  // ----- lights -----
  const hemi = new THREE.HemisphereLight(0xffffff, 0xffffff, 1);
  const sun = new THREE.DirectionalLight(0xffffff, 1); sun.position.set(-5, 9, 7);
  const glow = new THREE.PointLight(0x4cc4ec, 0, 10, 2); glow.position.set(BOSS.x - 0.4, 2.6, BOSS.z + 1.6);
  root.add(hemi, sun, sun.target, glow);

  // ----- terrain -----
  const ground = new THREE.Mesh(keep(terrain(THREE)), toon('ground'));
  root.add(ground);

  // ----- the ice-floe plate -----
  const plateGeo = keep(new THREE.CylinderGeometry(PLATE_R, PLATE_R + 0.3, 0.55, 14, 1)); plateGeo.translate(0, -0.275, 0);
  const plate = new THREE.Mesh(plateGeo, [toon('iceSide'), toon('plateTop'), toon('plateTop')]);
  root.add(plate);

  // ----- rank plinths: ice-stone blocks, taller for a better place; the engraved numeral on the front faces the camera -----
  const outlineT = 0.04, plTop = toon('podTop'), plSide = toon('brick'), plInk = ink(), NUM = 0.5; // numeral height (9 x 11 px)
  const plinths = PLINTHS.map((p) => { const g = new THREE.Group(); g.position.set(p.x, 0, p.z); root.add(g); return g; }); // each at its centre on the ground; the scene moves them
  PLINTHS.forEach((p, i) => {
    const g = keep(podiumGeometry(THREE, PLINTH.w, p.h, PLINTH.d));
    const mesh = new THREE.Mesh(g, [plSide, plSide, plTop, plSide, plSide, plSide]);
    const out = new THREE.Mesh(keep(hull(THREE, g, outlineT)), plInk);
    const num = new THREE.Mesh(keep(new THREE.PlaneGeometry(NUM * 9 / 11, NUM)), toon('digits' + i, { alphaTest: 0.5, emissive: 0xffffff, emissiveIntensity: 0.55 }, 'digits' + i));
    num.position.set(0, Math.max(NUM / 2 + 0.04, p.h - 0.2 - NUM / 2), PLINTH.d / 2 + 0.002);
    plinths[i].add(mesh, out, num);
  });

  // ----- the boss dais: a stone step and a round rune platform -----
  const sideV = (g, k) => { const n = g.attributes.normal, uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) if (Math.abs(n.getY(i)) < 0.5) uv.setY(i, 1 - (1 - uv.getY(i)) * k); return g; };
  const stepGeo = keep(sideV(new THREE.CylinderGeometry(PED.stepR, PED.stepR + 0.12, PED.stepH + 0.3, 10, 1), (PED.stepH + 0.3) * 0.625)); stepGeo.translate(0, (PED.stepH - 0.3) / 2, 0);
  const daisGeo = keep(sideV(new THREE.CylinderGeometry(PED.r, PED.r + 0.1, PED.h + 0.3, 10, 1), (PED.h + 0.3) * 0.625)); daisGeo.translate(0, (PED.h - 0.3) / 2, 0);
  const daisTop = toon('daisTop', { emissive: 0xffffff }, 'daisGlow');
  const step = new THREE.Mesh(stepGeo, [toon('stone'), toon('ground'), toon('stone')]);
  const dais = new THREE.Mesh(daisGeo, [toon('stone'), daisTop, toon('stone')]);
  const daisOut = new THREE.Mesh(keep(hull(THREE, daisGeo, outlineT * 1.4)), ink());
  for (const m of [step, dais, daisOut]) m.position.set(BOSS.x, 0, BOSS.z);
  root.add(step, dais, daisOut);

  // ----- behind the boss: snow-capped rock hills and the frozen waterfall leaning on them -----
  const hillGeo = keep(mergeAll(THREE, [
    [0.5, -16.5, 9.5, 5.2, 11], [-10.5, -12.8, 6.4, 3.8, 12], [10.2, -13.2, 7, 4.4, 13], [-18, -9, 7.5, 4.6, 14], [18.5, -8, 7.5, 5.2, 15],
  ].map(([x, z, r, h, seed]) => { const g = peak(THREE, { x, z, r, h, sides: 6, rings: 4, seed, lean: 0.06, base: -2, vScale: 0.82 }); const uv = g.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setX(k, uv.getX(k) * 2); return g; })));
  root.add(new THREE.Mesh(hillGeo, toon('mountain')));
  const fallMat = toon('icefall', { emissive: 0xffffff, alphaTest: 0.5 }, 'icefall');
  const fall = new THREE.Mesh(keep(new THREE.PlaneGeometry(64 * 0.075, 72 * 0.075)), fallMat); fall.position.set(-4.4, 72 * 0.075 / 2 - 0.35, -8.6); fall.rotation.x = -0.1;
  root.add(fall);
  const fall2 = new THREE.Mesh(fall.geometry, fallMat); fall2.position.set(5.9, 72 * 0.075 * 0.72 / 2 - 0.35, -8.9); fall2.scale.set(-0.72, 0.72, 1); fall2.rotation.x = -0.1;
  root.add(fall2);

  // ----- mountains: a hazy far range and a nearer, crisper one (one merged mesh each) -----
  const mountainRing = (n, R0, R1, h0, h1, r0, r1, seed, uRep) => {
    const r = rng(seed), parts = [];
    for (let i = 0; i < n; i++) {
      const a = (i + (r() - 0.5) * 0.7) / n * Math.PI * 2, R = R0 + r() * (R1 - R0), back = 0.5 + 0.5 * Math.cos(a);
      const g = peak(THREE, { x: Math.sin(a) * R, z: -Math.cos(a) * R, r: r0 + r() * (r1 - r0), h: h0 + (h1 - h0) * (0.35 * r() + 0.65 * back * (0.6 + 0.4 * r())), sides: 6 + Math.floor(r() * 3), seed: seed + i, lean: (r() - 0.5) * 0.3 });
      const uv = g.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setX(k, uv.getX(k) * uRep / 2);
      parts.push(g);
    }
    const geo = keep(mergeAll(THREE, parts)); return new THREE.Mesh(geo, toon('mountain'));
  };
  root.add(mountainRing(18, 56, 68, 5.5, 10.5, 13, 19, 100, 4), mountainRing(13, 38, 48, 2.6, 5, 8, 13, 200, 3));

  // ----- blob shadows under props (one instanced decal mesh) -----
  const shadowList = [];
  const shade = (x, y, z, w, d) => shadowList.push(mat(x + w * 0.08, y, z - d * 0.06, w, d, 1, 0, -Math.PI / 2, 0));
  const shadowMat = keep(new THREE.MeshBasicMaterial({ map: tex.dark.shadow, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  swaps.push([shadowMat, 'shadow']);
  const flatY = (x, z) => (Math.hypot(x, z) < PLATE_R - 0.2 ? 0.03 : groundY(x, z) + 0.12);

  // ----- pines (instanced, swaying) with ink outlines: near the sides, a band behind the hills, a far forest on the foothills -----
  const pineGeo = keep(pineGeometry(THREE)), pineList = [], rp = rng(55);
  // a prop at (x, z) with half-width ext stays inside the default frame (16:9, camera ~13 units in front of the stage)
  const CX = 0; // the default camera looks at x = CX
  const fit = (x, z, ext) => { const L = 0.55 * (13.4 - z) - ext; return x < CX ? Math.max(x, CX - L) : Math.min(x, CX + L); };
  // reject anything that would straddle the left/right frame edge of the default view (props beyond it are fine)
  const straddles = (x, z, ext) => { const L = 0.55 * (13.4 - z); return Math.abs(Math.abs(x - CX) - L) < ext; };
  const addPine = (x, z, s) => { if (straddles(x, z, 1.3 * s + 0.6)) return; pineList.push(mat(x, groundY(x, z) - 0.05, z, s * (0.9 + rp() * 0.25), s, s * (0.9 + rp() * 0.25), rp() * 6.28)); shade(x, flatY(x, z), z, 2.3 * s, 1.5 * s); };
  const nSide = low ? 10 : 22, nBack = low ? 8 : 22, nFar = low ? 14 : 44;
  for (let n = 0; n < nSide; n++) { // framing pines: tall ones just outside the stage, smaller ones further back
    const sd = n % 2 ? 1 : -1, z = -4 - rp() * 11, s = z > -8 ? 1.3 + rp() * 0.8 : 1.1 + rp() * 1.1, x = fit(sd * (6.4 + rp() * 5) + CX * 0.5, z, 1.3 * s + 0.6);
    if (Math.hypot(x, z) < 9.2) { n--; continue; } addPine(x, z, s);
  }
  for (let n = 0; n < nBack; n++) { const x = (rp() - 0.5) * 40, z = -30 + rp() * 14; addPine(x, z, 1.2 + rp() * 1.4); }
  for (let n = 0; n < nFar; n++) { const a = (rp() - 0.5) * 3.8, rr = 24 + rp() * 18, x = Math.sin(a) * rr, z = -Math.cos(a) * rr; addPine(x, z, 1.3 + rp() * 1.3); }
  const pineMat = swayify(toon('pine')), pineInk = swayify(ink());
  root.add(instanced(pineGeo, pineMat, pineList));
  if (!low) root.add(instanced(keep(hull(THREE, pineGeo, 0.07)), pineInk, pineList));

  // ----- crystals (instanced, glowing) -----
  const crGeo = keep(crystalGeometry(THREE)), crList = [], glints = [], crystalSpots = []; // crystalSpots: where the raid may not stand
  const cluster = (cx0, cz, items, onPlate = true) => {
    const cx = fit(cx0, cz, 1.5);
    crystalSpots.push({ x: cx, z: cz, r: 0.6 + Math.max(...items.map(([dx, dz, , w]) => Math.hypot(dx, dz) + w)) });
    const base = onPlate ? 0 : groundY(cx, cz);
    for (const [dx, dz, h, w, tilt] of items) {
      const x = cx + dx, z = cz + dz, ry = hash3(x, z, 1) * 6.28;
      crList.push(mat(x, base - 0.04, z, w / 0.5, h / 1.55, w / 0.5, ry, tilt * 0.7, tilt));
      shade(x, flatY(x, z), z, w * 3.6, w * 2.4);
      glints.push({ x: x - Math.sin(tilt) * h * 0.95, y: base + h * 0.97, z: z + Math.sin(tilt * 0.7) * h * 0.3, big: true });
    }
  };
  cluster(4.5, -6.4, [[0, 0, 2.1, 0.46, 0.12], [0.62, 0.34, 1.35, 0.34, -0.2], [-0.52, 0.4, 0.95, 0.28, 0.25]]);
  cluster(-5.1, -6.2, [[0, 0, 1.7, 0.4, -0.1], [-0.55, 0.3, 1.0, 0.3, 0.22], [0.5, 0.35, 0.8, 0.26, -0.2]]);
  cluster(-7.2, -7.4, [[0, 0, 2.7, 0.55, 0.06], [0.7, 0.2, 1.8, 0.42, -0.16], [-0.7, 0.3, 1.2, 0.34, 0.22]], false);
    cluster(-4.9, 5.2, [[0, 0, 0.42, 0.12, 0.2], [0.25, 0.1, 0.28, 0.09, -0.3]]);
  cluster(4.3, 5.4, [[0, 0, 0.5, 0.14, -0.15], [-0.22, 0.08, 0.3, 0.1, 0.3], [0.2, 0.12, 0.22, 0.08, 0.1]]);
  cluster(-6.0, 4.2, [[0, 0, 0.36, 0.11, 0.1]]);
  cluster(-6.5, 1.9, [[0, 0, 1.0, 0.28, 0.14], [0.38, 0.2, 0.6, 0.22, -0.2]]);
  cluster(6.6, -2.4, [[0, 0, 1.2, 0.32, -0.12], [-0.42, 0.25, 0.75, 0.24, 0.2], [0.35, 0.3, 0.55, 0.2, -0.25]]);
  cluster(-7.6, -3.4, [[0, 0, 2.2, 0.46, 0.1], [0.7, 0.3, 1.4, 0.36, -0.2], [-0.6, 0.2, 0.9, 0.28, 0.2]], false);
  cluster(7.8, -4.6, [[0, 0, 2.6, 0.5, -0.08], [-0.8, 0.2, 1.5, 0.36, 0.2], [0.7, 0.4, 1.1, 0.3, -0.22]], false);
  // right-hand counterweight to the waterfall: a tall frozen spire cluster
  cluster(5.6, -8.6, [[0, 0, 4.4, 0.85, -0.05], [-1.0, 0.5, 3.0, 0.68, 0.14], [1.0, 0.6, 2.4, 0.6, -0.16], [0.2, 1.0, 1.5, 0.45, 0.08]], false);
  const crMat = toon('crystal', { emissive: 0xffffff, emissiveIntensity: 0.6 }, 'crystal');
  root.add(instanced(crGeo, crMat, crList));
  if (!low) root.add(instanced(keep(hull(THREE, crGeo, 0.1)), ink(), crList));

  // ----- boulders, a cairn and snowdrifts -----
  const rockList = [], capList = [];
  const boulder = (x0, z, s, ry = 0, y0) => {
    const x = y0 === undefined ? fit(x0, z, s + 0.4) : x0;
    const y = (y0 ?? (Math.hypot(x, z) < PLATE_R ? 0 : groundY(x, z))) + s * 0.35;
    shade(x, flatY(x, z), z, s * 3, s * 2.1);
    rockList.push(mat(x, y, z, s, s * 0.8, s * 0.95, ry)); capList.push(mat(x, y + s * 0.5, z, s * 0.82, s * 0.38, s * 0.78, ry));
  };
  boulder(-6.1, -2.2, 0.6, 0.4); boulder(6.0, -3.6, 0.7, 1.2); boulder(-6.2, 3.4, 0.45, 2.1); boulder(5.7, 3.0, 0.4, 0.7);
  boulder(-6.3, -5.4, 1.1, 0.3); boulder(6.9, -5.8, 0.95, 1.4); boulder(-9.4, -9.5, 1.9, 2.4); boulder(10.2, -9, 1.7, 1.0);
  boulder(6.7, 1.7, 0.46, 0.2); boulder(6.8, 1.75, 0.33, 1.5, 0.62); boulder(6.72, 1.72, 0.2, 0.4, 1.0);
  const rockGeo = keep(boulderGeometry(THREE, 5)), capGeo = keep(boulderGeometry(THREE, 6));
  root.add(instanced(rockGeo, toon('rock'), rockList), instanced(capGeo, toon('snowSmall'), capList));
  if (!low) root.add(instanced(keep(hull(THREE, rockGeo, 0.06)), ink(), rockList));
  const driftList = [], rd = rng(8);
  for (let i = 0; i < 30; i++) {
    const a = (i + (rd() - 0.5) * 0.5) / 30 * Math.PI * 2, rr = PLATE_R + 0.45 + rd() * 0.5, front = Math.max(0, Math.cos(a)) * (Math.abs(Math.sin(a)) < 0.6 ? 1 : 0.4);
    const sc = (1.0 + rd() * 1.1) * (1 - front * 0.45);
    if (straddles(Math.sin(a) * rr, Math.cos(a) * rr, sc * 1.4 + 0.3)) continue;
    driftList.push(mat(Math.sin(a) * rr, -0.58, Math.cos(a) * rr, sc, (0.5 + rd() * 0.35) * (1 - front * 0.4), sc * (0.7 + rd() * 0.5), a));
  }
  for (const [x, z, sc] of [[-5.9, -8.3, 1.5], [-4.4, -8.5, 1.7], [-2.9, -8.3, 1.4]]) driftList.push(mat(x, -0.42, z, sc, 0.5, sc * 0.6, x));
  for (const [x0, z, sc, ry] of [[-2.4, 6.4, 0.8, 0.4], [3.6, 6.4, 0.8, 1.1], [-6.0, 2.0, 0.6, 2.0], [-6.4, -0.5, 0.55, 1.4], [6.0, -1.8, 0.6, 2.4], [0.4, 6.7, 0.6, 0.9], [-4.8, 4.8, 0.6, 2.2], [-4.9, 4.1, 0.3, 0.6], [4.9, 4.2, 0.32, 2.0]]) driftList.push(mat(fit(x0, z, sc + 0.2), -0.04, z, sc, sc > 0.5 ? 0.3 : 0.17, sc * 0.6, ry));
  root.add(instanced(keep(driftGeometry(THREE, 9)), toon('snowSmall'), driftList));

  root.add(instanced(keep(new THREE.PlaneGeometry(1, 1)), shadowMat, shadowList, 5));

  // ----- ambient effects -----
  const uT = { value: reducedMotion ? 14 : 0 }, uPx = { value: Math.min(2, globalThis.devicePixelRatio || 1) };
  const FLAKES = low ? 1400 : 3600;
  const snow = createSnow(THREE, { count: FLAKES, uT, uPx });
  const gl = [...glints];
  const rg = rng(31);
  for (let i = 0; i < 26; i++) { const a = rg() * 6.28, rr = Math.sqrt(rg()) * (PLATE_R - 0.5); gl.push({ x: Math.sin(a) * rr, y: 0.03, z: Math.cos(a) * rr, big: false }); }
  const glint = createGlints(THREE, { points: gl, uT, uPx });
  root.add(snow.object, glint.object);
  const weather = createWeather(THREE, { root, renderer, reducedMotion, low });

  // ----- textures: night and day paintings blended in the shader -----
  const addDual = (m, key, emKey) => {
    const u = { tMap2: { value: tex.light[key] }, tEm2: { value: emKey ? tex.light[emKey] : null }, uMix: mixU }, prev = m.onBeforeCompile;
    m.onBeforeCompile = (sh, r) => {
      prev.call(m, sh, r); Object.assign(sh.uniforms, u);
      sh.fragmentShader = 'uniform sampler2D tMap2;\nuniform sampler2D tEm2;\nuniform float uMix;\n' + sh.fragmentShader.replace('#include <map_fragment>', MAP_FRAG).replace('#include <emissivemap_fragment>', EM_FRAG);
    };
    const pk = m.customProgramCacheKey; m.customProgramCacheKey = () => pk.call(m) + '-dual';
  };
  for (const [m, key, em] of swaps) addDual(m, key, em);

  // ----- the sky: eased state -> look -> everything -----
  // st is what is on screen, tg what setSky asked for; daylight, the dawn/dusk lean and the weather amounts ease toward it.
  const fog = new THREE.Fog(PAL.dark.fog, 36, 108);
  const st = { d: 0, e: 0.5, cloud: 0.1, rain: 0, snow: 0, fog: 0, storm: 0 }, tg = { ...st };
  let look = null, dirty = true, skyGiven = false, lastFlash = -1, fallClock = 0, driftClock = 0;
  const base = { crystal: 0, fall: 0, rune: 0, glow: 0 };
  const lerp3 = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  const rgbOf = (c3) => [c3[0] / 255, c3[1] / 255, c3[2] / 255];
  const windOf = () => clamp(0.35 * st.snow + st.storm + 0.3 * st.rain + 0.2 * st.fog);

  const applyLook = (fl) => {
    const l = look;
    mixU.value = clamp((st.d - 0.2) / 0.7);
    for (const m of inkMats) m.color.setHex(hex(l.ink));
    fog.color.setHex(hex(l.fog)); fog.near = l.fogNear; fog.far = l.fogFar;
    if (scene?.background?.isColor) scene.background.setHex(hex(l.fog));
    hemi.color.setHex(hex(lerp3(l.hemiSky, [214, 228, 255], fl * 0.5))); hemi.groundColor.setHex(hex(l.hemiGnd)); hemi.intensity = l.hemiI + fl * 1.3;
    sun.color.setHex(hex(l.dir)); sun.intensity = l.dirI + fl * 0.9;
    base.glow = l.glow; base.crystal = l.crystal; base.fall = l.fall; base.rune = l.rune;
    glow.intensity = l.glow; crMat.emissiveIntensity = l.crystal; fallMat.emissiveIntensity = l.fall; daisTop.emissiveIntensity = l.rune;
    const fa = flakeAmount(st);
    snow.material.uniforms.uCol.value.setRGB(...rgbOf(l.snow), THREE.SRGBColorSpace);
    glint.material.uniforms.uCol.value.setRGB(...rgbOf(l.glint), THREE.SRGBColorSpace); glint.material.uniforms.uK.value = l.glintK * (1 - 0.7 * st.fog);
    glint.material.blending = mixU.value < 0.55 ? THREE.AdditiveBlending : THREE.NormalBlending;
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
    get background() { return look ? hex(look.fog) : PAL.dark.fog; },
    stage: {
      players: LAYOUT.players, plinths,
      boss: { ...BOSS }, pad: PED.stepR + 0.05,
      raid: { min: PED.stepR + 0.85, max: PLATE_R, fits: (x, z) => Math.hypot(x, z) <= PLATE_R - 0.7, obstacles: crystalSpots }, // the raid (combat.js raidSeats): on the plate, off the pedestal's step and the crystals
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
      crMat.emissiveIntensity = base.crystal * (0.85 + 0.15 * Math.sin(t * 1.3));
      daisTop.emissiveIntensity = base.rune * (0.75 + 0.25 * Math.sin(t * 2));
      fallMat.emissiveIntensity = base.fall * (0.9 + 0.1 * Math.sin(t * 0.8 + 1));
      glow.intensity = base.glow * (0.9 + 0.1 * Math.sin(t * 2.3));
    },
    dispose() {
      sky.dispose(); snow.dispose(); glint.dispose(); weather.dispose();
      root.traverse((o) => { o.geometry?.dispose?.(); });
      for (const o of own) o.dispose?.();
      for (const s of ['dark', 'light']) for (const v of Object.values(tex[s])) for (const t of Array.isArray(v) ? v : [v]) t.dispose();
      root.removeFromParent();
    },
  };
  if (scene) { scene.fog = fog; }
  setSkyState(colorScheme === 'light' ? { phase: 'day', daylight: 1 } : { phase: 'night', daylight: 0 }, true);
  return api;
}

// merge many non-indexed geometries (position / normal / uv)
function mergeAll(THREE, list) {
  const n = list.reduce((s, g) => s + g.attributes.position.count, 0), pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
  let o = 0;
  for (const g of list) { pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); uv.set(g.attributes.uv.array, o * 2); o += g.attributes.position.count; g.dispose(); }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return out;
}
