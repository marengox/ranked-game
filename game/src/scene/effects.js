// Particles and glows: auras, boss ambience and one-shot bursts. Square pixel sprites on THREE.Points.
import * as THREE from 'three';
import { maskTexture, glowTexture } from './textures.js';

const MASKS = {
  spark: ['.#.', '###', '.#.'],
  ember: ['##', '##'],
  star: ['...#...', '...#...', '..###..', '#######', '..###..', '...#...', '...#...'],
  feather: ['.....##', '...####', '..#####', '.#####.', '#####..', '####...', '#......'],
  rock: ['.###..', '#####.', '######', '.#####', '.####.', '..##..'],
  leaf: ['...###', '..####', '.#####', '#####.', '####..', '##....'],
  snow: ['#'],
  petal: ['.##', '###', '##.'],
  bubble: ['.##.', '#..#', '#..#', '.##.'],
  wisp: ['.##.', '####', '.##.'],
};
const textures = new Map();
const shapeTexture = (shape) => { if (!textures.has(shape)) textures.set(shape, maskTexture(MASKS[shape] ?? MASKS.spark)); return textures.get(shape); };

const rnd = (a, b) => a + Math.random() * (b - a);

// Boss ambience kinds (boss art `fx.particles`) -> how they move and look.
export const AMBIENT = Object.freeze({
  wisps: { shape: 'wisp', motion: 'rise', additive: true, speed: 0.45, size: 0.16, colors: (g) => [g, '#ffffff'] },
  snow: { shape: 'snow', motion: 'fall', additive: false, speed: 0.5, size: 0.09, colors: () => ['#ffffff', '#d8ecff'] },
  embers: { shape: 'ember', motion: 'rise', additive: true, speed: 0.9, size: 0.1, colors: () => ['#ff7a1a', '#ffb03a', '#ff4a10'] },
  petals: { shape: 'petal', motion: 'fall', additive: false, speed: 0.35, size: 0.13, colors: () => ['#ffb3c7', '#ffd6e0', '#fff0b0'] },
  bubbles: { shape: 'bubble', motion: 'rise', additive: false, speed: 0.4, size: 0.14, colors: () => ['#bfe9ff', '#e8fbff'] },
  sparks: { shape: 'spark', motion: 'rise', additive: true, speed: 1.1, size: 0.1, colors: (g) => ['#fff3a0', g] },
});
const ADDITIVE_SHAPES = new Set(['spark', 'ember', 'star', 'wisp']);
export const shapeIsGlowing = (shape) => ADDITIVE_SHAPES.has(shape);

/**
 * createParticles({ shape, colors, count, motion, radius, height, size, speed, additive, reduced, ... })
 *   motion: 'rise' | 'fall' | 'orbit' | 'burst'
 * -> { object, update(dt), setScheme('dark' | 'light'), done, dispose() }
 * Positions are local to `object`. Rise and fall loop forever; a burst runs once then `done` is true.
 */
export function createParticles(o) {
  const { shape = 'spark', colors = ['#ffffff'], count = 20, motion = 'rise', radius = 0.5, height = 2, size = 0.12, speed = 0.6, reduced = false, scheme = 'dark', y0 = 0, gravity = 3, life = [2, 3.5] } = o;
  const additive = o.additive ?? shapeIsGlowing(shape);
  const base = colors.map((c) => new THREE.Color(c));
  const pos = new Float32Array(count * 3), col = new Float32Array(count * 3);
  const P = Array.from({ length: count }, () => ({ age: 0, life: 1, a: 0, r: 0, ph: 0, c: base[0], vx: 0, vy: 0, vz: 0, w: 0, h: 0 }));
  const spawn = (p, initial) => {
    p.life = rnd(life[0], life[1]);
    p.age = initial ? Math.random() * p.life : 0;
    p.a = rnd(0, Math.PI * 2);
    p.r = motion === 'orbit' ? rnd(radius * 0.8, radius * 1.1) : Math.sqrt(Math.random()) * radius;
    p.ph = rnd(0, 6.28);
    p.c = base[Math.floor(Math.random() * base.length)];
    p.w = rnd(0.7, 1.3) * speed * (motion === 'orbit' && Math.random() < 0.5 ? -1 : 1);
    p.h = rnd(y0, y0 + height);
    if (motion === 'burst') {
      const th = rnd(0, Math.PI * 2), up = rnd(-0.2, 1), s = rnd(0.4, 1) * speed;
      p.vx = Math.cos(th) * s * (1 - up * 0.4); p.vz = Math.sin(th) * s * (1 - up * 0.4); p.vy = up * s * 1.3 + 0.5;
    }
  };
  P.forEach((p) => spawn(p, motion !== 'burst'));

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = new THREE.PointsMaterial({ size, map: shapeTexture(shape), vertexColors: true, transparent: true, depthWrite: false, alphaTest: 0.2, sizeAttenuation: true });
  const object = new THREE.Points(geo, mat);
  object.frustumCulled = false;

  let glowing = additive, alive = count;
  const setScheme = (s) => { glowing = additive && s !== 'light'; mat.blending = glowing ? THREE.AdditiveBlending : THREE.NormalBlending; mat.needsUpdate = true; };
  setScheme(scheme);

  const write = () => {
    let live = 0;
    for (let i = 0; i < count; i++) {
      const p = P[i], u = p.age / p.life, t = p.age;
      let x, y, z, f = 1;
      if (motion === 'rise') {
        x = Math.cos(p.a) * p.r + Math.sin(p.ph + t * 1.7) * 0.06; z = Math.sin(p.a) * p.r + Math.cos(p.ph + t * 1.3) * 0.06;
        y = y0 + u * height; f = Math.sin(Math.PI * u);
      } else if (motion === 'fall') {
        x = Math.cos(p.a) * p.r + Math.sin(p.ph + t * 1.2) * 0.15 + u * 0.3; z = Math.sin(p.a) * p.r + Math.cos(p.ph + t) * 0.1;
        y = y0 + height * (1 - u); f = Math.min(1, Math.sin(Math.PI * u) * 3);
      } else if (motion === 'orbit') {
        const ang = p.a + t * p.w * 2;
        x = Math.cos(ang) * p.r; z = Math.sin(ang) * p.r; y = p.h + Math.sin(t * 2 + p.ph) * 0.1;
      } else {
        if (p.age >= p.life) { f = 0; x = y = z = 0; } else {
          x = p.vx * t; z = p.vz * t; y = y0 + p.vy * t - 0.5 * gravity * t * t; f = 1 - u; live++;
        }
      }
      pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
      const k = glowing ? f : 1; // additive: fade by darkening. normal blend: a particle keeps its colour
      col[i * 3] = p.c.r * k; col[i * 3 + 1] = p.c.g * k; col[i * 3 + 2] = p.c.b * k;
      if (!glowing && f < 0.05) pos[i * 3 + 1] = -100; // hide
    }
    alive = motion === 'burst' ? live : count;
    geo.attributes.position.needsUpdate = true; geo.attributes.color.needsUpdate = true;
  };
  write();

  return {
    object,
    setScheme,
    get done() { return motion === 'burst' && alive === 0; },
    update(dt) {
      if (dt <= 0) return;
      for (const p of P) {
        p.age += dt;
        if (p.age >= p.life && motion !== 'burst') spawn(p, false);
      }
      write();
    },
    dispose() { geo.dispose(); mat.dispose(); },
  };
}

/** Camera-facing stepped glow disc. Returns { group, mesh, setScheme, setColor, dispose }. Parent must have no rotation. */
export function createGlow({ color = '#ffffff', size = 2, opacity = 0.5, back = 0.12 }) {
  const mat = new THREE.MeshBasicMaterial({ map: glowTexture(), color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat);
  mesh.position.z = -back;
  const group = new THREE.Group();
  group.add(mesh);
  group.userData.faceCamera = true;
  let base = opacity, light = false;
  const apply = (m = 1) => { mat.opacity = base * m * (light ? 0.6 : 1); };
  return {
    group, mesh, mat,
    setOpacity(v) { base = v; apply(); },
    pulse(m) { apply(m); },
    setScheme(s) { light = s === 'light'; mat.blending = light ? THREE.NormalBlending : THREE.AdditiveBlending; mat.needsUpdate = true; apply(); },
    dispose() { mesh.geometry.dispose(); mat.dispose(); },
  };
}

/**
 * Aura spec (item art `aura`: { kind, particle, colors, density, size? }; particle is one shape or an array of shapes, each particle picks one) -> { group, glow, update(dt, t), setScheme, dispose }.
 * Local origin = the feet. An aura reads as the character's own and not as the world's ambience: its particles hug the
 * model, are drawn a little larger and brighter than the environment's, and sit on a faint glow and a ground ring in the
 * aura colours. `size` scales the particles (default 1).
 */
export function createAura(spec, { reduced, scheme, height = 1.9 }) {
  const group = new THREE.Group();
  const parts = [], dens = Math.min(1, Math.max(0, spec.density ?? 0.5));
  const colors = spec.colors?.length ? spec.colors : ['#ffffff'];
  const sz = Math.min(3, Math.max(0.4, Number.isFinite(spec.size) ? spec.size : 1));
  const bright = colors.map((c) => '#' + new THREE.Color(c).lerp(new THREE.Color('#ffffff'), 0.1).getHexString());
  let light = scheme === 'light';
  // the glow behind the character (faint for orbit / rising, stronger for the glow kind)
  const glow = createGlow({ color: colors[0], size: spec.kind === 'glow' ? 3.2 : 2.8, opacity: spec.kind === 'glow' ? 0.32 : 0.22 });
  glow.group.position.y = height * 0.5;
  group.add(glow.group);
  glow.setScheme(scheme);
  // the ground ring
  const ringMat = new THREE.MeshBasicMaterial({ color: colors[0], transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.6, 0.76, 40), ringMat);
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.06;
  group.add(ring);
  const setRing = () => { ringMat.blending = light ? THREE.NormalBlending : THREE.AdditiveBlending; ringMat.opacity = light ? 0.7 : 0.75; ringMat.needsUpdate = true; };
  setRing();
  const shapes = (Array.isArray(spec.particle) ? spec.particle : [spec.particle]).filter(Boolean), shapeList = shapes.length ? shapes : ['spark'];
  const split = (n) => Math.max(2, Math.round(n / shapeList.length)); // one Points object per shape, the count shared between them
  if (spec.kind === 'glow') {
    parts.push(createParticles({ shape: 'spark', colors: bright, count: Math.round(5 + 11 * dens), motion: 'rise', radius: 0.42, height, size: 0.13 * sz, speed: 0.4, reduced, scheme }));
  } else if (spec.kind === 'orbit') {
    for (const shape of shapeList) parts.push(createParticles({ shape, colors: bright, count: split(4 + 10 * dens), motion: 'orbit', radius: 0.66, height: height * 0.8, y0: 0.2, size: 0.3 * sz, speed: 0.55, reduced, scheme }));
  } else {
    for (const shape of shapeList) parts.push(createParticles({ shape, colors: bright, count: split(8 + 36 * dens), motion: 'rise', radius: 0.42, height: height * 1.1, size: 0.25 * sz, speed: 0.5, life: [1.6, 3], reduced, scheme }));
  }
  parts.forEach((p) => group.add(p.object));
  return {
    group, glow,
    update(dt, t) {
      const d = reduced ? 0 : dt;
      parts.forEach((p) => p.update(d));
      const pulse = reduced ? 1 : 0.8 + 0.2 * Math.sin(t * 2.2);
      glow.pulse(pulse);
      ring.scale.setScalar(reduced ? 1 : 1 + 0.05 * Math.sin(t * 2.2));
    },
    setScheme(s) { light = s === 'light'; parts.forEach((p) => p.setScheme(s)); glow.setScheme(s); setRing(); },
    dispose() { parts.forEach((p) => p.dispose()); glow.dispose(); ring.geometry.dispose(); ringMat.dispose(); },
  };
}
