// Painting (wall 1x1): a gilded frame round a 22 x 18 voxel landscape at sunset: peach sky, a low sun, snow-capped
// far hills, green rolling hills with a cottage and a tree, a meadow with flowers. OWNER: home-art-furniture-b.
import { sculpt, assemble, hash, PAL } from '../lib/furniture-b.js';

const G = ['#e8b842', '#c48c24', '#8a5a10'];
const SKY = ['#5a78c8', '#6a88d2', '#7e98dc', '#98a8e0', '#b8b4e0', '#dcb8d0', '#f4c4b0', '#f8d098', '#fadc90'];   // top to the horizon

// the picture: pix(i, j) with i 0..21 left to right, j 0..17 bottom to top
const hill = (i) => 5 + Math.round(1.8 * Math.sin(i * 0.5 + 1.2) + 1.0 * Math.sin(i * 0.21));
const far = (i) => 8 + Math.round(2.8 * Math.abs(Math.sin(i * 0.37 + 0.4)) + 1.2 * Math.sin(i * 0.9));
const meadow = (i) => 3 + Math.round(0.8 * Math.sin(i * 0.7));
function pix(i, j) {
  const hb = hill(5);
  // cottage on the hill (left)
  if (i >= 3 && i <= 7 && j >= hb - 1 && j <= hb + 1) return j === hb && (i === 5) ? '#6a4228' : (j === hb + 1 && i === 4) ? '#ffd060' : '#efe0c0';
  if (j === hb + 2 && i >= 2 && i <= 8) return i === 2 || i === 8 ? null : '#b8483a';
  if (j === hb + 3 && i >= 4 && i <= 6) return '#b8483a';
  // tree on the right hill
  if (i >= 15 && i <= 17 && j >= hill(16) && j <= hill(16) + 2) return j === hill(16) + 2 || (j === hill(16) + 1 && i !== 16) ? (j === hill(16) + 2 && i === 16 ? '#5aa05a' : '#2f6e34') : i === 16 ? '#5e3a22' : null;
  if (i === 16 && j === hill(16) + 3) return '#2f6e34';
  if (j <= meadow(i)) {
    if (j <= 2 && hash(i, j, 9) > 0.86) return pickFlower(i);
    return j === meadow(i) ? '#4f9a46' : j >= 2 ? '#3f7e3c' : '#336a34';
  }
  if (j <= hill(i)) return j === hill(i) ? '#6ab45e' : '#4a8a52';
  const sun = Math.hypot(i - 14.5, j - 9.6);
  if (j <= far(i)) { const snow = j >= far(i) - 1 && far(i) >= 10; return snow ? '#ece8f6' : (i % 7 < 2 ? '#5a5690' : '#6e6aa6'); }
  if (sun <= 2.3) return '#fff4b0';
  if (sun <= 3.4) return '#ffe8a0';
  return SKY[Math.min(8, 17 - j)];
}
const pickFlower = (i) => (i % 2 ? '#f4e060' : '#f08aa8');

function build() {
  const s = sculpt(0, 0, 0, 32, 32, 6);
  // frame: 28 x 24, three rings, proud of the canvas
  s.box(2, 4, 0, 30, 28, 3, G[0]);
  s.box(3, 5, 0, 29, 27, 3, G[1]);
  s.box(4, 6, 0, 28, 26, 3, G[2]);
  s.box(2, 4, 2, 30, 5, 3, G[0]); s.box(2, 27, 2, 30, 28, 3, G[0]); s.box(2, 4, 2, 3, 28, 3, G[0]); s.box(29, 4, 2, 30, 28, 3, G[0]);
  s.box(5, 7, 2, 27, 25, 3, 0);                                       // the canvas sits one voxel below the frame
  s.box(5, 7, 0, 27, 25, 2, '#2a2230');
  for (let j = 0; j < 18; j++) for (let i = 0; i < 22; i++) { const c = pix(i, j); if (c) s.dot(5 + i, 7 + j, 1, c); }
  // a little plaque under the frame and the hanging cord ears
  s.box(13, 2, 0, 19, 4, 2, PAL.brass.md); s.box(14, 3, 1, 18, 4, 2, PAL.brass.lt);
  return assemble([16, 0], { painting: { s } });
}

export default { id: 'painting', build };
