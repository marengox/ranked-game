// Soulreaper (main hand, legendary, haunted season winner): the 24x24 inventory icon.
import { iconGrid, bake, fill, R, E, AND, stack, bakeThin } from './lib/kit.js';
import { rim } from './lib/art-legendary.js';

const RAMPS = {
  sbone: ['#fbf4e2', '#e2d8c0', '#b5a88f', '#807463', '#241a2e'],
  sbone2: ['#fbf4e2', '#e2d8c0', '#b5a88f', '#807463', '#241a2e'],
  ssnath: ['#7a68a8', '#4c3d74', '#3a2d5c', '#281f44', '#0c0818'],
  sblade: ['#9aa8e0', '#5a68a8', '#454d8a', '#303466', '#0d0d2a'],
  sblade2: ['#9aa8e0', '#5a68a8', '#454d8a', '#303466', '#0d0d2a'],
  sgrip: ['#8c7aa8', '#5a4a78', '#43365e', '#2e2444', '#0e0a1c'],
  sgem: ['#eafff2', '#82f6b6', '#40c884', '#1f8c5c', '#07281c'],
  sglow: ['#58d49a', '#2a9a6c', '#1f7a56', '#16553c', '#082a1e'],
  sband: ['#6a708a', '#474c64', '#383c52', '#272a3c', '#0a0a16'],
};

const MOON = '#f8ffff', MOON2 = '#b8f0ff', MOON3 = '#6fc4e8';

// The crescent: a big ellipse minus an offset one (a moon), sheared outward toward its point so the tip is the part farthest from the
// snath; kept to the outer side of the snath. u runs outward from the snath (dir = +1 right, -1 left). cy, ry: the vertical middle and
// half height of the whole blade; U: how far it reaches.
function crescentShape(xt, dir, U, cy, ry, SH = 0.26) {
  const y5 = cy - ry + 5;
  const u = (x, y) => (x - xt) * dir - SH * (y - y5);
  const outer = (x, y) => ((u(x, y) + 1) / (U - 4)) ** 2 + ((y - cy) / ry) ** 2 <= 1;
  const inner = (x, y) => ((u(x, y) + 3.6) / (U - 6.6)) ** 2 + ((y - cy - 4) / ry) ** 2 <= 1;
  return AND(outer, (x, y) => !inner(x, y), (x, y) => (x - xt) * dir >= -2.5);
}

export default {
  id: 'soulreaper',
  icon: (() => {
    const g = iconGrid(), pole = iconGrid(), gem = iconGrid();
    // the snath leans up and to the right to the socket; a big crescent sweeps out to the right and hangs its point down
    const sx = (y) => 6.6 - (y - 6) * 0.2;
    for (let y = 6; y <= 23; y++) { const cx = sx(y + 0.5); fill(pole, (y - 6) % 6 >= 4 ? 'sbone' : 'ssnath', R(cx - 1.2, y, cx + 1.2, y + 1)); }
    const xt = sx(6), body = crescentShape(xt, 1, 15.5, 9.6, 8.2, 0.22);
    fill(g, 'sblade', body);
    const over = [];
    const M = [xt + 5, 16];
    const e2 = rim(body, M, 1.7, 24, 24), e1 = rim(body, M, 0.9, 24, 24), s1 = new Set(e1.map(([x, y]) => x + ',' + y));
    for (const [x, y] of e2) if (!s1.has(x + ',' + y)) over.push([x, y, MOON2]);
    for (const [x, y] of e1) over.push([x, y, MOON]);
    for (const [x, y] of rim(body, [xt + 5, -20], 1.2, 24, 24)) over.push([x, y, '#cfc3a8']);
    fill(gem, 'sglow', E(xt, 9.5, 2.8, 2.8));
    const gemTop = iconGrid();
    fill(gemTop, 'sgem', R(xt - 1.2, 8.3, xt + 1.2, 10.7));
    return stack(24, 24, [{ b: bakeThin(pole, [], RAMPS) }, { b: bake(g, over, RAMPS) }, { b: bakeThin(gem, [], RAMPS) }, { b: bake(gemTop, [[Math.floor(xt - 0.5), 9, '#ffffff']], RAMPS) }]);
  })(),
};
