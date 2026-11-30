// Rimeguard Helm (head, rare): the 24x24 inventory icon.
import { iconGrid, bake, fill, R, E, P, SQ, AND, OR, above } from './lib/kit.js';
import { RIME } from './lib/art-sets-cold.js';

export default {
  id: 'rimeguard-helm',
  icon: (() => {
    // front view: a rounded steel helm with an open dark face, a fur brow band and fur ear tufts, a mail collar, frost horns
    const g = iconGrid();
    fill(g, 'frost', OR(P([[2, 2.5], [7.2, 8.4], [3.4, 11]]), P([[22, 2.5], [16.8, 8.4], [20.6, 11]])));
    fill(g, 'mail', R(5.4, 17.6, 18.6, 21.8));
    fill(g, 'steel', OR(AND(E(12, 11.4, 8.6, 8.2), above(18.4)), R(3.4, 12, 20.6, 18.4)));
    fill(g, 'dark', SQ(12, 15.6, 3.7, 4.2, 3));
    fill(g, 'fur2', AND(E(12, 11.2, 9.1, 2.3), (x, y) => y > 9));
    fill(g, 'fur', OR(R(2.6, 13.6, 5.6, 17.4), R(18.4, 13.6, 21.4, 17.4)));
    fill(g, 'frost2', R(11, 4.4, 13, 6.4));
    const ov = [[11, 4, '#ffffff'], [8, 7, '#ffffff'], [3, 4, '#ffffff'], [21, 4, '#ffffff']];
    for (let x = 6; x < 19; x += 4) ov.push([x, 19, RIME.mail[0]]);
    return bake(g, ov, { ...RIME, dark: ['#2a3c5c', '#16243e', '#16243e', '#0e1628', '#070c18'] });
  })(),
};
