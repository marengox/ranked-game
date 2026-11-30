// Dragonwing Cloak (back, epic): the 24x24 inventory icon.
import { iconGrid, bake, fill, P } from './lib/kit.js';
import { linePts } from './lib/kit.js';

const RAMPS = {
  wing: ['#ff9040', '#dc3e0e', '#aa280a', '#701404', '#240602'],     // membrane
  scale: ['#f07a30', '#b83210', '#8a2008', '#561004', '#1a0402'],    // scales
  belly: ['#fff0a0', '#ffc23a', '#e8841a', '#b04010', '#3a0c04'],    // lit membrane near the bones
  bone: ['#fff6e0', '#e4cca6', '#b89a70', '#7a5e3c', '#241608'],
  hide: ['#a85a3a', '#7a2c14', '#5a1c0c', '#3c1006', '#120402'],
};

export default {
  id: 'dragonwing-cloak',
  icon: (() => {
    const g = iconGrid();
    // one wing, spread up and to the right: membrane in panels between bone fingers, a horn on the wrist
    const root = [3, 22], elbow = [3, 12], wrist = [8, 4], claw = [7, 0.5], t0 = [22, 7], t1 = [22.5, 14], t2 = [18.5, 20.5], base = [10, 23];
    const mid = (a, b) => [(a[0] + b[0]) / 2 - 1.5, (a[1] + b[1]) / 2 - 1];
    const m01 = [mid(t0, t1)[0] - 1, mid(t0, t1)[1] + 0.5], m12 = [mid(t1, t2)[0] - 1, mid(t1, t2)[1] + 1.5], m2b = [mid(t2, base)[0] - 0.5, mid(t2, base)[1] - 1.5];
    fill(g, 'wing', P([root, elbow, wrist, t0, m01, t1, m12, t2, m2b, base]));
    fill(g, 'wing2', P([wrist, t0, m01, t1])); fill(g, 'wing3', P([wrist, t1, m12, t2])); fill(g, 'wing2', P([wrist, t2, m2b, base, [5, 14]]));
    fill(g, 'belly', P([root, elbow, wrist, [10, 10], [8, 17], [7, 22]]));
    fill(g, 'bone', P([[6.4, 4.4], [9.6, 4.4], claw]));
    const b = bake(g, [], RAMPS);
    const ink = (pts, c) => { for (const [x, y] of linePts(pts)) if (b.col[y * 24 + x] && !(y < 5 && x < 11)) b.col[y * 24 + x] = c; };
    ink([root, elbow], '#e4cca6'); ink([elbow, [wrist[0], wrist[1] + 1]], '#fff6e0');
    for (const t of [t0, t1, t2, base]) ink([wrist, t.map((v, i) => wrist[i] + (v - wrist[i]) * 0.85)], '#d4b88c');
    return b;
  })(),
};
