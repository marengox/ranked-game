// Eye shapes and brows (face rows are in ../anatomy.js FACE; columns are x, 0 = the centre line).
// An eye is a small pattern of tokens for the LEFT eye (x > 0), columns running from the inner corner (next to the nose)
// outward, rows from the top; the right eye is its mirror image. Tokens: K lash / lid line, I iris, h highlight, p pupil,
// L heavy lid (skin in shade), . nothing. h and p swap sides on the right eye so the highlight is always on the viewer's left,
// as in the original art. Closed (the blink): the bottom row becomes a dark lid line, every other cell of the eye skin;
// the happy eye is already closed, so its blink is itself.
import { facePaint } from './surface.js';

export const LASH = '#1c1430', WHITE = '#ffffff';       // LASH is the default; a dark skin tone has its own (tone.lash)
const INNER = 3;   // the inner column of the left eye (x)
const EYES = {
  round: { top: 35, rows: ['KK', 'hp', 'II'] },                 // the original eye: 2 wide, 3 tall
  almond: { top: 35, rows: ['.KK', 'hpI', 'II.'] },             // slanted: the outer corner is higher
  wide: { top: 35, rows: ['KKK', 'hpI', 'III'] },               // big and open
  narrow: { top: 34, rows: ['KKK', 'hpI'] },                    // a slit: 3 wide, 2 tall
  sleepy: { top: 35, rows: ['LL', 'KK', 'II'] },                // half-lidded
  happy: { top: 35, rows: ['.K.', 'K.K'], closed: true },       // a smiling arch
};
export const EYE_IDS = Object.freeze(Object.keys(EYES));

// the cells of one eye as [x, y, token], for the left eye (s = 1) or the right (s = -1)
function cells(shape, s) {
  const e = EYES[shape], out = [];
  e.rows.forEach((row, ri) => [...row].forEach((tok, ci) => { if (tok !== '.') out.push([s * (INNER + ci), e.top - ri, tok]); }));
  if (s < 0) for (const r of new Set(out.map((c) => c[1]))) { // swap h and p in a row that has both
    const row = out.filter((c) => c[1] === r), h = row.find((c) => c[2] === 'h'), p = row.find((c) => c[2] === 'p');
    if (h && p) { h[2] = 'p'; p[2] = 'h'; }
  }
  return out;
}
// every [x, y] an eye shape covers (both eyes), for tests and for the eyewear
export const eyeCells = (shape) => [1, -1].flatMap((s) => cells(shape, s).map(([x, y]) => [x, y]));

export function paintEyes(g, shape, { iris, tone, closed }) {
  const e = EYES[shape];
  for (const s of [1, -1]) {
    const list = cells(shape, s), bottom = Math.min(...list.map((c) => c[1]));
    if (tone.rim) for (const x of new Set(list.map((c) => c[0]))) facePaint(g, x, bottom - 1, tone.rim);   // dark tones: a lighter lower lid
    for (const [x, y, tok] of list) {
      let mat;
      if (closed && !e.closed) mat = y === bottom ? tone.lash : tone.skin;
      else mat = { K: tone.lash, I: tone.irisLift(iris), h: WHITE, p: tone.lash, L: tone.lid }[tok];
      facePaint(g, x, y, mat);
    }
  }
}

// ---- brows: the left brow's cells [x, y] (the right one mirrors), in the hair's dark shade
const BROWS = {
  straight: [[2, 37], [3, 37], [4, 37]],
  arched: [[2, 36], [3, 37], [4, 37], [5, 36]],
  thick: [[2, 37], [3, 37], [4, 37], [2, 36], [3, 36], [4, 36]],
  thin: [[3, 37], [4, 37]],
  angled: [[2, 36], [3, 36], [4, 37], [5, 37]],
  bushy: [[2, 37], [3, 37], [4, 37], [5, 37], [3, 38], [4, 38], [3, 36], [4, 36]],
};
export const BROW_IDS = Object.freeze(Object.keys(BROWS));
export function paintBrows(g, style, color) {
  for (const [x, y] of BROWS[style]) { facePaint(g, x, y, color); facePaint(g, -x, y, color); }
}
export const browCells = (style) => BROWS[style].map(([x, y]) => [x, y]);
