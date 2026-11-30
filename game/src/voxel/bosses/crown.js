// The Crown (July, Volcanic cavern), voxel version: a molten gold crown with ruby gems floating over a faceless
// figure of flame. One gem stays lit per hero still to strike (3 -> all lit, 0 -> all dark). Like the 2D art:
//   3, 2  full strength (2 has one dark gem)    1  hurt: crown dropped and tilted, cracked, flames dim and low, arms hang
//   0     beaten: the figure has collapsed into cooled rocks with a few embers, the crown lies cracked and grey on top
// Parts: skirt > torso > head > crest (flame inside the crown), torso > armL/armR > foreL/foreR, skirt > belly;
// crown (a root part, it floats) > gemC/gemL/gemR, crown > drips; rocks; embers. The stone crown is the twin ('~') of
// the gold one: same hierarchy and pose, shown once the crown has turned to stone mid-fall.
// Clips: idle (the flame figure breathes, the crown bobs and turns, gems pulse), hit (recoil + flash), attack (arms
// rise, then the body slams forward with the crown and a flare), defeated (flames die, the figure crumbles to rocks,
// the crown drops, cools and lands cracked; holds). Every state's model can play every clip and ends in the beaten pose.
import {
  RAMPS as R, sculpt, rig, addTwins, Tube, Pyr, Ring, Flame, Ell, Box, OR, AND, NOT, hash3,
  poser, light, flash, syncTwins, osc, pulse, seg, easeIn, easeOut, lerp, clamp01,
} from './lib/volcano.js';

// skirt radius at height y and angle th: wider at the hem, with 7 folds like a flame cloak
const rad = (y, th = 0) => (6.6 + 4.6 * (1 - Math.min(1, y / 17)) ** 1.5) * (1 + 0.1 * Math.cos(7 * th + 0.6) * (1 - y / 22));

// ------------------------------------------------------------------------------------------------ the flame figure
function figure(pal, hurt) {
  const r = rig();
  // skirt: a cloak of flame with a ragged hem, hot yellow tongues in the middle of each fold
  const sk = sculpt([-13, 0, -13], [13, 18, 13]);
  const hem = (x, z) => { const th = Math.atan2(z, x); return 0.2 + 7 * (0.5 + 0.5 * Math.sin(7 * th + 0.6 - Math.PI / 2)) ** 1.6; };
  const skirt = (x, y, z) => {
    if (y > 17.2) return false;
    const rr = Math.hypot(x, z), R0 = rad(y, Math.atan2(z, x));
    if (rr > R0) return false;
    const e = Math.max(0, Math.min(1, (rr / R0 - 0.4) / 0.6));
    return y >= hem(x, z) * (e * e * (3 - 2 * e));
  };
  sk.fill(skirt, pal.fireO);
  sk.tint((x, y, z) => { const th = Math.atan2(z, x); return Math.cos(7 * th + 0.6) > 0.5 && y < 4 + 9 * (Math.cos(7 * th + 0.6) - 0.5) * 2; }, pal.lava[1]);
  sk.tint((x, y, z) => { const th = Math.atan2(z, x); return Math.cos(7 * th + 0.6) > 0.82 && y < 5; }, pal.lava[0]);
  r.add('skirt', sk, [0, 0, 0]);

  // belly: the glowing egg on the front of the skirt
  const be = sculpt([-6, 2, 4], [6, 15, 12]);
  be.fill(Ell(0, 8.5, 8.2, 4.4, 5.8, 2.4), pal.lava);
  be.fill(Ell(0, 8.8, 8.9, 2.9, 4.2, 1.5), pal.fireI);
  be.dot(-1, 11, 10, '#ffffff'); be.dot(-1, 10, 10, '#ffffff');
  r.add('belly', be, [0, 8.5, 8], 'skirt');

  // torso + shoulders
  const to = sculpt([-10, 13, -7], [10, 30, 8]);
  to.fill(OR(Ell(0, 20, 0, 6.0, 7.6, 5.0), Ell(0, 25.5, 0, 8.2, 3.6, 4.8)), pal.fireO);
  r.add('torso', to, [0, 16, 0], 'skirt');

  // head: a faceless orb with a bright core
  const he = sculpt([-7, 26, -7], [7, 38, 8]);
  he.fill(OR(Ell(0, 31.8, 0.4, 5.4, 5.4, 5.2), Box(-1.8, 26, -1.8, 1.8, 28.5, 1.8)), pal.fireO);
  he.fill(Ell(0, 32, 4.4, 3.1, 3.7, 1.5), pal.lava);
  he.fill(Ell(0, 32.3, 5.0, 2.0, 2.6, 0.9), pal.fireI);
  he.dot(-1, 33, 5.6, '#ffffff'); he.dot(-1, 32, 5.6, '#ffffff');
  r.add('head', he, [0, 28.5, 0.4], 'torso');

  // crest: a flame rising from the head up through the crown
  const cr = sculpt([-6, 34, -5], [6, 49, 6]);
  cr.fill(Flame(0, 0.4, 34.5, 47, 3.1, 1.2, 0.3), pal.fireO);
  cr.fill(Flame(0, 0.8, 35, 43.5, 2.0, 1.0, 0.6), pal.lava);
  cr.fill(Flame(0, 1.0, 35, 40, 1.0, 0.6, 0.9), pal.fireI);
  r.add('crest', cr, [0, 35, 0.4], 'head');

  // arms: shoulder > elbow > claw of flame, a V with the hands up
  for (const [sg, side] of [[1, 'L'], [-1, 'R']]) {
    const up = sculpt([Math.min(sg * 4, sg * 16), 18, -5], [Math.max(sg * 4, sg * 16), 30, 6]);
    const P0 = [sg * 6.5, 26, 0], P1 = [sg * 12.5, 23, 1.2];
    up.fill(Tube([P0, P1], [3.0, 2.6]), pal.fireO);
    up.fill(Tube([[sg * 7.5, 26.2, 1], [sg * 12, 23.6, 2]], [1.0, 1.0]), pal.lava);
    r.add('arm' + side, up, P0, 'torso');
    const fo = sculpt([Math.min(sg * 9, sg * 26), 18, -4], [Math.max(sg * 9, sg * 26), 44, 8]);
    const E = [sg * 12.5, 23, 1.2], W = [sg * 17.5, 28.5, 2.2], T = [sg * 20, 34, 2.4];
    fo.fill(Tube([E, W, T], [2.6, 2.2, 1.6]), pal.fireO);
    fo.fill(Tube([E, W, T], [1.0, 0.9, 0.7]), pal.lava);
    // claw: three flame fingers
    fo.fill(Tube([[sg * 20, 33, 2.4], [sg * 20, 39.5, 2.4]], [1.5, 0.2]), pal.fireO);
    fo.fill(Tube([[sg * 21, 32.5, 2.4], [sg * 24, 37.5, 2.4]], [1.3, 0.2]), pal.fireO);
    fo.fill(Tube([[sg * 19, 32.5, 2.4], [sg * 16.5, 37.5, 2.4]], [1.2, 0.2]), pal.fireO);
    fo.tint((x, y, z) => y > 36 && y < 39, pal.lava[1]);
    r.add('fore' + side, fo, E, 'arm' + side);
  }
  return r;
}

// ------------------------------------------------------------------------------------------------ the crown
function crownParts(stone, lit, hurt) {
  const r = rig();
  const gold = stone ? R.cool : R.gold, band = stone ? R.coolD : R.bronze;
  const cr = sculpt([-14, 33, -11], [14, 54, 11]);
  // flat colours with a lighter top row: crisp like the 2D crown
  cr.fill(Ring(0, 0, 11.8, 7.8, 37, 40.5, 0.78), (x, y) => (y < 38 ? band[2] : y > 39.9 ? band[0] : band[1]));
  cr.fill(Ring(0, 0, 11.0, 7.0, 40.5, 45, 0.78), (x, y) => (y > 44 ? gold[0] : y < 41.5 ? gold[2] : gold[1]));
  // 8 points around the ring, the front one tallest
  const pts = [[90, 9, 2.0], [52, 5.5, 1.7], [128, 5.5, 1.7], [18, 7.5, 1.7], [162, 7.5, 1.7], [-35, 5, 1.6], [-145, 5, 1.6], [-90, 5.5, 1.7]];
  for (const [deg, h, w] of pts) {
    const a = deg * Math.PI / 180, cx = Math.cos(a) * 9.6, cz = Math.sin(a) * 6.1;
    cr.fill(Pyr(cx, cz, 44.5, 44.5 + h, w, 0.4), (x, y) => (y > 44.5 + h * 0.7 ? gold[0] : y < 44.5 + h * 0.25 ? gold[2] : gold[1]));
    cr.dot(cx, 44.5 + h - 0.5, cz, stone ? '#d4cedc' : '#fff2b0');
  }
  // a thin jewelled rim line on the gold, and rivets on the band
  if (!stone) {
    cr.tint((x, y, z) => y > 40.5 && y < 41.5 && hash3(Math.floor(x), 0, Math.floor(z)) < 0.35, '#fff2b0');
    cr.tint((x, y) => y > 37 && y < 38 && ((Math.floor(x) + 40) % 5 === 0), '#ffd69a');
  }
  if (hurt || stone) {
    const c = '#1a0208';
    cr.stroke([[1, 52, 7.5], [-1.5, 47, 6.4], [1.2, 43, 7.2], [-1, 38, 8.2]], c, 0.8);
    cr.stroke([[-8, 44, 4.5], [-6, 41, 5.5], [-8.5, 38, 4.2]], c, 0.7);
    cr.stroke([[7.5, 48, -3], [8, 44, 2], [6.5, 40, 5.3]], c, 0.7);
    if (!stone) cr.stroke([[-0.6, 49, 7.6], [0.6, 45, 7.4], [-0.3, 42, 8]], '#fff2b0', 0.4);
  }
  r.add('crown', cr, [0, 37, 0]);

  // gems: a big one in front, a small one each side; lit = heroes still to strike (centre goes out last)
  const gem = [['gemC', 0, 7.0, 3.1, 2.9, 2.0, 0], ['gemL', 7.4, 5.2, 2.2, 2.2, 1.7, 1], ['gemR', -7.4, 5.2, 2.2, 2.2, 1.7, 2]];
  const order = ['gemC', 'gemL', 'gemR'];
  for (const [name, gx, gz, rx, ry, rz] of gem) {
    const on = !stone && order.indexOf(name) < lit, ramp = on ? R.gem : R.gemD;
    const gs = sculpt([gx - 4, 35, gz - 3.5], [gx + 4, 43, gz + 4]);
    gs.fill(Ell(gx, 38.7, gz, rx, ry, rz), ramp);
    if (on) gs.dot(gx - 1, 39.8, gz + rz - 0.8, '#ffffff');
    else if (!stone) gs.dot(gx - 1, 39.8, gz + rz - 0.8, '#8a8494');
    if (hurt || stone) gs.stroke([[gx - 1.5, 41, gz + 1], [gx + 0.4, 38.6, gz + 1.5], [gx - 0.8, 36.3, gz + 1]], '#1a0208', 0.55);
    r.add(name, gs, [gx, 38.7, gz], 'crown');
  }
  // drips of fire beneath the band (live only)
  if (!stone) {
    const dr = sculpt([-12, 31, 0], [12, 38, 9]);
    for (const [x, n] of [[-9, 3], [-4.5, 2], [4.5, 2], [9, 3]]) {
      const z = 7.8 * Math.sqrt(Math.max(0.05, 1 - (x / 11.8) ** 2)) - 0.6;
      for (let k = 0; k < n; k++) dr.dot(x, 36.5 - k, z, k === n - 1 ? '#ffc23a' : '#ff8a1f');
    }
    r.add('drips', dr, [0, 37, 4], 'crown');
  }
  return r;
}

// ------------------------------------------------------------------------------------------------ rubble of the beaten figure
function rubble() {
  const r = rig();
  const spec = [ // [name, cx, cy, cz, rx, ry, rz, seed]
    ['rockA', -10, 0, 5, 5.2, 4.8, 4.6, 1], ['rockB', 9, 0, 5, 5.8, 5.2, 5.0, 2], ['rockC', 0, 0, 11, 4.4, 3.6, 3.8, 3],
    ['rockD', -17, 0, 10, 3.0, 2.6, 3.0, 4], ['rockE', 15, 0, 12, 2.8, 2.4, 2.8, 5], ['rockF', -5, 0, 7, 3.2, 3.0, 3.2, 6], ['rockG', 19, 0, 3, 2.4, 2.0, 2.4, 7],
  ];
  for (const [name, cx, , cz, rx, ry, rz, seed] of spec) {
    const sc = sculpt([cx - rx - 1, 0, cz - rz - 1], [cx + rx + 1, ry * 2 + 1, cz + rz + 1]);
    const lump = (x, y, z) => ((x - cx) / rx) ** 2 + ((y - ry * 0.75) / ry) ** 2 + ((z - cz) / rz) ** 2 + (hash3(Math.floor(x), Math.floor(y), Math.floor(z), seed) - 0.5) * 0.35 <= 1 && y > 0;
    sc.fill(lump, R.soot);
    // glowing cracks between the cooled lumps
    sc.tint((x, y, z) => hash3(Math.floor(x * 0.5), Math.floor(y * 0.5), Math.floor(z * 0.5), seed + 9) < 0.1 && y < ry * 1.6, (x, y, z) => (hash3(Math.floor(x), Math.floor(y), Math.floor(z), seed) < 0.5 ? '#c8501a' : '#ff8a1f'));
    r.add(name, sc, [cx, 0, cz]);
  }
  // loose embers lying in the crevices (these glow)
  const em = sculpt([-18, 0, -8], [20, 5, 16]);
  for (const [x, y, z, c] of [[-3, 1, 13, '#ffc23a'], [-2, 1, 13, '#ff8a1f'], [4, 1, 9, '#ff8a1f'], [5, 1, 9, '#ffc23a'], [-14, 1, 7, '#ff8a1f'], [-1, 2, 7, '#fff2b0'], [12, 1, 9, '#ff8a1f'], [-6, 1, 11, '#ff5a14'], [17, 1, 8, '#ffc23a'], [-8, 3, 8, '#ff8a1f']]) em.dot(x, y, z, c);
  r.add('embers', em, [0, 0, 0]);
  return r;
}
const ROCK_NAMES = ['rockA', 'rockB', 'rockC', 'rockD', 'rockE', 'rockF', 'rockG'];

// ------------------------------------------------------------------------------------------------ the model
function build(lit) {
  const beaten = lit === 0, hurt = lit === 1;
  const dim = hurt || beaten;
  const pal = { fireO: dim ? R.fireOd : R.fireO, lava: dim ? R.lavaD : R.lava, fireI: dim ? R.fireId : R.fireI };
  const root = rig();
  if (!beaten) {
    const f = figure(pal, hurt), c = crownParts(false, lit, hurt);
    Object.assign(root.parts, f.parts, c.parts);
  }
  const stone = crownParts(true, 0, true), rb = rubble();
  addTwins(root, stone);
  Object.assign(root.parts, rb.parts);
  // the twin must start from the live crown's hierarchy names; for the beaten model only the stone crown exists
  const lean = hurt ? 1 : 0;

  // where the stone crown ends up, and where its gold twin starts (hurt: dropped and tilted)
  const REST = { crownY: hurt ? -3 : 0, crownX: hurt ? -3 : 0, crownRoll: hurt ? 0.28 : 0 };
  const DEAD = { x: 1, y: -30.4, z: -3, rx: -0.9, ry: 0.12, rz: -0.22 };

  const animate = (parts, { clip, t, k = 0 }, { scale }) => {
    const S = poser(parts, scale);
    const d = beaten ? 1 : clip === 'defeated' ? k : 0;
    const ph = t * 2.2;
    const hurtSag = hurt ? 1 : 0;

    // ---- the flame figure
    const breathe = osc(t, 2.3), flick = osc(t, 7.1) * 0.5 + osc(t, 11.3) * 0.5;
    let leanX = 0, backZ = 0, armUp = 0, foreFwd = 0, crownLift = 0, crownPitch = 0, crownZ = 0, jolt = 0, shake = 0, flare = 0;
    if (clip === 'hit') {
      const e = pulse(k, 0, 0.7), ee = pulse(k, 0, 0.25);
      leanX = -0.32 * e; backZ = -1.8 * e; crownLift = 2.2 * ee; crownPitch = -0.5 * e; jolt = ee; shake = Math.sin(k * 40) * (1 - k) * 0.8;
      flare = ee;
    } else if (clip === 'attack') {
      const wind = seg(k, 0, 0.38), strike = seg(k, 0.38, 0.52), back = seg(k, 0.55, 1);
      leanX = (-0.16 * wind + 0.5 * strike) * (1 - back);
      armUp = (0.9 * wind - 1.1 * strike) * (1 - back);
      foreFwd = (-0.5 * wind + 1.9 * strike) * (1 - back);
      crownLift = (5 * wind - 3 * strike) * (1 - back);
      crownPitch = (-0.3 * wind + 0.9 * strike) * (1 - back);
      crownZ = (-2 * wind + 12 * strike) * (1 - back);
      flare = wind * (1 - strike * 0.3) * (1 - back);
    }
    const sag = hurtSag * 0.12;
    // collapse of the figure while d goes 0 -> 1
    const collapse = seg(d, 0.12, 0.6), vanish = d >= 0.62;
    const sq = 1 - 0.92 * collapse;   // the figure shrinks into its own rubble
    S('skirt', { p: [shake, -3 * collapse, backZ], r: [leanX * 0.55 - hurtSag * 0.04 + 0.5 * collapse, 0, 0.0], s: [(1 + 0.02 * breathe) * sq * (hurt ? 0.9 : 1), (1 + 0.03 * breathe) * sq ** 1.4 * (hurt ? 0.92 : 1), (1 + 0.02 * breathe) * sq * (hurt ? 0.9 : 1)] });
    S('belly', { s: [1 + 0.05 * breathe, 1 + 0.05 * breathe, 1] });
    S('torso', { r: [leanX * 0.5 + 0.04 * osc(t, 1.4) + sag, 0.1 * osc(t, 0.7), 0.025 * osc(t, 1.1)] });
    S('head', { r: [-0.04 * breathe + sag * 1.5 + leanX * 0.4 + d * 0.3, 0.15 * osc(t, 0.9) + d * 0.3, 0.05 * osc(t, 1.3)] });
    S('crest', { r: [0.06 * flick, 0, 0.12 * osc(t, 3.1)], s: [1 + 0.04 * flick, (hurt ? 0.7 : 1) * (1 + 0.12 * flare + 0.06 * flick), 1 + 0.04 * flick] });
    for (const [sg, side] of [[1, 'L'], [-1, 'R']]) {
      const sway = 0.07 * osc(t, 1.8, sg * 0.9);
      S('arm' + side, { r: [0, -sg * (-0.1 * armUp), sg * (sway - armUp * 0.4 - hurtSag * 0.55 - d * 0.9)] });
      S('fore' + side, { r: [foreFwd + 0.05 * osc(t, 2.7, sg), 0, sg * (0.1 * osc(t, 2.1, sg + 1) - hurtSag * 0.45 - d * 0.6)] });
    }
    // flames die as the figure collapses
    const heat = (hurt ? 0.5 : 0.85) * (1 - collapse);
    light(parts, 'skirt', '#ff6a14', 0.30 * heat + 0.05 * flare);
    light(parts, 'torso', '#ff6a14', 0.32 * heat + 0.05 * flare);
    light(parts, 'head', '#ff8a1f', 0.34 * heat);
    light(parts, 'crest', '#ffa030', (0.4 + 0.1 * flick + 0.35 * flare) * heat);
    light(parts, 'belly', '#ffc23a', (0.7 + 0.15 * osc(t, 2.6) + 0.4 * flare) * heat);
    for (const side of ['L', 'R']) { light(parts, 'arm' + side, '#ff6a14', 0.3 * heat + 0.2 * flare); light(parts, 'fore' + side, '#ff8a1f', (0.4 + 0.2 * flare) * heat); }
    if (vanish) for (const n of ['skirt', 'belly', 'torso', 'head', 'crest', 'armL', 'armR', 'foreL', 'foreR']) S(n, { hide: true });
    else for (const n of ['skirt', 'belly', 'torso', 'head', 'crest', 'armL', 'armR', 'foreL', 'foreR']) S(n, { hide: false });

    // ---- the crown: floats (bob, slow turn), lifts and pitches in clips, drops and lands when d > 0
    const fall = easeIn(seg(d, 0.18, 0.62)), settle = easeOut(seg(d, 0.62, 0.85)), bounce = Math.sin(clamp01((d - 0.62) / 0.23) * Math.PI) * 2.2;
    const floatY = (beaten ? 0 : (osc(t, 1.7) * 1.1 + 0.4)) * (1 - fall) * (1 - 0 * d);
    const cy = lerp(REST.crownY + floatY + crownLift, DEAD.y + bounce * (1 - settle) + 0, fall);
    const cx = lerp(REST.crownX + shake * 0.5, DEAD.x, fall), cz = lerp(crownZ + backZ, DEAD.z, fall);
    const yaw = lerp(0.2 * osc(t, 0.8) + (clip === 'hit' ? k * 6.28 * 0.5 * (1 - k) : 0), DEAD.ry, fall);
    const rx = lerp(crownPitch + 0.04 * osc(t, 1.9), DEAD.rx, fall), rz = lerp(REST.crownRoll + 0.04 * osc(t, 1.4), DEAD.rz, fall);
    const cp = { p: [cx, cy, cz], r: [rx, yaw, rz] };
    S('crown', cp); S('crown~', cp);
    const shown = beaten ? 1 : 0;
    S('gemC', {}); S('gemL', {}); S('gemR', {});
    const dripStretch = 1 + 0.35 * osc(t, 3.3) + 0.2 * flare;
    S('drips', { s: [1, dripStretch, 1], hide: d > 0.15 });
    const gl = (name, i, hex, amt) => light(parts, name, hex, i < lit && !beaten ? amt : 0);
    gl('gemC', 0, '#ff3050', 0.55 + 0.25 * osc(t, 2.4) + 0.5 * flare * 0.5 + 0.0);
    gl('gemL', 1, '#ff3050', 0.5 + 0.25 * osc(t, 2.4, 1.3) + 0.3 * flare);
    gl('gemR', 2, '#ff3050', 0.5 + 0.25 * osc(t, 2.4, 2.6) + 0.3 * flare);
    light(parts, 'crown', '#ffb030', (beaten ? 0 : 0.14 + 0.06 * osc(t, 2.4)) * (1 - d));
    light(parts, 'drips', '#ff8a1f', 0.9);

    // ---- rubble: pops out as the figure falls apart, then holds; embers breathe
    const pop = seg(d, 0.55, 0.8), over = 1 + 0.12 * Math.sin(clamp01((d - 0.3) / 0.35) * Math.PI);
    ROCK_NAMES.forEach((n, i) => {
      const lag = seg(d, 0.3 + i * 0.03, 0.66 + i * 0.015);
      S(n, { s: [Math.max(0.001, lag * over), Math.max(0.001, lag * over), Math.max(0.001, lag * over)], hide: lag <= 0.01 });
    });
    S('embers', { hide: pop <= 0.05, s: [1, Math.max(0.01, pop), 1] });
    light(parts, 'embers', '#ffa030', 0.85 + 0.2 * osc(t, 2.1) * (beaten ? 1 : 0.5));
    for (const n of ROCK_NAMES) light(parts, n, '#ff5a14', 0.05 + 0.04 * osc(t, 1.7, n.charCodeAt(4)));
    // stone crown (twin): swap once it has turned to stone
    syncTwins(parts, beaten ? 1 : d < 0.5 ? 0 : 1);
    // flash on the swap and on hits
    const f = clip === 'defeated' && !beaten ? pulse(d, 0.42, 0.62) * 0.25 : clip === 'hit' ? pulse(k, 0, 0.3) * 0.22 : 0;
    if (f > 0.001) flash(parts, f);
    for (const n of ['gemC~', 'gemL~', 'gemR~', 'crown~']) light(parts, n, '#ff8a1f', 0.08 + (n === 'crown~' ? 0 : 0.0));
  };
  return { parts: root.parts, animate };
}

export default {
  id: 'crown',
  states: { 3: () => build(3), 2: () => build(2), 1: () => build(1), 0: () => build(0) },
  fx: { glow: '#ff8a1f', particles: 'embers', float: true },
};
