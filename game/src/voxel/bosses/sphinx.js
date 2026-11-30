// The Sphinx (February, Frozen peak) as a voxel boss: a snow-lion sphinx with a frost mane, crystal wings and a glowing
// brow rune, lying on a dais. 2D twin: src/assets/bosses/sphinx.js. Contract: docs/ranked-game-voxel.md "Boss module".
//
// Parts: dais (root), body > neck > head > mane, jaw; body > foreR/foreL (paws), tail1 > tail2, wingR/wingL > blades.
// Idle: breathing, slow head turn, mane and tail sway, wings shimmer and twitch, rune flickers, glints twinkle.
// Hit: head snaps back, wings flare, white flash. Attack: rears the head, roars (jaw open, wings spread), then lunges
// and swipes with the right paw. Defeated: head sinks onto the paws, wings drop, light goes out. State n = heroes still
// to strike: 3 whole (5 crystal blades per wing), 2 a blade gone and chipped, 1 two blades left, cracks and the eyes
// turn red, 0 lying down: grey-blue fur, wings broken, shards on the dais, X eyes (the same story as the 2D hp art).
import {
  Grid3, fill, set, Sup, Box, Ext, AND, hex, INK, CYAN, WHITE, RED, glowCell, glowKit, flash, clamp, lerp, seg, smooth, easeOut,
  bounce, pulse, Taper, recolor, inlay, scar, dots, surf,
} from './lib/glacier.js';
const Ell = (cx, cy, cz, rx, ry, rz) => Sup(cx, cy, cz, rx, ry, rz, 3);

const pal = (dead) => ({
  lion: hex(dead ? 'gLionX' : 'gLion'), lion2: hex(dead ? 'gLion2X' : 'gLion2'), lionHi: hex(dead ? 'gLionX' : 'gLion', 0), lionLo: hex(dead ? 'gLionX' : 'gLion', 2),
  mane: hex(dead ? 'gManeX' : 'gMane'), maneHi: hex(dead ? 'gManeX' : 'gMane', 0), maneLo: hex(dead ? 'gManeX' : 'gMane', 2),
  wing: hex(dead ? 'gWingX' : 'gWing'), wingHi: hex(dead ? 'gWingX' : 'gWing', 0), wingLo: hex(dead ? 'gWingX' : 'gWing', 2),
});

function daisGrid() {
  const g = Grid3(60, 6, 56), base = hex('gDais'), top = hex('gDais', 0);
  fill(g, base, Box(0, 0, 0, 60, 4, 56));
  fill(g, top, Box(2, 4, 2, 58, 6, 54));
  fill(g, hex('gDais', 2), Box(2, 4, 2, 58, 5, 3)); // shadow line on the lip
  recolor(g, (x, y, z) => (y === 2 && (x % 6 < 2 || z % 6 < 2) ? hex('gDais', 3) : undefined));
  recolor(g, (x, y, z) => (y === 0 ? hex('gDais', 3) : undefined));
  return g;
}

function bodyGrid(c) {
  const g = Grid3(40, 24, 60);
  fill(g, c.lion, (x, y, z) => y >= 2 && Sup(20, 11, 24, 11, 9.5, 19, 4)(x, y, z));
  fill(g, c.lion, Sup(11, 8, 12, 7.5, 7.5, 9, 3.4)); fill(g, c.lion, Sup(29, 8, 12, 7.5, 7.5, 9, 3.4)); // haunches
  fill(g, c.lion, (x, y, z) => y >= 2 && Sup(20, 11, 38, 10.5, 10, 8, 3.4)(x, y, z)); // chest
  // hind paws peeking out at the back, with toes
  for (const sx of [-1, 1]) { fill(g, c.lion2, Ell(20 + sx * 12, 3.2, 5, 3.8, 2.6, 5)); dots(g, [[20 + sx * 12, 2, 10, '#9ab0d8'], [20 + sx * 12 - 1, 2, 10, '#9ab0d8']]); }
  return g;
}
function neckGrid(c) {
  const g = Grid3(22, 22, 22);
  fill(g, c.lion, Taper([11, 0, 11], [11, 10, 12], 6.5, 6));
  return g;
}
const HEAD = { w: 44, h: 36, d: 34, cx: 22, py: 10, pz: 14 };
function headGrid(c, L, dead) {
  const g = Grid3(HEAD.w, HEAD.h, HEAD.d), cx = HEAD.cx, cz = HEAD.pz;
  fill(g, c.lion, Ell(cx, 20, cz, 9.5, 9.5, 9.5)); // skull
  fill(g, c.lion2, Ell(cx, 17, 23, 5.4, 4.2, 5.8)); // muzzle
  for (const sx of [-1, 1]) fill(g, c.lion2, Ell(cx + sx * 6.5, 17.5, 19, 4, 3.6, 4)); // cheeks
  fill(g, c.lion, Taper([cx - 8, 27, 12], [cx - 9.5, 32, 11], 3.2, 0.8)); fill(g, c.lion, Taper([cx + 8, 27, 12], [cx + 9.5, 32, 11], 3.2, 0.8)); // ears
  fill(g, c.lion2, Taper([cx - 8, 27, 12.8], [cx - 9.2, 30.6, 12.4], 1.8, 0.6)); fill(g, c.lion2, Taper([cx + 8, 27, 12.8], [cx + 9.2, 30.6, 12.4], 1.8, 0.6));
  // brow: a ridge over the eyes
  fill(g, c.lionLo, AND(Ell(cx, 24, cz + 1.2, 9.4, 3, 9.2), (x, y, z) => y > 23.2 && y < 25.2 && z > cz + 4));
  // nose, mouth
  inlay(g, cx - 1, 19, cx + 2, 21, INK, 2); inlay(g, cx - 3, 18, cx + 4, 19, c.lion2, 1);
  // eyes (cyan, red when hurt) and the brow rune
  const eyeC = L >= 2 ? RED : CYAN;
  for (const [x0, id] of [[cx - 7, 'eyeR'], [cx + 4, 'eyeL']]) {
    inlay(g, x0, 21, x0 + 3, 24, INK, 2);
    if (dead) { for (const [dx, dy] of [[0, 0], [2, 0], [1, 1], [0, 2], [2, 2]]) { const s = surf(g, x0 + dx, 21 + dy, 'z'); if (s >= 0) set(g, x0 + dx, 21 + dy, s, '#e4f6ff'); } continue; } // a pale X on the dark socket
    for (const [dx, dy] of [[0, 0], [1, 0], [2, 0], [1, 1]]) { const s = surf(g, x0 + dx, 21 + dy, 'z'); if (s >= 0) set(g, x0 + dx, 21 + dy, s, glowCell(id, dx === 1 && dy === 0 ? WHITE : eyeC)); }
  }
  const rune = [[0, 2], [-1, 1], [0, 1], [1, 1], [-2, 0], [-1, 0], [0, 0], [1, 0], [2, 0], [-1, -1], [0, -1], [1, -1], [0, -2]];
  const outline = [[0, 3], [-1, 2], [1, 2], [-2, 1], [2, 1], [-3, 0], [3, 0], [-2, -1], [2, -1], [-1, -2], [1, -2], [0, -3]];
  for (const [dx, dy] of outline) { const s = surf(g, cx + dx, 27 + dy, 'z'); if (s >= 0) set(g, cx + dx, 27 + dy, s, INK); }
  for (const [dx, dy] of rune) { const s = surf(g, cx + dx, 27 + dy, 'z'); if (s >= 0) set(g, cx + dx, 27 + dy, s, dead ? '#3a4a78' : glowCell('rune', dx === 0 && dy === 0 ? WHITE : CYAN)); }
  if (L >= 2 && !dead) { scar(g, [[cx - 5, 31], [cx - 6, 27], [cx - 4, 24]], INK, 'z'); scar(g, [[cx + 4, 25], [cx + 5, 29]], INK, 'z'); }
  return g;
}
function jawGrid(c, dead) {
  const g = Grid3(16, 10, 20);
  fill(g, c.lion2, Ell(8, 4.5, 10, 4.8, 2.6, 7.5));
  fill(g, '#1a1030', Ell(8, 6.8, 9, 3.4, 1.2, 5.5)); // mouth inside (seen when open)
  fill(g, c.lion2, Ell(8, 4.5, 10, 4.8, 2.6, 7.5)); // (re-cover: the inside shows only on the open side)
  fill(g, '#1a1030', (x, y, z) => y > 6.4 && y < 7.6 && Ell(8, 6.8, 9, 3.6, 1.6, 5.5)(x, y, z));
  // fangs: two small white teeth at the front of the jaw
  if (!dead) dots(g, [[4, 6, 15, WHITE], [11, 6, 15, WHITE]]);
  return g;
}
function maneGrid(c) {
  const g = Grid3(46, 46, 22), cx = 23, cy = 23;
  fill(g, c.mane, Sup(cx, cy, 8, 15.5, 15, 6.5, 2.6));
  fill(g, c.mane, Sup(cx, cy - 8, 8, 15, 11, 7, 3)); // ruff under the chin
  const n = 10;
  for (let i = 0; i < n; i++) { // flat spikes radiating out of the ring
    const a = (i / n) * Math.PI * 2 + 0.2, r1 = 11, r2 = 20 + (i % 3 === 0 ? 3 : i % 3 === 1 ? 0 : 1.5), da = 0.26;
    fill(g, c.mane, Ext([[cx + Math.cos(a - da) * r1, cy + Math.sin(a - da) * r1], [cx + Math.cos(a + da) * r1, cy + Math.sin(a + da) * r1], [cx + Math.cos(a) * r2, cy + Math.sin(a) * r2]], 5.5, 10.5));
  }
  recolor(g, (x, y, z, m) => { const r = Math.hypot(x - cx, y - cy); return m === c.mane ? (r > 17 ? c.maneHi : r > 12.5 ? undefined : c.maneLo) : undefined; });
  return g;
}
function pawGrid(c, mirror) {
  const g = Grid3(14, 10, 30);
  fill(g, c.lion, Taper([7, 4, 3], [7, 3.5, 22], 4.4, 3.8));
  fill(g, c.lion2, Ell(7, 3.6, 24, 4.6, 3, 4.6));
  dots(g, [[5, 2, 28, '#9ab0d8'], [7, 2, 28, '#9ab0d8'], [9, 2, 28, '#9ab0d8']]);
  return g;
}
function tailGrid(c, tip) {
  const g = Grid3(16, 14, 22);
  fill(g, c.lion, Taper([8, 5, 3], [8, 5, 17], 3, 2.6));
  if (tip) fill(g, c.mane, Ell(8, 6, 17, 4, 4.4, 4.2));
  return g;
}

// A crystal blade of a wing: a thin, pointed slab fanned out from the shoulder by angle a (radians, + = outward).
// Returns { grid, pivot } with the pivot on the base point, so every blade of a wing shares one joint position.
function blade(c, a, len, wid, { chip = 1, z0 = 0, glint = false } = {}) {
  const pts = [[-wid / 2, 0], [wid / 2, 0], [wid * 0.62, len * 0.55], [0, len], [-wid * 0.6, len * 0.62]];
  const R = ([x, y]) => [x * Math.cos(a) + y * Math.sin(a), -x * Math.sin(a) + y * Math.cos(a)];
  const rp = pts.map(R), xs = rp.map((p) => p[0]), ys = rp.map((p) => p[1]), m = 3;
  const minx = Math.min(...xs) - m, miny = Math.min(...ys) - m, w = Math.ceil(Math.max(...xs) - minx + m), h = Math.ceil(Math.max(...ys) - miny + m);
  const g = Grid3(w, h, z0 + 4), sh = rp.map(([x, y]) => [x - minx, y - miny]);
  const inv = (x, y) => { const ux = x + minx, uy = y + miny; return [ux * Math.cos(a) - uy * Math.sin(a), ux * Math.sin(a) + uy * Math.cos(a)]; };
  fill(g, c.wing, (x, y, z) => {
    if (z < z0 || z >= z0 + 3) return false;
    const [lx, ly] = inv(x, y);
    if (chip < 1 && ly > len * chip + (lx > 0 ? 3 : 0) * (1 - chip) * 2 + (Math.abs(lx) % 2)) return false;
    return Ext(sh, z0, z0 + 3)(x, y, z);
  });
  recolor(g, (x, y) => { const [lx, ly] = inv(x, y); return ly < len * 0.3 ? c.wingLo : Math.abs(lx) < 1.1 && ly < len * 0.92 ? c.wingHi : ly < len * 0.5 && Math.abs(lx) > wid * 0.3 ? c.wingLo : undefined; });
  const tip = [Math.sin(a) * len * chip - minx, Math.cos(a) * len * chip - miny];
  return { grid: g, pivot: [-minx, -miny, z0], tip };
}

// ---- model ----
const WING_SPEC = [{ a: 0.1, len: 27, wid: 8 }, { a: 0.38, len: 33, wid: 9 }, { a: 0.66, len: 32, wid: 9 }, { a: 0.94, len: 28, wid: 8 }, { a: 1.22, len: 22, wid: 7 }];
const WINGS = { // per state: [right wing blades, left wing blades] as { i, chip }
  0: [[0, 1, 2, 3, 4].map((i) => ({ i, chip: 1 })), [0, 1, 2, 3, 4].map((i) => ({ i, chip: 1 }))],
  1: [[{ i: 0, chip: 0.78 }, { i: 1, chip: 1 }, { i: 2, chip: 1 }, { i: 3, chip: 1 }], [0, 1, 2, 3, 4].map((i) => ({ i, chip: 1 }))],
  2: [[{ i: 0, chip: 0.7 }, { i: 1, chip: 0.62 }], [{ i: 0, chip: 0.8 }, { i: 1, chip: 0.62 }]],
  3: [[{ i: 0, chip: 0.85 }, { i: 2, chip: 0.9 }, { i: 3, chip: 0.5 }], [{ i: 1, chip: 0.55 }, { i: 3, chip: 0.9 }]],   // broken blades of every length, a ragged fan each side
};

function build(L, THREE) {
  const dead = L >= 3, c = pal(dead), glow = glowKit(THREE);
  const parts = {};
  const add = (name, grid, pivot, at, parent) => { parts[name] = { grid, pivot, at, ...(parent ? { parent } : {}) }; };
  add('dais', daisGrid(), [30, 0, 28], [0, 0, 0]);
  add('body', bodyGrid(c), [20, 0, 30], [0, 5, -4], 'dais');
  add('neck', neckGrid(c), [11, 0, 11], [0, 12, 40 - 30], 'body');
  add('head', headGrid(c, L, dead), [HEAD.cx, HEAD.py, HEAD.pz], [0, 9, 1], 'neck');
  add('mane', maneGrid(c), [23, 23, 11], [0, 10, -4], 'head');
  add('jaw', jawGrid(c, dead), [8, 6, 4], [0, 15 - HEAD.py, 17 - HEAD.pz], 'head');
  add('foreR', pawGrid(c), [7, 4, 3], [-7, 2, 36 - 30], 'body');
  add('foreL', pawGrid(c), [7, 4, 3], [7, 2, 36 - 30], 'body');
  add('tail1', tailGrid(c, false), [8, 5, 3], [-9, 2, -4 - 30 + 2], 'body');
  add('tail2', tailGrid(c, true), [8, 5, 3], [0, 0, 14], 'tail1');
  // wings: a root joint on each shoulder, a fan of crystal blades hanging off it
  const spec = WINGS[L];
  for (const [wi, name, sx] of [[0, 'wingR', -1], [1, 'wingL', 1]]) {
    const root = Grid3(14, 10, 10); fill(root, c.wingLo, Ell(7, 5, 5, 6, 4.5, 4.5)); fill(root, c.wing, Ell(7, 6, 5, 4.5, 3, 3.5));
    add(name, root, [7, 4, 5], [sx * 7, 15, 36 - 30 - 8], 'body');
    spec[wi].forEach(({ i, chip }, n) => {
      const s = WING_SPEC[i], b = blade(c, sx * s.a, s.len, s.wid, { chip, z0: 0, glint: false });
      if (!dead && chip === 1 && (i === 2 || i === 4)) { // a twinkling glint at the tip of two blades
        const [tx, ty] = b.tip; set(b.grid, Math.round(tx), Math.round(ty) - 1, 1, glowCell('glint' + (i === 2 ? 'A' : 'B'), WHITE));
      }
      add(name + i, b.grid, b.pivot, [0, 0, -2 + n * 2 - 3], name);
    });
  }
  // loose shards on the dais (beaten state only): they fall in during the defeated clip
  const shards = [];
  if (dead) {
    [[-24, 5, 18, 0.6, 6, 15], [22, 5, 22, -0.8, 5, 12], [16, 5, -18, -0.3, 6, 14]].forEach(([x, y, z, ry, w, h], n) => {
      const g = Grid3(w * 2 + 2, h + 2, w * 2 + 2);
      fill(g, n % 2 ? c.wingHi : c.wing, Taper([w + 1, 0, w + 1], [w + 2, h, w + 1], w * 0.8, 0.4)); fill(g, c.wingLo, (px, py, pz) => px < w && Taper([w + 1, 0, w + 1], [w + 2, h, w + 1], w * 0.8, 0.4)(px, py, pz));
      const name = 'shard' + n; add(name, g, [w + 1, 0, w + 1], [x, y, z], 'dais'); shards.push({ name, ry, from: [x * 0.4, 46 + n * 3, z * 0.4], d: 0.12 + n * 0.07 });
    });
  }
  for (const [name, p] of Object.entries(parts)) glow.take(name, p.grid, p.pivot);
  const wingNames = (side) => Object.keys(parts).filter((n) => n.startsWith('wing' + side) && n.length > 5);

  return {
    parts,
    animate(p, { clip, t, k = 0 }, { scale } = {}) {
      const s = scale ?? 1 / 16, sin = Math.sin, off = (n, x, y, z) => { p[n].position.x += x * s; p[n].position.y += y * s; p[n].position.z += z * s; };
      const lieK = dead ? (clip === 'defeated' ? 1 - smooth(seg(k, 0, 0.7)) : 0) : null;
      const lie = dead ? 1 - (lieK ?? 0) * 0 : clip === 'defeated' ? smooth(seg(k, 0, 0.7)) : 0; // 0 = alert, 1 = lying
      const lying = dead ? (clip === 'defeated' ? smooth(seg(k, 0, 0.7)) : 1) : lie;
      const alert = 1 - lying, br = 0.5 + 0.5 * sin(t * (dead ? 0.9 : 1.6));
      // pose layer: alert -> lying
      p.neck.rotation.x += 1.2 * lying; p.head.rotation.x += -0.95 * lying; off('head', 0, -1 * lying, 0); off('body', 0, -1.5 * lying, 0);
      if (dead) { p.head.rotation.z += 0.4 * lying; p.head.rotation.y += -0.25 * lying; off('head', 2.5 * lying, -1.5 * lying, 1 * lying); } // beaten: the head lolls onto the right paw
      p.mane.rotation.x += (dead ? -1.15 : -0.45) * lying; p.jaw.rotation.x += 0.03 * lying;
      p.wingR.rotation.x -= 0.22; p.wingL.rotation.x -= 0.22;
      p.wingR.rotation.z += (dead ? 1.5 : 1.1) * lying; p.wingL.rotation.z -= (dead ? 1.25 : 1.1) * lying; p.wingR.rotation.x -= (dead ? 0.15 : 0.5) * lying; p.wingL.rotation.x -= (dead ? 0.15 : 0.5) * lying;   // beaten: the wings sag out flat to the sides, the right one lower (broken)
      for (const w of [...wingNames('R'), ...wingNames('L')]) p[w].rotation.z *= 1; // (blades keep their fan)
      // idle layer
      p.body.scale.y += 0.012 * br * alert + 0.006 * br; p.neck.rotation.x += 0.025 * sin(t * 1.6 - 0.5) * alert;
      p.head.rotation.y += 0.12 * sin(t * 0.5) * alert; p.head.rotation.x += 0.03 * sin(t * 0.9) * alert;
      p.mane.rotation.z += 0.03 * sin(t * 1.3); p.mane.rotation.x += 0.02 * sin(t * 1.1 + 1);
      p.tail1.rotation.y += 0.25 * sin(t * 1.2) + 0.3; p.tail2.rotation.y += 0.35 * sin(t * 1.2 - 0.9) + 0.4;
      const flap = 0.035 * sin(t * 1.4) * alert;
      p.wingR.rotation.z += flap; p.wingL.rotation.z -= flap;
      for (const [side, sg] of [['R', 1], ['L', -1]]) wingNames(side).forEach((n, i) => { p[n].rotation.z += sg * 0.025 * sin(t * 2.2 + i * 0.9) * alert; });
      const lv = { eyeR: dead ? 0 : 0.85 + 0.15 * sin(t * 2), eyeL: dead ? 0 : 0.85 + 0.15 * sin(t * 2 + 1), rune: dead ? 0 : (L >= 2 ? (sin(t * 11) + sin(t * 7.3) > 0.6 ? 0.15 : 1) : 0.8 + 0.2 * sin(t * 2.6)), glintA: sin(t * 3 + 1) > 0.4 ? 1 : 0, glintB: sin(t * 3 + 3.6) > 0.4 ? 1 : 0 };
      let fl = 0;
      if (clip === 'hit') {
        const e = k < 0.15 ? k / 0.15 : 1 - smooth(seg(k, 0.15, 1)); fl = e;
        p.neck.rotation.x -= 0.32 * e * alert; p.head.rotation.x -= 0.25 * e * alert; p.head.rotation.z += 0.18 * sin(k * 26) * (1 - k) * alert; off('body', 0, 0, -2 * e);
        p.wingR.rotation.z += 0.3 * e * alert; p.wingL.rotation.z -= 0.3 * e * alert; p.mane.rotation.x -= 0.2 * e;
        p.jaw.rotation.x += 0.35 * e * alert; lv.eyeR = lv.eyeL = lv.rune = 1 + 2 * e;
        if (dead) { off('body', 0, 0.5 * e, 0); }
      } else if (clip === 'attack' && !dead) {
        const wind = smooth(seg(k, 0, 0.35)), lunge = easeOut(seg(k, 0.35, 0.5)), back = smooth(seg(k, 0.6, 1)), open = wind * (1 - lunge) + 0.4 * lunge * (1 - back);
        const out = (wind * (1 - lunge * 0.5)) * (1 - back);
        p.neck.rotation.x += -0.4 * wind * (1 - lunge) + 0.5 * lunge * (1 - back); p.head.rotation.x += -0.3 * wind * (1 - lunge) + 0.25 * lunge * (1 - back);
        off('body', 0, 0, 4 * lunge * (1 - back)); p.body.rotation.x += -0.1 * wind * (1 - lunge);
        p.jaw.rotation.x += 0.75 * open; p.mane.rotation.x -= 0.25 * wind * (1 - lunge);
        p.wingR.rotation.z += 0.55 * out; p.wingL.rotation.z -= 0.55 * out; p.wingR.rotation.x += 0.35 * out; p.wingL.rotation.x += 0.35 * out;
        p.foreR.rotation.x += -0.9 * pulse(k, 0.3, 0.75) * 1; p.foreR.rotation.y += 0.35 * pulse(k, 0.4, 0.8); off('foreR', 0, 2 * pulse(k, 0.3, 0.6), 0);
        lv.eyeR = lv.eyeL = 1 + 1.5 * wind * (1 - back); lv.rune = 1 + 1.5 * wind * (1 - back); fl = 0.15 * pulse(k, 0.3, 0.55);
      } else if (clip === 'defeated') {
        const out = 1 - smooth(seg(k, 0.05, 0.5)); lv.eyeR *= out; lv.eyeL *= out; lv.rune *= out; lv.glintA = lv.glintB = 0;
        fl = 0.35 * pulse(k, 0, 0.2);
      }
      // shards fall in
      for (const sd of shards) { const e = bounce(seg(clip === 'defeated' ? k : 1, sd.d, sd.d + 0.5)); off(sd.name, sd.from[0] * (1 - e), sd.from[1] * (1 - e), sd.from[2] * (1 - e)); p[sd.name].rotation.y += sd.ry; p[sd.name].rotation.z += (1 - e) * 1.5 * (sd.ry > 0 ? 1 : -1); p[sd.name].rotation.x += 0.35 * (1 - (e > 0.99 ? 0 : 0)); }
      flash(p, 0.3 * fl);
      glow.set(p, s, lv);
    },
  };
}

export default {
  id: 'sphinx',
  voxel: 1 / 16,
  states: { 3: ({ THREE }) => build(0, THREE), 2: ({ THREE }) => build(1, THREE), 1: ({ THREE }) => build(2, THREE), 0: ({ THREE }) => build(3, THREE) },
  fx: { glow: '#7ff6ff', particles: 'sparks' },
};
