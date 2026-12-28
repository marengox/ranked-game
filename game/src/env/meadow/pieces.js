// Hero-scale pieces are in 32nds, the house and shrubs in 16ths.
// All colours here are solid voxel materials. The engine shades their faces.
import { sculpt } from '../../home/art/lib/furniture-b.js';
import { hash } from './paint.js';

const bark = '#50312b', oak = '#995330', honey = '#d78a43', glint = '#ffda72', brass = '#e4a135';
const hem = '#265338', moss = '#508731', lime = '#92c945', iron = '#283344';

export function dais() {
  // Fourteen courses scaled to the combat height on placement. Octagonal
  // steps with clipped corners, a recessed stone drum and a turf inlay.
  const s = sculpt(-42, 0, -39, 42, 14, 39);
  for (let x = -42; x < 42; x++) for (let z = -39; z < 39; z++) {
    const u = Math.abs(x + 0.5), v = Math.abs(z + 0.5) * 42 / 39;
    const r = Math.max(u, v, (u + v) * 0.72, (2 * u + v) * 0.45, (u + 2 * v) * 0.45);
    if (r > 42) continue;
    const stone = hash(Math.floor((x + 4) / 13), Math.floor((z + 4) / 13));
    const column = (y, top, c) => s.box(x, y, z, x + 1, top, z + 1, c);
    column(0, 2, '#34433e');
    column(2, 3, stone < 0.5 ? '#84907a' : '#a2a589');
    if (r <= 40) {
      column(3, 8, stone < 0.3 ? '#697669' : stone < 0.7 ? '#838773' : '#919781');
      column(8, 10, bark);
      column(10, 12, oak);
    }
    if (r <= 41) {
      column(10, 12, oak);
      column(12, 13, honey);
      const planks = hash(Math.floor(z / 6), Math.floor(x / 22), 44);
      let c = planks < 0.35 ? '#ce8438' : planks < 0.65 ? '#d89744' : '#e5a752';
      if (r > 39.5) c = '#ffcb72';
      else if (r < 34) c = r > 32 ? bark : r > 30 ? lime : hash(x >> 3, z >> 3, 3) < 0.5 ? '#73ae46' : '#80b950';
      column(13, 14, c);
    }
  }
  // Moss trails over the stone, interrupted by four brass-bound keystones.
  for (const side of [-1, 1]) {
    for (const alongX of [true, false]) {
      const edge = alongX ? 37 : 40;
      function block(x, y, z, w, h, d, c) {
        const a = side > 0 ? edge + z : -edge - z - d;
        if (alongX) s.box(x, y, a, x + w, y + h, a + d, c);
        else s.box(a, y, x, a + d, y + h, x + w, c);
      }
      block(-5, 3, -2, 10, 7, 4, bark);
      block(-4, 4, 1, 8, 5, 1, honey);
      block(-2, 6, 1, 4, 2, 1, glint);
      block(-1, 5, 1, 2, 4, 1, glint);
      for (const a of [-1, 1]) {
        block(a * 10 - 1, 13, -4, 2, 1, 2, glint);
        const x = a * 12 - 4;
        block(x, 7, -2, 8, 3, 3, hem);
        block(x + 1, 8, 0, 6, 2, 2, moss);
        block(x + 2, 5, 0, 2, 4, 2, moss);
        block(x + 1, 9, 1, 4, 1, 1, lime);
      }
    }
  }
  return s;
}

export function stone() {
  const s = sculpt(-5, -2, -4, 5, 6, 4);
  s.box(-4, -2, -4, 4, 2, 4, '#525c59').box(-5, -2, -3, 5, 2, 3, '#525c59');
  s.box(-4, 2, -3, 4, 4, 3, '#89917d').box(-3, 2, 3, 2, 3, 4, '#78897f');
  s.box(-4, 4, -2, 2, 5, 3, '#b1b19a').box(-3, 5, -1, 1, 6, 2, '#b1b19a');
  s.box(1, 4, -2, 4, 5, 2, moss).box(3, 2, -2, 5, 4, 1, moss);
  return s;
}

export function shrub() {
  const s = sculpt(-11, 0, -9, 11, 14, 9);
  s.box(-8, 0, -6, 8, 5, 6, hem);
  for (const [x, y, z] of [[-2, 6, -5], [-7, 5, 0], [5, 6, -2], [7, 4, 3], [-3, 4, 5], [1, 7, 3]]) {
    s.box(x - 4, y - 3, z - 4, x + 4, y + 1, z + 4, '#34713b');
    s.box(x - 3, y, z - 3, x + 4, y + 3, z + 3, '#639f3b');
    s.box(x - 2, y + 3, z - 1, x + 2, y + 4, z + 3, '#96c83e');
  }
  return s;
}

export function flower(petal) {
  const s = sculpt(-4, 0, -4, 4, 12, 4);
  s.box(-1, 0, -1, 1, 9, 1, hem);
  s.box(-4, 3, -1, 0, 5, 1, moss).box(1, 4, -1, 4, 6, 1, lime);
  s.box(-3, 8, -2, 3, 10, 2, petal).box(-2, 8, -3, 2, 10, 3, petal);
  s.box(-1, 9, -1, 1, 11, 2, '#ffb321');
  return s;
}

export function lamp(glass) {
  const s = sculpt(-10, 0, -10, 10, 96, 10);
  if (glass) return s.box(-6, 71, -6, 6, 84, 6, '#ffffff');
  s.box(-7, 0, -7, 7, 4, 7, '#405449').box(-5, 4, -5, 5, 10, 5, '#7e8875');
  s.box(-3, 10, -3, 3, 69, 3, bark).box(-3, 11, 2, -1, 68, 3, honey);
  for (const y of [10, 16, 63]) s.box(-4, y, -4, 4, y + 2, 4, brass);
  s.box(-8, 67, -8, 8, 70, 8, iron).box(-7, 70, -7, 7, 71, 7, brass);
  for (const x of [-7, 5]) for (const z of [-7, 5]) s.box(x, 71, z, x + 2, 84, z + 2, iron);
  s.box(-9, 84, -9, 9, 85, 9, brass);
  for (let w = 10; w > 1; w -= 2) s.box(-w, 95 - w, -w, w, 97 - w, w, w === 10 ? iron : '#38585b');
  s.box(-2, 93, -2, 2, 96, 2, glint);
  return s;
}

export function fence() {
  const s = sculpt(-38, 0, -3, 38, 19, 4);
  for (const y of [4, 11]) {
    s.box(-35, y, -2, 35, y + 3, 0, oak);
    s.box(-35, y + 3, -2, 35, y + 4, 0, honey);
  }
  for (const x of [-34, -17, 0, 17, 34]) {
    s.box(x - 2, 0, -2, x + 2, 16, 3, bark);
    s.box(x - 2, 2, 2, x + 1, 16, 3, oak);
    s.box(x - 3, 16, -3, x + 3, 18, 4, honey).box(x - 2, 18, -2, x + 2, 19, 3, '#efb368');
    for (const y of [6, 13]) s.dot(x, y, 2, glint);
  }
  return s;
}

export function sign() {
  const s = sculpt(-10, 0, -2, 11, 23, 4);
  s.box(-2, 0, -2, 2, 23, 1, bark).box(-9, 12, 1, 6, 21, 3, oak);
  for (let i = 0; i < 5; i++) s.box(6 + i, 12 + i, 1, 7 + i, 21 - i, 3, honey);
  s.box(-9, 20, 1, 6, 21, 3, honey);
  s.box(-5, 16, 3, 6, 17, 4, glint);
  for (let i = 1; i <= 2; i++) for (const a of [-1, 1]) s.dot(5 - i, 16 + a * i, 3, glint);
  return s;
}

export const chimney = [14 / 16, 59 / 16, -5 / 16];

export function cottage(glass) {
  const s = sculpt(-32, 0, -24, 32, 60, 26);
  if (glass) {
    for (const x of [-15, 15]) s.box(x - 4, 12, 18, x + 4, 23, 19, '#ffdf87');
    return s.box(-3, 34, 18, 3, 40, 19, '#ffdf87');
  }
  s.box(-25, 0, -19, 25, 4, 19, '#666e63');
  s.box(-24, 4, -18, 24, 30, 18, '#ffe3ae');
  for (const x of [-24, -7, 4, 21]) s.box(x, 4, -19, x + 3, 31, 19, bark);
  s.box(-25, 28, -19, 25, 31, 19, oak);
  // Shuttered windows, flower boxes, a round-shouldered green door.
  for (const x of [-15, 15]) {
    s.box(x - 6, 10, 17, x + 6, 25, 18, oak);
    s.box(x - 1, 12, 19, x + 1, 23, 20, bark).box(x - 4, 17, 19, x + 4, 18, 20, bark);
    for (const i of [-7, 4]) s.box(x + i, 12, 18, x + i + 3, 23, 20, '#347457');
    s.box(x - 6, 8, 18, x + 6, 11, 23, honey).box(x - 6, 11, 19, x + 6, 13, 23, moss);
    for (const i of [-4, 0, 3]) s.box(x + i, 12, 20, x + i + 2, 15, 23, i ? '#ff6370' : glint);
  }
  s.box(-6, 2, 17, 6, 23, 20, bark).box(-4, 23, 17, 4, 25, 20, bark);
  s.box(-4, 2, 20, 4, 21, 21, '#268362').box(-3, 21, 20, 3, 23, 21, '#268362');
  s.box(1, 12, 21, 3, 14, 23, glint).box(-7, 0, 19, 7, 2, 26, '#ae9a7c');
  s.box(-1, 34, 19, 1, 40, 20, oak);
  // Overlapping terra-cotta tiles and a dark verge framing the gable.
  for (let i = 0; i <= 14; i++) {
    const w = 31 - i * 2, y = 25 + i * 2;
    if (w > 6) s.box(5 - w, y, -18, w - 5, y + 2, 18, '#ffda96');
    for (const x of [-w, w - 4]) {
      s.box(x, y, -23, x + 4, y + 3, 23, bark);
      for (let z = -23; z < 22; z += 6) {
        const t = hash(i, z, 63);
        s.box(x, y + 2, z, x + 4, y + 4, Math.min(z + 6, 22), t < 0.4 ? '#bb4333' : t < 0.8 ? '#ce5333' : '#dd6d3a');
      }
      s.box(x, y + 2, 22, x + 4, y + 4, 24, honey);
    }
  }
  s.box(-3, 55, -24, 3, 58, 24, '#f58b41');
  s.box(11, 36, -8, 17, 57, -2, '#82705c');
  for (const y of [44, 50, 56]) s.box(10, y, -9, 18, y + 2, -1, '#a28a73');
  s.box(10, 58, -9, 18, 59, -1, '#564e45');
  return s;
}
