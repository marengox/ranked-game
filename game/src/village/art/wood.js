// Nitocris's Spliced Sparrow. Voxel coordinates relative to the centre of
// the 10 × 8 clear room. Only exterior sections are built; Home owns the room.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { VOXEL } from '../../voxel/contract.js';
import { sculpt, hash, pick } from '../../home/art/lib/furniture-b.js';

const C = {
  plum: '#442637', dark: '#582e31', mid: '#814235', oak: '#a35434', cider: '#c2743b', biscuit: '#e69a51',
  honey: '#ffce83', cream: '#fff1c7', wine: '#862d33', red: '#c64434', rose: '#ed6a46',
  deep: '#153448', bay: '#115366', jade: '#16757a', mint: '#55b4a3', brass: '#c77621', gold: '#ffb739', shine: '#ffec8f',
  shale: '#886364', rock: '#a77b72', ash: '#cc9b83',
};

// Share the frame positions with the two small batches that change with the sky.
const walls = [
  { side: 's', line: 128, windows: [-104, 104], shutters: true },
  { side: 'n', line: -128, windows: [0] },
  { side: 'e', line: 160, windows: [-64, 64], shutters: true },
  { side: 'w', line: -160, windows: [32] },
];

// Bake into existing corners, without breaking up the greedy shingle quads.
// Work in the same voxel coordinates as the wall and porch drawings below.
export function shadeWood({ attributes: { position, color } }) {
  const falloff = (distance, width) => Math.max(0, 1 - Math.abs(distance) / width);
  for (let i = 0; i < position.count; i++) {
    const x = Math.abs(position.getX(i)) / VOXEL;
    const y = position.getY(i) / VOXEL;
    const z = position.getZ(i) / VOXEL;
    if (y > 96) continue;
    const corner = falloff(x-160, 20) * falloff(Math.abs(z)-128, 20);
    const eaves = falloff(y-94, 26);
    const porch = x < 82 && z >= 128 && y < 69 ? falloff(z-128, 62) : 0;
    const boxes = z >= 128 && z <= 141 && y < 18 ? falloff(x-104, 42) : 0;
    const light = 1 - 0.28*corner - 0.32*eaves - 0.36*porch - 0.46*boxes;
    color.setXYZ(i, color.getX(i)*light, color.getY(i)*light, color.getZ(i)*light);
  }
}

export function woodWindows() {
  const glass = [], spill = [];
  for (const { side, line, windows } of walls) {
    const across = side === 's' || side === 'n';
    const angle = { s: 0, n: Math.PI, e: Math.PI/2, w: -Math.PI/2 }[side];
    for (const u of windows) {
      function place(plane) {
        plane.rotateY(angle).translate(across ? u : line, 0, across ? line : u);
        plane.scale(VOXEL, VOXEL, VOXEL);
        return plane;
      }
      // Recessed panes with a stepped catchlight. Neutral values let the
      // same vertex detail read as sky by day and lamplight after sundown.
      function pane(x, y, z, w, h, top, bottom) {
        const plane = new THREE.PlaneGeometry(w, h).translate(x, y, z);
        const colors = [top, top, bottom, bottom].flatMap(c => [c, c, c]);
        plane.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
        glass.push(place(plane));
      }
      for (const x of [-10, 10]) for (const y of [36.5, 57.5]) {
        pane(x, y, 9, 15, 17, y > 40 ? 0.82 : 0.58, 0.28);
        pane(x-4, y+3, 9.2, 3, 7, 1.65, 1.1);
        pane(x-1, y+5, 9.2, 3, 3, 1.4, 1.1);
      }
      // Soft wash over the shutters and ground; no lights or shadow passes.
      for (const floor of [false, true]) {
        const plane = new THREE.PlaneGeometry(96, 96, 8, 8);
        const p = plane.attributes.position, rgba = [];
        for (let i = 0; i < p.count; i++) {
          const r2 = (p.getX(i)**2 + p.getY(i)**2) / 48**2;
          rgba.push(1, 1, 1, Math.max(0, 1 - r2)**2);
        }
        plane.setAttribute('color', new THREE.Float32BufferAttribute(rgba, 4));
        if (floor) plane.rotateX(-Math.PI/2).translate(0, 0.32, 18);
        else plane.translate(0, 45, 13);
        spill.push(place(plane));
      }
    }
  }
  const batches = { glass: mergeGeometries(glass), spill: mergeGeometries(spill) };
  for (const plane of [...glass, ...spill]) plane.dispose();
  return batches;
}

// The expanded houses keep the original walls, threshold and porch. Only
// their upper silhouette replaces the cottage roof and stack.
export function wood(add, withRoof = true) {
  // Bound just this part, including relief. A colour of zero cuts an opening.
  function section(draw) {
    const boxes = [];
    draw((...box) => boxes.push(box.map((v, i) => i < 6 ? Math.round(v) : v)));
    const lo = [0, 1, 2].map(i => Math.min(...boxes.map(b => b[i])));
    const hi = [3, 4, 5].map(i => Math.max(...boxes.map(b => b[i])));
    const s = sculpt(...lo, ...hi);
    for (const box of boxes) s.box(...box);
    add(s);
  }

  // Paint each wall in (along, up, out) coordinates.
  function face(side, line, draw) {
    section(b => draw((a, y, v, d, h, t, col) => {
      if (side === 's') b(a, y, line+v, d, h, line+t, col);
      if (side === 'n') b(a, y, line-t, d, h, line-v, col);
      if (side === 'e') b(line+v, y, a, line+t, h, d, col);
      if (side === 'w') b(line-t, y, a, line-v, h, d, col);
    }));
  }

  const z = 128;
  for (const { side, line, windows, shutters } of walls) {
    face(side, line, b => {
      const width = side === 's' || side === 'n' ? 165 : 128;
      timber(b, -width, width, shutters);
      for (const u of windows) windowFrame(b, u, 0, shutters, side === 's');
      if (side === 's') {
        portico(b, 0, 0);
        lantern(b, -51, 53, 9);
      }
    });
  }
  if (withRoof) {
    roof(section, face);
    chimney(section);
  }

  // Raised just above the district terrain, below the contact shadow.
  const deck = sculpt(-64, -4, z, 64, 0, z+64);
  deck.box(-64, -4, z, 64, 0, z+64, C.mid);
  deck.box(-63, -1, z+1, 63, 0, z+63, C.biscuit);
  add(deck, [0, -0.2, 0]);

  section(b => {
    const post = (x, v) => {
      b(x-5, 0, v-5, x+5, 75, v+5, C.dark);
      b(x-4, 11, v-3, x+4, 73, v+6, C.oak);
      b(x-6, 0, v-6, x+6, 9, v+6, C.shale);
      b(x-7, 9, v-7, x+7, 12, v+7, C.rock);
      b(x-6, 65, v-6, x+6, 72, v+6, C.mid);
      b(x-7, 64, v-7, x+7, 67, v+7, C.biscuit);
    };
    for (const dir of [-1, 1]) {
      const x = dir*66;
      post(x, z+40);
      for (const h of [8, 29]) {
        b(x-4, h, z+7, x+4, h+5, z+36, C.mid);
        b(x-4, h+4, z+7, x+4, h+6, z+36, C.cider);
      }
      for (let k = 0; k<4; k++) {
        const u = x-dir*(6+k*4);
        b(u-3, 52+k*5, z+37, u+3, 61+k*5, z+43, C.oak);
      }
    }
    b(-76, 69, z+34, 76, 75, z+45, C.dark);
    b(-76, 72, z+43, 76, 75, z+46, C.cider);
  });
  section(b => {
    for (let i = 0; i<8; i++) {
      const n = z+8+i*6, h = 91-i*3;
      b(-82, h, n, 82, h+6, n+6, C.mid);
      for (let x = -82; x<82; x+=17) {
        b(x, h+4, n, Math.min(x+16, 82), h+8, n+6, x%2?C.jade:C.bay);
      }
      b(-86, h+2, n, -80, h+10, n+6, C.dark);
      b(80, h+2, n, 86, h+10, n+6, C.dark);
    }
    b(-86, 68, z+56, 86, 75, z+59, C.deep);
    b(-86, 75, z+55, 86, 78, z+59, C.mint);
  });
  section(b => {
    for (const [x, v, k] of [[116, z+49, 1], [-120, z+47, 0]]) {
      b(x-9, 0, v-9, x+9, 6, v+9, C.wine);
      b(x-11, 5, v-11, x+11, 18, v+11, C.red);
      b(x-10, 6, v+11, x+9, 15, v+12, C.rose);
      b(x-13, 16, v-13, x+13, 21, v+13, C.wine);
      b(x-12, 20, v-12, x+12, 23, v+12, C.cider);
      b(x-9, 22, v-9, x+9, 23, v+9, C.dark);
      for (let j = -2; j<=2; j++) {
        const x0 = x+j*4, h = (j+2)%3*6+32;
        b(x0-3, 22, v-4, x0+3, h, v+3, '#467043');
        b(x0+(j<0?-8:0), h-9, v, x0+(j<0?0:8), h-4, v+6, '#81a03f');
        b(x0-3, h-2, v-4, x0+4, h+5, v+4, k?C.cream:C.red);
        b(x0-1, h-1, v+4, x0+2, h+2, v+5, C.gold);
      }
    }
  });
}

const lumber = ['#a5613b', '#b56c3d', '#b9683c', '#a45435', '#98543a', '#bc6a3a'];
function timber(b, L, R, front) {
  const y = 0;
  b(L, y, 0, R, y+96, 5, C.mid);
  for (let j = 0; j<8; j++) {
    const h = y+12*j;
    for (let i = L-31*(j%3); i<R; i+=98) {
      const a = Math.max(i, L), d = Math.min(i+97, R);
      b(a, h+1, 4, d, h+12, 6, pick(lumber, hash(i, j)));
      b(a, h+10, 5, d, h+12, 6, C.cider);
      if (hash(i, j, 7)<.51) b(a+7, h+5, 5, Math.min(a+33, d), h+6, 6, C.oak);
    }
  }
  for (const [h, t, color] of [[0, 10, C.dark], [10, 13, C.cider], [78, 83, C.mid], [83, 94, C.dark], [91, 94, C.cider], [94, 96, C.oak]]) {
    b(L, y+h, 0, R, y+t, 9, color);
  }
  const bays = Math.max(1, Math.round((R-L)/90));
  for (let j = 0; j<=bays; j++) {
    const x = L+6+(R-L-12)*j/bays;
    b(x-6, y, 0, x+6, y+96, 9, C.dark);
    b(x-4, y+9, 9, x+3, y+87, 10, C.oak);
    if (!front) continue;
    b(x-6, y+3, 9, x+6, y+13, 11, C.shale);
    for (const h of [17, 73]) {
      b(x-3, y+h, 10, x+2, y+h+4, 11, C.plum);
      b(x-2, y+h+1, 11, x+1, y+h+3, 12, C.biscuit);
    }
    for (const s of [-1, 1]) {
      for (let k = 0; k<5; k++) {
        const a = x+s*(7+5*k);
        if (a>L+4&&a<R-4) b(a-4, y+53+k*5, 5, a+4, y+64+k*5, 8, C.mid);
      }
    }
  }
  if (front) {
    const a = R-37;
    for (let i = 0; i<8; i++) {
      const u = a+3*i;
      b(u, y+29+4*i, 6, u+10, y+38+4*i, 12, '#df8b47');
      if (i===0||i===7) b(u+3, y+32+4*i, 12, u+6, y+35+4*i, 13, C.plum);
    }
    b(L+5, y+31, 6, L+34, y+41, 11, '#915044');
    b(L+8, y+37, 10, L+32, y+39, 12, C.rose);
  }
}

function bird(b, u, y, v, s = 1) {
  const box = (a, d, h, f, k) => b(u+s*a, y+s*d, v, u+s*h, y+s*f, v+s, k);
  box(-6, 0, 4, 2, C.brass);
  box(-4, 2, 6, 7, C.gold);
  box(2, 5, 7, 10, C.shine);
  box(-8, 4, -3, 6, C.gold);
  box(-10, 6, -6, 8, C.gold);
  box(-12, 8, -8, 11, C.shine);
  box(-2, 3, 2, 5, C.cream);
  box(5, 8, 6, 9, C.plum);
  box(7, 6, 10, 8, C.brass);
}

function lantern(b, u, y, v) {
  b(u-3, y+8, v, u+3, y+12, v+12, C.dark);
  b(u-6, y-9, v+3, u+6, y+7, v+15, C.deep);
  b(u-5, y-7, v+4, u+5, y+4, v+16, C.gold);
  b(u-4, y-5, v+4, u+4, y+4, v+16, C.shine);
  for (const a of [u-6, u+4]) b(a, y-8, v+13, a+2, y+6, v+17, C.brass);
  b(u-8, y+5, v+1, u+8, y+8, v+18, C.bay);
  b(u-5, y+8, v+4, u+5, y+10, v+15, C.jade);
  b(u-2, y-12, v+8, u+2, y-9, v+11, C.brass);
}

function boxGarden(b, u, y, v, seed = 16) {
  // A dark strip where the flower box meets the foundation.
  b(u-22, y-4, v-5, u+22, y, v+1, C.plum);
  b(u-23, y, v, u+23, y+8, v+12, C.wine);
  b(u-25, y+6, v, u+25, y+9, v+13, C.cider);
  b(u-23, y+1, v+12, u+23, y+3, v+13, C.rose);
  for (let i = -3; i<=3; i++) {
    const k = u+i*6, h = y+11+Math.floor(hash(seed, i)*8), t = v+6+Math.floor(hash(i, seed)*5);
    b(k-4, y+9, t-3, k+4, h, t+5, i%2?'#518137':'#82973d');
    b(k-3, h-2, t-2, k+3, h+3, t+4, i%3?C.red:C.cream);
    b(k-1, h-1, t+4, k+2, h+2, t+5, C.gold);
  }
}

function windowFrame(b, u, y, shutters, blooms) {
  const half = 20;
  b(u-half-4, y+22, 0, u+half+4, y+70, 7, C.plum);
  for (let j = 0; j<2; j++) {
    const i = u-half+j*20;
    for (const m of [26, 47]) {
      b(i+1, y+m, 0, i+19, y+m+19, 8, C.brass);
    }
  }
  b(u-half-7, y+18, 0, u+half+7, y+22, 13, C.oak);
  b(u-half-8, y+21, 0, u+half+8, y+23, 14, C.biscuit);
  b(u-half-8, y+70, 0, u+half+8, y+74, 12, C.mid);
  if (shutters) for (const side of [-1, 1]) {
    const x = u+side*(half+12);
    b(x-8, y+23, 5, x+8, y+69, 8, C.bay);
    for (let j = 0; j<3; j++) b(x-7+j*5, y+24, 8, x-3+j*5, y+68, 9, C.jade);
    for (const h of [27, 60]) {
      b(x-8, y+h, 9, x+8, y+h+5, 11, C.deep);
      b(x-4, y+h+2, 11, x-2, y+h+4, 12, C.gold);
    }
    b(x-2, y+43, 9, x+2, y+47, 10, C.mint);
  }
  if (blooms) boxGarden(b, u, y+11, 13, u);
}

function portico(b, u, y) {
  for (const s of [-1, 1]) {
    const i = u+s*38;
    b(i-6, y, 0, i+6, y+73, 13, C.plum);
    b(i-4, y, 12, i+4, y+66, 15, C.oak);
    for (const h of [0, 58]) {
      b(i-6, y+h, 11, i+6, y+h+7, 17, C.biscuit);
      b(i-2, y+h+2, 17, i+2, y+h+6, 18, C.brass);
    }
  }
  b(u-47, y+64, 0, u+47, y+74, 14, C.plum);
  b(u-45, y+65, 13, u+45, y+70, 16, C.oak);
  for (const a of [-31, -19, 16, 28]) b(u+a, y+71, 12, u+a+4, y+74, 17, C.biscuit);
  b(u-16, y+65, 14, u+16, y+80, 17, C.deep);
  bird(b, u+1, y+67, 17);
  // Cut through the inner face so the leaves can swing inwards.
  b(u-32, y, 0, u+32, y+64, 32, 0);
}

// Stepped, off-centre cedar gable. Each shingle course is meshed separately
// to avoid allocating the entire pitched roof volume.
function roof(section, face) {
  const x = -160, d = 160, z = -128, f = 128;
  const base = 96, rise = 85, top = base + rise;
  const a = x-17, r = d+17, n = z-21, t = f+21, c = -17;
  const p = {shade: '#592d39', base: '#883733', lip: '#d67641', field:['#a44b38', '#b25339', '#a44730', '#ac5034', '#b45634', '#bd603d'], tip: '#f59b53'};
  // A shallow kick at the gutter, broken into 4-vx steps.
  function height(j) {
    const u = j<c?(j-a)/(c-a):(r-1-j)/(r-c);
    return Math.max(base, base+Math.round(rise*(u<.22?u*.65:u*.65+(u-.22)*.35/.78)));
  }
  for (const dir of [1, -1]) {
    const l = dir>0?a:r, width = Math.abs(c-l);
    const count = Math.ceil(width/18);
    const bound = i=>Math.round(i*width/count);
    for (let row = 0; row<count; row++) {
      const j0 = bound(row), j1 = bound(row+1);
      section(b => {
        const u = l+dir*j0, v = l+dir*j1, x0 = Math.min(u, v), x1 = Math.max(u, v);
        const course = dir===-1&&row>=1&&row<=3;
        for (let j = x0; j<x1; j+=4) {
          const end = Math.min(j+4, x1), y = height(Math.floor((j+end-1)/2));
          b(j, y, n, end, y+8, t, p.shade);
          b(j, y+4, n, end, y+9, t, p.base);
          const tile = 35;
          for (let m = n-(row%2)*Math.floor(tile/2), i = 0; m<t; m+=tile, i++) {
            const start = Math.max(m, n), stop = Math.min(m+tile-1, t);
            const patch = course&&m>f-130&&m<f-40;
            const col = patch?['#a57a52', '#b38656', '#cf9758'][row-1]:pick(p.field, hash(row, i, dir));
            b(j, y+6, start, end, y+10, stop, col);
          }
          if (dir === 1 ? j === x0 : end === x1) {
            b(j, y+4, n, end, y+7, t, p.base);
            b(j, y+8, n, end, y+11, t, row===0?p.tip:p.lip);
          }
          for (const g of [n, t-9]) {
            b(j, y-5, g, end, y+12, g+9, C.plum);
            b(j, y-1, g, end, y+7, g+9, C.oak);
            b(j, y+5, g, end, y+8, g+9, C.biscuit);
          }
          if (course) for (const g of [f-101, f-60]) {
            b(j, y+10, g, end, y+14, g+7, C.dark);
            if (j===x0) b(j+1, y+14, g+2, end, y+15, g+5, C.ash);
          }
        }
        if (row===0) {
          const e = dir===1?x0:x1-6;
          b(e, base-6, n, e+6, base+6, t, C.dark);
          b(e, base-3, n, e+6, base, t, C.cider);
        }
      });
    }
  }
  for (const side of ['s', 'n']) {
    const plane = side==='s'?f:z;
    face(side, plane, b => {
      for (let j = x-5; j<d+5; j+=4) {
        const v = Math.min(j+4, d+5), h = height(j+1)+2;
        b(j, base, 0, v, h, 5, C.cider);
        const beam = (j+5-x)%32===0;
        if (beam) b(j, base, 3, v, h-1, 6, C.oak);
        for (let j2 = base; j2<h-8; j2+=11) b(j, j2, 4, v, j2+2, 6, C.oak);
        b(j, h-12, 5, v, h-5, 8, C.mid);
      }
      b(x-6, base, 0, d+6, base+8, 9, C.dark);
      b(x-6, base+6, 8, d+6, base+9, 10, C.biscuit);
      b(c-5, base, 4, c+5, top-2, 7, C.dark);
      if (side==='n') return;
      b(c-25, base+9, 4, c+25, base+14, 22, C.dark);
      b(c-22, base+14, 6, c+22, base+18, 23, C.cider);
      for (let i = 0; i<3; i++) {
        b(c-12-i*2, base+18+i*3, 9, c+12+i*2, base+21+i*3, 22, i%2?C.honey:C.biscuit);
      }
      b(c-10, base+24, 9, c+11, base+34, 19, C.brass);
      b(c-16, base+31, 11, c-6, base+36, 18, C.brass);
      b(c-22, base+35, 11, c-12, base+41, 18, C.cider);
      b(c+3, base+31, 11, c+14, base+43, 20, C.brass);
      bird(b, c+1, base+23, 20, 2);
      b(c+1, base+27, 22, c+9, base+32, 23, C.cream);
      b(c-15, base+24, 20, c-6, base+32, 24, C.honey);
      b(c-15, base+24, 23, c-6, base+28, 26, C.shine);
      b(c-11, base+28, 24, c-9, base+30, 25, C.plum);
      b(c-6, base+26, 22, c-2, base+28, 25, C.brass);
    });
  }
  section(b => {
    b(c-8, top-6, n-3, c+8, top+12, t+3, p.shade);
    b(c-5, top+12, n-2, c+5, top+15, t+2, C.cider);
    for (let g = n+15; g<t; g+=38) b(c-7, top+12, g, c+7, top+16, g+3, C.oak);
    for (const g of [n-5, t-4]) {
      b(c-10, top-1, g, c+10, top+16, g+9, C.dark);
      b(c-7, top+1, g, c+7, top+17, g+9, C.cider);
    }
  });
}

function chimney(section) {
  const x = 111, y = 96, z = -54, height = 121;
  section(b => {
    b(x-14, y, z-14, x+14, y+height, z+14, C.shale);
    for (let j = 3; j<height-7; j+=9) {
      const col = j%2?'#9b4539':'#b55637';
      b(x-15, y+j, z-15, x+15, y+j+8, z+15, col);
      const i = j%2?x-8:x+4;
      b(i, y+j, z+14, i+2, y+j+8, z+15, C.rock);
      b(x+14, y+j, z-2, x+15, y+j+8, z, C.rock);
    }
    for (const [i, r, col] of [[-12, 17, C.rock], [-5, 16, C.mid], [-2, 19, C.plum], [3, 19, C.ash], [6, 16, C.shale]]) {
      b(x-r, y+height+i, z-r, x+r, y+height+i+5, z+r, col);
    }
    b(x-9, y+height+10, z-9, x+9, y+height+11, z+9, '#392839');
  });
}
