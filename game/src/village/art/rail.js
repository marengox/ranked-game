// Nitocris's field rail with the red clover spray in front of the lower rail.
import { sculpt, hash } from '../../home/art/lib/furniture-b.js';

const umber = '#623039', bark = '#814335', oak = '#a95e37', bright = '#e2944f';

export function fieldRail(add) {
  const rail = sculpt(0, 0, -7, 128, 39, 9);
  const b = rail.box;
  for (const y of [10, 26]) {
    b(0, y, 0, 128, y+6, 6, bark);
    b(0, y+1, 3, 128, y+6, 7, oak);
    b(0, y+5, 3, 128, y+7, 6, bright);
    for (const x of [12, 44, 78, 101]) b(x, y+1, 6, x+6+(x%7), y+2, 7, bark);
  }
  for (const x of [54, 117]) {
    b(x, 0, -5, x+10, 36, 8, umber);
    b(x+1, 6, -4, x+9, 36, 9, oak);
    b(x, 0, -5, x+10, 8, 9, '#766053');
    b(x, 34, -6, x+10, 37, 9, bark);
    b(x+1, 37, -5, x+9, 39, 8, bright);
    b(x+2, 17, 8, x+4, 25, 9, bark);
    for (const y of [12, 28]) b(x+4, y, 8, x+7, y+3, 9, umber);
  }
  add(rail, [64, 0, 0]);
  const flowers = sculpt(-18, 0, -11, 19, 28, 12);
  clover(flowers.box);
  add(flowers, [-30, 0, -6]);
}

function clover(b) {
  for (let i = 0; i<13; i++) {
    const x = Math.floor(hash(i, 17)*31)-15, z = Math.floor(hash(i, 3)*16)-8;
    const h = Math.floor(hash(i, 7)*9)+5;
    b(x-2, 0, z-1, x+2, h, z+3, ['#3f733a', '#537637', '#789638'][i%3]);
    b(x-1, h-3, z, x+2, h+2, z+2, i%2?'#92b64c':'#bec658');
  }
  for (let i = 0; i<6; i++) {
    const x = i*5-12, z = [1, -6, -1, 5, 2, -3][i], y = [10, 16, 22, 12, 13, 18][i];
    b(x, 4, z, x+2, y+1, z+2, '#587d3b');
    b(x-2, y-5, z, x, y-3, z+2, '#a3b54b');
    b(x-2, y-1, z-1, x+3, y+3, z+3, i%3?'#ff724d':'#e13f39');
    b(x-1, y, z-2, x+2, y+2, z+4, '#ffbf37');
    b(x-1, y+3, z, x+2, y+4, z+2, '#ffad79');
  }
}
