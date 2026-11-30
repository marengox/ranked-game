// Floor style: stone tiles. Flagstones in a running bond (16 x 16, every other row shifted by half a stone), dark grout,
// cool greys so the stones read one by one, a lit top-left edge and a shaded bottom-right edge on each. Carries its own
// ramps. Art: home-art-furniture-a.
import { floorStyle } from '../lib/furniture-a.js';

const STONES = ['a', 'b', 'c', 'd', 'e', 'f'];

export default floorStyle('floor-stone-tiles',
  { a: '#8e8aa2', b: '#827e96', c: '#9692aa', d: '#8a869e', e: '#9a96ae', f: '#7e7a92', lit: '#aaa6bf', dim: '#6c687f', grout: '#45415a' },
  (x, z) => {
    const row = z >> 4, lz = z & 15, sx = (x + (row ? 8 : 0)) & 31, col = sx >> 4, lx = sx & 15;
    if (lz === 0 || lx === 0) return ['grout', 1];
    if (lz === 1 || lx === 1) return ['lit', 0];
    if (lz === 15 || lx === 15) return ['dim', 0];
    return [STONES[(row * 2 + col + row) % STONES.length], 0];
  });
