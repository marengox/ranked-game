import { sculpt, assemble } from '../../../home/art/lib/furniture-b.js';

export function build() {
  const s = sculpt(0, -8, -16, 10, 3, 16);
  const shadow = '#51302a', chestnut = '#81452f', honey = '#b46b3d', fresh = '#dc9958';

  // Recess the foot and round the worn outer edge back one voxel.
  s.box(0, -8, -16, 9, -6, 16, shadow);
  s.box(0, -6, -16, 10, 2, 16, chestnut);
  s.box(0, 2, -16, 9, 3, 16, honey);
  s.box(9, 1, -16, 10, 2, 16, fresh);

  // Two short grain marks on the outboard face, clear of the joins.
  s.box(9, -1, -12, 10, 0, -4, honey);
  s.box(9, -4, 4, 10, -3, 9, shadow);

  return assemble([0, 0], { detail: { s } });
}

export default { id: 'sill', build };
