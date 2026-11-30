// Extras: freckles, blush, a beauty mark, scars and earrings, painted on the skin's surface (flat; the earrings hang from
// the lobe in gold). Cells are [column, row]; "left" is the character's left (x > 0). Colours come from the skin tone.
import { facePaint, f } from './surface.js';

const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const FRECKLES = [[2, 32], [4, 32], [6, 32], [3, 30], [5, 30], [-3, 32], [-5, 32], [-1, 32], [-4, 30], [-6, 30], [3, 31], [-2, 31]];
const BLUSH = [4, 5, 6].flatMap((c) => [[c, 30], [c, 31], [-c, 30], [-c, 31]]);
const MARK = [[4, 29]];
const SCAR_CHEEK = [[-6, 33], [-5, 32], [-4, 31], [-3, 30]];
const SCAR_BROW = [[4, 36], [4, 37], [4, 38]];
const GOLD = 'gold';

export const EXTRA_IDS = Object.freeze(['freckles', 'blush', 'beauty-mark', 'scar-cheek', 'scar-brow', 'earring-left', 'earring-right']);

// the earring hangs below the lobe (rows 29..31 at x = +-10), with a stud on the lobe
function earring(g, s) {
  const fr = f();
  for (const [x, y] of [[11, 32], [10, 31], [10, 30], [10, 29]]) fr.dot(g, y === 29 ? '#fff6b8' : GOLD, s * x, y + 0.5, 0.5);
}

export function paintExtras(g, extras, tone) {
  const has = (e) => extras.includes(e);
  const dots = (cells, mat) => { for (const [c, r] of cells) facePaint(g, c, r, mat); };
  if (has('blush')) dots(BLUSH, tone.blush);
  if (has('freckles')) dots(FRECKLES, tone.freckle);
  if (has('beauty-mark')) dots(MARK, tone.mark);
  if (has('scar-cheek')) dots(SCAR_CHEEK, tone.scar);
  if (has('scar-brow')) dots(SCAR_BROW, tone.scar);
  if (has('earring-left')) earring(g, 1);
  if (has('earring-right')) earring(g, -1);
}
