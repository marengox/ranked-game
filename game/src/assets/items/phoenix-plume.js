// Phoenix Plume (aura, epic): the aura the scene draws and the 24x24 inventory icon.
import { iconGrid, bake, fill, line } from './lib/kit.js';

const RAMPS = {
  fireO: ['#ffb060', '#f0501a', '#c83410', '#8a1c08', '#2a0602'],  // outer red-orange
  fireM: ['#fff0a0', '#ffc23a', '#ff8a1f', '#d0480e', '#3a0c04'],  // gold
  fireI: ['#ffffff', '#fff4b0', '#ffd860', '#ffb02e', '#a85a10'],  // white-hot core
  quill: ['#fff6e0', '#e4cca6', '#b89a70', '#7a5e3c', '#241608'],
};

export default {
  id: 'phoenix-plume',
  aura: { kind: 'rising', particle: ['ember', 'feather'], colors: ['#ff3a0a', '#ff7a14', '#ffb02e', '#ffe27a', '#ff5a1e'], density: 1, size: 1.2 },
  icon: (() => {
    const g = iconGrid(), over = [];
    // a long curved feather: outer red, a gold vane, a white-hot centre, a quill down the spine
    const spine = [[3, 21], [6, 15], [10, 10], [14, 6], [19, 3]];
    const vane = (r) => (x, y) => { let best = 99; for (let t = 0; t <= 1; t += 0.05) { const i = Math.min(3, Math.floor(t * 4)), f = t * 4 - i, px = spine[i][0] + (spine[i + 1][0] - spine[i][0]) * f, py = spine[i][1] + (spine[i + 1][1] - spine[i][1]) * f; best = Math.min(best, Math.hypot(x - px, y - py)); } const t = Math.max(0, Math.min(1, ((x - 3) / 16))); return best <= r * Math.sin(Math.PI * Math.min(1, 0.18 + t * 0.95)) + 0.2; };
    fill(g, 'fireO', vane(5.4));
    fill(g, 'fireM', vane(3.6));
    fill(g, 'fireI', vane(1.8));
    // barbs: notches cut into the outer vane's lower edge, and a flick at the tip
    for (const [x, y] of [[9, 16], [12, 14], [14, 11], [16, 9]]) g.m[y * g.w + x] = 0;
    line(g, 'quill', 2, 22, 7, 16); line(g, 'quill', 7, 16, 11, 11);
    // embers drifting up from the quill
    fill(g, 'fireM', (x, y) => (x === 2.5 || x === 3.5) && (y === 17.5 || y === 18.5));
    fill(g, 'fireO', (x, y) => (x === 21.5 || x === 22.5) && (y === 10.5 || y === 11.5));
    fill(g, 'fireM', (x, y) => (x === 19.5 || x === 20.5) && (y === 15.5 || y === 16.5));
    return bake(g, over, RAMPS);
  })(),
};
