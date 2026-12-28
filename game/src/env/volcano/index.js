// Volcanic cavern diorama (season 4, Jul-Sep). It follows the sky (docs/ranked-game.md "Sky"): night = a cave lit from below by a lava
// river, day = the crater rim in ash daylight, dawn and dusk their own rose-gold / blood-orange light, blended by daylight (the cave
// opens as the day comes: stalactites and the lavafall dry up, the crater cone appears). Weather is drawn in the volcano's own way:
// rain and snow fall as ash (dark streaks / pale drifting flakes that settle on the rock), fog is a smoke haze, a storm throws
// lightning in the ash plume. Voxel banks, island and forge; pixel-painted liquid lava, smoke and sky.
// Contract: docs/ranked-game.md "Environment module".
import { buildCaldera } from './caldera.js';
import { rankPlinths } from '../plinths.js';
import { toCanvas } from '../../pixel/engine.js';
import * as PXL from './pixels.js';
import { KEYS, ASH } from './skystate.js';
import { clamp01, lerp, sstep, mixTree, phaseWeights, weatherTargets } from '../meadow/skystate.js';
import { createPrecip, createBolt } from '../meadow/weather.js';
import { combatLayout } from '../combat.js';

const LAVA_Y = -0.55; // surface of the lava
// Combat stage (src/env/combat.js): the boss stands on its island at the middle of the front crust, in a round lava pool carved out of it, and the
// heroes' rank plinths on a ring round the pool (the scene moves them: stage.plinths). The crust runs back to RIVER_Z, a narrow lava river
// in front of the far bank; nothing else stands within about 5.8 units of the island.
const ISLAND_TOP = 0.55;
const LAYOUT = combatLayout({ x: 0, z: 0.5, boss: ISLAND_TOP });
const ISLAND = { x: LAYOUT.boss.x, z: LAYOUT.boss.z, r: 1.25, top: ISLAND_TOP };
const BAY = { x: ISLAND.x, z: ISLAND.z, r: 2.5 }; // the lava pool round the island (a hole in the crust)
const RIVER_Z = -6.5; // the crust's back edge
const SPILL = { x: -5.4, y: -0.25, z: -8.6 };
const CRATER = { x: 0.4, y: 4.0, z: -16.4 };
const BRAZ = [[-7.6, -4.4], [7.6, -4.4]];
const hash = (x, y = 0, s = 0) => { let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 1442695041); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const rnd = (i, s) => hash(i, 7, s); // deterministic 0..1
const hexRGB = (h) => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
const ORDER = ['night', 'dawn', 'day', 'dusk'];

// embers by scheme (the palettes the blend picks between)
const EMBER = { dark: ['#fff2b0', '#ffc23a', '#ff8a1f', '#ff5a14', '#c8340c'], light: ['#fffbd0', '#ffd870', '#ffa43a', '#ff7a1e', '#d8501a'] };

export function createEnvironment({ THREE, renderer, scene, camera, colorScheme = 'dark', sky: initialSky = null, reducedMotion = false, quality = 'high' }) {
  const root = new THREE.Group();
  root.name = 'env-volcano';
  const low = quality === 'low';
  const own = { geos: [], mats: [], texs: [] };
  const track = (list, o) => { list.push(o); return o; };

  // ------------------------------------------------------------------ textures & materials
  const tex = (baked, rx = 1, ry = 1) => {
    const t = track(own.texs, new THREE.CanvasTexture(toCanvas(baked)));
    t.colorSpace = THREE.SRGBColorSpace; t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false;
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); t.needsUpdate = true;
    return t;
  };
  const geo = (g) => track(own.geos, g);
  // Dark cavern by night, a dusty crater by day. Only the moving liquid
  // uses paired pixel textures. The voxel solids take settled ash in world space.
  const U = { uNight: { value: 1 }, uGrade: { value: new THREE.Vector3(1, 1, 1) }, uAsh: { value: 0 }, uAshCol: { value: new THREE.Vector3(0.5, 0.46, 0.46) } };
  const basic = (build, opts = {}) => {
    const mapB = { value: build('dark') };
    const mat = track(own.mats, new THREE.MeshBasicMaterial({ map: build('light'), ...opts }));
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U, { mapB });
      sh.fragmentShader = 'uniform sampler2D mapB; uniform float uNight; uniform vec3 uGrade;\n' +
        sh.fragmentShader.replace('#include <map_fragment>', `
          diffuseColor *= mix( texture2D( map, vMapUv ), texture2D( mapB, vMapUv ), uNight );
          diffuseColor.rgb *= uGrade;`);
    };
    return mat;
  };
  const basalt = track(own.mats, new THREE.MeshLambertMaterial({ vertexColors: true }));
  basalt.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    const vary = 'varying vec3 vSW; varying float vSU;\n';
    sh.vertexShader = vary + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      vec4 sw_ = vec4( transformed, 1.0 );
      #ifdef USE_INSTANCING
      sw_ = instanceMatrix * sw_;
      #endif
      vSW = ( modelMatrix * sw_ ).xyz;
      vSU = objectNormal.y;`);
    sh.fragmentShader = vary + 'uniform float uAsh, uNight; uniform vec3 uAshCol;\n' +
      sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        // Cool reflected fill keeps the blue rock visible under red point lights.
        // The hot inlays still glow on faces turned away from the light.
        float heat = smoothstep(0.1, 0.65, vColor.r - vColor.b);
        totalEmissiveRadiance += diffuseColor.rgb * (vec3(0.06, 0.08, 0.12) + uNight * 0.21 + heat * (0.25 + uNight * 0.5));
        if ( uAsh > 0.01 && vSU > 0.55 ) {
          vec2 c_ = floor( vSW.xz * 18.0 );
          vec2 b_ = floor( vSW.xz * 3.0 );
          float n_ = 0.3 * fract( sin( dot( b_, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ) + 0.7 * fract( sin( dot( c_, vec2( 39.3468, 11.135 ) ) ) * 24634.6345 );
          if ( n_ < uAsh * 1.15 - 0.03 ) diffuseColor.rgb = mix( diffuseColor.rgb, uAshCol * ( 0.9 + 0.2 * fract( n_ * 7.0 ) ), 0.85 );
        }`);
  };
  const mLava = basic((s) => tex(PXL.lavaTile(s), 20, 20));
  const mGlint = basic((s) => tex(PXL.lavaGlint(s), 15, 15), { transparent: true, opacity: 0.55, depthWrite: false });
  const mChannel = basic((s) => tex(PXL.lavaTile(s), 0.33, 0.3));
  const mFall = track(own.mats, new THREE.MeshBasicMaterial({ map: tex(PXL.fallTile(), 1, 1) }));
  const mRune = track(own.mats, new THREE.MeshBasicMaterial({ map: tex(PXL.runeGlow()), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  // the sky dome blends four hand-drawn banded gradients (night / dawn / day / dusk) by weight, then greys it with ash cover, fills it with haze
  const skyTexs = ['dark', 'dawn', 'light', 'dusk'].map((s) => tex(PXL.skyTile(s), 14, 1));
  const mSky = track(own.mats, new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { t0: { value: skyTexs[0] }, t1: { value: skyTexs[1] }, t2: { value: skyTexs[2] }, t3: { value: skyTexs[3] }, uW: { value: new THREE.Vector4(1, 0, 0, 0) },
      uAsh: { value: new THREE.Color() }, uFogC: { value: new THREE.Color() }, uCover: { value: 0 }, uFog: { value: 0 }, uFlash: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D t0, t1, t2, t3; uniform vec4 uW; uniform vec3 uAsh, uFogC; uniform float uCover, uFog, uFlash; varying vec2 vUv;
      void main(){
        vec2 p = vec2(vUv.x * 14.0, vUv.y);
        vec3 c = texture2D(t0, p).rgb * uW.x + texture2D(t1, p).rgb * uW.y + texture2D(t2, p).rgb * uW.z + texture2D(t3, p).rgb * uW.w;
        float l = dot(c, vec3(0.299, 0.587, 0.114));
        c = mix(c, uAsh * (0.65 + 0.7 * l), uCover);
        c = mix(c, uFogC, uFog);
        c = mix(c, vec3(0.78, 0.74, 0.92), uFlash * 0.75);
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  }));

  const mesh = (g, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); root.add(o); return o; };

  // ------------------------------------------------------------------ sky, lava
  {
    const g = geo(new THREE.CylinderGeometry(80, 80, 66, 32, 1, true));
    const sky = new THREE.Mesh(g, mSky); sky.position.y = 14; sky.renderOrder = -10; sky.frustumCulled = false; root.add(sky);
  }
  const lava = mesh(geo(new THREE.PlaneGeometry(80, 80).rotateX(-Math.PI / 2)), mLava, 0, LAVA_Y, 0);
  const glint = mesh(geo(new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2)), mGlint, 0, LAVA_Y + 0.025, 0);

  // Rocks keep their original footprints: the scene uses them when seating the raid.
  const rocks = [];
  for (let i = 0; i < 9; i++) {
    const a = Math.PI * (0.8 + i / 8 * 1.4), rr = ISLAND.r + 0.1 + rnd(i, 21) * 0.15;
    rocks.push({ x: ISLAND.x + Math.cos(a) * rr, z: ISLAND.z + Math.sin(a) * rr, top: -0.2 + rnd(i, 23) * 0.5, s: 0.22 + rnd(i, 25) * 0.1 });
  }
  for (const [x, z, top] of [[-9.6, 1.6, 1.5], [-10.1, 3.4, 0.8], [-9.3, 6.4, 1.2], [9.7, 1.1, 1.9], [10.1, 3.6, 0.9], [9.4, 6.8, 1.4], [-6.6, 9.6, 0.7], [6.8, 9.7, 0.9]]) {
    rocks.push({ x, z, top, s: 0.6 + rnd(Math.round(x * 3), 31) * 0.35 });
  }
  const openCaldera = buildCaldera(THREE, root, geo, basalt, {
    island: ISLAND, bay: BAY, river: RIVER_Z, braziers: BRAZ, rocks, spill: SPILL, crater: CRATER,
  });
  const rune = mesh(geo(new THREE.PlaneGeometry(2.5, 2.5).rotateX(-Math.PI / 2)), mRune, ISLAND.x, ISLAND.top + 0.006, ISLAND.z);
  rune.renderOrder = 2; rune.name = 'runes';

  // The contact shadows travel with their podiums, not with the initial seats.
  const plinths = rankPlinths(THREE, 'volcano', LAYOUT.plinths);
  const shadow = geo(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
  const shade = track(own.mats, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, color: 0x110e22, opacity: 0.34 }));
  const stageMats = [];
  for (const group of plinths) {
    root.add(group);
    group.traverse((o) => {
      if (!o.isMesh) return;
      geo(o.geometry); own.mats.push(o.material); stageMats.push(o.material);
    });
    for (const radius of [1.65, 1.9]) {
      const contact = new THREE.Mesh(shadow, shade);
      contact.scale.setScalar(radius);
      contact.position.set(0.06, 0.004, -0.08);
      group.add(contact);
    }
  }
  const stage = {
    players: LAYOUT.players, plinths, boss: LAYOUT.boss, pad: ISLAND.r + 0.1,
    raid: {
      min: BAY.r + 0.8, max: 10,
      fits: (x, z) => z > RIVER_Z + 1.0 && (x / 11.3) ** 2 + ((z + 1.2) / 10.3) ** 2 < 0.78 ** 2,
      obstacles: [...BRAZ.map(([x, z]) => ({ x, z, r: 1.0 })), ...rocks.map(({ x, z, s }) => ({ x, z, r: 0.7 + 0.4 * s }))],
    },
    camera: { target: { x: 0, y: 1.6, z: ISLAND.z }, distance: 16, polar: 1.0, minDistance: 8, maxDistance: 19, minPolar: 0.7, maxPolar: 1.45, minAzimuth: -0.95, maxAzimuth: 0.95 },
  };

  // The spillway's mouth feeds the river in the dark. The liquid withdraws
  // as the cavern opens; its stone and brass surround remains.
  const fallGrp = new THREE.Group();
  fallGrp.position.set(SPILL.x, LAVA_Y + 0.04, SPILL.z + 1.39);
  root.add(fallGrp);
  const fallHeight = SPILL.y + 9 / 8 - fallGrp.position.y;
  const fall = new THREE.Mesh(geo(new THREE.PlaneGeometry(1.3, fallHeight)), mFall);
  fall.position.y = fallHeight / 2;
  const channel = new THREE.Mesh(geo(new THREE.PlaneGeometry(1.3, 0.6).rotateX(-Math.PI / 2)), mChannel);
  channel.position.z = 0.3;
  fallGrp.add(fall, channel);

  // ------------------------------------------------------------------ lights
  const hemi = new THREE.HemisphereLight(0xffffff, 0xffffff, 1); root.add(hemi);
  const key = new THREE.DirectionalLight(0xffffff, 1); root.add(key);
  const pts = [[-3.6, 0.9, -7.4], [4.4, 0.9, -7.4], [ISLAND.x - 0.4, 0.4, ISLAND.z + 1.6], ...BRAZ.map(([x, z]) => [x, 1.8, z + 0.5])].map((p, i) => { const l = new THREE.PointLight(0xff7a24, 10, i > 2 ? 7 : 15, 1.6); l.position.set(...p); l.userData = { k: i > 2 ? 0.45 : 1, ph: i * 1.7 }; root.add(l); return l; });

  // ------------------------------------------------------------------ billboard particles (instanced quads; embers, smoke, glow, ash)
  function billboards(n, mode, blending, depthWrite = false, map = null) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, -0.5, 0.5, 0, 0.5, 0.5, 0], 3)); g.setIndex([0, 1, 2, 2, 1, 3]);
    const off = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3), col = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4), siz = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
    for (const a of [off, col, siz]) a.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aOff', off); g.setAttribute('aCol', col); g.setAttribute('aSize', siz); g.instanceCount = n;
    const m = track(own.mats, new THREE.ShaderMaterial({
      transparent: true, depthWrite, blending, uniforms: { mode: { value: mode }, map: { value: map }, amt: { value: 1 } },
      vertexShader: 'attribute vec3 aOff; attribute vec4 aCol; attribute float aSize; varying vec4 vC; varying vec2 vUv; void main(){ vec4 mv = modelViewMatrix * vec4(aOff, 1.0); mv.xy += position.xy * aSize; gl_Position = projectionMatrix * mv; vC = aCol; vUv = position.xy + 0.5; }',
      fragmentShader: 'uniform float mode, amt; uniform sampler2D map; varying vec4 vC; varying vec2 vUv; void main(){ float a = vC.a * amt; vec3 c = vC.rgb; if (mode > 3.5) { vec2 p = (floor(vUv * 28.0) + 0.5) / 28.0 - 0.5; float r = length(p) * 2.0; if (r > 1.0) discard; a *= floor(pow(1.0 - r, 1.6) * 6.0) / 6.0; } else if (mode > 2.5) { vec4 t = texture2D(map, vUv); if (t.a < 0.5) discard; c = t.rgb * vC.rgb * 1.6; } else if (mode > 1.5) { vec2 g = floor(vUv * 3.0); bool mid = g.x == 1.0 && g.y == 1.0; bool arm = (g.x == 1.0) != (g.y == 1.0); if (!mid && !arm) discard; if (arm) c *= vec3(0.9, 0.5, 0.3); } else if (mode > 0.5) { vec2 p = (floor(vUv * 10.0) + 0.5) / 10.0 - 0.5; float r = length(p) * 2.0; if (r > 1.0) discard; a *= floor((1.0 - r) * 4.0 + 0.999) / 4.0; } if (a < 0.01) discard; gl_FragColor = vec4(c, a); }',
    }));
    const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 5; root.add(mesh); own.geos.push(g);
    return { n, off, col, siz, mesh, set amount(v) { m.uniforms.amt.value = v; mesh.visible = v > 0.01; } };
  }
  const setP = (s, i, x, y, z, size, r, g, b, a) => { s.off.setXYZ(i, x, y, z); s.siz.setX(i, size); s.col.setXYZW(i, r, g, b, a); };
  const flush = (s) => { s.off.needsUpdate = s.col.needsUpdate = s.siz.needsUpdate = true; };

  // embers rise from the lava
  const embers = billboards(low ? 40 : 90, 2, THREE.AdditiveBlending);
  const E = Array.from({ length: embers.n }, (_, i) => ({ i, x: 0, y: 0, z: 0, age: 0, life: 1, vy: 1, amp: 0.2, ph: 0, sz: 0.06 }));
  const spawnEmber = (e, warm = false) => {
    if (Math.random() < 0.3) { // from the pool round the island
      const an = Math.random() * 6.283, rr = ISLAND.r + Math.random() * (BAY.r - ISLAND.r);
      e.x = ISLAND.x + Math.cos(an) * rr; e.z = ISLAND.z + Math.sin(an) * rr; e.y = LAVA_Y;
    } else { // from the river and its bank, behind the fight
      e.x = (Math.random() * 2 - 1) * 11; e.z = -9 + Math.random() * 2.7; e.y = e.z < -8.7 ? 0 : LAVA_Y;
    }
    e.life = 3.5 + Math.random() * 4; e.vy = 0.45 + Math.random() * 0.7; e.amp = 0.1 + Math.random() * 0.35; e.ph = Math.random() * 6.3; e.sz = 0.075 + Math.random() * 0.05; e.age = warm ? Math.random() * e.life : 0;
  };
  E.forEach((e) => spawnEmber(e, true));
  const look = { emberPal: EMBER.dark.map(hexRGB), emberA: 1, smoke: [[0.35, 0.29, 0.38], 0.2], glowA: 0.16, plume: false, hazeCol: [0.5, 0.4, 0.4], smokeBoost: 1 };
  const stepEmbers = (dt) => {
    for (const e of E) {
      e.age += dt; if (e.age > e.life) spawnEmber(e);
      const u = e.age / e.life, c = look.emberPal[Math.min(look.emberPal.length - 1, Math.floor(u * look.emberPal.length))], a = Math.min(1, (1 - u) * 2.2, e.age * 2.5) * look.emberA * Math.min(1, Math.max(0.2, (2.4 - e.z) / 2));
      setP(embers, e.i, e.x + Math.sin(e.age * 1.3 + e.ph) * e.amp + e.age * 0.12, e.y + e.age * e.vy, e.z + Math.cos(e.age * 0.9 + e.ph) * e.amp * 0.5, e.sz * (1 - u * 0.4), c[0], c[1], c[2], a);
    }
    flush(embers);
  };

  // smoke drifts up from vents (dark) / from the crater (light)
  const smoke = billboards(low ? 8 : 14, 3, THREE.NormalBlending, false, tex(PXL.puffTile()));
  const S = Array.from({ length: smoke.n }, (_, i) => ({ i, x: 0, y: 0, z: 0, age: 0, life: 1, vy: 0.3, vx: 0, s0: 1, s1: 2 }));
  const ventsDay = [{ ...CRATER, w: 1.2, plume: true }, { x: -7.5, y: -0.4, z: -7.5, w: 2 }, { x: 7.5, y: -0.4, z: -7.5, w: 2 }];
  const ventsNight = [{ x: SPILL.x, y: 0.2, z: SPILL.z + 1.6, w: 1.2 }, { x: 7.5, y: -0.4, z: -7.5, w: 2.5 }, { x: -7.8, y: -0.4, z: -7.5, w: 2.5 }, { x: 3.4, y: 0, z: -9.4, w: 2 }];
  const spawnSmoke = (s, warm = false) => {
    const set = look.plume ? ventsDay : ventsNight, v = set[s.i % set.length], L = look.plume && v.plume;
    s.x = v.x + (Math.random() - 0.5) * v.w; s.y = v.y; s.z = v.z + (Math.random() - 0.5) * 0.6;
    s.life = (L ? 12 : 6) + Math.random() * 4; s.vy = L ? 0.22 : 0.3 + Math.random() * 0.2; s.vx = L ? 0.18 : (Math.random() - 0.5) * 0.15; s.s0 = L ? 1.0 : 0.5; s.s1 = L ? 3.2 : 1.5 + Math.random() * 0.6;
    s.age = warm ? Math.random() * s.life : 0;
  };
  const stepSmoke = (dt) => {
    const [c, amax0] = look.smoke, amax = amax0 * look.smokeBoost;
    for (const s of S) {
      s.age += dt; if (s.age > s.life) spawnSmoke(s);
      const u = s.age / s.life;
      setP(smoke, s.i, s.x + s.vx * s.age + Math.sin(s.age * 0.5 + s.i) * 0.2, s.y + s.vy * s.age, s.z, s.s0 + (s.s1 - s.s0) * u, c[0], c[1], c[2], amax * Math.sin(Math.PI * u) ** 0.8);
    }
    flush(smoke);
  };

  // heat glow hovering over the river
  const glows = billboards(10, 1, THREE.AdditiveBlending);
  const GL = [[-5.5, 0.1, -3.8, 4.2], [5.6, 0.1, -3.4, 4.2], [-1.6, 0.0, -2.6, 3.4], [BAY.x, -0.2, BAY.z + 1.4, 2.6], [-8.2, 0.2, -5.4, 3.6], [8.4, 0.2, -5.6, 3.6], [SPILL.x, 0.8, SPILL.z + 1.6, 3.0], [0.4, 0.2, -6.8, 3.8], ...BRAZ.map(([x, z]) => [x, 1.4, z, 2.6])];
  const stepGlows = (t) => {
    GL.forEach(([x, y, z, s], i) => setP(glows, i, x, y, z, s * (1 + Math.sin(t * 0.8 + i) * 0.05), 1, 0.38, 0.08, look.glowA * (0.8 + 0.2 * Math.sin(t * 1.3 + i * 2))));
    flush(glows);
  };

  // brazier flames: licking pixels
  const flames = billboards(BRAZ.length * 5, 1, THREE.AdditiveBlending);
  const FL = [];
  BRAZ.forEach(([x, z], b) => { for (let k = 0; k < 5; k++) FL.push({ i: FL.length, x, z, ph: k / 5, sp: 0.9 + k * 0.07, off: (k - 2) * 0.09 }); });
  const FPAL = ['#fff6b0', '#ffc23a', '#ff8a1f', '#d0480e'].map(hexRGB);
  const stepFlames = (t) => {
    for (const f of FL) {
      const u = (t * f.sp / 1.1 + f.ph) % 1, c = FPAL[Math.min(3, Math.floor(u * 4))];
      setP(flames, f.i, f.x + f.off + Math.sin(t * 6 + f.i * 2.1) * 0.05, 1.25 + u * 0.75, f.z, 0.62 * (1 - u * 0.7), c[0], c[1], c[2], 0.95 * (1 - u * u));
    }
    flush(flames);
  };

  // ash flakes drifting in the daylight scheme
  const ash = billboards(low ? 20 : 44, 0, THREE.NormalBlending);
  const A = Array.from({ length: ash.n }, (_, i) => ({ i, x: (Math.random() * 2 - 1) * 11, y: Math.random() * 6, z: -9 + Math.random() * 18, sp: 0.15 + Math.random() * 0.25, ph: Math.random() * 6 }));
  const stepAsh = (dt, t) => {
    for (const a of A) {
      a.y -= a.sp * dt; a.x += dt * 0.12; if (a.y < 0) { a.y = 6; a.x = (Math.random() * 2 - 1) * 11; }
      setP(ash, a.i, a.x + Math.sin(t * 0.4 + a.ph) * 0.3, a.y, a.z, 0.05, 0.34, 0.26, 0.28, 0.7);
    }
    flush(ash);
  };

  // ------------------------------------------------------------------ weather: ash fall, haze, lightning
  const BOXV = [26, 9, 24], CENV = [0, -0.2, 0];
  const rainFx = createPrecip(THREE, { kind: 'rain', count: low ? 600 : 1200, box: BOXV, center: CENV });
  const snowFx = createPrecip(THREE, { kind: 'snow', count: low ? 700 : 1500, box: BOXV, center: CENV });
  const bolt = createBolt(THREE);
  for (const f of [rainFx, snowFx, bolt]) { root.add(f.mesh); own.geos.push(f.geometry); own.mats.push(f.material); if (f.texture) own.texs.push(f.texture); }
  // smoke haze: big soft low puffs that drift over the lava (fog weather, and a thin sulphur mist at dawn)
  const haze = billboards(low ? 8 : 14, 1, THREE.NormalBlending);
  const HZ = Array.from({ length: haze.n }, (_, i) => ({ x: (rnd(i, 51) * 2 - 1) * 12, y: 0.1 + rnd(i, 52) * 1.5, z: -12 + rnd(i, 53) * 13, sz: 6 + rnd(i, 54) * 5, w: 0.05 + rnd(i, 55) * 0.08, p: rnd(i, 56) * 6.28, thr: (i + 0.5) / haze.n }));
  let hazeAmt = 0;
  const stepHaze = (t) => {
    HZ.forEach((h, i) => setP(haze, i, h.x + Math.sin(t * h.w + h.p) * 1.5, h.y + 0.12 * Math.sin(t * 0.3 + h.p), h.z + Math.cos(t * h.w * 0.8 + h.p) * 0.9, h.sz, look.hazeCol[0], look.hazeCol[1], look.hazeCol[2], 0.5 * clamp01((hazeAmt - h.thr) * 4)));
    flush(haze);
  };
  // a pale glow behind the crater: the sun through the ash (dawn left, dusk right, a faint disc by day)
  const sunGlow = billboards(1, 4, THREE.AdditiveBlending);
  sunGlow.mesh.renderOrder = -5;

  // ------------------------------------------------------------------ the sky
  // tgt: where the sky is heading (setSky); cur: what is drawn, eased towards it so a change blends over a few seconds.
  const tgt = { d: colorScheme === 'light' ? 1 : 0, k: 0, ...weatherTargets('clear', 0) };
  const cur = { ...tgt, cover: 0 }; // cover: ash settled on the rock
  let life = 0, clock = reducedMotion ? 3.1 : 0, flashV = 0, flashT = 9, flashPeak = 1, flashHold = false, lightT = 4, boltAt = [0, 0, false], dirty = true;
  const GREY = (c, k) => { const l = 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]; return [lerp(c[0], l * 0.95 + 0.02, k), lerp(c[1], l * 0.9 + 0.02, k), lerp(c[2], l * 0.9 + 0.025, k)]; };
  const toward = (c, t, k) => [lerp(c[0], t[0], k), lerp(c[1], t[1], k), lerp(c[2], t[2], k)];
  const setC = (col, c) => col.setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace);
  const fog = new THREE.Fog(0x000000, 10, 40), bgCol = new THREE.Color(), tmpC = new THREE.Color();
  let bgHex = 0x0c0610;

  function applySky() {
    const w = phaseWeights(cur.d, cur.k), ws = [w.night, w.dawn, w.day, w.dusk], mx = (key) => mixTree(ORDER.map((n) => KEYS[n][key]), ws);
    const { cloud: cl, rain, snow, fog: fg, storm: st } = cur, fl = flashV;
    const openness = clamp01(w.day + 0.85 * w.twi);
    // the cave opens: the middle of the wall sinks, the cone appears, stalactites and the lavafall retreat
    openCaldera(openness, 1 - sstep(0.1, 0.75, openness));
    const fk = 1 - sstep(0.3, 0.85, openness); fallGrp.scale.y = Math.max(0.001, fk); fallGrp.visible = fk > 0.02;
    // textures: the cave art at night, the crater art by day (cross-faded per pixel in the shader)
    U.uNight.value = clamp01(w.night + 0.4 * w.twi);
    const gr = mx('grade'), dark = 1 - 0.28 * cl - 0.12 * st; U.uGrade.value.set(gr[0] * dark, gr[1] * dark, gr[2] * dark);
    // lights
    const hm = mx('hemi'), km = mx('key'), pm = mx('points');
    setC(hemi.color, toward(GREY(hm[0], cl * 0.5), [0.85, 0.82, 1], fl * 0.6)); setC(hemi.groundColor, GREY(hm[1], cl * 0.4));
    hemi.intensity = hm[2] * (1 - 0.3 * cl) * (1 - 0.15 * st) + fl * 2.4;
    setC(key.color, toward(GREY(km[0], cl * 0.5), [0.85, 0.82, 1], fl)); key.intensity = km[1] * (1 - 0.6 * cl - 0.1 * fg) + fl * 3; key.position.set(...km[2]);
    for (const p of pts) { setC(p.color, pm[0]); p.userData.base = pm[1] * p.userData.k * (1 + 0.5 * fl); p.intensity = p.userData.base; }
    const sm = mx('stage') * (1 - 0.1 * cl); for (const m of stageMats) m.color.setScalar(sm);
    // dome, fog, background: ash cover greys the sky, haze fills it, a flash whitens it
    const hz = mx('haze'), fc = mx('fog'), fr = mx('fogRange');
    const fogCol = toward(GREY(fc, cl * 0.45 + 0.2 * (rain + snow)), hz, fg * 0.85);
    setC(fog.color, fogCol); setC(bgCol, fogCol); bgHex = bgCol.getHex(); if (scene?.background?.isColor) scene.background.copy(bgCol);
    const near = Math.max(2, fr[0] * (1 - 0.85 * fg - 0.1 * (rain + snow))); fog.near = near;
    fog.far = Math.max(near + 6, fr[1] * (1 - 0.55 * fg - 0.25 * rain - 0.32 * snow - 0.22 * st - 0.06 * cl));
    mSky.uniforms.uW.value.set(...ws); setC(mSky.uniforms.uAsh.value, toward(GREY(hz, 0.8), [0.35, 0.3, 0.32], 0.35).map((v) => v * (0.22 + 0.78 * (1 - w.night)))); setC(mSky.uniforms.uFogC.value, fogCol);
    mSky.uniforms.uCover.value = clamp01(cl * 0.82 + 0.18 * st + 0.2 * (rain + snow)); mSky.uniforms.uFog.value = fg * 0.9; mSky.uniforms.uFlash.value = fl * 0.7;
    // settled ash on the rock: dark when it rained ash, pale when it snowed
    const ashDark = toward(mixTree(ASH.rain, ws), mixTree(ASH.snow, ws), snow / Math.max(0.01, snow + rain));
    const dusting = reducedMotion ? cur.cover * 0.8 : cur.cover; U.uAsh.value = dusting; U.uAshCol.value.set(...ashDark.map((v) => v * 0.78));
    // particle looks
    const ec = clamp01(w.day + 0.5 * w.twi); look.emberPal = EMBER.dark.map((hex, n) => { const a = hexRGB(hex), b = hexRGB(EMBER.light[n]); return [0, 1, 2].map((ch) => lerp(a[ch], b[ch], ec)); });
    look.emberA = mx('emberA') * (1 - 0.45 * rain - 0.2 * fg); const sk = mx('smoke'); look.smoke = [sk[0], sk[1]]; look.smokeBoost = 1 + 0.9 * cl + 1.4 * fg + 0.3 * st; look.glowA = mx('glowA') * (1 + 0.5 * fg) * (1 - 0.3 * cl);
    look.plume = openness > 0.5; look.hazeCol = toward(hz, [0.55, 0.5, 0.5], 0.2);
    hazeAmt = Math.max(fg * 0.95, 0.3 * w.dawn * (1 - fg) * (1 - snow)); haze.amount = hazeAmt > 0.01 ? 1 : 0;
    ash.amount = clamp01(w.day + 0.6 * w.twi) * (1 - clamp01(rain * 3 + snow * 3 + fg));
    const sg = mx('sunGlow'); setP(sunGlow, 0, sg[2][0], sg[2][1], sg[2][2], 34, sg[0][0], sg[0][1], sg[0][2], sg[1] * 0.55 * (1 - 0.8 * cl) * (1 - fg) * (1 - 0.7 * st)); flush(sunGlow);
    // ash fall and lightning
    const ra = reducedMotion ? 0.6 : 1, tint = (k) => mixTree(ASH[k], ws).map((v) => v * (1 + 0.5 * fl));
    rainFx.set(rain * ra, clock, 0.9 + 1.8 * st + 0.6 * rain, tint('rain'), 0.75 + 0.2 * st);
    snowFx.set(snow * ra, clock, 0.35 + 0.9 * st, tint('snow'), 1);
    bolt.show(boltAt[0], 0, flashT < 0.25 ? flashV : 0, boltAt[2]); bolt.mesh.position.set(boltAt[0], 8.2, -17.5 + boltAt[1]); bolt.mesh.scale.set(boltAt[2] ? -1.15 : 1.15, 1.15, 1);
    dirty = false;
  }
  function stepState(dt) {
    const snap = life < 0.3, e = (r) => (snap ? 1 : 1 - Math.exp(-dt * r));
    const d0 = cur.d, k0 = cur.k, c0 = cover0();
    cur.d += (tgt.d - cur.d) * e(1.0);
    cur.k = snap || phaseWeights(cur.d, cur.k).twi < 0.03 ? tgt.k : cur.k + (tgt.k - cur.k) * e(2);
    for (const key of ['cloud', 'rain', 'snow', 'fog', 'storm']) cur[key] += (tgt[key] - cur[key]) * e(0.9);
    const want = clamp01(Math.max(tgt.snow * 0.8, tgt.rain * 0.22)); // ash settles on the rock, and stays a while after it stops
    cur.cover = snap ? want : cur.cover < want ? cur.cover + (want - cur.cover) * e(0.12) : Math.max(want, cur.cover - dt * 0.015);
    if (Math.abs(cur.d - d0) > 1e-4 || Math.abs(cur.k - k0) > 1e-4 || Math.abs(cover0() - c0) > 1e-4) dirty = true;
    for (const key of ['cloud', 'rain', 'snow', 'fog', 'storm']) if (Math.abs(cur[key] - tgt[key]) > 1e-4) dirty = true;
  }
  const cover0 = () => cur.cover;
  // strike(strength, hold): a flash of lightning in the plume now; hold keeps its peak (for screenshots) until strike(0)
  function strike(strength = 1, hold = false) {
    flashHold = hold && strength > 0; flashT = 0; flashPeak = clamp01(0.75 + 0.25 * Math.random()) * strength;
    boltAt = [0.4 + (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 2, Math.random() < 0.5];
  }
  function stepLightning(dt) {
    if (!reducedMotion) { lightT -= dt; if (lightT <= 0) { if (cur.storm > 0.08) { strike(); lightT = lerp(9, 3, cur.storm) * (0.6 + 0.8 * Math.random()); } else lightT = 2; } }
    flashT = flashHold ? 0.03 : flashT + dt;
    const ft = flashT, was = flashV;
    flashV = (ft < 0.07 ? 1 : ft < 0.13 ? 0.12 : ft < 0.2 ? 0.85 : Math.exp(-(ft - 0.2) * 7)) * flashPeak;
    if (flashV < 0.01 || ft > 1.5) flashV = 0;
    if (flashV !== was) dirty = true;
    if (camera) bolt.mesh.rotation.y = Math.atan2(camera.position.x - bolt.mesh.position.x, camera.position.z - bolt.mesh.position.z);
  }
  const refresh = () => { applySky(); stepEmbers(0); stepSmoke(0); stepGlows(clock); stepAsh(0, clock); stepFlames(clock); stepHaze(clock); };

  // the Sky contract: { phase, daylight, weather, intensity }
  const DAYLIGHT = { night: 0, dawn: 0.45, day: 1, dusk: 0.4 };
  function setSky(sky = {}) {
    const phase = sky.phase in DAYLIGHT ? sky.phase : 'day';
    tgt.d = clamp01(Number.isFinite(sky.daylight) ? sky.daylight : DAYLIGHT[phase]);
    if (phase === 'dawn') tgt.k = 0; else if (phase === 'dusk') tgt.k = 1; // day and night keep the last twilight
    Object.assign(tgt, weatherTargets(sky.weather, sky.intensity));
    if (life < 0.3) { stepState(0); refresh(); } else dirty = true;
  }
  function setColorScheme(next) { // fallback without a sky: dark = night, light = day (weather stays); no blending
    tgt.d = cur.d = next === 'light' ? 1 : 0; refresh();
  }
  S.forEach((x) => spawnSmoke(x, true));
  if (initialSky) setSky(initialSky); else { stepState(0); }
  refresh();

  // ------------------------------------------------------------------ frame
  const env = {
    root,
    get background() { return bgHex; },
    fog,
    stage,
    setSky,
    setColorScheme,
    flash: strike,
    update(dt, t) {
      dt = Math.max(0, Math.min(dt, 0.1)); t = Math.max(0, t); life += dt; // (the first frame's dt and t can be slightly negative)
      stepState(dt); stepLightning(dt);
      if (dirty) applySky();
      if (reducedMotion) return; // lava, embers and ash fall hold still (a lighter, static overlay); only the sky blends
      clock = t;
      rainFx.u.uTime.value = snowFx.u.uTime.value = t;
      mLava.map.offset.x = (t * 0.07) % 1; mGlint.map.offset.set((t * 0.16) % 1, Math.sin(t * 0.3) * 0.02);
      mChannel.map.offset.y = (t * 0.18) % 1; mFall.map.offset.y = (t * 0.55) % 1;
      mRune.opacity = 0.65 + 0.35 * Math.sin(t * 1.7);
      for (const p of pts) p.intensity = p.userData.base * (1 + 0.1 * Math.sin(t * 5.1 + p.userData.ph) + 0.06 * Math.sin(t * 11.3 + p.userData.ph * 2));
      stepEmbers(dt); stepSmoke(dt); stepGlows(t); stepFlames(t); stepAsh(dt, t); if (hazeAmt > 0.01) stepHaze(t);
    },
    dispose() {
      root.traverse((o) => { if (o.isInstancedMesh) o.dispose(); });
      for (const g of own.geos) g.dispose();
      for (const m of own.mats) m.dispose();
      for (const t of own.texs) t.dispose();
      root.removeFromParent();
    },
  };
  return env;
}
