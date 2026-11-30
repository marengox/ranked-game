// Lich's Phylactery (off hand, epic): the 24x24 inventory icon.
import { iconGrid, bake } from './lib/kit.js';
import { PAL, stamp, paint } from './lib/art-boss-a.js';

// deep emerald liquid, so the pale skull floating in it is the brightest thing in the jar
const GREEN = ['#58f0a8', '#1c9c62', '#137a4e', '#0b5236', '#03180f'];

const RAMPS = { glass: PAL.lichGlass, soul: GREEN, bone: PAL.lichBone, robe: PAL.lichRobe };

const MAP = { G: 'glass', L: 'soul', B: 'bone', R: 'robe', b: 'bone2' };

// 16 x 19: the same jar, bigger, for the icon
const BIG = [
  '....b..bb..b....',
  '....BBBBBBBB....',
  '....BBBBBBBB....',
  '....RRRRRRRR....',
  '.....GGGGGG.....',
  '.....GGGGGG.....',
  '...GGGGGGGGGG...',
  '..GGLLLLLLLLGG..',
  '.GGLLLLLLLLLLGG.',
  '.GGLLLLLLLLLLGG.',
  'GGLLLLLLLLLLLLGG',
  'GGLLLLLLLLLLLLGG',
  'GGLLLLLLLLLLLLGG',
  'GGLLLLLLLLLLLLGG',
  'GGLLLLLLLLLLLLGG',
  '.GGLLLLLLLLLLGG.',
  '..GGLLLLLLLLGG..',
  '...GGGGGGGGGG...',
  '....BBBBBBBB....',
];

const SOUL_BIG = [
  '', '', '', '', '', '', '', '', '',
  '.....wwwwww.....',
  '....wwwwwwww....',
  '....wddwwddw....',
  '....wddwwddw....',
  '....wwwddwww....',
  '.....wvwwvw.....',
  '......wvvw......',
];

const COL = { w: '#f8fff8', d: '#04200f', v: '#7fdcaa', h: '#ffffff' };

function jar(g, over, ox, oy, rows, soul) {
  stamp(g, rows, ox, oy, MAP);
  paint(over, soul, ox, oy, COL);
  // a soft glow around the skull: the liquid next to it is lit
  const lit = new Set();
  soul.forEach((row, y) => [...row].forEach((c, x) => { if (c !== '.') lit.add((ox + x) + ',' + (oy + y)); }));
  const seen = new Set();
  for (const key of lit) {
    const [x, y] = key.split(',').map(Number);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const X = x + dx, Y = y + dy, kk = X + ',' + Y;
      if (!lit.has(kk) && !seen.has(kk) && g.m[Y * g.w + X] === 'L') { seen.add(kk); over.push([X, Y, '#38d890']); }
    }
  }
}

export default {
  id: 'lich-phylactery',
  icon: (() => {
    const g = iconGrid(), over = [];
    jar(g, over, 4, 3, BIG, SOUL_BIG);
    over.push([5, 12, '#ffffff'], [5, 13, '#ffffff'], [6, 14, '#d8ffe8']);
    return bake(g, over, RAMPS);
  })(),
};
