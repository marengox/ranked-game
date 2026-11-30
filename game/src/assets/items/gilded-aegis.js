// Gilded Aegis (off hand, rare): the 24x24 inventory icon.
import { iconGrid, bake, fill, E } from './lib/kit.js';

const C = {
  rimHi: '#fff3a6', rim: '#f6d25a', rimMid: '#d9a42c', rimLo: '#a8741c', groove: '#a8741c',
  field: '#f0c040', fieldHi: '#ffe58a', fieldLo: '#d49a28', spoke: '#c28a20',
  bossHi: '#fff6c0', boss: '#f6d25a', bossLo: '#bd8420', ruby: '#e8443a', rubyHi: '#ffc4ba',
  lining: '#5e4030', liningLo: '#3a2518', strap: '#a8703c', strapHi: '#cf9a5a', strapLo: '#7a4a28', rivet: '#ffcf94',
};

const GOLD = { gold: ['#fff6b8', '#f2c94c', '#d09c2a', '#9a6a14', '#2e1d06'] };

// Paint a shield centred on the pixel centre (cx, cy) (both n + 0.5), height 2 * r, width 2 * r * sx. back: lining side.
function shield(g, over, cx, cy, r, sx, back) {
  const rx = Math.max(r * sx, 1.6);
  fill(g, 'gold', E(cx, cy, rx, r));
  const inDisc = E(cx, cy, rx, r);
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
    if (!inDisc(x + 0.5, y + 0.5)) continue;
    const dx = x + 0.5 - cx, dy = y + 0.5 - cy, u = dx / rx, v = dy / r;
    const d = Math.hypot(u, v), rho = d * r;
    const l = d < 1e-6 ? 0 : (-u * 0.75 - v * 0.75) / d; // light from the top-left: +1 faces it
    let c;
    if (rho > r - 1.9) c = l > 0.35 ? C.rimHi : l > -0.15 ? C.rim : l > -0.6 ? C.rimMid : C.rimLo;
    else if (rho > r - 2.7) c = C.groove;
    else if (back) {
      c = l > 0.4 ? '#76503a' : C.lining;
      if (rho > r - 3.6 && l < -0.3) c = C.liningLo;
      if (Math.abs(dy) < 1.3) c = dy < -0.2 ? C.strapHi : dy > 0.4 ? C.strapLo : C.strap; // grip strap across the middle
    } else {
      const bossR = r * 0.36;
      if (rho < bossR) c = l > 0.35 ? C.bossHi : l > -0.35 ? C.boss : C.bossLo;
      else if (rho < bossR + 0.9 && l < 0) c = C.bossLo;
      else if (rho > bossR && (Math.abs(dx) < 0.55 || Math.abs(dy) < 0.55)) c = C.spoke;
      else if (rho > r - 4 && l > 0.3) c = C.fieldLo;
      else if (rho > r - 4 && l < -0.3) c = C.fieldHi;
      else c = C.field;
    }
    over.push([x, y, c]);
  }
  if (back) {
    // two bronze rivets on the strap
    if (rx > 3) over.push([Math.floor(cx - rx * 0.45), Math.floor(cy), C.rivet], [Math.floor(cx + rx * 0.45), Math.floor(cy), C.rivet]);
  } else if (rx > 3) {
    // the ruby in the centre of the boss: a small plus
    const px = Math.floor(cx), py = Math.floor(cy), big = r > 9;
    const pts = big ? [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]] : [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]];
    for (const [ox, oy] of pts) over.push([px + ox, py + oy, C.ruby]);
    over.push([px - 1, py - (big ? 1 : 0), C.rubyHi]);
  }
}

export default {
  id: 'gilded-aegis',
  icon: (() => {
    const g = iconGrid(), over = [];
    shield(g, over, 12, 12, 10.5, 1, false);
    return bake(g, over, GOLD);
  })(),
};
