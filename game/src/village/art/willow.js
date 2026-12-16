// Nitocris's ferryman's willow without the study's riverbank. Place at the
// old bole, above its buried roots. Rasterize the brush on a two-voxel grid.
import { sculpt } from '../../home/art/lib/furniture-b.js';

export function willow(add) {
  const tree = sculpt(-42, 6, -29, 42, 72, 29);
  function box(x, y, z, X, Y, Z, c) {
    tree.box(x/2, y/2, z/2, X/2, Y/2, Z/2, c);
  }

  // Chamfered brush: cut corners on the broad strokes, square on thin tips.
  function dab(x, y, z, w, h, d, c) {
    const cut = Math.floor(Math.min(w, d) * 0.55);
    box(x-w+cut, y-h, z-d, x+w-cut, y+h, z+d, c);
    if (cut) box(x-w, y-h, z-d+cut, x+w, y+h, z+d-cut, c);
  }
  function stroke(c, ...points) {
    for (let i = 1; i < points.length; i++) {
      const [x, y, z, r] = points[i-1], [X, Y, Z, R] = points[i];
      const n = Math.ceil(Math.max(Math.abs(X-x), Math.abs(Y-y), Math.abs(Z-z)));
      for (let j = 0; j <= n; j++) {
        const t = j/n, a = Math.max(1, Math.round(r+(R-r)*t));
        dab(x+(X-x)*t, y+(Y-y)*t, z+(Z-z)*t, a, a, a, c);
      }
    }
  }
  const plum = '#392637', bark = '#60363a', wood = '#86473b', rind = '#aa6243';
  const sap = '#dd9857', straw = '#e6c368';
  const ink = '#242036', jade = '#206064', brass = '#e59c3e';

  // Splayed roots and the twist of the old bole.
  const roots = [
    [-33, 8, -55, 14, -60, 11], [-25, 15, -28, 26, -38, 29], [-12, 12, -8, 20, 3, 21],
    [-5, 1, 9, 4, 17, 7], [-11, -14, 4, -22, 11, -29], [-26, -16, -32, -31, -40, -33],
    [-32, -7, -49, -11, -56, -16]
  ];
  for (const [x, z, u, v, p, q] of roots) {
    stroke(bark, [-20, 26, -2, 8], [x, 17, z, 6], [u, 12, v, 4], [p, 7, q, 2]);
    stroke(wood, [-20, 28, -2, 7], [x, 20, z, 5], [u, 15, v, 3], [p, 8, q, 1]);
    stroke(rind, [x, 25, z, 2], [u, 18, v, 1], [p, 10, q, 1]);
  }
  stroke(bark, [-19, 23, -2, 15], [-24, 37, -3, 12], [-16, 56, 0, 14], [-14, 62, 1, 15]);
  for (let i = 0; i<11; i++) {
    const a = i*2*Math.PI/11, rib = [], ridge = [];
    for (const [x, y, z, r, twist] of [[-19, 16, -2, 16, 0], [-23, 31, -3, 12, 0.27], [-23, 40, -3, 11, 0.5],
      [-16, 54, 0, 13, 0.7], [-14, 64, 1, 15, 0.65]]) {
      const u = Math.cos(a+twist), v = Math.sin(a+twist);
      rib.push([x+u*r, y, z+v*r, 3+i%2]);
      ridge.push([x+u*(r+3), y, z+v*(r+3), i%3===0 ? 2 : 1]);
    }
    stroke(i%3 === 0 ? bark : wood, ...rib);
    stroke(i%3 === 0 ? plum : rind, ...ridge);
  }
  // Hollow and curled lip, bracket fungi on the damp side.
  dab(-20, 37, 10, 7, 9, 3, rind);
  dab(-20, 37, 12, 5, 7, 2, plum);
  dab(-19, 38, 13, 3, 5, 1, ink);
  dab(-21, 31, 14, 4, 1, 1, sap);
  for (const [x, y, z, w] of [[-34, 30, 5, 5], [-37, 25, 8, 4], [-32, 35, 7, 3], [-13, 27, -14, 4], [-11, 24, -14, 3]]) {
    stroke(bark, [x, y, z, 1], [(x-22)/2, y, (z-3)/2, 2]);
    dab(x, y, z, w, 1, w-1, '#ffcf8d');
    dab(x, y+2, z, w-1, 1, w-2, '#c45938');
  }

  // Pollard knuckles with flat, weathered saw cuts.
  for (const [x, y, z, r] of [[-35, 70, -6, 8], [-21, 68, 15, 7], [1, 69, -10, 7], [-18, 79, -13, 7], [1, 63, 9, 6]]) {
    stroke(wood, [-15, 56, 0, 11], [x, y-5, z, r]);
    dab(x, y-2, z, r+1, 3, r+1, bark);
    dab(x, y+1, z, r, 1, r, sap);
    dab(x, y+2, z, r-2, 1, r-2, rind);
    dab(x+1, y+2, z, r-4, 1, r-4, sap);
  }
  // The open bough forms a lintel over the ferryman's light.
  stroke(bark, [-12, 55, 3, 9], [9, 66, 12, 7], [19, 76, 16, 5], [35, 76, 20, 4], [46, 84, 13, 3]);
  stroke(wood, [-11, 59, 6, 8], [10, 69, 14, 6], [19, 78, 18, 5], [35, 78, 21, 4], [46, 86, 13, 3]);
  stroke(rind, [0, 63, 14, 2], [12, 70, 19, 2], [20, 78, 23, 1], [38, 78, 25, 1]);
  stroke(bark, [11, 69, 11, 5], [32, 73, -1, 5], [48, 84, 0, 4]);
  stroke(wood, [32, 72, -1, 4], [41, 80, -12, 4], [43, 93, -18, 3]);

  // Braided binding, red rain cap, enamel feet and four honey glass panels.
  for (const x of [29, 32, 35]) box(x-1, 72, 15, x+1, 83, 26, x===32 ? sap : straw);
  box(31, 61, 19, 33, 75, 21, ink);
  for (const y of [65, 70]) dab(32, y, 20, 2, 1, 2, brass);
  box(28, 58, 19, 30, 63, 21, ink);
  box(34, 58, 19, 36, 63, 21, ink);
  box(28, 62, 19, 36, 64, 21, ink);
  dab(32, 38, 20, 3, 2, 3, brass);
  dab(32, 40, 20, 6, 1, 6, ink);
  dab(32, 42, 20, 8, 1, 8, jade);
  box(25, 43, 13, 39, 55, 27, '#ff962d');
  box(25, 45, 13, 39, 53, 27, '#ffd755');
  box(25, 47, 13, 39, 52, 27, '#fff6b3');
  for (const x of [25, 39]) for (const z of [13, 27]) {
    box(x-1, 42, z-1, x+1, 56, z+1, ink);
    box(x-1, 43, z-1, x+1, 45, z+1, brass);
    box(x-1, 53, z-1, x+1, 55, z+1, brass);
  }
  dab(32, 55, 20, 10, 1, 10, ink);
  dab(32, 56.5, 20, 10, 0.5, 10, '#dd5030');
  dab(32, 58, 20, 7, 1, 7, '#ae2f2c');
  dab(32, 59.5, 20, 5, 0.5, 5, '#f47936');
  dab(32, 60, 20, 3, 1, 3, brass);

  // Each head has a dark heart, a fan of bowed ribs and separated trailing
  // ribbons. Deliberately shorter falls in front leave the trunk and lamp open.
  const leaf = ['#153941', '#195149', '#216856', '#35835a', '#559b57', '#83b64e', '#afce60', '#d6e37a'];
  const heads = [
    // x, shoulder y, z, span, drop, light, branch start
    [-36, 87, -23, 20, 48, 1, [-31, 64, -6]],
    [ 10, 90, -26, 23, 52, 1, [-1, 66, -9]],
    [ 39, 91, -19, 19, 46, 2, [33, 74, -3]],
    [-49, 85,  7, 20, 59, 2, [-34, 65, -5]],
    [ 49, 87,  3, 19, 56, 2, [42, 79, 3]],
    [-31, 89, 26, 17, 34, 2, [-21, 65, 14]],
    [ -4, 94, 23, 17, 23, 2, [-16, 63, 10]],
    [-30, 105, 1, 24, 37, 3, [-17, 66, 1]],
    [ 22, 103, 0, 24, 34, 3, [7, 67, 7]],
    [ -3, 115, -14, 22, 33, 3, [-18, 73, -10]],
    [ -6, 121, 8, 21, 32, 4, [-16, 70, 8]]
  ];
  for (const [x, y, z, w, drop, l, start] of heads) {
    stroke(bark, [...start, 5], [x-3, y-14, z, 4], [x, y, z, 2]);
    stroke(rind, [start[0]+3, start[1], start[2]+2, 2], [x, y-13, z+2, 1], [x+2, y, z+2, 1]);
  }
  heads.forEach(([x, y, z, w, drop, l], k) => {
    dab(x, y-6, z, w-4, 8, w-5, leaf[l-1]);
    dab(x, y+1, z, w-6, 5, w-7, leaf[l+1]);
    dab(x-2, y+6, z, w-10, 4, w-10, leaf[l+2]);
    for (let i = 0; i<14; i++) {
      const a = (i+k*0.42)*Math.PI/7, u = Math.cos(a), v = Math.sin(a);
      const reach = w-2+(i*3+k)%6;
      const crest = y+8+(i+k*3)%5;
      const lit = l + (i%3===1 ? 1 : 0);
      const aboveLight = x === 49 && u < -0.24 && v > 0.15;
      const fall = Math.round((aboveLight ? 16 : drop)*(0.56+((i*5+k)%8)*0.065));
      const bend = (i+k)%2 ? 1 : -1;
      // Shingled arches. Their light seams follow the bend down the face.
      for (let j = 0; j<=10; j++) {
        const t = j/10, r = reach*t;
        const X = x+u*r, Y = crest-12*t*t, Z = z+v*r;
        const half = 3+Math.floor(3*t);
        dab(X, Y-3, Z, half, 4, half, leaf[lit+1]);
        dab(X, Y+1, Z, half-1, 1, half-1, leaf[Math.min(7, lit+2)]);
      }
      for (let j = 0; j<fall; j++) {
        const t = j/fall, r = reach+Math.min(j/4, 4)-3*t*t;
        const sway = bend*(Math.sin(t*5)+t*2);
        const X = x+u*r-v*sway, Z = z+v*r+u*sway, Y = crest-12-j;
        const half = Math.max(1, Math.round(5.5-4.6*t));
        const shade = lit+(t<0.22 ? 1 : t<0.66 ? 0 : -1);
        dab(X, Y, Z, half, 1, half, leaf[shade]);
        if (t<0.79) dab(X+u*(half-1), Y, Z+v*(half-1), 2, 1, 2, leaf[shade+1]);
        if (j%8===4 && j+6<fall) {
          const s = j%16===4 ? 1 : -1;
          stroke(leaf[shade+1], [X, Y, Z, 2], [X+u*2-v*s*half, Y-3, Z+v*2+u*s*half, 2],
            [X+u*2-v*s*(half+1), Y-6, Z+v*2+u*s*(half+1), 1]);
        }
      }
    }
  });
  add(tree, [-10, 6, -1], 2);
}
