import { sculpt, assemble } from '../../../home/art/lib/furniture-b.js';

export function build(cells = 2) {
  if (cells !== 1 && cells !== 2) throw new RangeError('Handrail spans 1 or 2 cells');
  const n = 16 * cells - 4;
  const s = sculpt(2, 18, -n, 8, 22, n);

  // Tuck the underside and crown in from the broad shoulders of the grip.
  s.box(3, 18, -n, 7, 19, n, '#81452f');
  s.box(2, 19, -n, 8, 21, n, '#b46b3d');
  s.box(3, 21, -n, 7, 22, n, '#dc9958');

  // A single polished streak along the edge nearest the walker.
  s.box(3, 21, 4 - n, 4, 22, 3 * cells, '#f5c477');

  return assemble([0, 0], { detail: { s } });
}

export default { id: 'rail', build };
