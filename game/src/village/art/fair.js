import { sculpt, Rnd, Taper, Torus } from '../../home/art/lib/furniture-b.js';
import { Ell, Cyl } from '../../voxel/engine.js';
import { VOXEL } from '../../voxel/contract.js';

// Medieval fair stalls beside the Orchard Market. One festive family: four
// timber posts, a laden counter facing +Z, a striped awning sloping to the
// front with a scalloped valance, gold tassels and a hanging crest sign, two
// bracket lanterns at the counter corners, a pennant on the front-left post.
// The wares tell the trades apart: on the counter, in the open left bay, on
// the back shelves and hung along the open right side.
// Two Wood voxels per course, 16 to the cell, x and z in -24..24, y up to 54.
// Customer strip z >= 16: only the two front posts stand in it; the roof
// volume (lip, beam, valance, tassels, sign, arms, pennant) crosses it at
// y >= 32 (2 units) so players walk up to the counter beneath it.
const plum = '#442637', dark = '#582e31', oak = '#a35434', cider = '#c2743b', biscuit = '#e69a51';
const cream = '#fff1c7', brass = '#c77621', gold = '#ffb739', shine = '#ffec8f', glowc = '#ffbb55';
const shale = '#886364', rock = '#a77b72', ash = '#cc9b83', chalk = '#ffe2bc', grey = '#8490a0';
const berry = '#be383d', scarlet = '#f85d37', rose = '#e2697a', blush = '#f4a0a0';
const fern = '#176044', leaf = '#27a264', sprout = '#8cd058', teal = '#17868a', jade = '#45b4a9';
const violet = '#7b4596', lilac = '#a671c4', indigo = '#3f5ea4', slate = '#3d4768', clay = '#c0663a', ochre = '#d88b33';
// Awning liveries: saturated mid tones, as in festival bunting.
const bun = '#e69a51', berryA = '#be383d', leafA = '#27a264', terraA = '#c2743b', glaze = '#16757a';
const indigoA = '#2a436a', violetA = '#60438b';
const crust = '#8a4930', toast = '#f6bd51', terra = '#dc8450', fired = '#8e4426';

export const FAIR_STALLS = ['bakery', 'florist', 'potter', 'weaver', 'curios'];

// Awning tone, second tone, deep (hems, sign field, backdrop), pictogram
// (7 wide, 2 voxels a pixel): # cream, + gold, r accent, g green, d deep.
const LIVERY = {
  bakery: { a: bun, b: gold, deep: crust, acc: crust, mark: [
    '.......', '..###..', '.#r#r#.', '#r#r#r#', '#######', '.#####.'] },
  florist: { a: berryA, b: leafA, deep: fern, acc: rose, mark: [
    '.r...r.', 'rrr.rrr', '.r+r+r.', '..rrr..', 'g..g..g', '.ggggg.'] },
  potter: { a: terraA, b: glaze, deep: fired, acc: jade, mark: [
    '..###..', '...#...', '.#####.', '#rrrrr#', '#######', '..###..'] },
  weaver: { a: indigoA, b: gold, deep: slate, acc: scarlet, mark: [
    '#######', '.r+r+r.', '.+r+r+.', '.r+r+r.', '.+r+r+.', '#######'] },
  curios: { a: violetA, b: gold, deep: '#41325e', acc: jade, mark: [
    '...+...', '..+++..', '++.r.++', '..+++..', '...+...', '..+.+..'] },
};

// Bottom of the awning slab at depth z: 47 at the back, 41 at the front lip.
const eave = (z) => 41 + Math.round((23 - z) * 6 / 47);
const RAIL = 39; // the right-side hanging rail

function tools(s) {
  // f(colour | fn(x, y, z), bounding box, test): voxels inside the box whose centre passes test
  const f = (c, x0, y0, z0, x1, y1, z1, test) => {
    [x0, y0, z0] = [x0, y0, z0].map(Math.floor);
    [x1, y1, z1] = [x1, y1, z1].map(Math.ceil);
    for (let z = z0; z < z1; z++) for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      if (!test(x + 0.5, y + 0.5, z + 0.5)) continue;
      s.dot(x, y, z, typeof c === 'function' ? c(x, y, z) : c);
    }
  };
  return { b: s.box, f };
}

export function fairStall(variant) {
  const L = LIVERY[variant];
  if (!L) throw new Error(`unknown fair stall '${variant}'`);
  const frame = sculpt(-24, 0, -24, 24, 48, 24);
  const roof = sculpt(-24, 32, -24, 24, 54, 24);
  const lights = sculpt(-24, 0, -24, 24, 40, 16);
  const F = tools(frame), R = tools(roof), G = tools(lights);
  booth(F, G, R, L);
  awning(R, L);
  sign(R, L);
  pennant(R, L);
  WARES[variant](F, G, L);
  return { frame, roof, lights, scale: 2 * VOXEL, footprint: [3, 3] };
}

function booth({ b }, G, R, L) {
  // Plank deck, one course, stops at the counter.
  for (let x = -22; x < 22; x += 4) b(x, 0, -22, x + 4, 1, 16, (x / 4) & 1 ? cider : oak);
  // Posts with stone shoes and brass collars.
  for (const sx of [-1, 1]) {
    const x0 = sx < 0 ? -23 : 20, sh = sx < 0 ? -24 : 19;
    for (const z0 of [-23, 18]) {
      const top = eave(z0 + 1);
      b(x0, 0, z0, x0 + 3, top, z0 + 3, oak);
      b(sx < 0 ? x0 : x0 + 2, 3, z0, sx < 0 ? x0 + 1 : x0 + 3, top, z0 + 3, dark);
      b(sh, 0, z0 - 1, sh + 5, 3, z0 + 4, shale);
      b(sh, 2, z0 - 1, sh + 5, 3, z0 + 4, ash);
      b(x0, top - 5, z0, x0 + 3, top - 4, z0 + 3, brass);
    }
  }
  // Backdrop cloth between the rear posts, banded outside; two shelves.
  b(-20, 1, -23, 20, 46, -22, L.deep);
  for (const x of [-16, -2, 12]) b(x, 4, -24, x + 4, 46, -23, L.a);
  b(-20, 42, -22, 20, 46, -21, L.a);
  for (const y of [16, 27]) {
    const front = y > 20 ? -16 : -14;
    b(-20, y, -21, 20, y + 2, front, biscuit);
    b(-20, y, front - 1, 20, y + 1, front, cider);
    for (const x of [-18, 16]) b(x, y - 4, -21, x + 2, y, -19, dark);
  }
  // Right side: a rail under the hem for the trade's hangings.
  b(21, RAIL, -20, 22, RAIL + 1, 12, dark);
  // Counter: plank body, chalk runner on a biscuit top, a striped skirt.
  b(-13, 1, 6, 20, 12, 16, dark);
  for (let x = -13; x < 20; x += 3) b(x, 1, 15, x + 3, 12, 16, (x + 13) % 6 ? oak : cider);
  b(-14, 12, 5, 21, 14, 16, biscuit);
  b(-14, 12, 15, 21, 13, 16, cider);
  b(-12, 13, 6, 19, 14, 15, chalk);
  for (let i = 0; i < 5; i++) {
    const x = -11 + 6 * i, cloth = i % 2 ? cream : L.a;
    b(x, 6, 15, x + 6, 12, 16, cloth);
    b(x + 1, 5, 15, x + 5, 6, 16, cloth);
    b(x + 2, 4, 15, x + 4, 5, 16, gold);
  }
  b(-11, 11, 15, 19, 12, 16, L.deep);
  // Bracket lanterns at the counter's front corners; the arms are roof.
  for (const [cx, sx] of [[-18, -1], [17, 1]]) {
    lantern(b, G.b, cx, 13, 24);
    R.b(cx - 1, 34, 13, cx + 1, 35, 20, dark);
    R.b(sx < 0 ? -21 : cx - 1, 34, 18, sx < 0 ? cx + 1 : 21, 36, 20, dark);
    R.b(cx, 33, 13, cx + 1, 34, 14, plum);
  }
}

function lantern(b, light, cx, cz, y0, core = glowc, tip = shine) {
  b(cx - 2, y0 + 7, cz - 2, cx + 3, y0 + 8, cz + 3, brass);
  b(cx - 1, y0 + 8, cz - 1, cx + 2, y0 + 9, cz + 2, brass);
  b(cx, y0 + 9, cz, cx + 1, y0 + 10, cz + 1, plum);
  b(cx - 2, y0, cz - 2, cx + 3, y0 + 1, cz + 3, brass);
  // A full glass lantern between the brass cap and base: it reads from every side at night.
  light(cx - 2, y0 + 1, cz - 2, cx + 3, y0 + 7, cz + 3, core);
  light(cx - 2, y0 + 5, cz - 2, cx + 3, y0 + 7, cz + 3, tip);
}

function awning({ b }, L) {
  const pattern = [L.a, cream, L.b, cream];
  for (let i = 0; i < 8; i++) {
    const x = -24 + 6 * i, cloth = pattern[i % 4];
    for (let z = -24; z < 24; z += 6) {
      const y = eave(z + 3);
      b(x, y, z, x + 6, y + 2, z + 6, cloth);
      if (cloth !== cream) b(x, y + 1, z, x + 1, y + 2, z + 6, light(cloth));
    }
    // The rolled front lip catches the light.
    b(x, eave(21) + 2, 20, x + 6, eave(21) + 3, 24, cloth === cream ? shine : light(cloth));
    // Scalloped valance with a gold tassel at each point; the sign hangs mid-front.
    b(x, 37, 22, x + 6, 41, 24, cloth);
    b(x + 1, 36, 22, x + 5, 37, 24, cloth);
    b(x + 2, 35, 22, x + 4, 36, 24, cloth);
    if (x >= -12 && x < 12) continue;
    b(x + 2, 34, 22, x + 4, 35, 23, brass);
    b(x + 2, 32, 22, x + 4, 34, 23, gold);
  }
  b(-24, 40, 23, 24, 41, 24, L.deep);
  // Side hems with gold drops, and the rear fold.
  for (const x of [-24, 23]) for (let z = -24; z < 22; z += 6) {
    const y = eave(z + 3);
    b(x, y - 3, z, x + 1, y, z + 6, L.deep);
    b(x, y - 4, z + 2, x + 1, y - 3, z + 4, gold);
  }
  b(-24, eave(-24) - 3, -24, 24, eave(-24), -23, L.deep);
  // Front beam on the posts, behind the valance.
  b(-23, 38, 19, 23, 41, 21, dark);
}

const light = (c) => ({ [bun]: '#ffc77a', [gold]: shine, [berryA]: '#ed6a46', [leafA]: sprout, [terraA]: biscuit,
  [glaze]: '#55b4a3', [indigoA]: '#5a74a8', [violetA]: '#9865ba' })[c] ?? c;

function sign({ b }, L) {
  const rows = L.mark, w = rows[0].length, h = rows.length;
  const bw = 2 * w + 4, bh = 2 * h + 4, x0 = -bw / 2, y0 = 35;
  // Hung from the beam on two brass rings, a gold knop on top.
  for (const x of [x0 + 2, x0 + bw - 3]) b(x, y0 + bh, 21, x + 1, y0 + bh + 2, 22, brass);
  b(x0 - 1, y0, 21, x0 + bw + 1, y0 + bh, 22, dark);
  b(x0, y0, 22, x0 + bw, y0 + bh, 24, brass);
  b(x0 + 1, y0 + 1, 22, x0 + bw - 1, y0 + bh - 1, 24, dark);
  b(x0 + 2, y0 + 2, 23, x0 + bw - 2, y0 + bh - 2, 24, L.deep);
  b(-2, y0 + bh, 22, 2, y0 + bh + 2, 24, gold);
  b(-1, y0 + bh + 2, 22, 1, y0 + bh + 3, 24, shine);
  b(x0 + 3, y0 - 1, 22, x0 + 5, y0, 23, gold);
  b(x0 + bw - 5, y0 - 1, 22, x0 + bw - 3, y0, 23, gold);
  const key = { '#': cream, '+': gold, r: L.acc, g: sprout, d: L.deep };
  rows.forEach((row, i) => [...row].forEach((ch, j) => {
    if (key[ch]) b(x0 + 2 + 2 * j, y0 + bh - 4 - 2 * i, 23, x0 + 4 + 2 * j, y0 + bh - 2 - 2 * i, 24, key[ch]);
  }));
}

function pennant({ b }, L) {
  // On the front-left post, above the lip, streaming inwards.
  b(-23, 42, 19, -21, 53, 21, brass);
  b(-23, 53, 19, -21, 54, 21, shine);
  for (let i = 0; i < 9; i++) {
    const x = -21 + i, top = 52 - Math.floor(i / 3), bot = 45 + Math.floor(i / 3);
    if (bot >= top) break;
    b(x, bot, 19, x + 1, top, 21, i < 2 ? L.b : L.a);
    if (i === 8 || i === 7) b(x, bot + 1, 19, x + 1, top - 1, 21, 0);
  }
  b(-21, 48, 19, -15, 49, 21, cream);
}

// ---------- wares ----------
// Counter top y=14 (x -12..19, z 6..15; keep x >= 16 below y 23 for the
// lantern). Left bay x -23..-14, z -8..15 below y 23. Shelves y 18 and y 29.
// Right rail at y 39, x 21, z -20..12: hang above y 22.
const WARES = { bakery, florist, potter, weaver, curios };

function loaf(f, cx, y, cz, rx, rz, side = cider, top = toast, ry = 3, under = side) {
  f((x, yy) => (yy > y + 1 ? top : yy > y ? side : under), cx - rx, y, cz - rz, cx + rx, y + ry + 1, cz + rz, Ell(cx, y, cz, rx, ry, rz));
}

function bakery({ b, f }) {
  // Counter: two scored loaves, a braid, two pies, a basket of rolls.
  // Big golden loaves: gold crust, biscuit flanks, a darker baked underside.
  for (const [cx, cz, rx, rz] of [[-8.5, 10, 4.2, 3], [-2, 12.5, 3.6, 2.4]]) {
    loaf(f, cx, 14, cz, rx, rz, bun, gold, 4, terraA);
    for (const d of [-2, 0, 2]) b(Math.round(cx + d) - 1, 17, Math.round(cz) - 1, Math.round(cx + d), 18, Math.round(cz) + 1, cream);
  }
  for (let i = 0; i < 6; i++) {
    const x = 2 + 2 * i;
    b(x, 14, 7 + (i % 2), x + 2, 16, 10 + (i % 2), i % 2 ? toast : biscuit);
    b(x, 16, 8, x + 2, 17, 10, i % 2 ? biscuit : cider);
  }
  for (const [cx, cz, filling] of [[12, 12, berry], [5, 13, gold]]) {
    f(cider, cx - 3, 14, cz - 3, cx + 3, 16, cz + 3, Cyl('y', cx, cz, 3.1, 14, 16));
    f(filling, cx - 2, 16, cz - 2, cx + 2, 17, cz + 2, Cyl('y', cx, cz, 2.1, 16, 17));
    b(cx - 2, 16, cz, cx + 2, 17, cz + 1, toast);
    b(cx, 16, cz - 2, cx + 1, 17, cz + 2, toast);
  }
  b(14, 14, 7, 19, 17, 13, oak);
  b(14, 16, 7, 19, 17, 13, cider);
  for (const z of [8.5, 11.5]) loaf(f, 16.5, 16, z, 1.6, 1.4, biscuit, toast);
  // Shelves: boules below, baguettes above.
  for (let x = -16; x <= 14; x += 6) loaf(f, x, 18, -18, 2.4, 2.4, x % 12 ? cider : crust, biscuit);
  for (let i = 0; i < 4; i++) {
    const x = -17 + 9 * i;
    b(x, 29, -20, x + 7, 31, -18, biscuit);
    b(x + 1, 31, -20, x + 6, 32, -18, toast);
  }
  // Left bay: flour sacks, a bread peel leaning on the counter end.
  for (const [x, z, h] of [[-22, 6, 12], [-17, 9, 9], [-22, -2, 10]]) {
    f(chalk, x, 1, z, x + 7, h, z + 6, Rnd(x, 1, z, x + 7, h, z + 6, 2));
    b(x + 2, h, z + 2, x + 5, h + 2, z + 4, chalk);
    b(x + 2, h - 1, z + 1, x + 5, h, z + 5, brass);
    b(x + 1, 4, z + 5, x + 6, 6, z + 6, crust);
  }
  f(oak, -16, 1, -14, -13, 30, -2, Taper([-14.5, 12, -4], [-14.5, 29, -13], 0.8));
  f(cider, -18, 1, -7, -11, 13, 0, Rnd(-17, 1, -6, -12, 12, -1, 2));
  // Right rail: pretzels and a wheat sheaf.
  for (const z of [-15, -7, 1, 9]) {
    b(21, 33, z, 22, RAIL, z + 1, cream);
    f(crust, 20, 26, z - 3, 24, 34, z + 4, Torus('x', 21.5, 30, z + 0.5, 2.4, 1));
  }
  f(gold, 19, 22, -12, 24, 39, -9, Taper([21.5, 38, -10.5], [21.5, 24, -10.5], 0.8, 2.2));
  b(20, 32, -12, 23, 33, -9, berry);
}

function bucket(b, f, cx, y, cz, r, h, heads, stem = leaf) {
  f(grey, cx - r, y, cz - r, cx + r, y + h, cz + r, Cyl('y', cx, cz, r, y, y + h));
  f(rock, cx - r, y + h - 2, cz - r, cx + r, y + h - 1, cz + r, Cyl('y', cx, cz, r, y + h - 2, y + h - 1));
  f(stem, cx - r, y + h, cz - r, cx + r, y + h + 2, cz + r, Cyl('y', cx, cz, r - 0.4, y + h, y + h + 2));
  heads.forEach((c, i) => {
    const a = i * 2.4, d = i ? Math.min(r, 1.6 + 0.3 * i) : 0;
    const x = Math.round(cx + Math.cos(a) * d - 1), z = Math.round(cz + Math.sin(a) * d - 1), yy = y + h + 2 + (i ? (i % 2) : 2);
    b(x, yy, z, x + 2, yy + 2, z + 2, c);
    if (i === 0) b(x, yy + 1, z, x + 1, yy + 2, z + 1, gold);
  });
}

function florist({ b, f }) {
  bucket(b, f, -8, 14, 10, 3.1, 4, [rose, gold, berry, blush, cream, rose]);
  bucket(b, f, -1, 14, 12, 2.6, 3, [cream, lilac, cream, rose]);
  bucket(b, f, 6, 14, 10, 3.1, 4, [scarlet, gold, berry, gold, scarlet, cream]);
  // A wrapped bouquet on the counter end.
  f(cream, 9, 14, 11, 19, 17, 15, Taper([18, 15, 13], [11, 15.5, 13], 0.8, 2.2));
  for (const [x, z, c] of [[9, 12, rose], [9, 14, gold], [10, 12, berry]]) b(x, 15, z, x + 2, 17, z + 1, c);
  b(15, 14, 12, 16, 17, 15, berry);
  // Garland swag across the counter skirt.
  for (let x = -11; x < 19; x++) {
    const sag = Math.round(3 * Math.sin(((x + 11) % 10) / 10 * Math.PI));
    b(x, 11 - sag, 15, x + 1, 12 - sag, 16, leaf);
    if ((x + 11) % 5 === 3) b(x, 10 - sag, 15, x + 2, 12 - sag, 16, x % 2 ? rose : gold);
  }
  // Potted plants on the shelves, trailing ivy above.
  for (let i = 0; i < 6; i++) {
    const x = -17 + 6 * i, y = 18, c = [rose, gold, cream, berry, lilac, scarlet][i];
    b(x, y, -20, x + 4, y + 4, -16, clay);
    b(x, y + 4, -20, x + 4, y + 6, -16, leaf);
    b(x + 1, y + 6, -19, x + 3, y + 8, -17, c);
  }
  for (let i = 0; i < 5; i++) {
    const x = -16 + 7 * i, y = 29;
    b(x, y, -20, x + 5, y + 3, -17, cider);
    b(x - 1, y + 3, -21, x + 6, y + 5, -16, i % 2 ? sprout : leaf);
    b(x + (i % 2 ? 0 : 4), y - 6, -17, x + 1 + (i % 2 ? 0 : 4), y + 3, -16, leaf);
  }
  // Left bay: tall buckets of sunflowers and lilies.
  bucket(b, f, -19.5, 1, 10, 3.6, 7, [sprout, sprout, sprout], leaf);
  for (const [x, z, y] of [[-22, 8, 15], [-19, 11, 17], [-21, 12, 14]]) {
    b(x + 1, 8, z + 1, x + 2, y, z + 2, leaf);
    b(x, y, z, x + 3, y + 3, z + 3, gold);
    b(x + 1, y + 1, z + 2, x + 2, y + 2, z + 3, crust);
  }
  bucket(b, f, -18.5, 1, 0, 3.1, 6, [cream, lilac, cream]);
  // Right rail: a flowered garland and drying herb bunches.
  for (let k = 0; k < 8; k++) {
    const z = -20 + 4 * k, sag = [0, 1, 2, 1][k % 4];
    b(21, RAIL - 2 - sag, z, 23, RAIL - sag, z + 4, leaf);
    if (k % 2) b(21, RAIL - 4 - sag, z + 1, 23, RAIL - 2 - sag, z + 3, [rose, gold, cream, berry][(k >> 1) & 3]);
  }
  for (let i = 0; i < 4; i++) {
    const z = -16 + 8 * i, c = [fern, sprout, lilac, leaf][i];
    b(21, 31, z, 22, RAIL - 2, z + 1, cream);
    b(20, 30, z - 1, 23, 31, z + 2, berry);
    b(19, 26, z - 2, 24, 30, z + 3, c);
    b(20, 23, z - 1, 23, 26, z + 2, c);
  }
}

function jar(f, cx, y, cz, r, h, body, rim = body) {
  f(body, cx - r, y, cz - r, cx + r, y + h, cz + r, Cyl('y', cx, cz, r, y, y + h));
  f(rim, cx - r, y + h, cz - r, cx + r, y + h + 1, cz + r, Cyl('y', cx, cz, Math.max(1, r * 0.55), y + h, y + h + 1));
  f(rim, cx - r, y + h + 1, cz - r, cx + r, y + h + 2, cz + r, Cyl('y', cx, cz, Math.max(1.2, r * 0.75), y + h + 1, y + h + 2));
}

function urn(f, cx, y, cz, r, h, body, band) {
  const mid = y + Math.round(h * 0.55);
  f((x, yy) => (yy === mid ? band : body), cx - r, y, cz - r, cx + r, y + h, cz + r, Ell(cx, y + h * 0.5, cz, r, h * 0.55, r));
  f(body, cx - r, y + h - 1, cz - r, cx + r, y + h + 1, cz + r, Cyl('y', cx, cz, r * 0.4, y + h - 1, y + h + 1));
  f(band, cx - r, y + h + 1, cz - r, cx + r, y + h + 2, cz + r, Cyl('y', cx, cz, r * 0.6, y + h + 1, y + h + 2));
}

function potter({ b, f }) {
  // Counter: bowls stacked, jars, a big glazed urn, a row of cups.
  for (let i = 0; i < 4; i++) f(i % 2 ? teal : clay, -13, 14 + 2 * i, 6, -3, 16 + 2 * i, 15, Cyl('y', -8, 10.5, 4 - 0.5 * i, 14 + 2 * i, 16 + 2 * i));
  f(jade, -12, 21, 7, -4, 22, 14, Cyl('y', -8, 10.5, 2, 21, 22));
  jar(f, -0.5, 14, 9, 2.6, 6, clay, terra);
  jar(f, -0.5, 14, 13.5, 2, 4, teal, jade);
  urn(f, 6.5, 14, 10.5, 4, 9, teal, gold);
  for (let i = 0; i < 3; i++) jar(f, 13 + 2.5 * i, 14, 13.5, 1.1, 3, i % 2 ? jade : terra, i % 2 ? jade : terra);
  jar(f, 15.5, 14, 8.5, 2.4, 5, fired, clay);
  // Shelves: rows of jars and a few urns.
  for (let i = 0; i < 6; i++) {
    const x = -18 + 6 * i, h = 5 + (i % 2), c = [clay, teal, terra, jade, clay, teal][i];
    b(x, 18, -20, x + 4, 18 + h, -16, c);
    b(x + 1, 18 + h, -19, x + 3, 20 + h, -17, c);
    b(x, 17 + h, -20, x + 4, 18 + h, -16, i % 2 ? gold : fired);
  }
  for (let i = 0; i < 3; i++) urn(f, -12 + 12 * i, 29, -18.5, 2.3, 5, i % 2 ? clay : teal, gold);
  // Left bay: the potter's wheel with a half-thrown pot, a stool, an urn.
  f(oak, -23, 1, 2, -12, 3, 13, Cyl('y', -17.5, 7.5, 4.6, 1, 3));
  b(-19, 3, 6, -16, 10, 9, dark);
  f(shale, -23, 10, 2, -12, 11, 13, Cyl('y', -17.5, 7.5, 4.6, 10, 11));
  f(ash, -23, 11, 2, -12, 12, 13, Cyl('y', -17.5, 7.5, 3.6, 11, 12));
  f(clay, -21, 12, 4, -14, 18, 11, Cyl('y', -17.5, 7.5, 2.1, 12, 18));
  f(terra, -21, 17, 4, -14, 18, 11, Cyl('y', -17.5, 7.5, 2.6, 17, 18));
  f(fired, -21, 17, 4, -14, 18, 11, Cyl('y', -17.5, 7.5, 1.2, 17, 18));
  b(-23, 1, 13, -21, 7, 15, dark);
  b(-23, 7, 12, -19, 9, 15, oak);
  urn(f, -19, 1, -4, 3.6, 9, clay, teal);
  // Right rail: jugs hung by their handles.
  for (const [z, c, d] of [[-16, teal, 26], [-9, clay, 28], [-2, jade, 25], [5, terra, 27]]) {
    b(21, d + 7, z, 22, RAIL, z + 1, cream);
    f(c, 19, d, z - 3, 24, d + 7, z + 4, Rnd(20, d, z - 1, 23, d + 6, z + 2, 1));
    b(21, d + 6, z - 1, 22, d + 8, z + 2, c);
  }
}

function weaver({ b, f }) {
  // Counter: bolts of cloth end-on, stacked folds, a spool rack.
  const bolts = [[-9, 16.5, scarlet], [-4, 16.5, gold], [-6.5, 20.5, leaf], [1, 16.5, lilac]];
  for (const [cx, cy, c] of bolts) {
    f(c, cx - 3, cy - 3, 7, cx + 3, cy + 3, 15, Cyl('z', cx, cy, 2.5, 7, 15));
    f(cream, cx - 1, cy - 1, 14, cx + 1, cy + 1, 15, Cyl('z', cx, cy, 0.9, 14, 15));
  }
  [teal, cream, berry, gold, indigo, cream].forEach((c, i) => b(5, 14 + i, 8, 12, 15 + i, 14, c));
  b(5, 16, 13, 12, 17, 14, gold);
  for (let i = 0; i < 4; i++) {
    const x = 14 + (i % 2) * 3, z = 8 + Math.floor(i / 2) * 3;
    b(x, 14, z, x + 2, 15, z + 2, oak);
    b(x, 15, z, x + 2, 18, z + 2, [scarlet, jade, gold, lilac][i]);
    b(x, 18, z, x + 2, 19, z + 2, oak);
  }
  // Shelves: folded stacks and skeins.
  for (let i = 0; i < 6; i++) {
    const x = -17 + 6 * i;
    for (let k = 0; k < 4; k++) b(x, 18 + 2 * k, -20, x + 5, 20 + 2 * k, -15, [indigo, cream, scarlet, gold, teal, berry, lilac, leaf][(i + k) % 8]);
  }
  for (let i = 0; i < 6; i++) f([gold, scarlet, jade, lilac, cream, sprout][i], -18 + 6.5 * i, 29, -20, -12 + 6.5 * i, 34, -16, Ell(-15.5 + 6.5 * i, 31, -18, 2.2, 2, 1.8));
  // Left bay: a small loom with a part-woven cloth, a basket of yarn.
  for (const x of [-23, -15]) { b(x, 1, 6, x + 2, 26, 8, oak); b(x, 1, 3, x + 2, 3, 11, dark); }
  for (const y of [3, 23]) b(-23, y, 6, -13, y + 3, 8, cider);
  b(-21, 14, 5, -15, 16, 9, dark);
  for (let x = -21; x < -15; x++) b(x, 6, 7, x + 1, 23, 8, x % 2 ? cream : chalk);
  for (let y = 6; y < 14; y += 2) b(-21, y, 7, -15, y + 2, 8, y % 4 ? indigo : gold);
  b(-21, 12, 7, -15, 13, 8, scarlet);
  f(oak, -22, 1, -6, -14, 5, 1, Cyl('y', -18, -2.5, 3.6, 1, 5));
  for (const [x, z, c] of [[-19, -4, scarlet], [-17, -2, gold], [-20, -1, jade]]) f(c, x - 2, 4, z - 2, x + 2, 8, z + 2, Ell(x, 5.5, z, 1.8, 1.8, 1.8));
  // Right rail: ribbons and cloth swatches.
  [scarlet, gold, teal, cream, berry, sprout, lilac, toast].forEach((c, i) => {
    const z = -19 + 4 * i, len = i % 2 ? 15 : 9;
    b(21, RAIL - len, z, 22, RAIL, z + (i % 2 ? 1 : 3), c);
    if (!(i % 2)) b(21, RAIL - len, z, 22, RAIL - len + 1, z + 3, i % 4 ? gold : cream);
    else b(21, RAIL - len - 2, z, 22, RAIL - len, z + 1, c);
  });
}

function curios({ b, f }, G) {
  // Counter: spice jars, open spice sacks, a crystal ball, a coloured lantern.
  [scarlet, gold, leaf, ochre, berry].forEach((c, i) => {
    const x = -12 + 3 * i, z = i % 2 ? 12 : 9;
    b(x, 14, z, x + 2, 18, z + 2, chalk);
    b(x, 14, z, x + 2, 16, z + 2, c);
    b(x, 18, z, x + 2, 19, z + 2, oak);
  });
  for (const [x, c] of [[4, gold], [10, scarlet]]) {
    f(ash, x - 3, 14, 8, x + 3, 19, 14, Rnd(x - 3, 14, 8, x + 3, 19, 14, 2));
    f(c, x - 2, 19, 9, x + 2, 21, 13, Ell(x, 19, 11, 2.4, 2, 2.4));
    b(x - 3, 18, 13, x + 3, 19, 14, rock);
  }
  f(brass, 14, 14, 6, 19, 15, 11, Cyl('y', 16.5, 8.5, 2.2, 14, 15));
  f(jade, 13, 15, 6, 20, 21, 12, Ell(16.5, 17.5, 8.5, 2.4, 2.4, 2.4));
  lantern(b, G.b, 16, 12, 14, scarlet, gold);
  // Shelves: bottles, a brass dial, books.
  for (let i = 0; i < 7; i++) {
    const x = Math.round(-18 + 5.4 * i), c = [jade, lilac, scarlet, teal, gold, berry, leaf][i];
    b(x, 18, -19, x + 3, 23 + (i % 3), -16, c);
    b(x + 1, 23 + (i % 3), -18, x + 2, 25 + (i % 3), -17, oak);
  }
  for (let i = 0; i < 6; i++) b(-18 + 2 * i, 29, -20, -16 + 2 * i, 34 - (i % 2), -17, [berry, slate, teal, violet, crust, fern][i]);
  f(brass, 2, 29, -20, 9, 36, -18, Cyl('z', 5.5, 32.5, 3.2, -20, -18));
  f(cream, 3, 30, -18, 8, 35, -17, Cyl('z', 5.5, 32.5, 2.2, -18, -17));
  b(5, 32, -17, 6, 34, -16, dark);
  // Left bay: a small chest spilling gold, and spice sacks.
  b(-22, 1, 5, -14, 8, 11, oak);
  b(-22, 7, 5, -14, 8, 11, gold);
  b(-22, 1, 10, -14, 8, 11, crust);
  for (const x of [-21, -16]) b(x, 1, 10, x + 1, 8, 12, brass);
  b(-22, 8, 4, -14, 15, 5, oak);
  b(-22, 13, 3, -14, 14, 5, brass);
  b(-19, 8, 6, -17, 9, 8, shine);
  for (const [x, z, c] of [[-22, -6, gold], [-17, -3, scarlet]]) {
    f(ash, x, 1, z, x + 5, 9, z + 5, Rnd(x, 1, z, x + 5, 9, z + 5, 1.6));
    b(x + 1, 9, z + 1, x + 4, 10, z + 4, c);
  }
  // Right rail: a string of coloured lanterns.
  [[-16, jade, jade], [-9, lilac, '#e2c4f0'], [-2, scarlet, gold], [5, teal, jade]].forEach(([z, c, tip], i) => {
    const y = 25 + 3 * (i % 2);
    b(21, y + 9, z, 22, RAIL, z + 1, plum);
    lantern(b, G.b, 21, z, y, c, tip);
  });
}
