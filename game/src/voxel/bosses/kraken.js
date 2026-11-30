// The Kraken (April, Meadow route), voxel version: a pond monster with one huge eye and a tentacle per hero still to
// strike. States (heroes still to strike): 3 three tentacles up, 2 the right one cut to a stump, 1 one tentacle left
// (knotted in a loop), the eye drooping and sweating, 0 sunk in the pond: a sleeping dome with a smile, lily pads
// and a limp tentacle. Parts: foam ring (root), body, eye, lid, crown (lily pads and flowers), tentacle chains (each
// joint sways), stumps, bubbles. Same ramps as src/assets/bosses/kraken.js. Facing +z, ground at y = 0, ~46 voxels tall, voxel 1/17.
import { makeModel, Ell, Sup, Taper, Cyl, both, not, boxOf, rigFor, flashAll, lerp, smooth, easeOut, pulse } from './lib/meadow.js';

const PINK = '#f4a0b8', PINK_D = '#a85078';
// tentacle paths [x, y, z, radius]: left (0), front right (1), right (2); T0 also has a knotted variant
const PATHS = [
  [[-21, 0, -1, 5.6], [-25, 9, 0, 5], [-27, 18, 1, 4.4], [-25, 27, 3, 3.7], [-21, 34, 5, 3], [-20, 41, 6, 2.4], [-24, 46, 6, 1.8], [-28, 45, 5, 1.3]],
  [[12, 0, 13, 5], [17, 5, 17, 4.6], [22, 11, 17, 4], [26, 18, 14, 3.4], [27, 25, 11, 2.8], [24, 30, 10, 2.2], [20, 29, 10, 1.5]],
  [[22, 0, -2, 5.4], [26, 8, -1, 4.9], [28, 17, 0, 4.3], [26, 26, 2, 3.6], [22, 34, 4, 2.9], [21, 41, 5, 2.3], [25, 46, 5, 1.8], [29, 44, 4, 1.3]],
];
const KNOT = [[-21, 0, -1, 5.6], [-25, 9, 1, 5], [-27, 18, 3, 4.5], [-25, 24, 5, 4], [-29, 30, 7, 3.6], [-25, 37, 9, 3.2], [-18, 37, 10, 3], [-15, 30, 9, 2.8], [-19, 24, 8, 2.6], [-24, 20, 11, 2.2], [-26, 13, 14, 1.6]];
const STUMP = [
  [[-21, 0, -1, 5.6], [-23, 6, -1, 5], [-24, 12, 0, 4.2]],
  [[12, 0, 13, 5], [14, 5, 15, 4.5], [14, 10, 16, 3.8]],
  [[22, 0, -2, 5.4], [24, 6, -2, 4.9], [25, 12, -1, 4.1]],
];
// the limp tentacle of the sunk kraken, lying over the right side
const LIMP = [[15, 8, 3, 4.6], [21, 5, 7, 4.2], [26, 3, 11, 3.8], [27, 2, 17, 3.3], [23, 2, 21, 2.7], [19, 2.2, 20, 2]];

const BODY = { c: [0, 21, 0], r: [15.5, 14, 14.5] }, EYE = { c: [0, 21.5, 7.5], r: 10 };

function addTentacle(m, id, srcPts, { suckers = true, stump = false } = {}) {
  const names = [], pts = srcPts.map(([x, y, z, r]) => [x, y, z, Math.max(1.2, r * 0.75)]);
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1], name = `${id}_${i}`;
    const P = m.part(name, { box: boxOf([a, b], Math.max(a[3], b[3]) + 2), pivot: [a[0], a[1], a[2]], parent: i ? names[i - 1] : undefined, shade: 0.5 });
    P.fill('kr2', Taper(a, b, i ? Math.max(1, a[3] - 0.6) : a[3], b[3]));
    if (suckers && !stump) for (const t of [0.3, 0.7]) {
      const x = lerp(a[0], b[0], t), y = lerp(a[1], b[1], t), r = lerp(a[3], b[3], t);
      if (r > 1.9) { P.face(x, y + 0.5, PINK); P.face(x, y - 0.6, PINK_D); }
    }
    if (i + 2 === pts.length && stump) { // the cut end: a pink face
      const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d);
      P.fill(PINK, both(Taper(b, [b[0] + d[0] / l * 1.4, b[1] + d[1] / l * 1.4, b[2] + d[2] / l * 1.4], b[3] * 0.8, b[3] * 0.6), (x, y, z) => (x - a[0]) * d[0] + (y - a[1]) * d[1] + (z - a[2]) * d[2] > l * l - 0.5));
    }
    names.push(name);
  }
  return names;
}

function build(n) {
  const m = makeModel(), asleep = n === 0, hurt = n === 1, [bx, by, bz] = BODY.c, [rx, ry, rz] = BODY.r;
  // ---- foam ring on the water, the root ----
  const foam = m.part('foam', { box: [-37, 0, -31, 37, 2, 31], pivot: [0, 0, 0] });
  const ring = (x, z, k0, k1) => { const d = Math.hypot(x / 33, z / 26.5); return d > k0 && d < k1; };
  const ang = (x, z) => Math.atan2(z, x);
  foam.fill('#ffffff', (x, y, z) => y < 1 && ring(x, z, asleep ? 0.64 : 0.8, asleep ? 0.7 : 0.86) && Math.floor((ang(x, z) + 3.2) * 4.2) % 3 === 0);
  foam.fill('#d6f0ff', (x, y, z) => y < 1 && ring(x, z, asleep ? 0.74 : 0.92, asleep ? 0.8 : 0.98) && Math.floor((ang(x, z) + 3.2) * 2.2) % 3 === 0);

  // ---- body ----
  const body = m.part('body', { box: [-19, 0, -18, 19, 39, 18], pivot: [0, 0, 0], shade: 0.5 });
  if (!asleep) {
    body.fill('kr', both(Sup(bx, by, bz, rx, ry, rz, 2.6), (x, y) => y >= 2.5));
    body.stain('krd', both(Cyl('z', EYE.c[0], EYE.c[1], 12.8, 0, 40), (x, y, z) => z > 4));
    for (const [az, el] of [[-1.15, 0.2], [1.1, 0.0], [-0.55, -0.45], [0.6, -0.5], [-1.5, -0.2], [0.2, 0.95], [-0.7, 0.8]]) { // dark teal spots
      const c = [bx + rx * Math.cos(el) * Math.sin(az), by + ry * Math.sin(el), bz + rz * Math.cos(el) * Math.cos(az)];
      body.stain('#2c8f86', Ell(c[0], c[1], c[2], 1.5, 1.1, 1.5));
    }
  } else { // sunk: a low dome with a dark face patch and a smile
    body.fill('kr', both(Ell(0, 3, 0, 20, 14, 17), (x, y) => y >= 0));
    body.stain('krd', both((x, y, z) => (x / 12.5) ** 2 + ((y - 8.5) / 5.8) ** 2 <= 1, (x, y, z) => z > 5));
    for (let x = -6; x <= 6; x++) { const y = 6.2 + Math.round((1 - (x / 6.8) ** 2) * 2.6); body.face(x, y, '#f4d8e8'); }
    for (const x of [-9, -5, 5, 9]) body.face(x, 11, '#082a30'), body.face(x, 12, '#082a30');
    body.face(0, 12, '#082a30');
  }
  // ---- eye (sclera, iris, pupil) and lid ----
  let eye = null, lid = null;
  if (!asleep) {
    const [ex, ey, ez] = EYE.c, R = EYE.r;
    eye = m.part('eye', { box: [-13, 9, 1, 13, 36, 22], pivot: EYE.c, parent: 'body', shade: 0.3 });
    eye.fill('eyew', both(Sup(ex, ey, ez, R, R * 0.97, R, 3), (x, y, z) => z >= 4));
    eye.stain('iris', Cyl('z', 0.6, ey + 0.8, 6.4, 12, 30));
    eye.stain('pup', Cyl('z', 0.8, ey + 0.8, 3.3, 12, 30));
    for (const [x, y] of [[-2, 25], [-1, 25], [-2, 24]]) { const z = eye.frontZ(x, y); if (z !== null) eye.put(x, y, z, '#ffffff'); }
    eye.face(2, 20, '#fff2a8'); // a glint low right
    const outer = Sup(ex, ey, ez, R + 1.5, R * 0.97 + 1.5, R + 1.5, 3), inner = Sup(ex, ey, ez, R + 0.3, R * 0.97 + 0.3, R + 0.3, 3);
    lid = m.part('lid', { box: [-15, 8, -4, 15, 37, 24], pivot: EYE.c, parent: 'body' });
    lid.fill('kr', both(outer, not(inner), (x, y, z) => (y - ey) / Math.hypot(x - ex, y - ey, z - ez) > 0.47 && z > 3));
  }
  // ---- crown: two lily pads with flowers ----
  const crown = m.part('crown', { box: [-14, 12, -9, 14, 44, 9], pivot: [0, 34, 0], parent: 'body' });
  if (!asleep) {
    crown.fill('leafy', Sup(-7, 35.3, -1, 7, 1.5, 5, 3));
    crown.fill('leafy', Sup(5.5, 34.8, 2, 6, 1.4, 4.5, 3));
    crown.flower(-6, 38.2, 0, '#ffc4dc', '#ffd34d', 2.4);
    crown.flower(6, 37.4, 3, '#ffffff', '#ffd34d', 2);
  }
  // ---- tentacles and stumps ----
  const chains = [];
  for (let i = 0; i < 3; i++) {
    if (asleep) { if (i === 1) chains.push({ id: 'T1', names: addTentacle(m, 'T1', LIMP, { suckers: true }), limp: true }); continue; }
    const up = i < n;
    chains.push(up ? { id: `T${i}`, names: addTentacle(m, `T${i}`, hurt && i === 0 ? KNOT : PATHS[i]), knot: hurt && i === 0 } : { id: `S${i}`, names: addTentacle(m, `S${i}`, STUMP[i], { stump: true }), stump: true });
  }
  // ---- extras: sweat drops (hurt), lily pads on the water and bubbles (sunk) ----
  if (hurt) for (const [i, x] of [[0, 17], [1, 21]]) m.part(`drop${i}`, { box: [x - 2, 20, 8, x + 2, 28, 12], pivot: [x, 24, 10], parent: 'body' }).fill('#bfe9ff', Ell(x, 24, 10, 1.3, 2, 1.3)).paint([[x, 25, 11, '#ffffff']]);
  if (asleep) {
    const pads = m.part('pads', { box: [-30, 0, -4, 30, 8, 30], pivot: [0, 0, 0] });
    for (const [x, z, r] of [[-22, 14, 7.5], [23, 12, 6], [5, 24, 5.5]]) pads.fill('leafy', Ell(x, 0.6, z, r, 1.5, r * 0.75));
    pads.flower(-21, 3.4, 14, '#ffc4dc', '#ffd34d', 2.4).flower(22, 3.2, 12, '#ffffff', '#ffd34d', 2.2);
    for (let i = 0; i < 4; i++) m.part(`bub${i}`, { box: [-3, -1, -3, 3, 5, 3], pivot: [0, 0, 0] }).fill('#e8f8ff', Ell(0, 1.5, 0, i % 2 ? 1.2 : 1.7, i % 2 ? 1.2 : 1.7, i % 2 ? 1.2 : 1.7));
    // the crown is empty when sunk; keep it as a flat pad with a flower on the dome
    crown.fill('leafy', Ell(-5, 15, 1, 6, 1.4, 4.5)); crown.flower(-5, 18, 1, '#ffffff', '#ffd34d', 2.2);
  }

  return m.build((parts, { clip = 'idle', t = 0, k = 0 }, { scale } = {}) => {
    const R = rigFor(parts, scale ?? 1 / 16), tt = t;
    const h = clip === 'hit' ? pulse(k, 0.18) : 0;                       // recoil
    const slump = clip === 'defeated' ? easeOut(k) : 0;                   // beaten, holds at 1
    let L = 0;                                                            // attack: wind up (negative), then slam forward
    if (clip === 'attack') L = k < 0.28 ? -0.45 * Math.sin(Math.PI * k / 0.28) : smooth((k - 0.28) / 0.17) * (1 - smooth((k - 0.5) / 0.5));
    const breathe = Math.sin(tt * 1.7);
    // body: breathing, recoil, lunge, sink
    R.scale('body', 1 + 0.012 * breathe, 1 + 0.022 * breathe, 1 + 0.012 * breathe);
    R.move('body', 0, asleep ? 0.4 * breathe + (clip === 'defeated' ? 9 * (1 - slump) : 0) : -9 * slump, -4.5 * h + 5 * L);
    R.rot('body', -0.16 * h + 0.14 * L - 0.28 * slump * (asleep ? 0 : 1), 0, 0.05 * h * Math.sin(k * 20));
    R.move('crown', 0, 0.35 * Math.sin(tt * 1.7 + 1), 0); R.rot('crown', 0.04 * Math.sin(tt * 1.3), 0, 0.05 * Math.sin(tt * 1.1 + 2));
    // the eye looks around, widens when striking, squeezes shut when hit, droops when hurt, closes when beaten
    if (eye) {
      const look = clip === 'attack' ? 0 : 1;
      R.rot('eye', 0.1 * Math.sin(tt * 0.37 + 1) * look, 0.2 * Math.sin(tt * 0.5) * look, 0);
      let a = hurt ? 0.5 + 0.05 * Math.sin(tt * 1.4) : -0.32 + 0.03 * Math.sin(tt * 1.4);
      const blink = hurt ? 0 : smooth(1 - Math.abs(((tt % 4.3) - 4.1) / 0.1)) * (tt % 4.3 > 4 ? 1 : 0);
      a = lerp(a, 1.3, Math.max(blink, 0.9 * h, slump));
      a -= 0.3 * Math.max(0, L);
      R.rot('lid', a, 0, 0);
    }
    if (parts.drop0) for (const i of [0, 1]) { const f = ((tt * 0.5 + i * 0.5) % 1); R.move(`drop${i}`, 0, -10 * f * f, 0); R.scale(`drop${i}`, 1 - 0.7 * f); }
    // tentacles: every joint sways, so the whole arm waves; strike = fold forward; recoil = whip; beaten = droop
    for (const c of chains) {
      const nseg = c.names.length, side = parts[c.names[0]].position.x < 0 ? -1 : 1, ph = c.id.charCodeAt(1) * 1.7;
      c.names.forEach((nm, j) => {
        const w = (j + 1) / nseg;
        if (c.limp) { R.rot(nm, 0, 0.05 * Math.sin(tt * 1.4 + j), 0); return; }
        const amp = c.stump ? 0.1 : c.knot ? 0.05 : 0.085;
        R.rot(nm, 0.45 * amp * Math.sin(tt * 1.1 + ph + j * 0.7), 0, amp * Math.sin(tt * 1.3 + ph + j * 0.55 + 1.2));
        if (!c.stump) {
          R.rot(nm, 0.17 * L * (j < nseg - 2 ? 1 : 1.4), 0, side * 0.04 * h * Math.sin(k * 18 + j));
          R.rot(nm, -0.12 * h, 0, side * 0.1 * h * Math.sin(k * 16 - j * 0.9));
          R.rot(nm, 0.05 * slump * w, 0, side * 0.16 * slump * w); // slump a little further outward
        }
      });
      if (c.stump) R.move(c.names[0], 0, 0.4 * Math.sin(tt * 2 + ph), 0);
      if (!c.stump && !c.limp) R.move(c.names[0], 0, -3 * slump, -3 * h + 3 * L);
    }
    for (let i = 0; i < 4; i++) if (parts[`bub${i}`]) { const f = ((tt * 0.22 + i * 0.27) % 1); R.move(`bub${i}`, [-15, 9, -4, 14][i], 14 + 24 * f, [14, 15, 18, 6][i]); R.scale(`bub${i}`, 1 - 0.6 * f * f); }
    if (parts.pads) R.move('pads', 0, 0.3 * Math.sin(tt * 1.5), 0);
    R.rot('foam', 0, tt * 0.12 * 0 + 0.015 * Math.sin(tt * 0.8), 0); R.scale('foam', 1 + 0.015 * Math.sin(tt * 1.5) + 0.05 * h, 1, 1 + 0.015 * Math.sin(tt * 1.5) + 0.05 * h);
    flashAll(parts, 0.4 * pulse(k, 0.15) * (clip === 'hit' ? 1 : 0), 0xffffff);
  });
}

export default {
  id: 'kraken',
  voxel: 1 / 17, // wide (tentacles span ~66 voxels): 1/17 keeps it inside the islet
  states: { 3: () => build(3), 2: () => build(2), 1: () => build(1), 0: () => build(0) },
  fx: { glow: '#8ad0f0', particles: 'bubbles' },
};
