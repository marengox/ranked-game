// Stand-in body, used only until body/index.js (vox-body) exists, and by tests that want a body without it. Same
// interface as the real one: baseGrids(appearance?) and identityGrids(appearanceOrPlayerId). Plain on purpose; do not
// draw items against it (draw against the real body). Fits whatever numbers body/skeleton.js has, by reading GRIDS.
// With an appearance it honours only what tests need to see change: skin tone, hair colour, a spiky / bowl / bald /
// swept hairstyle, facial hair (a tuft), eyewear (gold rings).
import { Grid3, fill, mirrorX, get, set, Ell, Box, Cap, AND } from '../engine.js';
import { GRIDS } from '../body/skeleton.js';
import { colorHex } from '../../game/appearance.js';

const G = (bone) => Grid3(...GRIDS[bone].size);
const frontZ = (g, x, y) => { for (let z = g.d - 1; z >= 0; z--) if (get(g, x, y, z)) return z; return -1; };

export function baseGrids(appearance) {
  const out = baseGridsPlain();
  const skin = appearance && colorHex('skin', appearance.skin);
  if (skin) for (const g of Object.values(out)) for (let i = 0; i < g.v.length; i++) if (g.v[i] === 'skin') g.v[i] = skin;
  return out;
}
function baseGridsPlain() {
  const out = {};
  const head = G('head'), [hw, hh, hd] = GRIDS.head.size;
  fill(head, 'skin', Ell(hw / 2, hh * 0.43, hd / 2, hw * 0.44, hh * 0.43, hd * 0.43));
  fill(head, 'skin', Box(hw / 2 - hw * 0.46, hh * 0.38, hd / 2 - 1.5, hw / 2 + hw * 0.46, hh * 0.52, hd / 2 + 1.5)); // ears
  out.head = head;

  const torso = G('torso'), [tw, th, td] = GRIDS.torso.size;
  fill(torso, 'cream', Ell(tw / 2, th * 0.45, td / 2, tw * 0.42, th * 0.55, td * 0.4));
  out.torso = torso;

  const hips = G('hips'), [pw, ph, pd] = GRIDS.hips.size;
  fill(hips, 'cream', Box(1, 0, 1, pw - 1, ph, pd - 1));
  out.hips = hips;

  const armR = G('armR'), [aw, ah, ad] = GRIDS.armR.size, ac = aw / 2;
  fill(armR, 'skin', Cap([ac, ah - 2.5, ad / 2], [ac, 1.5, ad / 2], 2.6));
  fill(armR, 'cream', AND(Cap([ac, ah - 2.5, ad / 2], [ac, 1.5, ad / 2], 2.7), Box(0, ah - 5, 0, aw, ah, ad)));
  out.armR = armR; out.armL = mirrorX(armR);

  const handR = G('handR'), [hdw, hdh, hdd] = GRIDS.handR.size;
  fill(handR, 'skin', Ell(hdw / 2, hdh * 0.45, hdd / 2, hdw * 0.46, hdh * 0.46, hdd * 0.46));
  out.handR = handR; out.handL = mirrorX(handR);

  const legR = G('legR'), [lw, lh, ld] = GRIDS.legR.size, oz = GRIDS.legR.origin[2];
  fill(legR, 'skin', Box(1, 3, oz - 2.5, lw - 1, lh, oz + 2.5));
  fill(legR, 'cream', Box(1, lh - 6, oz - 2.5, lw - 1, lh, oz + 2.5));
  fill(legR, 'skin', Box(0.5, 0, oz - 3.5, lw - 0.5, 3, ld - 0.5)); // foot
  out.legR = legR; out.legL = mirrorX(legR);
  return out;
}

// Eyes: two columns (white outside, ink inside), 3 tall, placed on the front surface of the skull.
function eyes(face, head, shut) {
  const [hw, hh] = GRIDS.head.size, cx = hw / 2, ey = Math.round(hh * 0.45);
  for (const side of [-1, 1]) {
    const x0 = Math.round(cx + side * hw * 0.2) - (side < 0 ? 1 : 0);
    for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 2; dx++) {
      const x = x0 + dx, y = ey + dy, z = frontZ(head, x, y);
      if (z < 0) continue;
      if (shut) set(face, x, y, z, dy === 0 ? '#2a1830' : 'skin');
      else set(face, x, y, z, dx === (side < 0 ? 0 : 1) ? (dy === 2 ? '#ffffff' : '#2a1830') : '#2a1830');
    }
  }
}
const surface = (face, head, list) => { for (const [x, y, c, dz = 0] of list) { const z = frontZ(head, x, y); if (z >= 0) set(face, x, y, Math.min(face.d - 1, z + dz), c); } };

// Hair shell over the skull: [hairLow, hairTop] as two parts (hairTop is what a 'top' hide removes).
function hairOf(style, mat, head) {
  const [hw, hh, hd] = GRIDS.head.size, cx = hw / 2, cz = hd / 2, cy = hh * 0.43;
  const low = Grid3(hw, hh, hd), top = Grid3(hw, hh, hd), skull = Ell(cx, cy, cz, hw * 0.44, hh * 0.43, hd * 0.43);
  const big = Ell(cx, cy + 0.5, cz, hw * 0.44 + 1.2, hh * 0.43 + 1.4, hd * 0.43 + 1.2);
  const hairline = hh * 0.62, nape = hh * 0.22;
  const region = style === 'bowl'
    ? (x, y, z) => y > hairline - 1 || ((z < cz + 2 || y > hh * 0.5) && y > nape + 1)
    : (x, y, z) => y > hairline || (z < cz && y > nape) || ((x < 2.5 || x > hw - 2.5) && y > hh * 0.4);
  fill(low, mat, AND(big, region, (x, y) => y <= hh * 0.78));
  fill(top, mat, AND(big, region, (x, y) => y > hh * 0.78));
  if (style === 'spiky') {
    for (const [dx, dz, len] of [[0, 0, 4], [-4, 1, 3], [4, 1, 3], [-2, -4, 3], [2, -4, 3], [0, 4, 3], [-6, -1, 2], [6, -1, 2]])
      fill(top, mat, Cap([cx + dx, hh * 0.78, cz + dz], [cx + dx * 1.3, hh * 0.78 + len + 1, cz + dz * 1.2], 1.4));
  }
  void skull; void head;
  return [low, top];
}

export function identityGrids(who) {
  const app = who && typeof who === 'object' ? who : null, player = app ? '' : who;
  const head = baseGrids().head, [hw, hh] = GRIDS.head.size, cx = hw / 2;
  const style = app
    ? [{ spiky: 'spiky', bowl: 'bowl', bald: 'bald' }[app.hair] ?? 'swept', colorHex('hairColor', app.hairColor) ?? '#463e5e']
    : { ben: ['spiky', 'hairR'], cleo: ['swept', 'inkhair'], ada: ['bowl', 'blond'] }[player] ?? ['swept', 'inkhair'];
  const [low, top] = style[0] === 'bald' ? [Grid3(...GRIDS.head.size), Grid3(...GRIDS.head.size)] : hairOf(style[0], style[1], head);
  const face = Grid3(...GRIDS.head.size), shut = Grid3(...GRIDS.head.size);
  eyes(face, head, false); eyes(shut, head, true);
  const my = Math.round(hh * 0.28);
  surface(face, head, [[cx - 1, my, '#a8483c'], [cx, my, '#a8483c'], [cx + 1 - 1, my, '#a8483c']]);
  surface(shut, head, [[cx - 1, my, '#a8483c'], [cx, my, '#a8483c']]);
  const ey = Math.round(hh * 0.45);
  const beard = app ? app.facial !== 'none' : player === 'ben', glasses = app ? app.eyewear !== 'none' : player === 'cleo', tuft = app ? style[1] : 'hairR';
  if (beard) surface(face, head, [[cx - 2, my - 2, tuft], [cx - 1, my - 2, tuft], [cx, my - 2, tuft], [cx + 1, my - 2, tuft], [cx - 1, my - 3, tuft], [cx, my - 3, tuft]]);
  if (glasses) {
    const ring = [];
    for (const side of [-1, 1]) {
      const gx = Math.round(cx + side * hw * 0.2) + (side < 0 ? 0 : 0), gy = ey + 1;
      for (const [dx, dy] of [[-2, 0], [-2, 1], [2, 0], [2, 1], [-1, -1], [0, -1], [1, -1], [-1, 2], [0, 2], [1, 2]]) ring.push([gx + dx, gy + dy, 'gold', 1]);
    }
    ring.push([cx - 1, ey + 1, 'gold', 1], [cx, ey + 1, 'gold', 1]);
    surface(face, head, ring); surface(shut, head, ring);
  }
  const fix = (g) => ({ head: g });
  return { hair: fix(low), hairTop: fix(top), face: fix(face), blink: fix(shut) };
}
