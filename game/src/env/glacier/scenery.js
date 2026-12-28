import { sculpt, hash } from '../../home/art/lib/furniture-b.js';
import { course, rng } from './geometry.js';

// A low, terraced snow basin between the shelf and the distant peaks. At
// this stride even a wide view down the valley uses just a few thin slices.
export function basin() {
  const s = sculpt(-48, -1, -48, 48, 4, 48);
  for (let z = -48; z < 48; z++) for (let x = -48; x < 48; x++) {
    const r = Math.hypot(x + 0.5, z + 0.5);
    const u = Math.sin(x * 0.29 + z * 0.18) + Math.cos(z * 0.37) + Math.sin(x * 0.14 - z * 0.24);
    const h = r < 9 ? 0 : Math.min(4, Math.floor((r - 9) * (u + 3) * 0.065));
    const c = r < 5 ? '#6295bc' : u < -1 ? '#7699bf' : u > 1 ? '#93b5d9' : '#84a8cb';
    s.box(x, -1, z, x + 1, h, z + 1, c);
  }
  return s;
}

// A quieter ribbon of ice runs away from the fight between the two
// landmarks. Its snow banks break up the far edge of the playing surface.
export function stream() {
  const s = sculpt(-24, 0, -84, 24, 6, -29);
  for (let z = -84; z < -29; z++) for (let x = -24; x < 24; x++) {
    const d = Math.abs(x - 3.7 * Math.cos(z * 0.24) - 2.7 * Math.sin(z * 0.11));
    const bank = d - 6 + Math.sin(z * 0.57) + Math.cos(x * 0.4 - z * 0.4);
    if (bank < 0) {
      const c = bank > -1 ? '#91cde4' : hash(x >> 2, z) > 0.88 ? '#75b3d2' : '#599ac5';
      s.dot(x, 0, z, c);
    } else {
      const h = 2 + Math.min(4, Math.floor(bank * 0.26), Math.floor((-z - 30) * 0.3));
      s.box(x, 0, z, x + 1, h, z + 1, '#6083af');
      s.dot(x, h - 1, z, h < 3 ? '#9bbfdd' : '#accaeb');
    }
  }
  return s;
}

// Windward summit and two lower shoulders with a ragged snow line.
export function peak(seed) {
  const s = sculpt(-14, 0, -11, 14, 17, 11);
  for (let z = -11; z < 11; z++) for (let x = -14; x < 14; x++) {
    const h = Math.floor(Math.max(
      16 - Math.abs(x - 3) * 1.15 - Math.abs(z + 2) * 1.35,
      11 - Math.abs(x + 5) * 1.1 - Math.abs(z) * 1.25,
      8 - Math.abs(x - 2) * 0.76 - Math.abs(z - 4),
    ) + hash(x >> 1, z >> 1, seed));
    const frost = 7 + 2 * Math.cos(x * 0.91 + z * 1.21 + seed);
    if (h > 0) {
      s.box(x, 0, z, x + 1, h, z + 1, h > frost ? '#a8bfdf' : '#607fa8');
      if (h > frost) s.dot(x, h - 1, z, '#d0e2f6');
    }
  }
  return s;
}

// Split granite, offset blocks and a cornice that droops over the cracks.
// Scaled in groups: whole cliffs, fallen stones and the cairns at the rim.
export function crag(seed) {
  const s = sculpt(-11, 0, -9, 11, 19, 9);
  for (let z = -9; z < 9; z++) for (let x = -11; x < 11; x++) {
    const a = Math.abs(x + 0.5), b = Math.abs(z + 0.5);
    const d = Math.max(a, b * 1.25, (a + b) * 0.74);
    const joint = hash(Math.floor((x + 2) / 4), z >> 2, seed);
    const h = Math.floor(14 + joint * 4 - Math.max(0, d - 4) * 1.6 - Math.max(0, d - 8) * 1.7);
    if (h <= 0) continue;
    const layer = 2 + Math.floor(joint * 3);
    s.box(x, 0, z, x + 1, h, z + 1, joint < 0.5 ? '#355080' : '#415e8d');
    s.box(x, 0, z, x + 1, Math.min(h, layer), z + 1, '#203459');
    if (h > 8) s.box(x, 7, z, x + 1, 8, z + 1, '#2a406b');
    if (h > 5) {
      s.box(x, h - 3, z, x + 1, h - 1, z + 1, '#87a9d4');
      s.dot(x, h - 1, z, '#dbeefa');
    }
  }
  return s;
}

export function snowbank() {
  const s = sculpt(-11, 0, -8, 11, 7, 8);
  for (let z = -8; z < 8; z++) for (let x = -11; x < 11; x++) {
    const h = Math.round(6 - (x + 0.5) ** 2 / 17 - (z + 0.5) ** 2 / 9 + 0.7 * Math.cos(x * 0.6 + z * 0.2));
    if (h > 0) {
      s.box(x, 0, z, x + 1, h, z + 1, h < 3 ? '#7da6cd' : '#abc7e4');
      s.dot(x, h - 1, z, h < 2 ? '#a2c5e1' : '#e4f4ff');
    }
  }
  return s;
}

// A dense curtain of ice pouring over the lip, with exposed rock in the
// gaps. The lower flow fans out and freezes in ledges over the cascade.
export function icefall() {
  const s = sculpt(-20, 0, -6, 20, 46, 12), r = rng(74);
  for (let x = -20; x < 20;) {
    const w = 2 + Math.floor(r() * 5);
    const h = 45 - Math.floor(Math.abs(x + 3) * 0.31 + r() * 2);
    const front = Math.floor(r() * 5), lip = 1 + Math.floor(r() * 3);
    const colour = front === 0 ? '#226496' : front < 3 ? '#2a9cbc' : '#4ac9d4';
    const overhang = Math.floor(r() * 10);
    s.box(x, 0, -6, x + w, h, front, colour);
    s.box(x, h - 8 - overhang, -4, x + w, h, front + 1, '#62d0e3');
    s.box(x, h - lip - 2, -5, x + w, h, front + 2, '#a6e8f7');
    s.box(x, h - lip, -4, x + w, h, front + 3, '#ecfcff');
    for (let u = x; u < x + w; u++) {
      const drop = Math.floor(r() * 8);
      if (drop > 3) s.box(u, h - lip - drop, front + 1, u + 1, h - lip, front + 2, '#baf8ff');
      if (u === x) {
        s.box(u, 3, front - 1, u + 1, h - 9 - overhang, front, '#5cd1dc');
        s.box(u, h - 8 - overhang, front, u + 1, h - lip - 2, front + 1, '#8eebec');
      } else if (drop > 4) s.box(u, drop + 4, front - 1, u + 1, 3 * drop, front, '#87edeb');
    }
    for (let k = 0; k < 4; k++) {
      const depth = front + 2 + k * 2;
      const level = 13 - 3 * k + Math.floor(r() * 3);
      s.box(x, 0, -2, x + w, level, depth, k === 3 ? '#265788' : '#2988b0');
      s.box(x, level - 2, 0, x + w, level, depth, k < 2 ? '#57ceda' : '#a2f6fa');
    }
    x += w;
  }
  return s;
}

// A long prismatic core, striped faces and a stepped, off-centre point.
export function shard() {
  const s = sculpt(-6, 0, -6, 6, 30, 6);
  for (let z = -6; z < 6; z++) for (let x = -6; x < 6; x++) {
    const d = Math.max(Math.abs(x + 0.5), Math.abs(z + 0.5));
    if (Math.abs(x + 0.5) + Math.abs(z + 0.5) > 8) continue;
    const h = 30 - Math.floor(Math.max(Math.abs(x + 1.5), Math.abs(z + 0.5)) * 1.7);
    const c = x < -4 ? '#86f9fa' : x < -1 ? '#44dce1' : x < 2 ? '#21aec6' : '#227eaf';
    s.box(x, 0, z, x + 1, h, z + 1, c);
    s.box(x, 0, z, x + 1, x + 8, z + 1, x < -2 ? '#2996bd' : '#26518c');
    s.box(x, h - 2, z, x + 1, h, z + 1, d < 2 ? '#e2ffff' : x < -1 ? '#abfffd' : '#72ebf5');
    if (x === -2) s.box(x, 13, z, x + 1, h - 3, z + 1, '#adffff');
  }
  return s;
}

// A waystone from the same masonry as the compass, with a split diamond
// carved into the face, brass rivets and a cap of windblown snow.
export function waystone() {
  const s = sculpt(-12, 0, -10, 12, 57, 10);
  course(s, 0, 5, 12, 10, 4, '#253753');
  course(s, 5, 8, 11, 9, 3, '#6383a6');
  course(s, 8, 11, 9, 7, 3, '#28436c');
  course(s, 11, 47, 8, 6, 2, '#49628b');
  course(s, 47, 49, 9, 7, 2, '#213651');
  course(s, 49, 52, 10, 8, 3, '#9aafcb');
  course(s, 52, 54, 9, 7, 2, '#d5eefa');
  course(s, 54, 56, 7, 5, 3, '#f3fbff');
  s.box(-5, 14, 5, 5, 44, 6, '#172e53');
  for (const x of [-7, 5]) {
    s.box(x, 11, 5, x + 2, 47, 7, '#637ea1');
    s.box(x, 11, 6, x + 1, 47, 7, '#9fbcd4');
    for (const y of [12, 44]) {
      s.box(x, y, 6, x + 2, y + 2, 8, '#e89239');
      s.box(x, y + 1, 7, x + 2, y + 2, 8, '#ffe497');
    }
  }
  for (let y = 15; y < 43; y++) {
    const d = Math.abs(y - 31), u = d < 9 ? 4 - Math.floor(d / 2) : 0;
    for (const x of [u, -u - 1]) s.dot(x, y, 5, '#66fffa');
    if (d === 0 || d === 1) s.box(-1, y, 5, 1, y + 1, 6, '#ffd275');
  }
  return s;
}
