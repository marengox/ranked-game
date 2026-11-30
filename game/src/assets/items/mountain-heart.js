// Heart of the Mountain (aura, legendary, volcano season winner): the aura the scene draws and the 24x24 inventory icon.
import { iconGrid, bake, fill, E } from './lib/kit.js';
import { heart } from './lib/art-legendary.js';

const RAMPS = {
  rock: ['#8a6e76', '#5e4a56', '#463642', '#2e222e', '#0c070d'],
  rock2: ['#8a6e76', '#5e4a56', '#463642', '#2e222e', '#0c070d'],
  rock3: ['#8a6e76', '#5e4a56', '#463642', '#2e222e', '#0c070d'],
  magma: ['#fff6b0', '#ffc23a', '#ff8a1f', '#d0480e', '#3a0c04'],
  chunk: ['#a0828a', '#6e5662', '#54404c', '#3a2c38', '#0c070d'],
};

export default {
  id: 'mountain-heart',
  aura: {
    kind: 'orbit',
    particle: 'rock',
    // molten rock: bright magma, glowing orange, deep red where it crusts over
    colors: ['#ffe27a', '#ffb02a', '#ff6a1a', '#ffe27a', '#ff4a10', '#4a3644'],
    density: 1,
    size: 1.3, // chunky enough to read against the volcano's embers
  },
  icon: (() => {
    const g = iconGrid();
    const H = heart(12, 10.6, 13.6);
    fill(g, 'rock', H.left); fill(g, 'rock2', H.right); fill(g, 'rock2', H.lowL); fill(g, 'rock3', H.lowR);
    // three chunks of rock in orbit, each with a hot underside
    const chunks = [[3.3, 17.8], [20.8, 15.8], [17.6, 2.8]];
    for (const [cx, cy] of chunks) fill(g, 'chunk', E(cx, cy, 2.1, 1.9));
    // lava in the cracks (single pixels, set after shading): a main fissure down the heart and two forks
    const L = '#ffd24a', M = '#ff8a1f', D = '#d0480e';
    const over = [
      [12, 6, M], [12, 7, L], [11, 8, L], [11, 9, M], [12, 10, L], [12, 11, L], [13, 12, M], [13, 13, L], [12, 14, L], [12, 15, M], [12, 16, D],
      [10, 11, M], [9, 12, L], [8, 12, M], [15, 9, M], [16, 9, L], [17, 10, M], [14, 15, M], [15, 15, D],
      [2, 18, '#ff8a1f'], [3, 19, '#ffc23a'], [20, 17, '#ff8a1f'], [21, 17, '#ffc23a'], [17, 4, '#ffc23a'], [18, 4, '#ff8a1f'],
    ];
    return bake(g, over, RAMPS);
  })(),
};
