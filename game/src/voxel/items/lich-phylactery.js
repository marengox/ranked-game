// Lich's Phylactery (off hand, epic): the Lich's soul jar. A green-glowing jar of emerald liquid with a tiny skull floating at the
// front, a bone lid with a crown of points and a bone foot (his crown and skull), a purple band (his robe) and a flame of soul-fire
// above it that flickers (his orb). Palette from the 2D art. The fist closes on a bone stem; the jar sits on a bone saucer held out
// in front of the hip, away from the forearm and the body, so it shows from every side.
const GREEN = ['#58f0a8', '#1c9c62', '#137a4e', '#0b5236', '#03180f'];
const RAMPS = {
  glass: ['#f2fff8', '#b8f4d4', '#7cd8aa', '#4aa882', '#0b2a22'],
  soul: GREEN,
  bone: ['#fffaf0', '#ece5d2', '#c9bfa6', '#9b8f74', '#2a2214'],
  robe: ['#a58aee', '#6e50c6', '#563ea0', '#3c2c7a', '#0c0824'],
  fire: ['#eafff2', '#82f6b6', '#40c884', '#1f8c5c', '#07281c'],
};
const W = 24, H = 34, D = 20;
const GX = 8, GY = 6, GZ = 6;   // the fist
const JX = 16, JZ = 11;         // the jar's axis: out to the side of the hand (clear of the head's ear) and forward of it

// an octagon (a square with the corners cut by c) of half-size r about the jar's axis, from y0 to y1
const oct = (kit, g, mat, y0, y1, r, c = 1) => {
  kit.fill(g, mat, kit.Box(JX - r, y0, JZ - r + c, JX + r, y1, JZ + r - c));
  kit.fill(g, mat, kit.Box(JX - r + c, y0, JZ - r, JX + r - c, y1, JZ + r));
};
// the soul inside: an 8 x 7 skull, bone white, deep sockets, a nose and teeth (w bone, d socket, v tooth gap)
const SKULL = ['.wwwwww.', 'wwwwwwww', 'wddwwddw', 'wddwwddw', 'wwwddwww', '.wvwwvw.', '..wvvw..'];
const SK = { w: '#f8fff8', d: '#04200f', v: '#7fdcaa' };

function jar(kit) {
  const g = kit.grid(W, H, D);
  // the stem the fist closes on, and the saucer it joins (the stem touches the saucer's inner edge)
  kit.fill(g, 'bone', kit.Box(GX - 1, GY - 4, GZ - 1, GX + 1, GY + 3, GZ + 1));
  oct(kit, g, 'bone', GY, GY + 2, 6, 2);
  // the jar: foot, liquid under a glass rim, then a purple band, the bone lid and its crown of points (all one width)
  oct(kit, g, 'bone', GY + 2, GY + 4, 4);
  oct(kit, g, 'soul', GY + 4, GY + 14, 5);
  oct(kit, g, 'glass', GY + 14, GY + 15, 5);
  oct(kit, g, 'robe', GY + 15, GY + 17, 5);
  oct(kit, g, 'bone', GY + 17, GY + 19, 5);
  for (const dx of [-5, 3]) for (const dz of [-5, 3]) kit.fill(g, 'bone', kit.Box(JX + dx, GY + 19, JZ + dz, JX + dx + 2, GY + 22, JZ + dz + 2));
  // the skull floating at the front, in a ring of brighter liquid
  const zf = JZ + 5 - 1, x0 = JX - 4, y0 = GY + 6, top = SKULL.length;
  kit.fill(g, '#38d890', kit.Box(x0 - 1, y0 - 1, zf, x0 + 9, y0 + top + 1, zf + 1));
  SKULL.forEach((row, j) => [...row].forEach((ch, i) => { if (SK[ch]) kit.set(g, x0 + i, y0 + top - 1 - j, zf, SK[ch]); }));
  return g;
}
function flame(kit) {
  const g = kit.grid(8, 12, 8);
  kit.fill(g, 'fire', kit.Box(1, 0, 1, 7, 3, 7));
  kit.fill(g, 'fire', kit.Box(2, 3, 2, 6, 7, 6));
  kit.fill(g, 'fire', kit.Box(3, 7, 3, 5, 10, 5));
  kit.fill(g, 'fire', kit.Box(3.5, 10, 3.5, 4.5, 12, 4.5));
  kit.fill(g, '#eafff2', kit.Box(3, 1, 3, 5, 6, 5));
  return g;
}

export default {
  id: 'lich-phylactery',
  ramps: RAMPS,
  held: {
    model: (kit) => ({
      parts: {
        jar: { grid: jar(kit), pivot: [GX, GY, GZ], at: [0, 0, 0] },
        flame: { grid: flame(kit), pivot: [4, 0, 4], at: [JX - GX, GY + 19 - GY, JZ - GZ], parent: 'jar' },
      },
    }),
  },
  // The soul-fire flickers. The jar itself is pushed out from the body (the hand's local +x, a few voxels) in the swings and when
  // the character slumps, so it never swings into the head.
  animate(parts, { clip, k, time, energy, reduced }) {
    if (reduced || !parts.flame) return;
    const out = Math.max(energy * 3, clip === 'defeated' ? 6 * Math.min(1, k * 2.5) : 0);
    parts.jar.position.x += out / 32;
    parts.flame.scale.y = 1 + Math.sin(time * 9) * 0.12 + Math.sin(time * 5.3) * 0.08;
  },
};
