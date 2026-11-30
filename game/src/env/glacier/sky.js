// Sky for the glacier: a banded dome redrawn from the look's ramp, twinkling stars + moon + aurora (night, clear only),
// sun + glare + drifting clouds (by day), a pixel-banded cloud ceiling that closes in with the weather. setLook() blends it
// all by the sky (look.js). The dome, stars, moon, sun and clouds ride with the camera (so they sit at infinity); the aurora
// is fixed in the world.
import { rng } from './geometry.js';
import * as SP from './skypaint.js';

const DOME = 80, SPHERE = 74;
const AURORA = [
  [[93, 255, 180], [60, 220, 170], [44, 180, 190], [90, 130, 235], [150, 105, 240], [170, 100, 240]],
  [[110, 255, 170], [70, 235, 180], [60, 190, 200], [100, 150, 240], [180, 110, 240], [200, 110, 230]],
  [[140, 200, 255], [120, 170, 250], [150, 130, 250], [190, 120, 245], [220, 120, 230], [230, 130, 220]],
];

export function createSky(THREE, { camera, tex, reducedMotion }) {
  const root = new THREE.Group(), follow = new THREE.Group();
  root.add(follow);
  const own = []; // things to dispose
  const keep = (x) => { own.push(x); return x; };
  const uT = { value: 0 }, uPx = { value: Math.min(2, globalThis.devicePixelRatio || 1) }, uStars = { value: 1 };

  // dome
  const skyData = new Uint8Array(SP.SKY_W * SP.SKY_H * 4), skyTex = keep(new THREE.DataTexture(skyData, SP.SKY_W, SP.SKY_H, THREE.RGBAFormat));
  skyTex.colorSpace = THREE.SRGBColorSpace; skyTex.magFilter = skyTex.minFilter = THREE.NearestFilter; skyTex.generateMipmaps = false; skyTex.needsUpdate = true;
  let skyKey = '';
  const domeMat = keep(new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false, depthWrite: false }));
  const dome = new THREE.Mesh(keep(new THREE.SphereGeometry(DOME, 48, 24)), domeMat);
  dome.renderOrder = -100; dome.frustumCulled = false;
  follow.add(dome);

  // stars (night)
  const r = rng(77), N = 760, pos = new Float32Array(N * 3), ph = new Float32Array(N), sz = new Float32Array(N), col = new Float32Array(N * 3);
  const tints = [[1, 1, 1], [0.74, 0.85, 1], [1, 0.91, 0.75]], tc = new THREE.Color();
  for (let i = 0; i < N; i++) {
    const az = r() * Math.PI * 2, el = 0.03 + Math.pow(r(), 1.9) * 1.45, e = Math.min(1.5, el);
    pos.set([Math.sin(az) * Math.cos(e) * SPHERE, Math.sin(e) * SPHERE, Math.cos(az) * Math.cos(e) * SPHERE], i * 3);
    ph[i] = r(); sz[i] = r() < 0.12 ? 7 : 4;
    const t = tints[r() < 0.25 ? 2 : r() < 0.5 ? 1 : 0]; tc.setRGB(t[0], t[1], t[2], THREE.SRGBColorSpace); col.set([tc.r, tc.g, tc.b], i * 3);
  }
  const starGeo = keep(new THREE.BufferGeometry());
  starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); starGeo.setAttribute('aPh', new THREE.BufferAttribute(ph, 1));
  starGeo.setAttribute('aSz', new THREE.BufferAttribute(sz, 1)); starGeo.setAttribute('aCol', new THREE.BufferAttribute(col, 3));
  const starMat = keep(new THREE.ShaderMaterial({
    uniforms: { uT, uPx, uStars }, transparent: true, depthWrite: false, fog: false,
    vertexShader: `attribute float aPh; attribute float aSz; attribute vec3 aCol; uniform float uT; uniform float uPx; uniform float uStars; varying vec3 vC; varying float vA; varying float vBig;
      void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = aSz * uPx; vBig = aSz > 4.0 ? 1.0 : 0.0;
        float v = 0.5 + 0.5 * sin(uT * (0.4 + fract(aPh * 7.3) * 1.2) + aPh * 6.283); vA = (v < 0.25 ? 0.0 : 0.35 + 0.65 * v) * uStars; vC = aCol; }`,
    fragmentShader: `varying vec3 vC; varying float vA; varying float vBig;
      void main(){ if (vA < 0.01) discard; if (vBig > 0.5) { vec2 p = abs(gl_PointCoord - 0.5); if (p.x > 0.17 && p.y > 0.17) discard; } gl_FragColor = vec4(vC, vA); }`,
  }));
  const stars = new THREE.Points(starGeo, starMat); stars.frustumCulled = false; stars.renderOrder = -90;
  follow.add(stars);

  // a flat sprite at a direction on the sky sphere
  const sprite = (map, size, az, el, dist = SPHERE) => {
    const m = new THREE.Mesh(keep(new THREE.PlaneGeometry(size, size)), keep(new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, fog: false })));
    m.position.set(Math.sin(az) * Math.cos(el) * dist, Math.sin(el) * dist, -Math.cos(az) * Math.cos(el) * dist);
    m.lookAt(0, 0, 0); m.renderOrder = -80; m.frustumCulled = false;
    return m;
  };
  root.updateMatrixWorld(true);
  const moon = sprite(tex.dark.moon, 14.4, -0.18, 0.11);
  const sun = sprite(tex.light.sun, 19.2, -0.18, 0.11);
  const glare = sprite(tex.light.glare, 26, -0.18, 0.11, SPHERE - 0.5);
  glare.material.blending = THREE.AdditiveBlending;
  follow.add(moon, sun, glare);

  // clouds (day): five drifting pixel clouds
  const clouds = tex.light.clouds.map((t, i) => {
    const w = t.image.width * 0.38, h = t.image.height * 0.38, rr = rng(900 + i);
    const m = new THREE.Mesh(keep(new THREE.PlaneGeometry(w, h)), keep(new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, fog: false })));
    m.renderOrder = -85; m.frustumCulled = false;
    m.userData = { az: -1.7 + (i + 0.3 + rr() * 0.4) * 0.68, el: 0.06 + rr() * 0.17, sp: 0.0045 + rr() * 0.006 };
    follow.add(m); return m;
  });
  const placeClouds = (t) => {
    for (const m of clouds) {
      const u = m.userData; let az = u.az + t * u.sp; az = ((az + 1.8) % 3.6 + 3.6) % 3.6 - 1.8;
      m.position.set(Math.sin(az) * Math.cos(u.el) * 70, Math.sin(u.el) * 70, -Math.cos(az) * Math.cos(u.el) * 70);
      m.lookAt(follow.position);
    }
  };

  // aurora (night): three additive curtains, banded in five steps in steps
  const curtains = [
    { R: 62, a0: -1.75, a1: 1.7, base: 2, H: 34, a: 0.8, sp: 0.07, set: 0, ph: 0 },
    { R: 58, a0: -1.5, a1: 1.6, base: 4, H: 28, a: 0.55, sp: -0.05, set: 1, ph: 2 },
    { R: 66, a0: -1.6, a1: 1.3, base: 7, H: 24, a: 0.3, sp: 0.04, set: 2, ph: 4 },
  ].map((c) => {
    const seg = 160, p = [], t = [], u = [], idx = [];
    for (let i = 0; i <= seg; i++) for (let k = 0; k < 2; k++) { p.push(0, 0, 0); t.push(k); u.push(i / seg); if (k === 0 && i < seg) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } }
    const g = keep(new THREE.BufferGeometry());
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(p), 3)); g.setAttribute('aT', new THREE.BufferAttribute(new Float32Array(t), 1)); g.setAttribute('aU', new THREE.BufferAttribute(new Float32Array(u), 1)); g.setIndex(idx);
    const m = keep(new THREE.ShaderMaterial({
      uniforms: { uT, uC: { value: AURORA[c.set].map(([x, y, z]) => new THREE.Vector3(x / 255, y / 255, z / 255)) }, uP: { value: new THREE.Vector4(c.R, c.a0, c.a1, c.base) }, uQ: { value: new THREE.Vector4(c.H, c.a, c.sp, c.ph) }, uBoost: { value: 1 } },
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false,
      vertexShader: `attribute float aT; attribute float aU; uniform float uT; uniform vec4 uP; uniform vec4 uQ; varying float vT; varying float vU; varying float vI;
        void main(){ float w = sin(aU * 21.0 + uT * uQ.z * 3.0) + 0.5 * sin(aU * 40.0 - uT * uQ.z * 3.0 + uQ.w);
          float inten = 0.5 + 0.5 * sin(aU * 9.0 + uT * 0.2 + uQ.w); vI = inten;
          float ang = mix(uP.y, uP.z, aU); float R = uP.x + w * 2.5;
          float h = uQ.x * (0.5 + 0.5 * inten) * (0.92 + 0.08 * sin(aU * 110.0));
          vec3 p = vec3(sin(ang) * R, uP.w + w * 1.6 + aT * h, -cos(ang) * R); vT = aT; vU = aU;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`,
      fragmentShader: `uniform vec3 uC[6]; uniform vec4 uQ; uniform float uBoost; varying float vT; varying float vU; varying float vI;
        void main(){ float k = floor(clamp(vT, 0.0, 0.999) * 5.0); int ci = int(k) + (k > 3.5 ? 1 : 0); vec3 c = uC[ci];
          float al = (1.0 - k / 5.0) * uQ.y * (0.35 + 0.65 * vI) * uBoost * (0.88 + 0.12 * sin(vU * 150.0));
          al = al * 2.1 * smoothstep(0.0, 0.22, vU) * (1.0 - smoothstep(0.78, 1.0, vU)); if (al < 0.05) discard; gl_FragColor = vec4(c * al, al); }`,
    }));
    const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = -70;
    root.add(mesh);
    return mesh;
  });

  placeClouds(14);

  // cloud ceiling: pixel-banded noise on a ring, shown as the weather clouds over (the five sprites above are the fair-weather clouds)
  const noise = keep(new THREE.DataTexture(SP.cloudNoise(), SP.CLOUD_W, SP.CLOUD_H, THREE.RGBAFormat));
  noise.wrapS = noise.wrapT = THREE.RepeatWrapping; noise.magFilter = noise.minFilter = THREE.NearestFilter; noise.needsUpdate = true;
  const cloudU = { tNoise: { value: noise }, uCover: { value: 0 }, uLight: { value: new THREE.Vector3(1, 1, 1) }, uShadow: { value: new THREE.Vector3(0.5, 0.6, 0.8) }, uOff: { value: 0 } };
  const ceiling = new THREE.Mesh(keep(new THREE.CylinderGeometry(76, 76, 40, 64, 1, true)), keep(new THREE.ShaderMaterial({
    uniforms: cloudU, transparent: true, depthWrite: false, side: THREE.BackSide, fog: false,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D tNoise; uniform float uCover; uniform vec3 uLight; uniform vec3 uShadow; uniform float uOff; varying vec2 vUv;
      void main(){
        float n = texture2D(tNoise, vec2(vUv.x * 9.0 + uOff, vUv.y * 2.2)).r;
        float env = smoothstep(0.0, 0.28, vUv.y) * (1.0 - smoothstep(0.6, 1.0, vUv.y));
        float v = n * 0.75 + env * 0.4;
        float thr = mix(1.12, 0.4, uCover);
        float band = (v - thr) / max(0.001, 1.0 - thr);
        if (band <= 0.0) discard;
        vec3 c = band < 0.22 ? uShadow : band < 0.5 ? mix(uShadow, uLight, 0.55) : uLight;
        gl_FragColor = vec4(c, band < 0.07 ? 0.55 : 0.94); }`,
  })));
  ceiling.position.y = 16; ceiling.renderOrder = -78; ceiling.frustumCulled = false; ceiling.visible = false; follow.add(ceiling);

  // sun path: rises right at dawn, sets left at dusk, low behind the peaks; `e` is the dawn lean (1 dawn, 0 dusk)
  const sunSpot = (d, e) => {
    const lowAz = -0.6 + 1.0 * e, k = d < 0.35 ? d / 0.35 : (d - 0.35) / 0.65;
    return d < 0.35 ? [lowAz, -0.14 + 0.18 * k] : [lowAz + (-0.18 - lowAz) * k, 0.04 + 0.08 * k];
  };
  const put = (m, az, el, dist) => m.position.set(Math.sin(az) * Math.cos(el) * dist, Math.sin(el) * dist, -Math.cos(az) * Math.cos(el) * dist);
  const lerp3 = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  let time = reducedMotion ? 14 : 0, glareOn = false;
  const tint = (mat, rgb) => mat.color.setRGB(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, THREE.SRGBColorSpace);
  return {
    root,
    // l: the blended look (look.js), st: the eased state { d, e, cloud, ... }, fl: lightning flash 0..1
    setLook(l, st, fl) {
      const ramp = fl > 0.01 ? l.ramp.map((c, i) => lerp3(c, [214, 228, 255], fl * (0.18 + 0.4 * (i / 7)))) : l.ramp;
      const key = ramp.map((c) => Math.round(c[0]) + ',' + Math.round(c[1]) + ',' + Math.round(c[2])).join(';');
      if (key !== skyKey) { skyKey = key; SP.paintSkyGradient(skyData, ramp); skyTex.needsUpdate = true; }
      uStars.value = l.stars; stars.visible = l.stars > 0.02;
      moon.material.opacity = l.moon; moon.visible = l.moon > 0.01;
      const [az, el] = sunSpot(st.d, st.e);
      put(sun, az, el, SPHERE); put(glare, az, el, SPHERE - 0.5); follow.updateMatrixWorld(true); sun.lookAt(follow.position); glare.lookAt(follow.position);
      tint(sun.material, l.sunCol); sun.material.opacity = Math.min(1, l.sun); sun.visible = l.sun > 0.01;
      tint(glare.material, l.sunCol); glare.material.opacity = Math.min(1, l.glare); glare.visible = glareOn = l.glare > 0.01;
      for (const c of clouds) { tint(c.material, l.cloudTint); c.material.opacity = l.cloudSprite; c.visible = l.cloudSprite > 0.02; }
      const cover = Math.max(0, Math.min(1, (st.cloud - 0.12) / 0.88));
      cloudU.uCover.value = cover; ceiling.visible = cover > 0.05;
      cloudU.uLight.value.set(l.cloudLight[0] / 255, l.cloudLight[1] / 255, l.cloudLight[2] / 255); cloudU.uShadow.value.set(l.cloudShadow[0] / 255, l.cloudShadow[1] / 255, l.cloudShadow[2] / 255);
      for (const c of curtains) { c.material.uniforms.uBoost.value = l.aurora; c.visible = l.aurora > 0.01; }
    },
    update(dt) {
      follow.position.copy(camera.position);
      if (!reducedMotion) time += dt;
      uT.value = time;
      placeClouds(time);
      cloudU.uOff.value = reducedMotion ? 0 : time * 0.0016;
      if (glareOn) { const k = reducedMotion ? 1 : 0.8 + 0.2 * Math.sin(time * 0.6); glare.scale.setScalar(k); }
    },
    dispose() { for (const o of own) o.dispose?.(); },
  };
}
