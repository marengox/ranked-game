// The playable shelf is flat all the way to its snow lip. Cracks, slush,
// wind streaks and the contact shadow of the altar live IN its top layer.
import { sculpt, hash } from '../../home/art/lib/furniture-b.js';
import { course, rng } from './geometry.js';

export const PLATE_R = 7.4;
export const PED = { h: 0.6, stepR: 1.55 };

export function floe() {
  const s = sculpt(-122, -3, -122, 122, 0, 122);
  const snow = ['#aac7e4', '#b5d3eb', '#bfdaee', '#c8e2f2', '#d5ebf5'];
  const ice = ['#79accf', '#88bcd9', '#91c6de', '#99cfe3'];
  // Broad wind-carved hollows reveal the blue ice beneath the powder.
  for (let z = -122; z < 122; z++) for (let x = -122; x < 122; x++) {
    const r = Math.hypot(x + 0.5, z + 0.5);
    const lip = PLATE_R * 16 + Math.sin(z * 0.14) + 1.3 * Math.cos(x * 0.17 + z * 0.08) - r;
    if (lip < 0) continue;
    const wave = Math.cos(x * 0.053 + z * 0.103) + 0.7 * Math.sin(z * 0.2 - x * 0.04)
      + Math.sin(0.12 * x + Math.cos(z * 0.11)) + 0.4 * Math.sin(x * 0.07 + z * 0.48);
    const k = wave + Math.max(0, (r - 82) / 19) - Math.max(0, (50 - r) / 16);
    let colour = k < -0.9 ? ice[Math.max(0, Math.floor(4.9 + k))] : snow[Math.min(4, Math.floor(k + 1))];
    if (r < 28) colour = '#5487ae';
    else if (r < 31) colour = '#699ec3';
    else if (lip < 1.8) colour = '#f2fcff';
    s.dot(x, -3, z, '#6598c3').dot(x, -2, z, '#96cde7').dot(x, -1, z, colour);
  }

  // Crazing radiates in broken forks from the places the sheet is under
  // stress. One cell of sunlit bevel on the far bank of each deep split.
  const fracture = (path, deep) => {
    for (let j = 1; j < path.length; j++) {
      const [x, z] = path[j - 1], dx = path[j][0] - x, dz = path[j][1] - z;
      const steps = Math.max(Math.abs(dx), Math.abs(dz));
      for (let i = 0; i < steps; i++) {
        const u = x + Math.round(dx * i / steps), v = z + Math.round(dz * i / steps);
        if (!s.at(u, -1, v)) continue;
        const wide = deep && j <= 3;
        if (wide) {
          const a = u + (Math.abs(dx) < Math.abs(dz) ? 1 : 0), b = v - (a === u ? 1 : 0);
          if (s.at(a, -1, b)) s.dot(a, -1, b, '#d8ffff');
        }
        s.dot(u, -1, v, wide ? '#569dc4' : '#7bb4d2');
      }
    }
  };
  for (const [main, fork] of [
    [[[-110, 53], [-88, 43], [-82, 34], [-64, 30], [-54, 20]], [[-82, 34], [-79, 23], [-72, 17]]],
    [[[-41, 115], [-23, 85], [-28, 70], [-10, 57], [-11, 46], [-4, 36]], [[-28, 70], [-37, 69], [-49, 60]]],
    [[[110, 52], [90, 48], [79, 35], [53, 31], [45, 23]], [[79, 35], [61, 48], [60, 53], [42, 62]]],
    [[[106, -61], [77, -53], [67, -38], [52, -33]], [[77, -53], [62, -56], [51, -48]]],
    [[[-67, -102], [-58, -80], [-65, -70], [-55, -47], [-40, -45]], [[-65, -70], [-79, -59], [-81, -42]]],
    [[[20, -120], [17, -90], [3, -79], [9, -62], [-4, -49]], [[3, -79], [-16, -84], [-28, -71]]],
  ]) { fracture(main, true); fracture(fork, false); }

  const r = rng(81);
  for (let i = 0; i < 175; i++) {
    const x = Math.floor(r() * 220) - 110, z = Math.floor(r() * 220) - 110;
    if (Math.hypot(x, z) > 101 || Math.hypot(x, z) < 32) continue;
    s.box(x, -1, z, x + 1 + r() * 6, 0, z + 1, '#d8effa');
    if (r() < 0.5) s.dot(x - 2, -1, z + 2, '#e4feff');
  }
  return s;
}

// The heavier blue strata under the thin playing surface, at half resolution.
export function shelf() {
  const s = sculpt(-63, -6, -63, 63, 0, 63);
  for (let z = -63; z < 63; z++) for (let x = -63; x < 63; x++) {
    const r = Math.hypot(x + 0.5, z + 0.5) + 0.65 * Math.cos(x * 0.34 + z * 0.16);
    if (r > 62) continue;
    const k = hash(x >> 2, z >> 2);
    s.box(x, -6, z, x + 1, -4, z + 1, '#234276');
    if (r < 61) s.box(x, -4, z, x + 1, -1, z + 1, k > 0.6 ? '#3181ad' : '#336597');
    if (r < 60) s.dot(x, -1, z, k < 0.25 ? '#56bad2' : '#47a2c3');
  }
  return s;
}

// A compass cut into stacked granite courses. The eight spokes terminate in
// brass pins. The inset is flush with the cap, including at the boss pivot.
export function altar() {
  const s = sculpt(-26, 0, -26, 26, 10, 26);
  for (const [y, w, cut, c] of [
    [0, 26, 15, '#182741'], [1, 26, 15, '#35466b'], [2, 25, 14, '#587099'],
    [3, 25, 14, '#8eaccb'], [4, 21, 12, '#1b314c'], [5, 20, 11, '#344f78'],
    [6, 20, 11, '#415f86'], [7, 21, 12, '#24375a'], [8, 21, 12, '#86c6db'], [9, 20, 11, '#3d6590'],
  ]) course(s, y, y + 1, w, w, cut, c);

  for (let z = -25; z < 25; z++) for (let x = -25; x < 25; x++) {
    const a = Math.abs(x + 0.5), b = Math.abs(z + 0.5);
    const d = Math.max(a, b, (a + b) * 0.71), axis = Math.min(a, b), diag = Math.abs(a - b);
    if (s.at(x, 3, z) && d > 22 && (axis < 1 || diag < 1)) s.dot(x, 3, z, '#243e60');
    if (!s.at(x, 9, z)) continue;
    let c = d >= 19 ? '#c9edfa' : d >= 17 ? '#223557' : d >= 16 ? '#68f4fa' : '#476992';
    if (d > 9 && d < 16 && (axis < 1 || diag < 1 || Math.abs(d - axis - 9) < 1)) c = '#8cf7ff';
    if (a + b <= 8) c = a + b === 8 ? '#7ee7f4' : '#385378';
    if (d > 16 && d < 19 && (axis < 1 || diag <= 1)) c = '#ffce6c';
    s.dot(x, 9, z, c);
  }
  for (let turn = 0; turn < 4; turn++) {
    const stud = (x, y, z, c) => {
      for (let i = 0; i < turn; i++) [x, z] = [-z - 1, x];
      s.dot(x, y, z, c);
    };
    for (const u of [-9, -1, 7]) for (let x = u; x < u + 2; x++) {
      for (let y = 4; y <= 7; y++) stud(x, y, 21, y === 4 ? '#79442f' : y === 7 ? '#ffdd83' : '#d78a42');
    }
    for (const u of [-5, 4]) for (let y = 5; y <= 6; y++) stud(u, y, 20, '#77f6fc');
  }
  return s;
}
