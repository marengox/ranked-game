// Weather for the haunted tower, drawn in its own way: slanted rain streaks and ripples on the flagstones with puddle
// glints, drifting snow that settles on the graves, a pixel-banded cloud ceiling, stars, and lightning that flashes the
// tower window. Everything is GPU-animated or instanced; nothing allocates per frame. update() takes the eased amounts
// { cloud, rain, snow, fog, storm, wet, acc } (0..1) and the look from look.js. Under reduced motion nothing moves:
// rain is a lighter static set of streaks, snow hangs, and no lightning flashes (the window just glows).
import { rng } from './kit.js';
import * as S from './skypaint.js';
import { toCanvas } from '../../pixel/engine.js';

const RAIN_N = 760, SNOW_N = 760, RIPPLE_N = 44;

export function createWeather(THREE, { root, renderer, camera, gradient, reducedMotion, lowQ, geos, mats, PODIUM_BOUNDS }) {
  void PODIUM_BOUNDS;
  const own = [];
  const track = (o) => { own.push(o); return o; };
  const uT = { value: 0 }, uPx = { value: Math.min(2, globalThis.devicePixelRatio || 1) }, uRes = { value: new THREE.Vector2(1440, 900) };
  const px = (s, repeat = false) => { const t = track(new THREE.CanvasTexture(toCanvas(s))); t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.colorSpace = THREE.SRGBColorSpace; if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; };
  const mesh = (g, m, order) => { geos.push(g); mats.push(m); const o = new THREE.Mesh(g, m); if (order != null) o.renderOrder = order; root.add(o); return o; };
  const R = rng(1234);

  // ---------------- clouds: a pixel-banded ceiling on a ring around the tower ----------------
  const noise = track(new THREE.DataTexture(S.cloudNoise(), S.CLOUD_W, S.CLOUD_H, THREE.RGBAFormat));
  noise.wrapS = noise.wrapT = THREE.RepeatWrapping; noise.magFilter = noise.minFilter = THREE.NearestFilter; noise.needsUpdate = true;
  const cloudU = { tNoise: { value: noise }, uCover: { value: 0 }, uLight: { value: new THREE.Vector3(1, 1, 1) }, uShadow: { value: new THREE.Vector3(0.4, 0.4, 0.5) }, uOff: { value: 0 }, uA: { value: 1 } };
  const cloudMat = new THREE.ShaderMaterial({
    uniforms: cloudU, transparent: true, depthWrite: false, side: THREE.BackSide, fog: false,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D tNoise; uniform float uCover; uniform vec3 uLight; uniform vec3 uShadow; uniform float uOff; uniform float uA; varying vec2 vUv;
      void main(){
        float n = texture2D(tNoise, vec2(vUv.x * 8.0 + uOff, vUv.y * 2.0)).r;
        float env = smoothstep(0.0, 0.3, vUv.y) * (1.0 - smoothstep(0.62, 1.0, vUv.y));
        float v = n * 0.75 + env * 0.4;
        float thr = mix(1.12, 0.42, uCover);
        float band = (v - thr) / max(0.001, 1.0 - thr);
        if (band <= 0.0) discard;
        vec3 c = band < 0.22 ? uShadow : band < 0.5 ? mix(uShadow, uLight, 0.55) : uLight;
        gl_FragColor = vec4(c, uA * (band < 0.07 ? 0.55 : 0.92)); }`,
  });
  const clouds = mesh(new THREE.CylinderGeometry(62, 62, 36, 64, 1, true), cloudMat, -60); clouds.position.set(0, 12, -1.5); clouds.frustumCulled = false;

  // ---------------- stars ----------------
  const sr = rng(77), sPos = new Float32Array(380 * 3), sPh = new Float32Array(380), sSz = new Float32Array(380);
  for (let i = 0; i < 380; i++) {
    const az = sr() * Math.PI * 2, el = 0.05 + Math.pow(sr(), 1.6) * 1.35;
    sPos.set([Math.sin(az) * Math.cos(el) * 64, Math.sin(el) * 64, Math.cos(az) * Math.cos(el) * 64 - 1.5], i * 3); sPh[i] = sr(); sSz[i] = sr() < 0.14 ? 6 : 3.5;
  }
  const starG = new THREE.BufferGeometry(); starG.setAttribute('position', new THREE.BufferAttribute(sPos, 3)); starG.setAttribute('aPh', new THREE.BufferAttribute(sPh, 1)); starG.setAttribute('aSz', new THREE.BufferAttribute(sSz, 1));
  const starU = { uT, uPx, uA: { value: 1 } };
  const starMat = new THREE.ShaderMaterial({
    uniforms: starU, transparent: true, depthWrite: false, fog: false,
    vertexShader: `attribute float aPh; attribute float aSz; uniform float uT; uniform float uPx; uniform float uA; varying float vA; varying float vBig;
      void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_PointSize = aSz * uPx; vBig = aSz > 4.0 ? 1.0 : 0.0;
        float v = 0.5 + 0.5 * sin(uT * (0.5 + fract(aPh * 7.3)) + aPh * 6.283); vA = uA * (v < 0.2 ? 0.25 : 0.45 + 0.55 * v); }`,
    fragmentShader: `varying float vA; varying float vBig; void main(){ if (vA < 0.02) discard; if (vBig > 0.5) { vec2 p = abs(gl_PointCoord - 0.5); if (p.x > 0.17 && p.y > 0.17) discard; } gl_FragColor = vec4(0.82, 0.8, 1.0, vA); }`,
  });
  const stars = new THREE.Points(starG, starMat); stars.frustumCulled = false; stars.renderOrder = -90; geos.push(starG); mats.push(starMat); root.add(stars);

  // ---------------- rain: slanted streaks, two pixels wide, built in screen space ----------------
  const quad = new THREE.InstancedBufferGeometry();
  quad.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3)); quad.setIndex([0, 1, 2, 0, 2, 3]);
  const seeds = new Float32Array(RAIN_N * 4); for (let i = 0; i < seeds.length; i++) seeds[i] = R();
  quad.setAttribute('aS', new THREE.InstancedBufferAttribute(seeds, 4)); quad.instanceCount = 0;
  const rainU = { uT, uPx, uRes, uWind: { value: 0.3 }, uSpeed: { value: 15 }, uA: { value: 0 }, uCol: { value: new THREE.Color(0xc8c0f0) } };
  const rainMat = new THREE.ShaderMaterial({
    uniforms: rainU, transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide,
    vertexShader: `attribute vec4 aS; uniform float uT; uniform float uPx; uniform vec2 uRes; uniform float uWind; uniform float uSpeed; uniform float uA; varying float vA;
      void main(){
        float H = 15.0; float fall = uSpeed * (0.85 + aS.z * 0.3);
        float y = mod(aS.w * H - uT * fall, H);
        vec3 head = vec3((aS.x - 0.5) * 32.0 + uWind * (H - y) * 0.42, y, (aS.y - 0.5) * 30.0 - 1.0);
        float len = 0.75 + aS.z * 0.55;
        vec3 tail = head + vec3(-uWind * 0.42, 1.0, 0.0) * len;
        vec4 h = projectionMatrix * viewMatrix * vec4(head, 1.0), t = projectionMatrix * viewMatrix * vec4(tail, 1.0);
        if (h.w < 4.0 || t.w < 4.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vA = 0.0; return; }
        vec2 a = h.xy / h.w, b = t.xy / t.w; vec2 d = (a - b) * uRes * 0.5; float dl = max(length(d), 0.001); vec2 dir = d / dl; vec2 perp = vec2(-dir.y, dir.x);
        vec2 p = mix(b, a, position.y) + perp * position.x * (uPx * 2.0) * 2.0 / uRes;
        float w = mix(t.w, h.w, position.y); float z = mix(t.z, h.z, position.y);
        gl_Position = vec4(p * w, z, w);
        vA = uA * (0.45 + aS.z * 0.55) * smoothstep(0.0, 1.2, y) * smoothstep(0.0, 6.0, h.w - 4.0); }`,
    fragmentShader: 'uniform vec3 uCol; varying float vA; void main(){ if (vA < 0.02) discard; gl_FragColor = vec4(uCol, vA); }',
  });
  const rain = new THREE.Mesh(quad, rainMat); rain.frustumCulled = false; rain.renderOrder = 12; root.add(rain); geos.push(quad); mats.push(rainMat);

  // ---------------- snow: square flakes drifting and swirling ----------------
  const fpos = new Float32Array(SNOW_N * 3), fs = new Float32Array(SNOW_N * 4), fr = rng(909);
  for (let i = 0; i < SNOW_N; i++) { fpos.set([(fr() - 0.5) * 30, fr() * 13, (fr() - 0.5) * 28 - 1], i * 3); fs.set([fr(), fr(), fr(), fr()], i * 4); }
  const snowG = new THREE.BufferGeometry(); snowG.setAttribute('position', new THREE.BufferAttribute(fpos, 3)); snowG.setAttribute('aS', new THREE.BufferAttribute(fs, 4)); snowG.setDrawRange(0, 0);
  const snowU = { uT, uPx, uCol: { value: new THREE.Color(0xffffff) }, uA: { value: 0 }, uWind: { value: 0.6 } };
  const snowMat = new THREE.ShaderMaterial({
    uniforms: snowU, transparent: true, depthWrite: false, fog: false,
    vertexShader: `attribute vec4 aS; uniform float uT; uniform float uPx; uniform float uA; uniform float uWind; varying float vA;
      void main(){ vec3 p = position; p.y = mod(p.y - uT * (0.55 + aS.x * 0.9), 13.0);
        p.x += sin(uT * 0.6 + aS.y * 6.283) * 0.7 + uWind * (13.0 - p.y) * 0.12; p.z += cos(uT * 0.45 + aS.x * 6.283) * 0.5;
        vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv;
        float big = aS.z > 0.82 ? 1.0 : 0.0; gl_PointSize = clamp(uPx * 20.0 * (1.4 + big * 1.4) / -mv.z, 3.0 * uPx, 9.0 * uPx);
        vA = uA * (0.7 + aS.w * 0.3) * smoothstep(0.0, 1.0, p.y) * (1.0 - smoothstep(10.0, 13.0, p.y)) * step(1.5, -mv.z); }`,
    fragmentShader: 'uniform vec3 uCol; varying float vA; void main(){ if (vA < 0.02) discard; gl_FragColor = vec4(uCol, vA); }',
  });
  const flakes = new THREE.Points(snowG, snowMat); flakes.frustumCulled = false; flakes.renderOrder = 12; root.add(flakes); geos.push(snowG); mats.push(snowMat);

  // ---------------- ripples on the flagstones ----------------
  const rpos = new Float32Array(RIPPLE_N * 3), rs = new Float32Array(RIPPLE_N * 2), rr = rng(555);
  for (let i = 0; i < RIPPLE_N; i++) { rpos.set([(rr() - 0.5) * 15, 0.05, -4 + rr() * 12], i * 3); rs.set([rr(), rr()], i * 2); }
  const ripG = new THREE.BufferGeometry(); ripG.setAttribute('position', new THREE.BufferAttribute(rpos, 3)); ripG.setAttribute('aR', new THREE.BufferAttribute(rs, 2)); ripG.setDrawRange(0, 0);
  const ripU = { uT, uPx, uA: { value: 0 }, uCol: { value: new THREE.Color(0xd8d0ff) } };
  const ripMat = new THREE.ShaderMaterial({
    uniforms: ripU, transparent: true, depthWrite: false, fog: false,
    vertexShader: `attribute vec2 aR; uniform float uT; uniform float uPx; uniform float uA; varying float vP; varying float vA;
      void main(){ float ph = fract(uT * (0.7 + aR.y * 0.5) + aR.x); vP = ph; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(uPx * (10.0 + ph * 150.0) / -mv.z, 3.0 * uPx, 60.0 * uPx); vA = uA * (1.0 - ph) * step(1.0, -mv.z); }`,
    fragmentShader: `uniform vec3 uCol; varying float vP; varying float vA;
      void main(){ vec2 q = floor((gl_PointCoord - 0.5) * 14.0) / 7.0; float d = length(vec2(q.x, q.y * 2.4)); float ring = abs(d - vP * 0.95);
        if (ring > 0.16 || vA < 0.02 || abs(q.y) > 0.42) discard; gl_FragColor = vec4(uCol, vA * (ring < 0.09 ? 1.0 : 0.5)); }`,
  });
  const ripples = new THREE.Points(ripG, ripMat); ripples.frustumCulled = false; ripples.renderOrder = 3; root.add(ripples); geos.push(ripG); mats.push(ripMat);

  // ---------------- puddles with glints ----------------
  const puddleTex = px(S.puddle());
  const puddleMat = new THREE.MeshBasicMaterial({ map: puddleTex, transparent: true, depthWrite: false, opacity: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const puddleParts = [];
  for (const [x, z, w, d, ry] of [[-4.6, 3.4, 2.2, 0.9, 0.1], [4.7, 3.7, 2.0, 0.8, -0.15], [-1.3, 5.1, 2.4, 0.9, 0.05], [1.7, 5.4, 1.8, 0.7, -0.1], [-6.0, 0.9, 1.6, 0.7, 0.3], [6.3, 0.8, 1.7, 0.7, -0.2], [-2.0, -1.4, 1.5, 0.6, 0.2], [2.9, -1.6, 1.4, 0.55, -0.3]]) {
    const g = new THREE.PlaneGeometry(w, d); g.rotateX(-Math.PI / 2); g.rotateY(ry); g.translate(x, 0.045, z); puddleParts.push(g);
  }
  let pm = null; { const P = [], N = [], U = []; for (const g of puddleParts) { const gi = g.toNonIndexed(); for (const k of ['position', 'normal', 'uv']) (k === 'position' ? P : k === 'normal' ? N : U).push(...gi.attributes[k].array); g.dispose(); gi.dispose(); } pm = new THREE.BufferGeometry(); pm.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); pm.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); pm.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); }
  mesh(pm, puddleMat, 2);

  // ---------------- lightning bolts in the sky ----------------
  const bolts = [1, 2, 3].map((seed) => {
    const m = new THREE.SpriteMaterial({ map: px(S.bolt(seed * 31)), color: 0xe8e0ff, transparent: true, depthWrite: false, fog: false, opacity: 0, blending: THREE.AdditiveBlending });
    const s = new THREE.Sprite(m); s.scale.set(7, 22, 1); s.renderOrder = -35; s.visible = false; root.add(s); mats.push(m); return s;
  });
  const boltSpots = [[12, 16], [18, 15], [7, 17], [22, 13]];

  // ---------------- snow on the stone: lumps on the graves, patches on the flagstones ----------------
  const lumpGeo = new THREE.BoxGeometry(1, 1, 1); lumpGeo.translate(0, 0.5, 0); geos.push(lumpGeo);
  const coneGeo = new THREE.ConeGeometry(0.5, 1, 6); coneGeo.translate(0, 0.5, 0); geos.push(coneGeo);
  const snowTint = new THREE.Color(0xffffff);
  const lumpMat = new THREE.MeshToonMaterial({ gradientMap: gradient, color: snowTint, emissive: 0x303848 }); mats.push(lumpMat);
  const lumps = [], cones = []; // [x, y, z, sx, sy, sz, ry, tilt]
  const lump = (x, y, z, sx, sy, sz, ry = 0) => lumps.push([x, y, z, sx, sy, sz, ry]);
  const cone = (x, y, z, sx, sy, sz) => cones.push([x, y, z, sx, sy, sz, 0]);
  // graves (kind, x, z, scale) must match the graves in index.js: caps on arches, cross arms and plinths
  const addGrave = (kind, x, z, s) => {
    if (kind === 'tomb') lump(x, 0.8 * s, z, 0.62 * s, 0.17 * s, 0.38 * s);
    else if (kind === 'cross') { lump(x, 1.68 * s, z, 0.3 * s, 0.1 * s, 0.3 * s); lump(x, 1.3 * s, z, 0.95 * s, 0.1 * s, 0.29 * s); lump(x, 0.26 * s, z, 0.8 * s, 0.08 * s, 0.6 * s); }
    else if (kind === 'obelisk') { cone(x, 2.0 * s, z, 0.24 * s, 0.34 * s, 0.24 * s); lump(x, 0.3 * s, z, 0.9 * s, 0.08 * s, 0.9 * s); }
  };
  const api = { addGrave, lump, cone, finish };
  const lumpMesh = { v: null }, coneMesh = { v: null }, M = new THREE.Matrix4(), Qn = new THREE.Quaternion(), Ev = new THREE.Euler(), Vp = new THREE.Vector3(), Vs = new THREE.Vector3();
  let lastAcc = -1;
  function finish() {
    for (const [list, geo, key] of [[lumps, lumpGeo, lumpMesh], [cones, coneGeo, coneMesh]]) {
      const m = new THREE.InstancedMesh(geo, lumpMat, Math.max(1, list.length)); m.count = list.length; m.frustumCulled = false; m.renderOrder = 1; root.add(m); key.v = { m, list };
    }
  }
  const patchTex = px(S.snowPatch(), true); patchTex.repeat.set(5, 5);
  const patchMat = new THREE.MeshToonMaterial({ gradientMap: gradient, map: patchTex, transparent: true, alphaTest: 0.45, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }); mats.push(patchMat);
  const patchG = new THREE.CircleGeometry(11.5, 40); patchG.rotateX(-Math.PI / 2); patchG.translate(0, 0.035, -1.5);
  mesh(patchG, patchMat, 2);
  const ringTier = (r0, r1, y) => { const g = new THREE.RingGeometry(r0, r1, 48); g.rotateX(-Math.PI / 2); g.translate(0, y, -4.6); const uv = g.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setXY(k, g.attributes.position.getX(k) / 3, g.attributes.position.getZ(k) / 3); const o = mesh(g, patchMat, 3); return o; };
  ringTier(3.0, 3.5, 0.46); ringTier(2.5, 3.0, 0.86);

  const col = new THREE.Color();
  let flash = 0, nextStrike = 2.2, strikeAt = -1, boltI = 0, boltT = 99, sr2 = rng(4242);
  const pulses = []; // [time since strike, amp]
  let hold = 0; // dev: strike(seconds) keeps the flash at full for that long (screenshots)
  const fire = () => { pulses.length = 0; pulses.push([0, 1], [0.14, 0.55], [0.34, 0.95]); boltI = (boltI + 1) % bolts.length; const [bx, by] = boltSpots[(sr2() * boltSpots.length) | 0]; bolts[boltI].position.set(bx, by, -54); boltT = 0; strikeAt = 0; };
  api.strike = (holdFor = 0) => { fire(); hold = holdFor; };
  api.flash = () => flash;

  // amounts w, look l, sky colour helpers come from index.js
  api.update = (dt, t, w, l, quality = 1) => {
    renderer?.getDrawingBufferSize?.(uRes.value);
    const tt = reducedMotion ? 0 : t;
    uT.value = tt;
    // clouds and stars
    cloudU.uCover.value = Math.min(1, w.cloud); cloudU.uOff.value = reducedMotion ? 0 : tt * 0.0016;
    cloudU.uLight.value.set(l.cloudLight[0] / 255, l.cloudLight[1] / 255, l.cloudLight[2] / 255); cloudU.uShadow.value.set(l.cloudShadow[0] / 255, l.cloudShadow[1] / 255, l.cloudShadow[2] / 255);
    clouds.visible = w.cloud > 0.04; starU.uA.value = l.stars; stars.visible = l.stars > 0.02;
    // rain: lighter and still under reduced motion
    const rm = reducedMotion ? 0.6 : 1, ra = Math.min(1, w.rain) * rm;
    quad.instanceCount = ra > 0.01 ? Math.max(1, Math.floor(RAIN_N * ra * (lowQ ? 0.55 : 1))) : 0; rain.visible = quad.instanceCount > 0;
    rainU.uA.value = Math.min(1, 0.35 + 0.65 * w.rain) * (reducedMotion ? 0.8 : 1); rainU.uWind.value = 0.28 + 0.5 * w.storm; rainU.uSpeed.value = 13 + 7 * w.storm;
    // rain colour: pale against the dark, a grey-blue against the bright
    const lum = (l.fog[0] + l.fog[1] + l.fog[2]) / 765; col.setRGB(0.62 + 0.3 * (1 - lum) - 0.18 * lum, 0.6 + 0.28 * (1 - lum) - 0.14 * lum, 0.82 + 0.16 * (1 - lum) - 0.1 * lum); rainU.uCol.value.copy(col);
    // snow
    snowG.setDrawRange(0, w.snow > 0.01 ? Math.max(1, Math.floor(SNOW_N * Math.min(1, w.snow) * (lowQ ? 0.55 : 1))) : 0); flakes.visible = w.snow > 0.01;
    snowU.uA.value = Math.min(1, 0.45 + 0.55 * w.snow); snowU.uWind.value = 0.3 + 0.8 * w.fog;
    col.setRGB(l.snow[0] / 255, l.snow[1] / 255, l.snow[2] / 255, THREE.SRGBColorSpace); snowU.uCol.value.copy(col);
    // ripples + puddles from wetness
    const wet = Math.min(1, w.wet), rip = Math.min(1, w.rain) * rm;
    ripG.setDrawRange(0, rip > 0.02 ? Math.max(1, Math.floor(RIPPLE_N * rip)) : 0); ripples.visible = rip > 0.02; ripU.uA.value = 0.9 * Math.min(1, rip * 2 + 0.3);
    col.setRGB(0.78 + 0.2 * (1 - lum), 0.76 + 0.2 * (1 - lum), 0.96, THREE.SRGBColorSpace); ripU.uCol.value.copy(col);
    puddleMat.opacity = wet * 0.95; puddleMat.visible = wet > 0.02;
    col.setRGB(l.ramp[5][0] / 255 * 0.55 + 0.45, l.ramp[5][1] / 255 * 0.55 + 0.45, l.ramp[5][2] / 255 * 0.55 + 0.45, THREE.SRGBColorSpace); puddleMat.color.copy(col);
    // snow on the stone
    const acc = Math.min(1, w.acc);
    patchMat.alphaTest = 1 - 0.99 * Math.pow(acc, 0.8); patchMat.opacity = 1; patchMat.visible = acc > 0.02;
    col.setRGB(l.snow[0] / 255, l.snow[1] / 255, l.snow[2] / 255, THREE.SRGBColorSpace); lumpMat.color.copy(col); patchMat.color.copy(col);
    if (Math.abs(acc - lastAcc) > 0.004) {
      lastAcc = acc;
      for (const key of [lumpMesh, coneMesh]) if (key.v) {
        key.v.list.forEach(([x, y, z, sx, sy, sz, ry], i) => { M.compose(Vp.set(x, y, z), Qn.setFromEuler(Ev.set(0, ry, 0)), Vs.set(sx, sy * acc, sz)); key.v.m.setMatrixAt(i, M); });
        key.v.m.instanceMatrix.needsUpdate = true; key.v.m.visible = acc > 0.03;
      }
    }
    // lightning
    let f = 0;
    if (reducedMotion) f = 0.3 * w.storm;
    else if (w.storm > 0.05) {
      if (t >= nextStrike) { fire(); nextStrike = t + (3.2 + sr2() * 6) / (0.55 + w.storm); }
      if (strikeAt >= 0) {
        strikeAt += dt; for (const p of pulses) p[0] += dt;
        for (const [pt, amp] of pulses) if (pt >= 0 && pt < 0.5) f = Math.max(f, amp * Math.exp(-pt * 7));
        if (strikeAt > 0.9) strikeAt = -1;
      }
      boltT += dt;
    }
    if (hold > 0) { hold -= dt; f = 1; boltT = 0; }
    flash = f * Math.min(1, 0.4 + w.storm);
    for (const [i, b] of bolts.entries()) { const on = i === boltI && boltT < 0.4 && flash > 0.04 && !reducedMotion; b.visible = on; b.material.opacity = on ? Math.min(1, flash * 1.2) : 0; }
    if (!reducedMotion && w.storm <= 0.05) { strikeAt = -1; flash = 0; for (const b of bolts) b.visible = false; nextStrike = Math.max(nextStrike, t + 1.5); }
  };

  api.dispose = () => { for (const o of own) o.dispose?.(); };
  return api;
}
