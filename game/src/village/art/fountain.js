// Nitocris's swallow fountain. The odd-width basin is centered on the middle voxel.
import { sculpt } from '../../home/art/lib/furniture-b.js';

export function fountain(add) {
  const s = sculpt(-43, 0, -43, 44, 84, 44);
  const plum = '#392b40', shadow = '#635064', mortar = '#826974';
  const biscuit = '#c68e68', sand = '#dfb783', cream = '#f5d69a', ivory = '#fff0c5';
  const bronze = '#945027', gold = '#e99b34', butter = '#ffda69';
  const deep = '#17344a', teal = '#14606a', glaze = '#17868a', jade = '#45b4a9';
  const pool = '#289fae', aqua = '#45cdd2', spray = '#95eee3', foam = '#e0fff1';
  const red = '#cc3d32', ember = '#fa6741', wine = '#852739';
  const ink = '#212039', navy = '#2c3d61', blue = '#315d80';

  // The two stair courses and both bowls are cut on the same eight axes.
  // Leave the backs of the risers hollow beneath the treads.
  function course(y, h, r, inner, paint) {
    for (let z = -r; z <= r; z++) for (let x = -r; x <= r; x++) {
      const d = Math.max(Math.abs(x), Math.abs(z), (Math.abs(x) + Math.abs(z)) * Math.SQRT1_2);
      if (d > r || d <= inner) continue;
      const c = typeof paint === 'function' ? paint(x, z, d) : paint;
      if (c) s.box(x, y, z, x + 1, y + h, z + 1, c);
    }
  }
  function step(y, r, shift, blocks) {
    course(y, 1, r - 1, r - 7, shadow);
    for (let level = 1; level <= 3; level++) {
      course(y + level, 1, r, level === 3 ? r - 8 : r - 7, (x, z, d) => {
        const sector = (Math.atan2(z, x) / (2 * Math.PI) + 1) * 24 + shift;
        const u = Math.floor(sector), f = sector - u;
        const edge = r - d;
        if (level === 3 && edge < 1 && (f < 0.10 || (u % 4 === 2 && f > 0.55))) return 0;
        if (f < 0.08) return level === 3 ? mortar : shadow;
        if (level < 3) return level === 1 ? mortar : biscuit;
        if (edge < 1) return cream;
        return blocks[u % blocks.length];
      });
    }
  }
  step(0, 43, 0.5, ['#b69386', '#c7a48f', '#c19580', '#d1ab90', '#b39386']);
  step(4, 38, 0, ['#d4ae8e', '#e4bf95', '#cda98b', '#d6b193', '#e2b989']);
  // Recessed foundation and broad enamel frieze under limestone coping.
  course(7, 1, 31, -1, mortar);
  course(8, 2, 32, 27, shadow);
  course(10, 2, 33, 27, biscuit);
  course(12, 1, 32, 27, cream);
  course(13, 1, 31, 27, deep);
  for (let y = 14; y <= 18; y++) {
    course(y, 1, 31, 27, (x, z) => {
      const a = Math.abs(x), b = Math.abs(z);
      const u = Math.min(a, b, Math.round(Math.abs(a - b) * Math.SQRT1_2));
      const diamond = u + Math.abs(y - 16);
      if (diamond < 2) return ember;
      if (diamond === 2) return butter;
      if (diamond === 3) return deep;
      if (y === 16 && (u === 6 || u === 7)) return jade;
      return y === 18 ? deep : teal;
    });
  }
  course(19, 1, 32, 27, bronze);
  course(20, 2, 33, 27, sand);
  course(22, 1, 32, 27, (x, z, d) => {
    const t = Math.abs(Math.atan2(z, x)) * 8 / Math.PI;
    if (Math.abs(t - Math.round(t)) < 0.035) return biscuit;
    return d > 31 || d < 28 ? ivory : cream;
  });

  function water(y, r) {
    course(y, 1, r, -1, (x, z, d) => {
      if (d > r - 1 || d < r * 0.42) return '#217d94';
      if (d < r * 0.52 || d > r - 3) return pool;
      const band = z + Math.round(x / 4);
      return (band === 6 && x < 0) || (band === -9 && x > 3) ? spray : aqua;
    });
  }
  water(20, 27);
  // Fluted stem, petal-shaped underside to the raised cup.
  course(21, 2, 12, -1, deep);
  course(23, 1, 11, -1, gold);
  course(24, 2, 10, -1, sand);
  course(26, 1, 8, -1, cream);
  course(27, 6, 7, -1, (x, z) =>
    Math.min(Math.abs(x), Math.abs(z)) < 2 ? teal : cream);
  course(33, 1, 8, -1, bronze);
  course(34, 1, 9, -1, butter);
  for (let i = 0; i < 5; i++) {
    course(35 + i, 1, 10 + i, i === 0 ? -1 : 6, (x, z) => {
      const rib = Math.abs(Math.sin(Math.atan2(z, x) * 4));
      return rib < 0.35 ? gold : rib < 0.6 ? teal : glaze;
    });
  }
  course(40, 1, 16, 11, bronze);
  course(41, 2, 17, 13, sand);
  course(43, 1, 16, 13, ivory);
  water(42, 13);

  // Radial local coordinates: u runs across a spout, v points out of it.
  for (const [dx, dz] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
    function put(u, y, v, c) {
      s.dot(v * dx + u * dz, y, v * dz - u * dx, c);
    }
    for (let v = 14; v <= 20; v++) for (let u = -3; u <= 3; u++) {
      const lip = v === 20 || v === 17;
      if (v <= 18 && Math.abs(u) < 3) put(u, 40, v, bronze);
      put(u, 41, v, lip ? gold : bronze);
      put(u, 42, v, Math.abs(u) <= 1 ? aqua : lip ? butter : gold);
      put(u, 43, v, Math.abs(u) <= 1 ? 0 : Math.abs(u) === 2 ? butter : gold);
    }
    // Continuous ribbons with a bright edge, widening at impact.
    for (let y = 42; y >= 21; y--) {
      const v = 21 + Math.round(Math.sqrt(42 - y));
      for (let u = -1; u <= 1; u++) {
        put(u, y, v - 1, pool);
        put(u, y, v, u === -1 ? spray : aqua);
      }
      if (y === 40 || y === 34 || y === 33 || y === 25) put(0, y, v, foam);
    }
    for (let u = -6; u <= 6; u++) for (let v = 18; v <= 27; v++) {
      const d = Math.hypot(u, v - 25);
      if (d < 2.8) put(u, 21, v, d < 2 ? spray : foam);
      if (d >= 4 && d < 5 || d >= 6 && d < 7 && u < 0) put(u, 20, v, spray);
    }
    put(-2, 22, 24, foam);
    put(2, 22, 25, spray);
    put(2, 23, 25, foam);
  }

  // The keeper's toy boat: bent red sail, bright patch and walnut hull.
  s.box(8, 21, 15, 20, 22, 19, '#673442');
  s.box(7, 22, 15, 21, 23, 19, '#b36131');
  s.box(8, 23, 15, 20, 24, 19, '#e6a457');
  s.box(9, 23, 16, 19, 24, 18, '#7d442e');
  s.box(14, 23, 17, 15, 34, 18, '#8a4930');
  for (let i = 0; i < 8; i++) {
    const z = i > 1 && i < 6 ? 18 : 17;
    s.box(8 + Math.floor(i * 0.75), 24 + i, z - 1, 14, 25 + i, z + 1, i === 1 ? cream : red);
    if (i < 6) s.box(15, 24 + i, 17, 19 - Math.floor(i / 2), 25 + i, 18, ivory);
  }
  s.box(11, 27, 18, 13, 29, 19, ember);
  s.box(15, 32, 17, 18, 34, 18, red);

  // A curling ceramic breaker supports the bird just under its white breast.
  for (let i = 0; i < 16; i++) {
    const mid = Math.round(0.05 * (i - 5) ** 2) - 2;
    const w = i < 4 ? 7 - i : 4;
    for (let x = -w; x <= w; x++) for (let z = -w; z <= w; z++) {
      if (x * x + z * z > w * w) continue;
      s.dot(x, 43 + i, mid + z, z > 1 ? teal : Math.abs(x) === w - 1 ? jade : glaze);
    }
  }
  course(43, 1, 8, 6, spray);
  for (const side of [-1, 1]) {
    // Forked tail streamers, with a flash of pale enamel near each tip.
    for (let i = 0; i < 16; i++) {
      const x = side * Math.round(1 + i * 0.57);
      const y = 67 + i, z = -8 - Math.round(i * 0.8);
      const w = i < 8 ? 3 : i < 13 ? 2 : 1;
      s.box(x - w, y, z - 1, x + w + 1, y + 1, z + 2, ink);
      s.box(x - w + 1, y, z - 1, x + w, y + 1, z + 2, i === 10 || i === 11 ? cream : blue);
    }

    // Scythe wings: high knuckle, recurved flight feathers, two cut notches.
    for (let a = 3; a <= 31; a++) {
      const bend = Math.max(0, a - 15);
      const y = 60 + Math.round(0.82 * Math.min(a, 15) + 0.37 * bend);
      const front = 6 + Math.round(Math.min(a, 15) / 3 - bend * 0.65 - bend * bend * 0.05);
      const chord = 12 + Math.floor(Math.min(a, 15) / 4) - Math.floor(bend * 0.82);
      const cut = a === 14 || a === 21 ? 3 : a === 15 || a === 22 ? 2 : 0;
      for (let i = 0; i < chord - cut; i++) {
        const z = front - i;
        const low = y - Math.floor(i * 0.38) - (a < 19 ? 2 : 1);
        const high = low + (i > chord - 4 || a > 26 ? 2 : 4);
        for (let h = low; h <= high; h++) {
          let c = h === low || i >= chord - 3 || a >= 30 ? ink : navy;
          if (h > low && a < 27 && i < chord - 4) c = i < 4 ? glaze : blue;
          if (i === 0 && h === high && a < 26) c = jade;
          if (a < 22 && a > 6 && (i === 5 || i === 6)) c = h === low ? sand : ivory;
          if (i === 0 && a >= 21 && a <= 29) c = gold;
          s.dot(side * a, h, z, c);
        }
      }
    }
  }
  // Sculpt the neck, cap and tapered body in sections along the dive.
  for (let z = -11; z <= 15; z++) {
    const cy = 61 - Math.round(0.6 * z);
    const radius = z < -3 ? 7 + (z + 3) * 0.52 : z > 11 ? 6 - (z - 11) * 0.75 : 6.7;
    for (let x = -7; x <= 7; x++) for (let h = -7; h <= 7; h++) {
      if (x * x + h * h > radius * radius) continue;
      let c = h >= 3 ? blue : h >= 0 ? navy : ink;
      if (h <= -2 && z >= -7) c = h <= -5 ? cream : ivory;
      if (z >= 7 && h <= 0) c = z < 9 ? wine : h === 0 ? ember : red;
      if (z >= 8 && h >= 1) c = h > 4 ? glaze : deep;
      if (z <= -5 && h >= 2) c = teal;
      s.dot(x, cy + h, z, c);
    }
  }
  for (const side of [-1, 1]) {
    const x = side * 5;
    s.box(x - 1, 54, 10, x + 2, 58, 13, ink);
    s.box(x - 1, 55, 12, x + 2, 58, 14, ink);
    s.dot(x, 57, 14, ivory);
    s.box(x - 1, 58, 10, x + 2, 59, 13, jade);
  }
  for (let i = 0; i < 6; i++) {
    const w = 3 - Math.floor(i / 2);
    const y = 53 - Math.floor(i * 0.7);
    s.box(-w, y - 1, 14 + i, w + 1, y + 1, 15 + i, bronze);
    s.box(-w, y, 14 + i, w + 1, y + 2, 15 + i, i < 2 ? butter : gold);
  }
  add(s, [0.5, 0, 0.5]);
}
