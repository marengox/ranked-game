import { sculpt, assemble } from '../../../home/art/lib/furniture-b.js';

export function build() {
  const s = sculpt(1, 3, -5, 10, 27, 5);
  const chestnut = '#81452f', honey = '#b46b3d';

  // A single brass stud catches the light on the outer face of the iron shoe.
  s.box(1, 3, -5, 9, 7, 5, '#273549');
  s.box(9, 4, -1, 10, 5, 1, '#c38233');
  s.box(9, 5, -1, 10, 6, 1, '#ffcb64');

  // Keep both rail seats flush with the timber, including its rubbed edge.
  s.box(2, 7, -4, 8, 24, 4, chestnut);
  s.box(7, 7, -4, 8, 24, -3, honey);
  s.box(2, 7, 3, 3, 24, 4, '#51302a');

  s.box(1, 24, -5, 10, 26, 5, honey);
  s.box(2, 26, -4, 9, 27, 4, '#dc9958');

  return assemble([0, 0], { detail: { s } });
}

export default { id: 'upright', build };
