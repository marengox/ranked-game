// Meadow route: the diorama for the Apr-Jun season. Stylised low-poly geometry with hand-drawn pixel textures
// (art.js), toon shading, fog and a sky dome. It follows the sky (docs/ranked-game.md "Sky"): night, dawn, day and dusk blend by
// daylight (each with its own palette and lights), and the weather is drawn in the meadow's own way: rain with ripples on the pond
// and a rainbow when it clears, drifting snow that settles, morning mist, fog, thunderstorms; fireflies come out at night.
import { bakeKit, disposeKits } from './art.js';
import * as L from './layout.js';
import { scatter } from './scatter.js';
import { makeGeo } from './geo.js';
import { Swarm, swayHook } from './fx.js';
import { rng } from './paint.js';
import { KEYS, ORDER, clamp01, lerp, sstep, mixTree, phaseWeights, weatherTargets, lampLevel } from './skystate.js';
import { createPrecip, createRipples, createRainbow, createBolt, puffCanvas } from './weather.js';

const SCHEMES = { light: 'day', dark: 'night' };

export function createEnvironment({ THREE, scene, camera, colorScheme = 'dark', sky: initialSky = null, reducedMotion = false, quality = 'high' }) {
  const low = quality === 'low';
  const G = makeGeo(THREE), S = scatter(), root = new THREE.Group();
  root.name = 'meadow';
  const owned = [], uniforms = { uTime: { value: 0 }, uWind: { value: 0 } };
  if (low) { S.tufts.length = Math.min(S.tufts.length, 70); S.flowers.length = Math.min(S.flowers.length, 60); }

  // ---------- textures and materials ----------
  // Every surface keeps its day and its night texture (the same hand-drawn art in two palettes). A shader hook cross-fades them by
  // the night weight, grades the unlit ones (dawn and dusk tints, overcast), darkens everything when wet and dusts the
  // upward-facing surfaces with snow, pixel by pixel.
  const texCache = new Map();
  function texFor(name, sc, { wrap, mip } = {}) {
    const key = name + '|' + sc;
    if (!texCache.has(key)) {
      const cv = name.split('.').reduce((o, k) => o[k], bakeKit(sc, S));
      const t = new THREE.CanvasTexture(cv);
      t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.NearestFilter;
      t.minFilter = mip ? THREE.NearestMipmapLinearFilter : THREE.NearestFilter; t.generateMipmaps = !!mip;
      if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping;
      owned.push(t); texCache.set(key, t);
    }
    return texCache.get(key);
  }
  const U = { uNight: { value: 0 }, uGrade: { value: new THREE.Vector3(1, 1, 1) }, uWet: { value: 0 }, uSnow: { value: 0 }, uDesat: { value: 0 }, uSnowTint: { value: new THREE.Vector3(1, 1, 1) } };
  const VERT_DECL = 'varying vec3 vSW; varying float vSU;\n';
  const FRAG_DECL = 'varying vec3 vSW; varying float vSU; uniform sampler2D mapB; uniform float uNight, uWet, uSnow, uDesat; uniform vec3 uGrade, uSnowTint;\n';
  const mapFragment = (grade) => `
    #ifdef USE_MAP
    diffuseColor *= mix( texture2D( map, vMapUv ), texture2D( mapB, vMapUv ), uNight );
    #endif
    float lum_ = dot( diffuseColor.rgb, vec3( 0.299, 0.587, 0.114 ) );
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( lum_ ), uDesat );
    ${grade ? 'diffuseColor.rgb *= uGrade;' : ''}
    diffuseColor.rgb *= 1.0 - uWet * 0.2;
    if ( uSnow > 0.01 && vSU > 0.6 ) {
      vec2 c_ = floor( vSW.xz * 20.0 );
      float n_ = fract( sin( dot( c_, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
      if ( n_ < uSnow * 1.3 - 0.15 ) diffuseColor.rgb = ${grade ? 'uSnowTint' : 'vec3( 0.93, 0.96, 1.0 )'} * ( 0.9 + 0.1 * fract( n_ * 7.0 ) );
    }`;
  // mat: a Toon (lit: snow follows its normals, grading comes from the lights) or Basic material (unlit: graded here)
  function skin(mat, name, o = {}) {
    const lit = mat.isMeshToonMaterial, snow = o.snow ?? (lit ? 'normal' : null), grade = !lit, sway = o.sway ? swayHook(uniforms) : null;
    const uB = { value: texFor(name, 'night', o) };
    mat.map = texFor(name, 'day', o); mat.userData.uB = uB; owned.push(mat);
    mat.onBeforeCompile = (sh) => {
      sway?.(sh);
      Object.assign(sh.uniforms, U, { mapB: uB });
      sh.vertexShader = VERT_DECL + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
        vec4 sw_ = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
        sw_ = instanceMatrix * sw_;
        #endif
        vSW = ( modelMatrix * sw_ ).xyz;
        ${snow === 'normal' ? `vec3 sn_ = objectNormal;
        #ifdef USE_INSTANCING
        sn_ = mat3( instanceMatrix ) * sn_;
        #endif
        vSU = normalize( mat3( modelMatrix ) * sn_ ).y;` : `vSU = ${snow === 'up' ? '1.0' : '0.0'};`}`);
      sh.fragmentShader = FRAG_DECL + sh.fragmentShader.replace('#include <map_fragment>', mapFragment(grade));
    };
    mat.customProgramCacheKey = () => `meadow|${mat.type}|${snow}|${grade}|${sway ? 'sway' : ''}`;
    return mat;
  }
  const fixed = (mat, name, sc) => { mat.map = texFor(name, sc); owned.push(mat); return mat; }; // one palette, no grading
  const steps = new THREE.DataTexture(new Uint8Array([190, 228, 255]), 3, 1, THREE.RedFormat); steps.minFilter = steps.magFilter = THREE.NearestFilter; steps.needsUpdate = true; owned.push(steps);
  const toon = (name, o = {}) => skin(new THREE.MeshToonMaterial({ gradientMap: steps, side: o.side ?? THREE.FrontSide, alphaTest: o.alphaTest ?? 0 }), name, o);
  const basic = (name, o = {}) => skin(new THREE.MeshBasicMaterial({ side: o.side ?? THREE.FrontSide, alphaTest: o.alphaTest ?? 0, fog: o.fog ?? true, transparent: !!o.transparent, depthWrite: o.depthWrite ?? true }), name, o);
  const swayMat = (name) => basic(name, { alphaTest: 0.5, side: THREE.DoubleSide, sway: true });
  const add = (geo, mat, parent = root) => { const m = new THREE.Mesh(geo, mat); owned.push(geo); parent.add(m); return m; };
  const dummy = new THREE.Object3D();
  const inst = (geo, mat, list, place) => {
    const m = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length)); owned.push(geo);
    list.forEach((it, i) => { dummy.position.set(0, 0, 0); dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1); place(dummy, it, m, i); dummy.updateMatrix(); m.setMatrixAt(i, dummy.matrix); });
    m.count = list.length; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; root.add(m); return m;
  };
  const tint = new THREE.Color();
  const shade = (m, i, lo, hi, v) => m.setColorAt(i, tint.setRGB(lo + (hi - lo) * v, lo + (hi - lo) * v, lo + (hi - lo) * v));

  // ---------- sky: dome, sun, moon, stars, clouds ----------
  const skyStops = Array.from({ length: 7 }, () => new THREE.Color());
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms: { uStops: { value: skyStops }, uSunDir: { value: new THREE.Vector3(0, 0, -1) }, uGlow: { value: new THREE.Color() }, uGlowAmt: { value: 0 } },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    // seven flat bands from the zenith to the horizon with a dithered seam (like the hand-drawn dome), plus a banded glow round the sun
    fragmentShader: `uniform vec3 uStops[7]; uniform vec3 uSunDir, uGlow; uniform float uGlowAmt; varying vec3 vDir;
      void main(){
        vec3 d = normalize(vDir); float e = clamp(asin(clamp(d.y, -1.0, 1.0)) / 1.5708, 0.0, 1.0);
        float f = (1.0 - e) * 7.0, bi = min(floor(f), 6.0); bool edge = fract(f) > 0.84 && bi < 6.0;
        bool chk = mod(floor(gl_FragCoord.x / 2.0) + floor(gl_FragCoord.y / 2.0), 2.0) < 0.5;
        int i = int(bi) + ((edge && chk) ? 1 : 0);
        vec3 c = uStops[i];
        float g = pow(max(dot(d, uSunDir), 0.0), 5.0) * uGlowAmt * (1.0 - 0.6 * e);
        c = mix(c, uGlow, floor(g * 5.0) / 5.0);
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  owned.push(skyMat);
  const dome = add(new THREE.SphereGeometry(92, 24, 16), skyMat);
  dome.renderOrder = -10; dome.frustumCulled = false;
  const sunMesh = add(new THREE.PlaneGeometry(26, 26), fixed(new THREE.MeshBasicMaterial({ fog: false, transparent: true, depthWrite: false }), 'sun', 'day'));
  sunMesh.position.set(18, 15, -84); sunMesh.renderOrder = -9;
  const moonMesh = add(new THREE.PlaneGeometry(26, 26), fixed(new THREE.MeshBasicMaterial({ fog: false, transparent: true, depthWrite: false }), 'sun', 'night'));
  moonMesh.position.set(-24, 24, -84); moonMesh.renderOrder = -9;
  const stars = new THREE.Group(); root.add(stars);
  { const r = rng(7), pts = [], bright = [];
    for (let i = 0; i < 170; i++) { const a = r() * 6.28, e = 0.05 + r() * 1.2, d = 86; (i % 6 === 0 ? bright : pts).push(Math.cos(a) * Math.cos(e) * d, Math.sin(e) * d, -Math.abs(Math.sin(a)) * Math.cos(e) * d - 4); }
    const mk = (arr, size, color) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3)); owned.push(g); const m = new THREE.PointsMaterial({ size, sizeAttenuation: false, color, fog: false, depthWrite: false, transparent: true }); owned.push(m); const p = new THREE.Points(g, m); p.frustumCulled = false; p.renderOrder = -9; stars.add(p); return m; };
    var starDim = mk(pts, 2, 0xb8c8f0), starBright = mk(bright, 3, 0xfff6c8);
  }
  const CLOUDS = [[-30, 24, -78, 0, 1.5, 0], [22, 30, -88, 2, 1.6, 0], [48, 20, -70, 1, 1.4, 0], [-58, 26, -62, 1, 1.3, 0], [4, 36, -92, 0, 1.7, 0], // clear-weather clouds
    [-8, 15, -76, 1, 1.9, 0.15], [34, 13, -66, 0, 1.8, 0.3], [-44, 14, -70, 2, 1.9, 0.4], [14, 18, -80, 1, 2.1, 0.55], [-20, 12, -60, 0, 1.7, 0.65], [60, 16, -78, 2, 1.8, 0.75], [-66, 18, -80, 0, 2.0, 0.85]]; // low banks that gather with cloud cover
  const clouds = CLOUDS.map(([x, y, z, k, s, thr]) => {
    const m = add(new THREE.PlaneGeometry(1, 1), basic('clouds.' + k, { fog: false, transparent: true, depthWrite: false }));
    const cv = bakeKit('day', S).clouds[k]; m.scale.set(cv.width * s, cv.height * s, 1); m.position.set(x, y, z); m.renderOrder = -8; m.userData.speed = 0.25 + k * 0.08; m.userData.thr = thr; return m;
  });

  // ---------- far hills ----------
  { const mkHills = (k, list) => {
      const g = new THREE.SphereGeometry(1, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2); G.scaleUV(g, 5, 1.2);
      return inst(g, toon('hill.' + k, { wrap: true }), list, (d, h) => { d.position.set(h[0], -0.5, h[1]); d.scale.set(h[2], h[3], h[4]); d.rotation.y = h[5] || 0; });
    };
    mkHills(0, [[-60, -66, 28, 12, 18], [-24, -72, 26, 10, 16], [14, -70, 30, 13, 18], [52, -64, 28, 11, 18], [-82, -34, 22, 11, 22], [84, -30, 22, 10, 22], [-30, -88, 30, 9, 14], [38, -86, 30, 10, 14]]);
    mkHills(1, [[-34, -44, 20, 8, 12], [-6, -50, 18, 6, 11], [26, -47, 22, 8, 12], [-60, -26, 16, 8, 14], [62, -24, 16, 7, 14], [46, -40, 14, 6, 10], [-18, -56, 16, 5, 9]]);
  }

  // ---------- ground ----------
  const groundMap = add(new THREE.PlaneGeometry(L.MAP, L.MAP), basic('ground', { snow: 'up' })); groundMap.rotation.x = -Math.PI / 2;
  { const g = new THREE.CircleGeometry(96, 48); g.rotateX(-Math.PI / 2); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 96, uv.getY(i) * 96);
    const o = add(g, basic('groundTile', { wrap: true, mip: true, snow: 'up' })); o.position.y = -0.03; }

  // ---------- pond, islet, bridge ----------
  const waterMat = skin(new THREE.MeshBasicMaterial({ alphaTest: 0.5 }), 'water.0');
  const water = add(new THREE.CircleGeometry(L.POND.r, 56), waterMat); water.rotation.x = -Math.PI / 2; water.position.set(L.POND.x, 0.04, L.POND.z);
  let waterFrame = 0; const setWater = (f) => { waterFrame = f; waterMat.map = texFor('water.' + f, 'day'); waterMat.userData.uB.value = texFor('water.' + f, 'night'); };
  setWater(0);
  { const p = G.pad(L.ISLET.r, L.ISLET.r, L.ISLET.h, 32);
    const top = add(p.top, toon('isletTop')), side = add(p.side, toon('isletSide', { wrap: true }));
    for (const m of [top, side]) m.position.set(L.ISLET.x, 0, L.ISLET.z); }
  { const rock = G.rock(), mat = toon('rock', { flat: true });
    const list = [...S.rim.map((r) => ({ ...r, kind: 'rim' })), ...S.rocks];
    inst(rock, mat, list, (d, r, m, i) => { d.position.set(r.x, 0, r.z); d.rotation.y = r.kind ? -r.a : r.rot; d.scale.set(r.kind ? 1.25 * r.s : 1.3 * r.s, (r.kind ? 0.9 : 1.1) * r.s, r.kind ? 0.9 * r.s : 1.2 * r.s); shade(m, i, 0.78, 1, ((i * 37) % 10) / 10); }); }
  { const q = G.scaleUV(new THREE.PlaneGeometry(0.62, 0.46), 1, 1); q.rotateX(-Math.PI / 2);
    const mk = (name, list) => inst(q.clone(), basic(name, { alphaTest: 0.5, side: THREE.DoubleSide }), list, (d, l) => { d.position.set(l.x, 0.07, l.z); d.rotation.y = l.rot; d.scale.setScalar(l.s); });
    mk('lily', S.lilies); mk('bloom', S.blooms); }
  inst(G.crossQuad(0.5, 1.1), swayMat('reed'), S.reeds, (d, r) => { d.position.set(r.x, 0, r.z); d.scale.setScalar(r.s); });

  // ---------- the boss's pedestal and the heroes' rank plinths (combat stage, layout.js) ----------
  { const p = G.pad(L.DAIS.rx, L.DAIS.rz, L.DAIS.h, 32);
    for (const m of [add(p.top, toon('daisTop')), add(p.side, toon('daisSide', { wrap: true }))]) m.position.set(L.DAIS.x, 0, L.DAIS.z); }
  // each plinth is a group at its centre on the ground (stage.plinths: the scene moves them to where each player is), with its own soft shadow
  const plinths = L.PODIUMS.map((pd) => { const g = new THREE.Group(); g.position.set(pd.x, 0, pd.z); root.add(g); return g; });
  { const sideMat = toon('podiumSide', { wrap: true }), shadowMat = fixed(new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.9, depthWrite: false }), 'glow', 'day');
    L.PODIUMS.forEach((pd, i) => {
      const hv = pd.h, y = hv / 2, g = plinths[i];
      add(G.merge([G.plane(pd.d, hv, 2, 1, { p: [-pd.w / 2, y, 0], r: [0, -Math.PI / 2, 0] }), G.plane(pd.d, hv, 2, 1, { p: [pd.w / 2, y, 0], r: [0, Math.PI / 2, 0] })]), sideMat, g);
      add(G.tf(new THREE.PlaneGeometry(pd.w, pd.d), { p: [0, pd.h, 0], r: [-Math.PI / 2, 0, 0] }), toon('podiumTop.' + i), g);
      add(G.tf(new THREE.PlaneGeometry(pd.w, hv), { p: [0, y, pd.d / 2] }), toon('podiumFront.' + i), g);
      const sh = add(new THREE.PlaneGeometry(pd.w + 1.0, pd.d + 1.0), shadowMat, g); sh.rotation.x = -Math.PI / 2; sh.position.set(0.1, 0.045, 0.12); sh.renderOrder = 2;
    }); }

  // ---------- trees and bushes ----------
  { const far = (t) => Math.hypot(t.x, t.z + 2) > 13.5; // distant trees: lighter, bluer, bigger texels (less detail)
    const oN = S.oaks.filter((t) => !far(t)), oF = S.oaks.filter(far), pN = S.pines.filter((t) => !far(t)), pF = S.pines.filter(far);
    const place = (lo, hi) => (d, t, m, i) => { d.position.set(t.x, 0, t.z); d.scale.setScalar(t.s); d.rotation.y = t.rot; shade(m, i, lo, hi, t.tint); };
    const trunk = (list, w, tex) => inst(G.trunk(), toon(tex, { wrap: true }), list, (d, t, m, i) => { d.position.set(t.x, 0, t.z); d.scale.set(t.s * w, t.s, t.s * w); d.rotation.y = t.rot; shade(m, i, 0.85, 1.05, t.tint); });
    trunk(oN, 1, 'bark'); trunk(pN, 0.8, 'bark'); trunk(oF, 1, 'barkFar'); trunk(pF, 0.8, 'barkFar');
    inst(G.oakCrown(), toon('leaf', { wrap: true }), oN, place(0.85, 1.15));
    inst(G.pineCones(), toon('pine', { wrap: true }), pN, place(0.85, 1.12));
    inst(G.oakCrown(0.5), toon('leafFar', { wrap: true }), oF, place(0.92, 1.08));
    inst(G.pineCones(0.5), toon('pineFar', { wrap: true }), pF, place(0.92, 1.08));
    inst(G.bush(), toon('bush', { wrap: true, flat: true }), S.bushes, (d, b, m, i) => { d.position.set(b.x, 0, b.z); d.scale.setScalar(b.s * 1.3); d.rotation.y = b.rot; shade(m, i, 0.85, 1.1, (i % 5) / 5); }); }

  // ---------- flowers and tufts (swaying) ----------
  for (let k = 0; k < 5; k++) inst(G.crossQuad(0.3, 0.43), swayMat('flowers.' + k), S.flowers.filter((f) => f.kind === k), (d, f) => { d.position.set(f.x, 0, f.z); d.scale.setScalar(f.s); });
  inst(G.crossQuad(0.7, 0.26), swayMat('tuftSprite'), S.tufts, (d, t) => { d.position.set(t.x, 0, t.z); d.rotation.y = t.rot; d.scale.setScalar(t.s); });

  // ---------- fence, sign, lamps, cottage ----------
  { const F = L.FENCE, parts = [], n = 6, step = (F.x1 - F.x0) / (n - 1);
    for (let i = 0; i < n; i++) parts.push(G.box(0.13, 0.95, 0.13, 0.5, 0.5, { p: [F.x0 + i * step, 0.47, F.z] }));
    for (let i = 0; i < n - 1; i++) for (const y of [0.35, 0.7]) parts.push(G.box(step * 1.02, 0.1, 0.06, 0.5, 0.25, { p: [F.x0 + (i + 0.5) * step, y, F.z + 0.02] }));
    add(G.merge(parts), toon('planks', { wrap: true })); }
  { const sg = new THREE.Group(); sg.position.set(L.SIGN.x, 0, L.SIGN.z); sg.rotation.y = L.SIGN.rot; root.add(sg);
    add(G.box(0.1, 1.15, 0.1, 0.5, 0.5, { p: [0, 0.57, 0] }), toon('planks', { wrap: true }), sg);
    const b = add(new THREE.PlaneGeometry(0.86, 0.37), toon('sign', { alphaTest: 0.5, side: THREE.DoubleSide }), sg); b.position.set(0.18, 0.95, 0.07); }
  const iron = new THREE.MeshToonMaterial({ gradientMap: steps }); owned.push(iron);
  const lanternMat = new THREE.MeshBasicMaterial({ fog: true }); owned.push(lanternMat);
  { const cap = new THREE.ConeGeometry(0.27, 0.2, 4); cap.rotateY(Math.PI / 4); cap.translate(0, 2.76, 0);
    const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, z]) => G.box(0.04, 0.4, 0.04, 1, 1, { p: [x * 0.12, 2.42, z * 0.12] }));
    const post = G.merge([G.box(0.34, 0.14, 0.34, 1, 1, { p: [0, 0.07, 0] }), G.box(0.24, 0.1, 0.24, 1, 1, { p: [0, 0.19, 0] }), G.box(0.08, 2.0, 0.08, 1, 1, { p: [0, 1.15, 0] }), G.box(0.3, 0.06, 0.3, 1, 1, { p: [0, 2.2, 0] }), G.box(0.3, 0.05, 0.3, 1, 1, { p: [0, 2.64, 0] }), ...corners, cap].map((g) => { const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute('uv'); return n; }));
    const lantern = G.box(0.2, 0.34, 0.2, 1, 1, { p: [0, 2.42, 0] }); owned.push(post);
    const mk = (geo, mat) => inst(geo, mat, L.LAMPS, (d, l) => { d.position.set(l.x, 0, l.z); }); mk(post, iron); mk(lantern, lanternMat); }
  const houseGroup = new THREE.Group(); houseGroup.position.set(L.HOUSE.x, 0, L.HOUSE.z); houseGroup.rotation.y = L.HOUSE.rot; root.add(houseGroup);
  { const body = G.tf(new THREE.BoxGeometry(2.0, 1.25, 1.7), { p: [0, 0.62, 0] });
    const mats = [toon('houseSide'), toon('houseSide'), toon('stone', { wrap: true }), toon('stone', { wrap: true }), toon('houseFront'), toon('houseSide')];
    const b = new THREE.Mesh(body, mats); owned.push(body); houseGroup.add(b);
    const roof = new THREE.ConeGeometry(1.72, 1.05, 4, 1, true); roof.rotateY(Math.PI / 4); roof.scale(1, 1, 0.86); G.scaleUV(roof, 4, 2.4); roof.translate(0, 1.25 + 0.5, 0); const roofF = G.flat(roof);
    houseGroup.add(new THREE.Mesh(roofF, toon('roof', { wrap: true, side: THREE.DoubleSide }))); owned.push(roofF);
    const chim = G.box(0.3, 0.85, 0.3, 0.5, 0.5, { p: [0.55, 1.95, -0.2] }); houseGroup.add(new THREE.Mesh(chim, toon('stone', { wrap: true }))); owned.push(chim); }
  const chimneyTop = new THREE.Vector3(0.55, 2.45, -0.2).applyAxisAngle(new THREE.Vector3(0, 1, 0), L.HOUSE.rot).add(new THREE.Vector3(L.HOUSE.x, 0, L.HOUSE.z));

  // ---------- ambient effects ----------
  const swarms = [];
  const mkSwarm = (name, count, frames, opt = {}) => { const s = new Swarm(THREE, { count, frames, additive: opt.additive }); s.name = name; s.setTexture(opt.tex || texFor(name, 'day')); root.add(s.mesh); swarms.push(s); owned.push(s.mesh.geometry, s.material); return s; };
  const nB = low ? 5 : 9, nP = low ? 14 : 28, nF = low ? 22 : 46;
  const flies = mkSwarm('butterfly', nB, 2, { when: 'day' }), petals = mkSwarm('petal', nP, 3, { when: 'day' }), glints = mkSwarm('glint', 8, 1);
  const bugs = mkSwarm('firefly', nF, 1, { when: 'night', additive: true }), smoke = mkSwarm('smoke', 7, 3), lampGlow = mkSwarm('glow', L.LAMPS.length * 2, 1, { when: 'night', additive: true });
  const rr = rng(77), R = (a, b) => a + (b - a) * rr();
  const bf = Array.from({ length: nB }, (_, i) => ({ hx: R(-6, 6), hz: R(-5, 2), ax: R(1.5, 3.2), az: R(1.2, 2.2), hy: R(1.0, 2.4), w: R(0.22, 0.45), p: R(0, 6.28) }));
  const pt = Array.from({ length: nP }, () => ({ x: R(-12, 12), y: R(0.2, 5), z: R(-9, 3), vx: R(0.4, 0.8), fall: R(0.2, 0.4), p: R(0, 6.28) }));
  const ff = Array.from({ length: nF }, () => ({ hx: R(-9, 9), hz: R(-8, 3), ax: R(0.6, 1.8), az: R(0.6, 1.8), hy: R(0.4, 2.2), w: R(0.15, 0.4), p: R(0, 6.28), b: R(1.1, 2.1) }));
  const gl = Array.from({ length: 8 }, () => { const a = R(0, 6.28), d = R(2.4, 3.4); return { x: L.POND.x + Math.cos(a) * d, z: L.POND.z + Math.sin(a) * d, p: R(0, 6.28), w: R(0.6, 1.2) }; });
  const palette = { fly: ['#ffd34d', '#ff9ec4', '#ffffff', '#9ab4ff', '#ff8a5a'], petal: ['#ffc4dc', '#ffffff', '#ffd9e8'] };
  bf.forEach((b, i) => flies.color(i, palette.fly[i % 5])); pt.forEach((_, i) => petals.color(i, palette.petal[i % 3]));
  ff.forEach((_, i) => bugs.color(i, i % 4 === 0 ? '#c9ff9a' : '#ffe98a'));
  L.LAMPS.forEach((l, i) => { lampGlow.color(i * 2, '#ffb84a'); lampGlow.color(i * 2 + 1, '#ffe9a0'); });
  const sm = Array.from({ length: 7 }, (_, i) => i / 7);
  
  const puffTex = new THREE.CanvasTexture(puffCanvas()); puffTex.colorSpace = THREE.SRGBColorSpace; owned.push(puffTex);
  const nM = low ? 9 : 16, mist = mkSwarm('mist', nM, 1, { tex: puffTex });
  const mi = Array.from({ length: nM }, (_, i) => ({ x: R(-13, 13), y: R(0.2, 0.9), z: R(-12, 1.5), sz: R(6, 10), w: R(0.05, 0.12), p: R(0, 6.28), thr: (i + 0.5) / nM }));
  let starAmt = 0, mistAmt = 0;
  function animate(t) {
    const wob = (v) => v;
    bf.forEach((b, i) => { const f = reducedMotion ? 0 : Math.floor(t * 7 + i) % 2; flies.set(i, b.hx + b.ax * Math.sin(b.w * t + b.p), b.hy + 0.35 * Math.sin(2.1 * t + b.p), b.hz + b.az * Math.sin(1.3 * b.w * t + 2 * b.p), 0.24, f, 0.25 * Math.sin(t * 1.7 + b.p), 1); });
    pt.forEach((p, i) => {
      const x = (((p.x + p.vx * t + 12) % 24) + 24) % 24 - 12, y = (((p.y - p.fall * t) % 5) + 5) % 5 + 0.1;
      petals.set(i, x + Math.sin(t * 1.1 + p.p) * 0.3, y, p.z + Math.sin(t * 0.7 + p.p) * 0.6, 0.11, Math.floor(t * 3 + i) % 3, t * 1.5 + p.p, sstep(0, 1.5, 12 - Math.abs(x)) * sstep(0, 0.6, y - 0.1) * sstep(0, 0.6, 5 - y));
    });
    ff.forEach((f, i) => bugs.set(i, f.hx + f.ax * Math.sin(f.w * t + f.p), f.hy + 0.5 * Math.sin(0.8 * t + 2 * f.p), f.hz + f.az * Math.cos(1.2 * f.w * t + f.p), 0.3, 0, 0, reducedMotion ? 0.8 : Math.pow(0.5 + 0.5 * Math.sin(t * f.b + f.p * 5), 2.2)));
    L.LAMPS.forEach((l, i) => { const fl = reducedMotion ? 1 : 0.9 + 0.1 * Math.sin(t * 7 + i * 2) * Math.sin(t * 3.1 + i); lampGlow.set(i * 2, l.x, 2.42, l.z, 3.6, 0, 0, 0.5 * fl); lampGlow.set(i * 2 + 1, l.x, 2.42, l.z, 1.3, 0, 0, 0.55 * fl); });
    sm.forEach((o, i) => { const ph = reducedMotion ? o : (t * 0.2 + o) % 1; smoke.set(i, chimneyTop.x + ph * 1.0 + Math.sin(ph * 6 + i) * 0.08, chimneyTop.y + ph * 2.3, chimneyTop.z, 0.22 + ph * 0.5, ph < 0.34 ? 0 : ph < 0.67 ? 1 : 2, 0, 0.85 * sstep(0, 0.12, ph) * (1 - sstep(0.5, 1, ph))); });
    gl.forEach((g, i) => glints.set(i, g.x, 0.12, g.z, 0.3, 0, 0, Math.pow(Math.max(0, Math.sin(t * g.w + g.p)), 4)));
    mi.forEach((m, i) => mist.set(i, m.x + Math.sin(t * m.w + m.p) * 1.6, m.y + 0.15 * Math.sin(t * 0.3 + m.p), m.z + Math.cos(t * m.w * 0.8 + m.p) * 0.9, m.sz, 0, 0, 0.5 * clamp01((mistAmt - m.thr) * 4), 0.3));
    for (const s of [flies, petals, bugs, lampGlow, smoke, glints, mist]) s.flush();
    starBright.opacity = starAmt * (reducedMotion ? 0.8 : 0.55 + 0.45 * Math.sin(t * 1.3)); starDim.opacity = starAmt * (reducedMotion ? 0.9 : 0.8 + 0.2 * Math.sin(t * 0.7 + 1));
    void wob;
  }


  // ---------- lights and fog ----------
  const hemi = new THREE.HemisphereLight(0xffffff, 0x888888, 2.4), sun = new THREE.DirectionalLight(0xffffff, 1.2);
  const rim = new THREE.DirectionalLight(0x9cbcff, 0); rim.position.set(7, 6, -9);
  root.add(hemi, sun, rim);
  const fog = new THREE.Fog(0xe8f6fb, 17, 62), bgCol = new THREE.Color(0xe8f6fb);
  // warm pools of lamp light on the grass and a faint moonlit wash over the stage (additive, flat); they follow the lamp / night levels
  const glowMat = (color, opacity) => { const m = fixed(new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false }), 'glow', 'day'); m.userData.base = opacity; return m; };
  const lampPlanes = [], moonPlanes = [];
  const pool = (w, h, mat, x, y, z, list) => { const p = add(new THREE.PlaneGeometry(w, h), mat); p.rotation.x = -Math.PI / 2; p.position.set(x, y, z); p.renderOrder = 3; list.push(mat); };
  for (const l of L.LAMPS) pool(5.2, 5.2, glowMat(0xffb060, 0.6), l.x, 0.05, l.z, lampPlanes);
  pool(12, 12, glowMat(0x86aef0, 0.16), L.DAIS.x, 0.06, L.DAIS.z, moonPlanes);
  pool(3, 2.8, glowMat(0x86aef0, 0.16), L.DAIS.x, L.DAIS.h + 0.02, L.DAIS.z, moonPlanes);
  pool(9, 9, glowMat(0x86aef0, 0.12), L.ISLET.x, L.ISLET.h + 0.02, L.ISLET.z, moonPlanes);

  // ---------- weather effects ----------
  const BOX = [34, 13, 30], CEN = [0, 0, -1];
  const rainFx = createPrecip(THREE, { kind: 'rain', count: low ? 700 : 1500, box: BOX, center: CEN });
  const snowFx = createPrecip(THREE, { kind: 'snow', count: low ? 900 : 1900, box: BOX, center: CEN });
  const ripples = createRipples(THREE, { count: 16, y: 0.065, cx: L.POND.x, cz: L.POND.z, r0: L.ISLET.r + 0.15, r1: L.POND.r - 0.25 });
  const rainbow = createRainbow(THREE, { x: 5.2, z: -15, outer: 4.6 });
  const bolt = createBolt(THREE);
  for (const f of [rainFx, snowFx, ripples, rainbow, bolt]) { root.add(f.mesh); owned.push(f.geometry, f.material, f.texture); }

  // ---------- the sky ----------
  // tgt: where the sky is heading (setSky); cur: what is drawn, eased towards it, so a change blends over a few seconds.
  const tgt = { d: SCHEMES[colorScheme] === 'day' ? 1 : 0, k: 0, ...weatherTargets('clear', 0) };
  const cur = { ...tgt, wet: 0, cover: 0, after: 0 }; // wet: darkened by rain; cover: snow on the ground; after: it has just stopped raining
  let life = 0, clock = reducedMotion ? 3.1 : 0, flashV = 0, flashT = 9, flashPeak = 1, lightT = 4, bolt3 = [0, -18, false], flashHold = false;
  const GREY = (c, k) => { const l = 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]; return [lerp(c[0], l * 0.92 + 0.025, k), lerp(c[1], l * 0.95 + 0.03, k), lerp(c[2], l * 1.02 + 0.045, k)]; };
  const toward = (c, t, k) => [lerp(c[0], t[0], k), lerp(c[1], t[1], k), lerp(c[2], t[2], k)];
  const setC = (col, c) => col.setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace);
  const SNOW_TINT = [[0.5, 0.57, 0.78], [1, 0.86, 0.84], [0.96, 0.98, 1], [1, 0.72, 0.62]], RAIN_TINT = [[0.56, 0.64, 0.82], [0.95, 0.8, 0.78], [0.84, 0.9, 1], [0.98, 0.7, 0.6]];
  const LANTERN = [[1, 0.89, 0.48], [0.95, 0.85, 0.65]]; // lit, off (sRGB)

  function applySky() {
    const w = phaseWeights(cur.d, cur.k), ws = [w.night, w.dawn, w.day, w.dusk], mx = (key) => mixTree(ORDER.map((n) => KEYS[n][key]), ws);
    const { cloud: cl, rain, snow, fog: fg, storm: st } = cur, fl = flashV, nightT = clamp01(w.night + 0.5 * w.twi);
    // dome, fog and background share the horizon colour; overcast greys the dome, fog fills it, a flash whitens it
    const stops = mx('sky'), fogCol = GREY(stops[6], 0.55).map((v) => Math.min(1, v * 1.18));
    let horizon = fogCol;
    stops.forEach((c, i) => {
      let s = GREY(c, cl * 0.85).map((v) => v * (1 - 0.45 * st));
      s = toward(toward(s, fogCol, fg * 0.92), [0.82, 0.86, 1], fl * 0.75); setC(skyStops[i], s); if (i === 6) horizon = s;
    });
    setC(fog.color, horizon); setC(bgCol, horizon); if (scene?.background?.isColor) scene.background.copy(bgCol);
    const near = Math.max(2, 17 * (1 - 0.86 * fg - 0.3 * snow - 0.2 * rain) * (1 - 0.4 * w.dawn * (1 - fg)));
    fog.near = near; fog.far = Math.max(near + 8, 62 * (1 - 0.56 * fg - 0.35 * rain - 0.45 * snow - 0.3 * st - 0.08 * cl) * (1 - 0.3 * w.dawn * (1 - fg)));
    // lights
    const hm = mx('hemi'), sn = mx('sun'), rm = mx('rim');
    setC(hemi.color, toward(GREY(hm[0], cl * 0.7), [0.85, 0.88, 1], fl * 0.7)); setC(hemi.groundColor, GREY(hm[1], cl * 0.5));
    hemi.intensity = hm[2] * (1 - 0.28 * cl) * (1 - 0.3 * st) + 0.45 * cl + fl * 2.6;
    setC(sun.color, toward(GREY(sn[0], cl * 0.6), [0.85, 0.86, 1], fl)); sun.intensity = sn[1] * (1 - 0.88 * cl) + fl * 3; sun.position.set(...sn[2]);
    setC(rim.color, rm[0]); rim.intensity = rm[1] * (1 - 0.6 * cl);
    // the shared material uniforms
    const gr = mx('grade'), gk = (1 - 0.22 * cl - 0.15 * st) * (1 + 0.7 * fl);
    U.uGrade.value.set(gr[0] * gk, gr[1] * gk, gr[2] * gk);
    U.uNight.value = clamp01(w.night + 0.3 * w.dawn + 0.4 * w.dusk); U.uDesat.value = clamp01(0.4 * cl + 0.2 * fg + 0.1 * snow); U.uWet.value = cur.wet; U.uSnow.value = cur.cover;
    const sT = mixTree(SNOW_TINT, ws).map((v) => v * (1 - 0.12 * cl)); U.uSnowTint.value.set(...sT);
    uniforms.uWind.value = clamp01(0.25 * cl + 0.4 * rain + 0.9 * st + 0.3 * snow) * (reducedMotion ? 0.4 : 1);
    // lamps
    const lamp = lampLevel(cur.d, cl, st);
    lanternMat.color.setRGB(...LANTERN[1].map((v, i) => lerp(v, LANTERN[0][i], lamp)), THREE.SRGBColorSpace);
    iron.color.setRGB(lerp(0.235, 0.078, nightT), lerp(0.235, 0.086, nightT), lerp(0.275, 0.11, nightT), THREE.SRGBColorSpace);
    for (const m of lampPlanes) m.opacity = m.userData.base * lamp;
    for (const m of moonPlanes) m.opacity = m.userData.base * w.night * (1 - 0.6 * cl);
    lampGlow.setFade(lamp);
    // sun, moon, stars, clouds
    sunMesh.position.set(...mx('sunPos')); sunMesh.material.opacity = (w.day + 0.9 * w.twi) * (1 - 0.92 * cl) * (1 - fg); sunMesh.material.color.setRGB(1, 1 - 0.25 * w.twi, 1 - 0.5 * w.twi);
    moonMesh.material.opacity = w.night * (1 - 0.92 * cl) * (1 - fg);
    starAmt = (w.night + 0.2 * w.twi) * (1 - cl) * (1 - fg);
    skyMat.uniforms.uSunDir.value.set(...sunMesh.position.toArray()).normalize(); setC(skyMat.uniforms.uGlow.value, mx('glow')); skyMat.uniforms.uGlowAmt.value = mx('glowN') * (1 - 0.8 * cl) * (1 - fg);
    const cc = mx('cloud'), cg = lerp(1, 0.46, cl * 0.9) * (1 - 0.3 * st) * (1 + 0.6 * fl);
    for (const c of clouds) { c.material.color.setRGB(cc[0] * cg, cc[1] * cg, cc[2] * cg * 1.05); c.material.opacity = clamp01((cl + 0.35 - c.userData.thr) * 4) * (1 - 0.75 * fg) * lerp(1, 0.85, nightT); }
    // ambient life: butterflies and petals by day, fireflies after dark, none in bad weather; mist at dawn and in fog
    const calm = (1 - clamp01(rain * 3.5)) * (1 - 0.8 * fg) * (1 - clamp01(snow * 1.5));
    flies.setFade(clamp01(w.day + 0.3 * w.twi) * (1 - cl * 0.85) * calm); petals.setFade(clamp01(w.day + 0.2 * w.twi) * (1 - cl * 0.5) * calm);
    bugs.setFade(clamp01(w.night + 0.85 * w.dusk + 0.3 * w.dawn) * calm * (1 - cl * 0.4));
    glints.setFade((1 - rain * 0.8) * (1 - snow)); glints.setTint(1, lerp(1, 0.95, nightT), lerp(1, 0.75, nightT));
    smoke.setTint(cc[0] * lerp(1, 0.4, nightT), cc[1] * lerp(1, 0.5, nightT), cc[2] * lerp(1, 0.72, nightT));
    mistAmt = Math.max(0.9 * w.dawn * (1 - 0.85 * rain) * (1 - snow) * (1 - 0.4 * cl), fg); mist.setFade(mistAmt > 0.01 ? 1 : 0);
    const mb = lerp(0.95, 0.38, nightT); mist.setTint(cc[0] * mb, cc[1] * mb, cc[2] * mb * lerp(1, 1.2, nightT));
    // precipitation, ripples, rainbow, bolt
    const ra = reducedMotion ? 0.6 : 1;
    rainFx.set(rain * ra, clock, 1.4 + 3.2 * st + 0.8 * rain, mixTree(RAIN_TINT, ws), lerp(1, 0.8, nightT) * (1 + 0.6 * fl));
    snowFx.set(snow * ra, clock, 0.4 + 1.2 * st, sT, 1);
    ripples.set(rain * ra, clock);
    const shower = sstep(0, 0.08, rain) * (1 - sstep(0.25, 0.5, rain)), bowAmt = Math.max(shower * 0.95, cur.after) * w.day * (1 - fg) * (1 - snow);
    rainbow.set(bowAmt);
    bolt.show(bolt3[0], bolt3[1], flashT < 0.25 ? flashV : 0, bolt3[2]);
    bgColorHex = bgCol.getHex();
  }
  let bgColorHex = 0xe8f6fb;

  function stepState(dt) {
    const snap = life < 0.3, e = (r) => (snap ? 1 : 1 - Math.exp(-dt * r));
    cur.d += (tgt.d - cur.d) * e(1.0);
    cur.k = snap || phaseWeights(cur.d, cur.k).twi < 0.03 ? tgt.k : cur.k + (tgt.k - cur.k) * e(2);
    for (const key of ['cloud', 'rain', 'snow', 'fog', 'storm']) cur[key] += (tgt[key] - cur[key]) * e(0.9);
    const wetT = clamp01(cur.rain * 1.4); cur.wet += (wetT - cur.wet) * (wetT > cur.wet ? e(0.25) : e(0.04));
    cur.cover = snap ? tgt.snow : cur.cover < tgt.snow ? cur.cover + (tgt.snow - cur.cover) * e(0.12) : Math.max(tgt.snow, cur.cover - dt * 0.02);
    cur.after = Math.max(0, cur.after - dt / 480);
  }
  // strike(strength, hold): a lightning flash now; hold keeps the peak (for screenshots) until strike(0)
  function strike(strength = 1, hold = false) {
    flashHold = hold && strength > 0; flashT = 0; flashPeak = clamp01(0.75 + 0.25 * Math.random()) * strength;
    bolt3 = [(Math.random() - 0.5) * 22, -15 - Math.random() * 7, Math.random() < 0.5];
  }
  function stepLightning(dt) {
    if (!reducedMotion) { lightT -= dt; if (lightT <= 0) { if (cur.storm > 0.08) { strike(); lightT = lerp(9, 3, cur.storm) * (0.6 + 0.8 * Math.random()); } else lightT = 2; } }
    flashT = flashHold ? 0.03 : flashT + dt;
    const ft = flashT; flashV = (ft < 0.07 ? 1 : ft < 0.13 ? 0.12 : ft < 0.2 ? 0.85 : Math.exp(-(ft - 0.2) * 7)) * flashPeak;
    if (flashV < 0.01 || ft > 1.5) flashV = 0;
    if (camera) bolt.mesh.rotation.y = Math.atan2(camera.position.x - bolt.mesh.position.x, camera.position.z - bolt.mesh.position.z);
  }
  const refresh = () => { applySky(); animate(clock); };

  // the Sky contract: { phase, daylight, weather, intensity }
  const DAYLIGHT = { night: 0, dawn: 0.45, day: 1, dusk: 0.4 };
  function setSky(sky = {}) {
    const phase = sky.phase in DAYLIGHT ? sky.phase : 'day';
    tgt.d = clamp01(Number.isFinite(sky.daylight) ? sky.daylight : DAYLIGHT[phase]);
    if (phase === 'dawn') tgt.k = 0; else if (phase === 'dusk') tgt.k = 1; // day and night keep the last twilight
    const was = tgt.rain, next = weatherTargets(sky.weather, sky.intensity);
    if (was > 0.3 && next.rain < 0.2) cur.after = 1; // it just stopped raining: a rainbow, by day
    Object.assign(tgt, next);
    if (life < 0.3) stepState(0);
    refresh();
  }
  function setColorScheme(next) { // fallback without a sky: dark = night, light = day (weather stays); no blending
    tgt.d = cur.d = SCHEMES[next] === 'day' ? 1 : 0; refresh();
  }
  if (initialSky) setSky(initialSky);
  stepState(0); stepLightning(0); applySky(); animate(clock);

  function update(dt, t) {
    dt = Math.min(dt, 0.1); life += dt;
    stepState(dt); stepLightning(dt);
    clock = reducedMotion ? 3.1 : t;
    if (!reducedMotion) {
      uniforms.uTime.value = t;
      const f = Math.floor(t * 2.2) % 2; if (f !== waterFrame) setWater(f);
      for (const c of clouds) { c.position.x += dt * c.userData.speed; if (c.position.x > 100) c.position.x = -100; }
    }
    applySky(); animate(clock);
  }

  const stage = {
    players: L.LAYOUT.players, plinths,
    boss: L.LAYOUT.boss, pad: Math.max(L.DAIS.rx, L.DAIS.rz) + 0.05,
    // the raid (combat.js raidSeats): off the pedestal, out of the pond and clear of the trees, bushes, lamps, sign, fence and cottage
    raid: {
      min: Math.max(L.DAIS.rx, L.DAIS.rz) + 0.9, max: 9.5,
      fits: (x, z) => Math.hypot(x - L.DAIS.x, z - L.DAIS.z) <= 9.5 && Math.hypot(x - L.POND.x, z - L.POND.z) > L.POND.r + 1.0
        && !(x > L.FENCE.x0 - 0.6 && x < L.FENCE.x1 + 0.6 && Math.abs(z - L.FENCE.z) < 0.7),
      obstacles: [...S.oaks, ...S.pines].map((t) => ({ x: t.x, z: t.z, r: 0.9 + 0.5 * (t.s ?? 1) })).concat(S.bushes.map((b) => ({ x: b.x, z: b.z, r: 0.5 + 0.6 * (b.s ?? 1) })),
        L.LAMPS.map((l) => ({ ...l, r: 0.7 })), [{ x: L.SIGN.x, z: L.SIGN.z, r: 0.8 }, { x: L.HOUSE.x, z: L.HOUSE.z, r: 3.2 }]),
    },
    camera: { target: { x: 0, y: 1.5, z: L.LAYOUT.boss.z }, distance: 15, minDistance: 8, maxDistance: 19, minPolar: 0.8, maxPolar: 1.42, minAzimuth: -0.85, maxAzimuth: 0.85, polar: 1.0 },
  };

  return {
    root, fog, stage,
    get background() { return bgColorHex; },
    setSky, setColorScheme, update, flash: strike,
    dispose() {
      root.traverse((o) => { o.geometry?.dispose?.(); });
      for (const o of owned) o?.dispose?.();
      for (const t of texCache.values()) t.dispose();
      root.removeFromParent(); disposeKits();
    },
  };
}
