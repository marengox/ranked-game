import { sculpt, assemble } from '../../../home/art/lib/furniture-b.js';

export function build() {
  const s = sculpt(1, 3, -6, 12, 35, 6);
  const chestnut = '#81452f', honey = '#b46b3d', edge = '#dc9958';
  const iron = '#273549', brass = '#c38233', gold = '#ffcb64';
  const petrol = '#17676b', enamel = '#319998';

  // Iron shoe and a hewn upright, left flush for the rail ends.
  s.box(1, 3, -5, 9, 8, 5, iron);
  s.box(4, 5, -5, 6, 7, 5, brass);
  s.box(2, 8, -4, 8, 24, 4, honey);
  s.box(7, 8, -4, 8, 24, 4, chestnut);
  s.box(2, 10, -4, 3, 22, 4, edge);

  // Clipped eaves with a gilded lozenge on each approach.
  for (const [bottom, top, color] of [[24, 25, brass], [25, 30, petrol]]) {
    s.box(1, bottom, -4, 12, top, 4, color);
    s.box(3, bottom, -6, 10, top, 6, color);
  }
  for (const z of [-6, 5]) {
    s.box(6, 26, z, 7, 29, z + 1, gold);
    s.box(5, 27, z, 8, 28, z + 1, gold);
  }

  // Stepped enamel shoulders and a brass button.
  s.box(2, 30, -3, 11, 32, 3, enamel);
  s.box(4, 30, -5, 9, 32, 5, enamel);
  s.box(4, 32, -3, 9, 34, 3, brass);
  s.box(5, 34, -2, 8, 35, 2, gold);

  return assemble([0, 0], { detail: { s } });
}

export default { id: 'newel', build };
