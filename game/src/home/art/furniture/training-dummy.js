// Training dummy (floor 1x1): a wooden post on crossed feet, a burlap-sack torso with a rope belt, a stitched seam and
// a red-and-cream target on the chest, a crossbar for arms ending in straw-stuffed mitts, and a stitched sack head
// (button eyes, a dashed mouth) under a pointed straw hat. OWNER: home-art-furniture-b.
import { sculpt, assemble, Cyl, Ell, Rnd, PAL } from '../lib/furniture-b.js';

const W = PAL.wood, SACK = '#c9a46a', SACKD = '#a8844c', STRAW = '#e8c860';

function build() {
  const s = sculpt(0, 0, 0, 32, 64, 32);
  s.box(5, 0, 13, 27, 3, 19, W.md); s.box(13, 0, 5, 19, 3, 27, W.md);          // crossed feet
  s.box(5, 2, 13, 27, 3, 19, W.lt); s.box(13, 2, 5, 19, 3, 27, W.lt);
  s.box(14, 3, 14, 18, 40, 18, W.lt); s.paint((x, y, z, cur) => (cur === W.lt ? W.md : null), (x, y) => x > 16.5 && y < 40);
  s.box(3, 36, 14, 29, 39, 18, W.md); s.box(3, 38, 14, 29, 39, 18, W.lt);     // crossbar
  s.fill(SACK, Rnd(8, 22, 10, 24, 40, 22, 4.6));                                // torso sack
  s.paint((x, y, z, cur) => (cur === SACK ? SACKD : null), (x, y) => x > 20.5 || y < 24);
  s.paint((x, y, z, cur) => (cur === SACK || cur === SACKD ? '#8a6a3a' : null), (x, y) => y >= 27 && y < 29);              // rope belt
  s.paint((x, y, z, cur) => (cur === '#8a6a3a' && (x + y) % 4 === 0 ? '#6a4a28' : null), (x, y) => y >= 27 && y < 29);
  for (const x of [5, 27]) { s.fill(SACK, Ell(x, 37.5, 16, 3.4, 3.2, 3.4)); s.box(x - 1, 33, 15, x + 1, 35, 17, STRAW); s.box(x - 2, 34, 14, x + 2, 35, 18, STRAW); }   // mitts with straw
  s.box(10, 39, 14, 22, 40, 18, W.lt);                                         // shoulders
  s.fill(SACK, Rnd(10, 41, 11, 22, 53, 21, 3.6));                              // head sack
  s.paint((x, y, z, cur) => (cur === SACK ? SACKD : null), (x, y) => x > 19.5 && y > 41 && y < 54);
  s.box(11, 40, 12, 21, 42, 20, '#8a6a3a');                                    // the tie round the neck
  s.box(13, 40, 12, 15, 42, 20, '#a07a44');
  for (let i = 0; i < 5; i++) s.box(12 + i * 2, 39 + (i % 2), 11, 13 + i * 2, 41, 12, STRAW);
  // face and target are painted on the front-most voxel of each column
  const onFront = (x, y, c) => { const z = s.front(x, y); if (z >= 0) s.dot(x, y, z, c); };
  for (const x of [12, 13, 19, 20]) for (const y of [49, 50]) onFront(x, y, '#2a2018');            // button eyes
  for (const x of [12, 14, 16, 18, 20]) onFront(x, 44, '#4a3418');                                // dashed mouth
  for (const x of [13, 15, 17, 19]) onFront(x, 43, '#4a3418');
  for (let y = 24; y < 40; y++) for (let x = 6; x < 27; x++) {
    const r = Math.hypot(x - 15.5, y - 31.6);
    if (r < 6) onFront(x, y, r < 1.6 ? '#c0392b' : r < 3 ? '#f4ead0' : r < 4.6 ? '#c0392b' : '#f4ead0');
  }
  for (let y = 32; y < 36; y++) { onFront(15, y + 6, '#6a4a28'); }              // a seam above the target
  // pointed straw hat
  s.fill('#d8b050', Cyl('y', 16, 16, 9, 52.5, 54)); s.fill(STRAW, (x, y, z) => y >= 54 && y < 61 && (x - 16) ** 2 + (z - 16) ** 2 <= (5.4 * (1 - (y - 54) / 7)) ** 2);
  s.paint((x, y, z, cur) => (cur === '#d8b050' ? '#c49a40' : null), (x, y) => y < 54 && x > 18);
  return assemble([16, 16], { dummy: { s } });
}

export default { id: 'training-dummy', build };
