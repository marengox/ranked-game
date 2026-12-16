import { sculpt, assemble } from '../../../home/art/lib/furniture-b.js';

export function build() {
  const s = sculpt(-14, 0, -4, 14, 105, 4);
  const { box } = s;
  const iron = '#273549', salt = '#beb6a5', teal = '#216566', jade = '#39928a';
  const brass = '#cf8039', gold = '#f9bb50', flax = '#f7dda1', red = '#d94735';

  // Iron boot, painted socket and a tide scale facing the quay.
  box(-8, 0, -4, 0, 3, 4, iron);
  box(-7, 3, -3, -1, 12, 3, teal);
  box(-7, 12, -3, -1, 14, 3, brass);
  box(-6, 14, -2, -2, 48, 2, jade);
  for (const y of [19, 29, 39]) {
    box(-6, y, 1, -2, y + 2, 2, flax);
    box(-6, y + 5, 1, -4, y + 6, 2, flax);
  }
  box(-6, 48, -2, -2, 78, 2, salt);
  box(-7, 48, -3, -1, 51, 3, brass);
  box(-6, 53, -2, -2, 55, 2, gold);

  // Short iron arm and a brass hanger over the honey-glass lamp.
  box(-13, 78, -2, -2, 80, 2, iron);
  box(-12, 76, -1, -9, 78, 1, brass);
  box(-14, 74, -3, -7, 76, 3, iron);
  box(-13, 67, -2, -8, 74, 2, gold);
  box(-12, 68, -2, -9, 73, 2, '#fff3a1');
  box(-14, 65, -3, -7, 67, 3, iron);

  // Teal topmast with two bindings and a stepped brass finial.
  box(-6, 80, -2, -3, 101, 2, teal);
  for (const y of [88, 97]) box(-6, y, -2, -2, y + 2, 2, gold);
  box(-7, 101, -3, -2, 103, 3, brass);
  box(-6, 103, -2, -3, 105, 2, gold);

  // A flax stripe rides the crest; the hollow folds back before the split.
  box(-3, 88, -1, 0, 99, 1, red);
  box(0, 89, 0, 2, 100, 2, flax);
  box(2, 89, 0, 5, 100, 2, red);
  box(5, 88, -1, 7, 99, 1, '#b53330');
  box(7, 87, -1, 8, 98, 1, red);

  // Stagger the tips so the lower tail trails the upper one.
  box(8, 93, -1, 10, 98, 1, red);
  box(10, 94, -1, 12, 98, 1, red);
  box(12, 96, -1, 14, 99, 1, red);
  box(8, 87, -1, 10, 91, 1, red);
  box(10, 86, -1, 12, 89, 1, red);
  box(12, 86, -1, 13, 87, 1, red);

  return assemble([0, 0], { detail: { s } });
}

export default { id: 'pennant', build };
