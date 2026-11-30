// Hydrascale Girdle (belt, epic): the 24x24 inventory icon.
import { iconGrid, bakeThin, fill, P } from './lib/kit.js';
import { stamp } from './lib/art-boss-a.js';

const RAMPS = { scale: ['#8fe8d8', '#46b8b0', '#2e909e', '#1e6684', '#061c3c'], medal: ['#8fe8d8', '#0a2a48', '#0a2a48', '#071c34', '#031020'] };

const C = { hi: '#9ff0e0', lt: '#6cdcc8', base: '#46b8b0', mid: '#2e909e', dk: '#1e6684' };

// the buckle, front: the Hydra's head on a navy plate with a teal rim. r rim, N plate, s scale, S shaded scale, y eye, h horn,
// b jaw, d fang
const MEDAL = ['..rrrrr..', '.rNNNNNr.', 'rNhNNNhNr', 'rNsssssNr', 'rNsysysNr', 'rNSsssSNr', '.rNbbbNr.', '..rrbrr..'];

const PIX = { r: '#2e909e', N: '#0a2a48', h: '#ffffff', s: '#6cdcc8', S: '#46b8b0', y: '#fff3b0', b: '#e8fff8', d: '#0a2a48' };

function medal(g, over, rows, x0, y0) {
  stamp(g, rows, x0, y0, { r: 'medal', N: 'medal', h: 'medal', s: 'medal', S: 'medal', y: 'medal', b: 'medal', d: 'medal' });
  rows.forEach((r, j) => [...r].forEach((ch, i) => { if (PIX[ch]) over.push([x0 + i, y0 + j, PIX[ch]]); }));
}

// scale texture on the band: 4 x 2 imbricated scales, every second row shifted by 2
function texture(g, over, y0, y1) {
  for (let y = y0; y < y1; y++) for (let x = 0; x < g.w; x++) {
    if (!g.m[y * g.w + x]) continue;
    const r = y - y0, cell = r >> 1, xs = (((x + (cell & 1) * 2) % 4) + 4) % 4;
    over.push([x, y, (r & 1) === 0 ? (xs === 0 ? C.hi : C.base) : (xs === 0 ? C.dk : C.mid)]);
  }
}

export default {
  id: 'hydra-girdle',
  icon: (() => {
    const g = iconGrid(), over = [];
    // the girdle laid flat: a scale band, the head buckle in the middle, three plates hanging below
    fill(g, 'scale', (x, y) => y >= 7 && y < 15 && x >= 1.5 && x < 22.5);
    texture(g, over, 7, 15);
    for (const [x0, x1, y1] of [[2, 7, 20], [8.5, 15.5, 22], [17, 22, 20]]) {
      const m = (x0 + x1) / 2;
      fill(g, 'scale2', P([[x0, 15], [x1, 15], [x1, y1 - 3], [m, y1], [x0, y1 - 3]]));
      over.push([Math.floor(m), 16, C.lt], [Math.floor(m), 17, C.lt], [Math.floor(m), 18, C.base]);
    }
    medal(g, over, MEDAL, 7, 6);
    medal(g, over, MEDAL, 7, 6);
    return bakeThin(g, over, RAMPS);
  })(),
};
