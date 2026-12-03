// Haunted tower environment (season 1, Oct-Dec): a ruined tower's courtyard seen as a diorama, following the sky.
// setSky({ phase, daylight, weather, intensity }) blends four palettes (night under a big moon with purple fog, wisps and
// bats; a warm dawn; a pale hazy day; a cool dusk) by daylight (look.js), then draws the weather its own way: slanted
// rain with ripples and puddle glints, snow settling on the graves, a thicker purple mist, lightning in the tower window
// (weather.js). setColorScheme('dark'|'light') stays as the fallback: night / day.
// Stylised low-poly toon geometry with hand-drawn pixel textures (paint.js), see docs/ranked-game.md "Environment module".
import { createTextures } from './textures.js';
import { rng } from './kit.js';
import { merge, place, texBox, texCyl, wallRing } from './geo.js';
import { timeLook, weatherLook, weatherTargets, hex, clamp, ease, WEATHERS as WEATHER_KINDS } from './look.js';
import * as SP from './skypaint.js';
import { createWeather } from './weather.js';
import { toCanvas } from '../../pixel/engine.js';
import { combatLayout, PLINTH } from '../combat.js';

// textures whose night and day paintings differ: blended in the shader by the daylight (setSky), not swapped
const DUAL = new Set(['brick', 'graveBlocks', 'floor', 'front1', 'front2', 'front3', 'top1', 'top2', 'top3', 'daisTop', 'runeGlow', 'daisSide', 'horizon', 'windowArt', 'door', 'batA', 'batB']);
const MAP_FRAG = `#ifdef USE_MAP
  vec4 sampledDiffuseColor = mix( texture2D( map, vMapUv ), texture2D( tMap2, vMapUv ), uMix );
  diffuseColor *= sampledDiffuseColor;
#endif`;
const C0 = { x: 0, y: 4, z: 14 }; // the default camera: sun and moon are placed by their direction from here
const dirFromCamera = (az, el, dist = 58) => [C0.x + Math.sin(az) * Math.cos(el) * dist, C0.y + Math.sin(el) * dist, C0.z - Math.cos(az) * Math.cos(el) * dist];

// ---- layout (world units, ground y = 0) ----
const CZ = -1.5, WR = 9.5;                 // centre z and radius of the tower's curved back wall
// Combat stage (src/env/combat.js): the boss stands on the dais at the middle of the crypt floor, in front of the window, and the heroes' plinths
// stand on a ring round it (the scene moves them, stage.plinths, to where each player is). Nothing else stands inside RING.r + 1.2 of the dais.
const LAYOUT = combatLayout({ x: 0, z: -1.0, boss: 0.7 });
const DAIS = { x: LAYOUT.boss.x, z: LAYOUT.boss.z, r1: 2.2, h1: 0.2, r2: 1.95, h2: 0.45, r3: 1.7, h3: 0.7 };
const PODIUMS = LAYOUT.plinths.map((p) => ({ ...p, w: PLINTH.w })); // 1st, 2nd, 3rd: top height, width (the plinths are groups at the origin of each: stage.plinths)
const POD_D = PLINTH.d;

const snap = (v) => Math.round(v * 2) / 2; // wall tops follow the brick rows (half a unit)

export function createEnvironment({ THREE, renderer, scene, colorScheme = 'dark', reducedMotion = false, quality = 'high' }) {
  const root = new THREE.Group();
  root.name = 'haunted';
  const tex = createTextures(THREE);
  const lowQ = quality === 'low';
  const geos = [], mats = [], swaps = []; // swaps: [material, prop, textureName]; DUAL textures also carry their daylight painting (see addDual)
  const mixU = { value: 0 }; // 0 = night paintings, 1 = day paintings

  // toon steps: 4 bands, a pixel-art friendly light ramp
  const gradient = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255]), 4, 1, THREE.RGBAFormat);
  const setGradient = (g) => { const d = gradient.image.data; g.forEach((v, i) => { d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = Math.round(v * 255); }); gradient.needsUpdate = true; };
  gradient.magFilter = gradient.minFilter = THREE.NearestFilter; gradient.generateMipmaps = false;

  const track = (m) => { mats.push(m); return m; };
  const toon = (name, o = {}) => { const m = track(new THREE.MeshToonMaterial({ gradientMap: gradient, ...o })); if (name) swaps.push([m, 'map', name]); return m; };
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

  // ================= floor =================
  const floorG = new THREE.CircleGeometry(13, 64); floorG.rotateX(-Math.PI / 2);
  const floorMat = toon('floor'), floor = mesh(floorG, floorMat); floor.position.set(0, 0, CZ);

  // a huge plane in the fog colour: the ground melts into the haze, no visible world edge
  const skirtMat = basic(null, { color: 0x2a2062, fog: false });
  const skirtG = new THREE.CircleGeometry(65, 32); skirtG.rotateX(-Math.PI / 2);
  const skirt = mesh(skirtG, skirtMat); skirt.position.y = -0.06;

  // distant skyline: misty hills, dead trees and ruined spires all around
  const horizonMat = basic('horizon', { transparent: true, alphaTest: 0.5, fog: false, side: THREE.BackSide });
  const horizon = mesh(new THREE.CylinderGeometry(46, 46, 30, 64, 1, true), horizonMat); horizon.position.set(0, 11, CZ); horizon.renderOrder = -50;

  // ================= tower wall =================
  const hash = (i) => { const r = rng(i * 7919 + 11); return r(); };
  const wallH = (a, i) => {
    const ab = Math.abs(a), j = hash(i);
    let h = 10 + (j < 0.2 ? -0.5 : 0);
    if (ab > 1.0) h = a > 0 ? 5 - (ab - 1.25) * 3 + j * 1.2 : 10 - (ab - 1.0) * 8 - j * 1.5;
    if (ab > 1.7) h = 1 + j * 1.2;
    if (a > 0.2 && a < 1.25) h = Math.min(h, snap(2 + (a < 0.27 ? 3 : 0) + j * 1.2));
    return snap(h);
  };
  const wallGeo = wallRing(THREE, { cx: 0, cz: CZ, r: WR, thick: 0.9, a0: -2.6, a1: 2.6, segs: 104, height: wallH, tile: 2 });
  const wallMat = toon('brick'); mesh(wallGeo, wallMat);
  // pillars, window sill, ledge, rubble: one stonework mesh
  const stone = [];
  const at = (a, rad) => [rad * Math.sin(a), 0, CZ - rad * Math.cos(a)];
  for (const a of [-0.3, -0.8, 0.8, -1.2, 1.3, -1.45, 1.5]) {
    const hgt = wallH(a, Math.round((a + 2.6) / 0.05)) + 0.5, [px, , pz] = at(a, WR - 0.3);
    stone.push(place(THREE, texBox(THREE, 1.0, hgt, 0.9, 2), px, hgt / 2, pz, -a));
    stone.push(place(THREE, texBox(THREE, 1.3, 0.35, 1.2, 2), px, hgt + 0.1, pz, -a)); // cap
    weather.lump(px, hgt + 0.27, pz, 1.2, 0.14, 1.1, -a);
    stone.push(place(THREE, texBox(THREE, 1.3, 0.5, 1.2, 2), px, 0.25, pz, -a));        // plinth
  }
  { const [px, , pz] = at(0, WR - 0.25); stone.push(place(THREE, texBox(THREE, 4.3, 0.35, 0.9, 2), px, 0.85, pz + 0.1, 0)); } // window sill
  { // low ledge skirting along the wall foot
    stone.push(wallRing(THREE, { cx: 0, cz: CZ, r: WR - 0.55, thick: 0.55, a0: -1.5, a1: 1.5, segs: 30, height: (a, i) => 0.5 + (hash(i + 99) < 0.2 ? 0.5 : 0), tile: 2 }));
  }
  mesh(merge(THREE, stone), wallMat);

  // window: stained glass in front of the wall, a dark recess behind it
  const winMat = basic('windowArt', { transparent: true, alphaTest: 0.3, fog: false });
  const win = mesh(new THREE.PlaneGeometry(3.5, 6.5), winMat); win.position.set(0, 1.0 + 3.25, CZ - WR + 0.55);
  const recess = mesh(new THREE.PlaneGeometry(3.7, 6.7), basic(null, { color: 0x05030c })); recess.position.set(0, 1.0 + 3.25, CZ - WR + 0.5);
  // soft dark backdrop behind the boss so a purple or ghostly boss reads against the glass
  const shadeMat = track(new THREE.SpriteMaterial({ color: 0x000000, transparent: true, depthWrite: false, fog: false, opacity: 0.6 })); swaps.push([shadeMat, 'map', 'glow']);
  const shade = new THREE.Sprite(shadeMat); shade.position.set(LAYOUT.boss.x * 0.8, 2.8, CZ - WR + 0.8); shade.scale.set(7.5, 8, 1); shade.renderOrder = 2; root.add(shade);
  // crypt door in the wall on the left
  { const a = -0.55, [dx, , dz] = at(a, WR - 0.38); const d = mesh(new THREE.PlaneGeometry(1.75, 2.75), basic('door', { transparent: true, alphaTest: 0.3 })); d.position.set(dx, 1.375, dz); d.rotation.y = -a; }

  // ================= dais (boss): three stepped tiers, the rune slab on top =================
  const daisSide = toon('daisSide');
  const tierMesh = (r, hLow, hHigh, topName) => {
    const g = texCyl(THREE, r, r + 0.06, hHigh - hLow, 48, 1, (hHigh - hLow) * 2, 2);
    const m = mesh(g, [daisSide, toon(topName), toon(null, { color: 0x000000 })]); m.position.set(DAIS.x, (hLow + hHigh) / 2, DAIS.z); return m;
  };
  tierMesh(DAIS.r1, 0, DAIS.h1, 'graveBlocks'); tierMesh(DAIS.r2, DAIS.h1, DAIS.h2, 'graveBlocks');
  { const g = texCyl(THREE, DAIS.r3, DAIS.r3 + 0.05, DAIS.h3 - DAIS.h2, 48, 1, (DAIS.h3 - DAIS.h2) * 2); const m = mesh(g, [daisSide, toon('daisTop'), toon(null, { color: 0x000000 })]); m.position.set(DAIS.x, (DAIS.h2 + DAIS.h3) / 2, DAIS.z); }
  const runeMat = basic('runeGlow', { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.9, color: 0xffffff, fog: false });
  const runeG = new THREE.CircleGeometry(DAIS.r3, 48); runeG.rotateX(-Math.PI / 2);
  const rune = mesh(runeG, runeMat); rune.position.set(DAIS.x, DAIS.h3 + 0.01, DAIS.z); rune.renderOrder = 3;

  // ================= podiums: plinth, numbered body, two-step cap stone =================
  const plinths = PODIUMS.map((pd) => { const g = new THREE.Group(); g.position.set(pd.x, 0, pd.z); root.add(g); return g; });
  PODIUMS.forEach((pd, i) => {
    const box = (w, h, d, y, mats) => {
      const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv, sz = [[d, h], [d, h], null, [w, d], null, [w, h]];
      for (const f of [0, 1, 3, 5]) for (let k = 0; k < 4; k++) uv.setXY(f * 4 + k, uv.getX(f * 4 + k) * sz[f][0], uv.getY(f * 4 + k) * sz[f][1]);
      const m = mesh(g, mats, plinths[i]); m.position.set(0, y, 0); return m;
    };
    const side = toon('graveBlocks'), bodyH = pd.h - 0.24;
    box(pd.w, bodyH, POD_D, 0.1 + bodyH / 2, [side, side, side, side, toon('front' + (i + 1)), side]);
    box(pd.w + 0.18, 0.07, POD_D + 0.18, pd.h - 0.105, [side, side, side, side, side, side]);
    box(pd.w + 0.3, 0.07, POD_D + 0.3, pd.h - 0.035, [side, side, toon('top' + (i + 1)), side, side, side]);
    { const g = new THREE.BoxGeometry(pd.w + 0.3, 0.1, POD_D + 0.3).translate(0, 0.05, 0), uv = g.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * 2.3, uv.getY(k) * 0.3); mesh(g, toon('graveBlocks'), plinths[i]); }
  });

  // ================= props: graves, trees, fence, lanterns =================
  const gr = rng(21), graveParts = [], shadows = [];
  const blob = (x, z, rx, rz) => { const g = new THREE.CircleGeometry(1, 20); g.rotateX(-Math.PI / 2); g.scale(rx, 1, rz); g.translate(x, 0.02, z); shadows.push(g); };
  const tomb = () => [texBox(THREE, 0.8, 0.9, 0.3, 1), place(THREE, texCyl(THREE, 0.4, 0.4, 0.3, 14, 1), 0, 0.45, 0, 0, Math.PI / 2), texBox(THREE, 1.0, 0.18, 0.55, 1).translate(0, -0.36, 0)];
  const cross = () => [texBox(THREE, 0.24, 1.7, 0.24, 1).translate(0, 0.85, 0), texBox(THREE, 0.95, 0.24, 0.24, 1).translate(0, 1.2, 0), texBox(THREE, 0.8, 0.28, 0.6, 1).translate(0, 0.14, 0)];
  const obelisk = () => [place(THREE, texCyl(THREE, 0.17, 0.34, 1.6, 4, 1), 0, 1.12, 0, Math.PI / 4), place(THREE, texCyl(THREE, 0.01, 0.17, 0.3, 4, 1), 0, 2.07, 0, Math.PI / 4), texBox(THREE, 0.9, 0.32, 0.9, 1).translate(0, 0.16, 0)];
  const column = () => [texBox(THREE, 0.7, 0.35, 0.7, 1).translate(0, 0.17, 0), place(THREE, texCyl(THREE, 0.28, 0.32, 0.8, 8, 1), 0, 0.72, 0), place(THREE, texBox(THREE, 0.52, 0.25, 0.5, 1), 0.06, 1.2, 0, 0.4, 0, 0.35)];
  const KINDS = { tomb, cross, obelisk, column };
  const graves = [ // kind, x, z, rotation, scale: a small deliberate group each side, two far ones by the wall
    ['obelisk', -7.6, -3.0, 0.1, 1.1], ['tomb', -7.2, -0.3, -0.15, 0.95], ['cross', -8.1, 1.4, 0.2, 1.0],
    ['cross', 5.9, -2.6, -0.15, 1.05], ['tomb', 6.6, 0.0, 0.2, 1.0], ['tomb', 7.5, 2.0, -0.3, 0.85],
    ['tomb', -3.1, -7.2, 0.1, 0.9], ['cross', 3.3, -7.3, -0.1, 0.95],
  ];
  for (const [kind, x, z, ry, s] of graves) {
    for (const g of KINDS[kind]()) { g.scale(s, s, s); place(THREE, g, x, 0, z, ry, (gr() - 0.5) * 0.06, (gr() - 0.5) * 0.08); graveParts.push(g); }
    blob(x, z, 0.8 * s, 0.6 * s);
  }
  mesh(merge(THREE, graveParts), toon('graveBlocks'));

  // dead trees: recursive tapered branches, one flat-colour mesh
  const treeMat = toon(null, { color: 0x241f3c });
  const treeParts = [], tr = rng(5), up = new THREE.Vector3(0, 1, 0);
  const branch = (p, dir, len, rad, depth) => {
    const g = new THREE.CylinderGeometry(rad * 0.62, rad, len, 5, 1, true), q = new THREE.Quaternion().setFromUnitVectors(up, dir.clone().normalize());
    g.applyMatrix4(new THREE.Matrix4().compose(p.clone().addScaledVector(dir, len / 2), q, new THREE.Vector3(1, 1, 1)));
    treeParts.push(g);
    if (depth <= 0) return;
    const end = p.clone().addScaledVector(dir, len), n = depth > 2 ? 2 : 2 + ((tr() * 2) | 0);
    for (let k = 0; k < n; k++) {
      const d = dir.clone().applyAxisAngle(new THREE.Vector3(tr() - 0.5, 0, tr() - 0.5).normalize(), (k % 2 ? -1 : 1) * (0.35 + tr() * 0.5)); d.y += 0.15;
      branch(end, d, len * (0.66 + tr() * 0.12), rad * 0.62, depth - 1);
    }
  };
  for (const [x, z, h, lean] of [[-8.6, -3.0, 3.4, 0.12], [8.8, -5.0, 3.0, -0.14], [-6.4, -8.0, 2.4, 0.08]]) {
    const before = treeParts.length;
    branch(new THREE.Vector3(x, 0, z), new THREE.Vector3(lean, 1, 0.05), h, 0.26, 4);
    void before;
    blob(x, z, 0.9, 0.7);
  }
  mesh(merge(THREE, treeParts), treeMat);

  // iron fence along the open sides
  const fenceParts = [];
  for (const side of [-1, 1]) {
    const pts = [];
    for (let a = 1.05; a <= 1.95; a += 0.07) pts.push([side * 8.6 * Math.sin(a), CZ - 8.6 * Math.cos(a)]);
    pts.forEach(([x, z], i) => {
      fenceParts.push(new THREE.BoxGeometry(0.07, 1.5, 0.07).translate(x, 0.75, z));
      fenceParts.push(new THREE.ConeGeometry(0.07, 0.2, 4).translate(x, 1.6, z));
      if (i) { const [x0, z0] = pts[i - 1], len = Math.hypot(x - x0, z - z0), ang = Math.atan2(x - x0, z - z0); for (const y of [0.35, 1.15]) fenceParts.push(place(THREE, new THREE.BoxGeometry(0.05, 0.06, len), (x + x0) / 2, y, (z + z0) / 2, ang)); }
    });
  }
  const ironMat = toon(null, { color: 0x1a1628 });
  mesh(merge(THREE, fenceParts), ironMat);

  // lanterns on iron posts; glowing glass, a halo and a flickering light each
  const lanternSpots = [[-6.6, -5.0], [6.6, -5.0], [-4.3, -8.0], [4.3, -8.0]]; // all of them outside the ring of plinths (about 5.2 from the dais)
  const postParts = [], lanternMat = basic('lantern', { fog: false });
  const lampGeo = new THREE.BoxGeometry(0.4, 0.5, 0.4), lanternMeshes = [], lights = [];
  for (const [x, z] of lanternSpots) {
    postParts.push(new THREE.CylinderGeometry(0.05, 0.08, 2.6, 6).translate(x, 1.3, z), new THREE.BoxGeometry(0.28, 0.2, 0.28).translate(x, 0.1, z));
    postParts.push(new THREE.BoxGeometry(0.5, 0.05, 0.05).translate(x + (x > 0 ? -0.22 : 0.22), 2.55, z));
    postParts.push(new THREE.ConeGeometry(0.34, 0.26, 4).rotateY(Math.PI / 4).translate(x + (x > 0 ? -0.42 : 0.42), 2.2 + 0.4, z));
    const lm = new THREE.Mesh(lampGeo, lanternMat); lm.position.set(x + (x > 0 ? -0.42 : 0.42), 2.2, z); root.add(lm); lanternMeshes.push(lm);
    weather.cone(lm.position.x, 2.5, z, 0.56, 0.3, 0.56);
    blob(x, z, 0.5, 0.5);
    const L = new THREE.PointLight(0xffa83a, 14, 10, 1.6); L.position.set(lm.position.x, 2.1, z + 0.2); root.add(L); lights.push(L);
  }
  mesh(merge(THREE, postParts), ironMat);
  geos.push(lampGeo);

  // soft ground shadows (one mesh)
  blob(DAIS.x, DAIS.z, DAIS.r1 + 0.4, DAIS.r1 + 0.35);
  const shadowMat = basic('glow', { color: 0x000000, transparent: true, opacity: 0.5, depthWrite: false });
  const shadowMesh = mesh(merge(THREE, shadows), shadowMat); shadowMesh.renderOrder = 1;
  PODIUMS.forEach((pd, i) => { const g = new THREE.CircleGeometry(1, 20); g.rotateX(-Math.PI / 2); g.scale(pd.w / 2 + 0.35, 1, POD_D / 2 + 0.3); g.translate(0, 0.02, 0.1); const m = mesh(g, shadowMat, plinths[i]); m.renderOrder = 1; });

  // ================= candles + flames =================
  const candleSpots = [];
  const cluster = (x, y, z, n = 2) => { for (let i = 0; i < n; i++) candleSpots.push([x + (i ? 0.13 * (i % 2 ? 1 : -1) : 0), y, z + i * 0.09, 0.16 + ((i * 7 + candleSpots.length) % 3) * 0.07]); };
  // round the dais: on its lowest step, all the way round (the plinths stand further out)
  for (let k = 0; k < 14; k++) { const f = (k / 14) * Math.PI * 2 + 0.2, r = (DAIS.r1 + DAIS.r2) / 2; cluster(DAIS.x + r * Math.sin(f), DAIS.h1, DAIS.z + r * Math.cos(f), k % 2 ? 2 : 3); }
  const candleGeo = new THREE.CylinderGeometry(0.045, 0.055, 1, 6), candles = new THREE.InstancedMesh(candleGeo, toon(null, { color: 0xe6dcc0 }), candleSpots.length);
  geos.push(candleGeo); root.add(candles);
  candleSpots.forEach(([x, y, z, h], i) => { candles.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(x, y + h / 2, z), new THREE.Quaternion(), new THREE.Vector3(1, h, 1))); });
  const flameMat = track(new THREE.PointsMaterial({ size: 0.34, transparent: true, alphaTest: 0.4, depthWrite: false, sizeAttenuation: true })); swaps.push([flameMat, 'map', 'flame0']);
  const flameG = new THREE.BufferGeometry(); geos.push(flameG);
  flameG.setAttribute('position', new THREE.Float32BufferAttribute(candleSpots.flatMap(([x, y, z, h]) => [x, y + h + 0.1, z]), 3));
  const flames = new THREE.Points(flameG, flameMat); flames.frustumCulled = false; root.add(flames);
  const haloMat = track(new THREE.PointsMaterial({ size: 1.3, color: 0xffa83a, transparent: true, opacity: 0.4, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, fog: false })); swaps.push([haloMat, 'map', 'glow']);
  const haloG = new THREE.BufferGeometry(); geos.push(haloG);
  haloG.setAttribute('position', new THREE.Float32BufferAttribute([...candleSpots.flatMap(([x, y, z, h]) => [x, y + h + 0.15, z]), ...lanternMeshes.flatMap((l) => [l.position.x, l.position.y, l.position.z])], 3));
  const halos = new THREE.Points(haloG, haloMat); halos.frustumCulled = false; root.add(halos);
  // every plinth carries its own candles (two on its top, a few on the ground in front), so they travel with it when the scene moves it
  PODIUMS.forEach((pd, i) => {
    const spots = [], add = (x, y, z, n) => { for (let k = 0; k < n; k++) spots.push([x + (k ? 0.13 * (k % 2 ? 1 : -1) : 0), y, z + k * 0.09, 0.16 + ((k * 7 + spots.length + i) % 3) * 0.07]); };
    add(-0.72, pd.h, 0.5, 2); add(0.72, pd.h, 0.5, 2); add(i === 1 ? -0.5 : 0.4, 0, 1.3, i === 2 ? 2 : 3);
    const inst = new THREE.InstancedMesh(candleGeo, candles.material, spots.length);
    spots.forEach(([x, y, z, h], k) => inst.setMatrixAt(k, new THREE.Matrix4().compose(new THREE.Vector3(x, y + h / 2, z), new THREE.Quaternion(), new THREE.Vector3(1, h, 1))));
    inst.frustumCulled = false; plinths[i].add(inst);
    const fg = new THREE.BufferGeometry(), hg = new THREE.BufferGeometry(); geos.push(fg, hg);
    fg.setAttribute('position', new THREE.Float32BufferAttribute(spots.flatMap(([x, y, z, h]) => [x, y + h + 0.1, z]), 3));
    hg.setAttribute('position', new THREE.Float32BufferAttribute(spots.flatMap(([x, y, z, h]) => [x, y + h + 0.15, z]), 3));
    const fl = new THREE.Points(fg, flameMat), ha = new THREE.Points(hg, haloMat); fl.frustumCulled = ha.frustumCulled = false; plinths[i].add(fl, ha);
  });

  // ================= wisps (ghost fire) rising among the graves =================
  const nWisp = lowQ ? 10 : 22, wr = rng(77), wisp = [];
  for (let i = 0; i < nWisp; i++) { const g = i % 2 === 1 ? ['', Math.sin(i) * 4.4, DAIS.z + 1 + Math.cos(i * 1.7) * 3] : graves[i % graves.length]; wisp.push({ x: g[1] + (wr() - 0.5) * 2, z: g[2] + (wr() - 0.5) * 2, ph: wr() * 10, sp: 0.18 + wr() * 0.18, sw: 0.2 + wr() * 0.4 }); }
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
    const zt = CZ - WR + 0.9, zb = DAIS.z + 2.4, yt = 6.0, yb = 0.2, wb = wt * 2.2, g = new THREE.BufferGeometry();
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
  const daisLight = new THREE.PointLight(0x58f0a4, 8, 7, 1.6); daisLight.position.set(DAIS.x, 1.6, DAIS.z + 1); root.add(daisLight);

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
    treeMat.color.setHex(hex(l.tree)); ironMat.color.setHex(hex(l.iron));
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
      players: LAYOUT.players, plinths,  // the scene mutates players[i] and moves plinths[i] (a Group at the plinth's centre on the ground) when it knows where each player is
      boss: LAYOUT.boss, pad: DAIS.r1 + 0.05,
      // the raid (combat.js raidSeats): off the dais, inside the wall's ledge, round the graves
      raid: {
        min: DAIS.r1 + 0.8, max: WR + 1.5,
        fits: (x, z) => Math.hypot(x, z - CZ) <= WR - 1.35, // inside the wall and its foot ledge
        obstacles: [...graves.map(([, x, z, , s]) => ({ x, z, r: 0.95 * s })), ...lanternSpots.map(([x, z]) => ({ x, z, r: 0.7 }))],
      },
      camera: { target: { x: 0, y: 1.9, z: LAYOUT.boss.z }, distance: 15, minDistance: 8, maxDistance: 21, minPolar: 0.7, maxPolar: 1.44, minAzimuth: -1.15, maxAzimuth: 1.15, polar: 1.0 },
    },
    // sky = { phase, daylight, weather, intensity } (docs/ranked-game.md "Sky"); the first call snaps, later ones blend
    setSky(sky) { setSkyState(sky, !skyGiven); skyGiven = true; },
    // fallback: dark = night, light = day
    setColorScheme(next) { const light = next === 'light'; setSkyState({ phase: light ? 'day' : 'night', daylight: light ? 1 : 0, weather: 'clear', intensity: 0 }, !skyGiven); },
    strike(hold) { weather.strike(hold); },
    flash() { return weather.flash(); }, // dev: the current lightning flash level 0..1 // dev: trigger a lightning flash now
    update(dt, t) { lastT = t; step(dt, t); },
    dispose() {
      root.traverse((o) => { o.geometry?.dispose?.(); });
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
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
    runeMat.opacity = reducedMotion ? 0.85 : 0.7 + 0.25 * Math.sin(t * 1.6);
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
