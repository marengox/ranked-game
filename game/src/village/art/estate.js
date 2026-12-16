// Wren's Acre, folded onto the existing Village lot. Above the original
// 32-voxel joinery the masonry and roof courses use 8 blocks per cell.
// +Z faces the Gate. The garden is behind the west room, not on the walk.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { sculpt, hash, pick } from '../../home/art/lib/furniture-b.js';
import { VOXEL } from '../../voxel/contract.js';
import { toGeometry } from '../../voxel/engine.js';
import { wood, shadeWood, woodWindows } from './wood.js';

const names = ['wood', 'iron', 'bronze', 'silver', 'gold', 'platinum', 'diamond', 'challenger'];
const unit = 4 * VOXEL;
const ink = '#442637', oak = '#814235', cedar = '#c2743b', amber = '#e69a51', cream = '#fff1c7';
const gold = '#ffb739', brass = '#be682a', glint = '#ffec8f', berry = '#be383d', scarlet = '#f85d37';
const slate = '#3d4768', grey = '#8490a0', stone = '#c3b9b0', chalk = '#ffe2bc';
const red = ['#782f35', '#a64333', '#c45537', '#df7243'];
const teal = ['#153448', '#115366', '#16757a', '#55b4a3'];
const blue = ['#232648', '#2a436a', '#23648a', '#56a6ba'];

// Only build a style on first approach. The detailed ground floor is meshed
// once, not seven times. The upper lights join Wood's existing glass draw.
export function createEstates(geometry) {
  const styles = new Map();
  const windows = woodWindows();
  let ground;

  function get(stage) {
    if (styles.has(stage)) return styles.get(stage);
    const name = names[stage];
    let shell, panes, roofs;
    if (!stage) {
      shell = geometry(wood);
      shadeWood(shell);
      panes = windows.glass;
      roofs = [new THREE.Box3(new THREE.Vector3(-5.5, 3, -4.7), new THREE.Vector3(5.5, 6, 4.7))];
    } else {
      if (!ground) {
        ground = geometry(add => wood(add, false));
        shadeWood(ground);
      }
      const { model, lights, bounds } = storeys(stage);
      const top = toGeometry(THREE, model.grid, {
        origin: model.min.map(n => -n), scale: unit, outline: false, ao: false, eps: 0,
      });
      shell = mergeGeometries([ground, top]);
      top.dispose();
      panes = mergeGeometries([windows.glass, ...lights]);
      for (const pane of lights) pane.dispose();
      roofs = bounds;
    }
    const style = { name, shell, panes, spill: windows.spill, roofs };
    styles.set(stage, style);
    return style;
  }

  function dispose() {
    for (const style of styles.values()) {
      style.shell.dispose();
      if (style.panes !== windows.glass) style.panes.dispose();
    }
    styles.clear();
    ground?.dispose();
    windows.glass.dispose();
    windows.spill.dispose();
  }
  return { get, dispose };
}

function storeys(stage) {
  const model = sculpt(-42, 24, -34, 42, stage < 4 ? 80 : stage < 7 ? 108 : 136, 34);
  const b = model.box;
  const lights = [], bounds = [];
  const gilded = stage >= 4, keep = stage >= 6, castle = stage === 7;
  const trim = gilded ? gold : amber;

  // One cheap cutaway volume per mass, not a castle-sized box around the
  // empty sky between towers. A narrow pennant needn't hide the whole Home.
  function block(x, r, back, front, height, floor = 24) {
    bounds.push(new THREE.Box3(
      new THREE.Vector3(x-r, floor, back).multiplyScalar(unit),
      new THREE.Vector3(x+r, height, front).multiplyScalar(unit),
    ));
  }

  // Draw in (across, up, out), so even a side or rear light is backed by
  // the same reveal. Inset sky glass sits just clear of the dark timber.
  function face(x, z, turn = 0) {
    const dx = [0, 1, 0, -1][turn], dz = [1, 0, -1, 0][turn];
    function box(l, y, d, r, h, t, color) {
      const a = x+l*dz+d*dx, c = x+r*dz+t*dx, n = z-l*dx+d*dz, s = z-r*dx+t*dz;
      b(Math.min(a,c), y, Math.min(n,s), Math.max(a,c), h, Math.max(n,s), color);
    }
    function pane(l, y, r, h) {
      const plane = new THREE.PlaneGeometry(r-l, h-y);
      plane.translate((l+r)/2, (y+h)/2, 1.05).rotateY(turn * Math.PI/2).translate(x, 0, z);
      plane.scale(unit, unit, unit);
      plane.setAttribute('color', new THREE.Float32BufferAttribute(
        [0.95,0.95,0.95, 0.95,0.95,0.95, 0.32,0.32,0.32, 0.32,0.32,0.32], 3));
      lights.push(plane);
    }
    return { box, pane };
  }

  function lancet({ box, pane }, u, y, h) {
    box(u-4, y-1, -1, u+4, h, 1, ink);
    box(u-3, h, -1, u+3, h+2, 1, ink);
    box(u-2, h+2, -1, u+2, h+3, 1, trim);
    box(u-4, y-2, 0, u+4, y, 2, keep ? chalk : cedar);
    for (const x of [u-3,u+1]) pane(x, y, x+2, h-1);
    pane(u-2, h, u+2, h+1);
  }

  function roundel({ box, pane }, y) {
    for (const [r, h] of [[8,4], [7,6], [6,7], [4,8]]) {
      box(-r, y-h, -1, r, y+h, 1, brass);
      box(1-r, y-h+1, 0, r-1, y+h-1, 1, gold);
    }
    for (const [r, h] of [[6,3], [5,5], [3,6]]) box(-r, y-h, 0, r, y+h, 1, ink);
    for (const x of [-4,1]) for (const v of [-4,1]) pane(x, y+v, x+3, y+v+3);
    box(-1, y-1, 1, 1, y+1, 3, glint);
  }

  // The little brass sparrow from the starter's nest, now perched on the
  // rail. On the copper roofs it becomes a gilded weather vane.
  function sparrow({ box }, y) {
    box(-4, y, 1, 2, y+2, 3, brass);
    box(-3, y+1, 1, 4, y+4, 3, gold);
    box(-2, y+2, 3, 1, y+3, 4, cream);
    box(2, y+3, 1, 5, y+6, 3, glint);
    box(4, y+4, 2, 5, y+5, 4, ink);
    box(5, y+3, 1, 7, y+4, 3, brass);
    box(-6, y+2, 1, -3, y+4, 3, gold);
    box(-8, y+4, 1, -5, y+6, 3, glint);
  }

  // Corner posts, lime panels, a stepped row of corbels and lit arches.
  function hall(x, r, n, s, h, masonry = false) {
    const beam = masonry ? slate : oak, wall = masonry ? stone : cream;
    b(x-r, 25, n, x+r, h, s, wall);
    for (const u of [x-r, x+r-3]) for (const v of [n, s-3]) {
      b(u-1, 26, v-1, u+4, h, v+4, beam);
      if (masonry) for (let y=28; y<h-3; y+=7) b(u-1, y, v-1, u+4, y+4, v+4, chalk);
    }
    for (let y=26; y<h-3; y+=20) {
      b(x-r-1, y, n-1, x+r+1, y+2, s+1, beam);
      b(x-r-1, y+2, n-1, x+r+1, y+3, s+1, masonry ? chalk : cedar);
    }
    b(x-r-1, h-3, n-1, x+r+1, h, s+1, beam);
    b(x-r-1, h-2, n-1, x+r+1, h-1, s+1, trim);
    for (const side of [-1, 1]) {
      const end = face(x, side > 0 ? s : n, side > 0 ? 0 : 2);
      for (const sign of [-1,1]) {
        const u = sign*(r-4);
        for (let i=0; i<4; i++) {
          const a = u-sign*i;
          end.box(a-1, h-9+i, 0, a+1, h-5+i, 1, beam);
        }
      }
    }
  }

  // Courses narrow towards the ridge, exposing alternating cedar or copper
  // shingles. The gable ends are recessed behind the bright bargeboards.
  function gable(x, r, n, s, eave, rise, tiles) {
    hall(x, r-2, n+3, s-3, eave);
    const rows = Math.ceil(r/3);
    for (let i=0; i<rows; i++) {
      const w = r-3*i, y = eave + Math.round(i*rise/rows);
      const h = eave + Math.round((i+1)*rise/rows);
      if (w>3) b(x-w+3, y, n+3, x+w-3, h, s-3, cream);
      for (const u of [x-w, x+Math.max(0,w-3)]) {
        const v = Math.min(u+3, x+w);
        b(u, y-1, n, v, h, s, tiles[0]);
        for (let z=n+1; z<s-1; z+=7) {
          b(u, y, z, v, h, Math.min(z+7,s-1), pick(tiles.slice(1,3), hash(i,z,x)));
        }
        b(u, h-1, n+1, v, h, s-1, i%3 ? tiles[2] : tiles[3]);
        for (const z of [n, s-2]) b(u, y, z, v, h-1, z+2, trim);
      }
    }
    const top = eave + rise;
    b(x-2, top-1, n, x+2, top+2, s, tiles[0]);
    b(x-1, top+2, n, x+1, top+3, s, trim);
    for (const z of [n,s-3]) b(x-2, top, z, x+2, top+4, z+3, trim);
    block(x, r, n, s, top+4);
  }

  function stack(x, z) {
    b(x-3, 26, z-3, x+3, 57, z+3, '#a34938');
    for (let y=45; y<57; y+=4) b(x-3, y, z-3, x+3, y+1, z+3, '#cc7554');
    b(x-4, 56, z-4, x+4, 58, z+4, slate);
    b(x-4, 58, z-4, x+4, 59, z+4, grey);
    for (const u of [x-3,x+1]) {
      b(u, 59, z-1, u+2, 61, z+2, ink);
      b(u, 61, z-2, u+2, 62, z+2, slate);
    }
    block(x, 4, z-4, z+4, 62);
  }

  function garden() {
    // West roof court: open-backed pergola, trailing nasturtiums, fruit tree.
    b(-41, 26, -33, -15, 27, -5, '#548142');
    for (const x of [-39,-19]) {
      for (const z of [-31,-10]) b(x-1, 26, z-1, x+1, 43, z+1, oak);
      b(x-1, 42, -33, x+1, 44, -6, cedar);
    }
    for (let z=-32; z<-6; z+=5) b(-41, 44, z, -17, 45, z+2, amber);
    for (let i=0; i<7; i++) {
      const z = -32 + i*4;
      b(-42, 38+i%3, z, -37, 46+i%2, z+4, i%2 ? '#617f31' : '#87aa39');
      b(-42, 41+i%3, z, -40, 43+i%3, z+2, i%3 ? scarlet : cream);
    }
    b(-31, 26, -23, -27, 57, -19, oak);
    for (const dir of [-1,1]) for (let i=0; i<4; i++) {
      const x = -29 + dir*i*2;
      b(x-2, 44+i*2, -23, x+2, 50+i*2, -20, cedar);
    }
    const leaf = ['#315b48','#528333','#87a839','#bdce55'];
    for (const [x,y,z,r] of [[-29,51,-21,9],[-35,54,-17,6],[-23,55,-23,6],[-30,59,-24,7],[-27,64,-22,4]]) {
      b(x-r, y-3, z-r+2, x+r, y+2, z+r-2, leaf[0]);
      b(x-r+1, y-2, z-r, x+r-1, y+3, z+r, leaf[1]);
      b(x-r+2, y+2, z-r+1, x+r-2, y+5, z+r-1, leaf[2]);
      b(x-r+2, y+5, z-2, x+1, y+6, z+2, leaf[3]);
      for (const u of [x-r+1,x+1]) b(u, y-1, z+r-1, u+2, y+1, z+r+1, scarlet);
    }
    block(-28, 14, -34, -5, 70);
  }

  function windowBox(x, y) {
    b(x-9, y, 31, x+9, y+2, 34, oak);
    b(x-10, y+2, 31, x+10, y+3, 34, amber);
    for (let u=x-9; u<x+9; u+=3) {
      b(u, y+3, 31, u+3, y+5, 34, '#587539');
      b(u, y+4, 32, u+2, y+6, 34, u%2 ? scarlet : glint);
    }
  }

  // A hip roof in progressively steeper flights. The deep shadow bands
  // and bright flashing remain legible from the opposite side of a square.
  function spire(x, z, r, y, rise, tiles) {
    const rows = Math.ceil(r/2);
    const h = i => y + Math.round(rise * (i/rows) ** 1.45);
    for (let i=0; i<rows; i++) {
      const w = r-2*i, foot = h(i), cap = h(i+1);
      b(x-w, foot, z-w, x+w, cap, z+w, tiles[1+i%2]);
      b(x-w, foot, z-w, x+w, foot+1, z+w, i === 0 ? gold : tiles[0]);
      if (cap-foot >= 3) b(x-w, cap-1, z-w, x+w, cap, z+w, tiles[3]);
    }
    b(x-2, y+rise, z-2, x+2, y+rise+2, z+2, gold);
    b(x-1, y+rise+2, z-1, x+1, y+rise+5, z+1, glint);
    block(x, r, z-r, z+r, y+rise+5, y);
  }

  function battlement(x, r, n, s, y) {
    b(x-r, y-1, n, x+r, y+1, s, slate);
    b(x-r, y+1, n, x+r, y+3, s, grey);
    b(x-r+2, y+2, n+2, x+r-2, y+3, s-2, slate);
    for (const z of [n,s-3]) for (let u=x-r; u<x+r-2; u+=7) {
      const end = Math.min(x+r,u+4);
      b(u, y+3, z, end, y+7, z+3, stone);
      b(u, y+6, z, end, y+7, z+3, chalk);
    }
    for (const u of [x-r,x+r-3]) for (let z=n+4; z<s-4; z+=7) {
      b(u, y+3, z, u+3, y+7, z+4, stone);
      b(u, y+6, z, u+3, y+7, z+4, chalk);
    }
    block(x, r, n, s, y+7);
  }

  function standard(x, y, z) {
    b(x-1, y, z-1, x+1, y+14, z+1, brass);
    b(x-1, y+14, z-1, x+1, y+16, z+1, glint);
    for (let i=0; i<6; i++) {
      const u = x+1+i*3, h = y+13-Math.round(1.5*Math.sin(i*1.1));
      const v = z + (i>1 && i<5 ? 1 : 0);
      b(u, h-8, v-1, u+3, h, v+1, i===2 || i===5 ? berry : scarlet);
      b(u, h-1, v-1, u+3, h, v+1, gold);
      if (i>=4) b(u, h-3-(i-3), v-1, u+3, h-4+(i-3), v+1, 0);
    }
  }

  b(-42, 24, -34, 42, 26, 34, ink);
  b(-42, 25, -34, 42, 26, 34, trim);
  block(0, 42, -34, 34, 26);

  if (!castle) {
    const n = stage === 1 ? -34 : -7;
    gable(-28, 14, n, 34, 40, 13, stage >= 3 ? red : teal);
    lancet(face(-28, 31), 0, 30, 38);
    lancet(face(-28, n+3, 2), 0, 30, 38);
    lancet(face(-40, 12, 3), 0, 30, 37);
    if (stage >= 2) {
      garden();
      windowBox(-28, 26);
    }
  }

  if (stage < 3) {
    gable(14, 28, -34, 34, 33, 23, red);
    for (const end of [face(14, 31), face(14, -31, 2)]) roundel(end, 41);
    sparrow(face(0, 30), 26);
    stack(31, -17);
  } else if (!keep) {
    gable(0, 16, -34, 34, 49, 19, stage === 3 ? red : teal);
    for (const end of [face(0, 31), face(0, -31, 2)]) {
      for (const u of [-6,6]) lancet(end, u, 32, 43);
      roundel(end, 55);
    }
    b(-13, 27, 30, 13, 29, 34, oak);
    b(-13, 29, 30, 13, 30, 34, trim);
    sparrow(face(0, 30), 30);
    if (gilded) {
      b(-1, 71, 23, 1, 77, 25, brass);
      sparrow(face(0, 22), 77);
      block(0, 8, 23, 26, 83, 71);
    }
  }

  if (stage === 3) {
    for (let i=0; i<9; i++) {
      const x = 15+i*3, h = 45-i*2;
      b(x, 26, -32, x+3, h, 32, cedar);
      b(x, h-2, -34, x+3, h, 34, red[0]);
      b(x, h, -34, x+3, h+1, 34, red[i%2+1]);
    }
    block(28, 14, -34, 34, 46);
    stack(31, -17);
  } else if (stage === 4) {
    gable(28, 14, -34, 34, 43, 18, red);
    for (const end of [face(28, 31), face(28, -31, 2)]) lancet(end, 0, 31, 40);
    for (const z of [-18,0,18]) lancet(face(40, z, 1), 0, 31, 40);
    windowBox(28, 26);
  } else if (stage >= 5 && !castle) {
    hall(28, 12, -31, 30, 58, keep);
    for (const y of [31,49]) {
      for (const end of [face(28, 30), face(28, -31, 2)]) lancet(end, 0, y, y+7);
      for (const z of [-19,0,19]) lancet(face(40, z, 1), 0, y, y+7);
    }
    windowBox(28, 26);
    battlement(28, 14, -34, 34, 58);
    spire(28, 13, 14, 61, 23, blue);
  }

  if (keep) {
    hall(0, 15, -31, 31, 82, true);
    for (const end of [face(0, 31), face(0, -31, 2)]) {
      for (const y of [32, 68]) for (const u of [-6,6]) lancet(end, u, y, y+9);
      roundel(end, 55);
      for (const side of [-1,1]) {
        const u = side*12;
        end.box(u-2, 47, 1, u+2, 64, 3, berry);
        end.box(u-1, 49, 2, u+1, 63, 3, scarlet);
        end.box(u-1, 54, 2, u+1, 56, 3, gold);
        end.box(u-2, 62, 1, u+2, 64, 3, gold);
      }
    }
    // The high wings occupy these reveals on Challenger.
    if (!castle) {
      for (const z of [-17,0,17]) lancet(face(-15, z, 3), 0, 69, 77);
      for (const z of [-17,0]) lancet(face(15, z, 1), 0, 69, 77);
    }
    battlement(0, 17, -34, 34, 82);
    sparrow(face(0, 30), 26);
    if (!castle) standard(0, 85, -8);
  }

  if (castle) {
    for (const side of [-1,1]) {
      const x = side*29;
      hall(x, 11, -31, 31, 72, true);
      for (const y of [31,51]) {
        for (const end of [face(x, 31), face(x, -31, 2)]) lancet(end, 0, y, y+11);
        for (const z of [-19,0,19]) lancet(face(side*40, z, side>0 ? 1 : 3), 0, y, y+11);
      }
      windowBox(x, 26);
      battlement(x, 13, -34, 34, 72);
      spire(x, 19, 13, 75, 23, blue);
      spire(x, -19, 13, 75, 17, teal);
    }
    hall(0, 11, -12, 10, 95, true);
    block(0, 12, -14, 12, 95, 85);
    for (const end of [face(0, 10), face(0, -12, 2), face(11, -1, 1), face(-11, -1, 3)]) {
      lancet(end, 0, 87, 93);
    }
    spire(0, -1, 16, 95, 24, blue);
    standard(0, 120, -1);
  }
  return { model, lights, bounds };
}
