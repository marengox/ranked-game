// Placeholder item icons, hand-drawn: one small glyph per slot, shaded in the item's rarity colour. Used for an item whose
// art has not landed yet, so every item still reads as "a piece for that slot" with its rarity. Pure (no DOM).
// A glyph's rows hold the fill only: L light, M base, D shadow, B brown (hilt), . empty. icon() adds the ink outline.
import { K, strBake, rgba } from '../../pixel/engine.js';

export const ICON = 24;

const GLYPHS = {
  head: [
    '...LLLLLLL...',
    '..LLLMMMMMD..',
    '.LLMMMMMMMMD.',
    '.LMMMMMMMMMD.',
    '.LMMMMMMMMMD.',
    '.LDDDDDDDDDD.',
    '.LMMMMMMMMMD.',
    '.LMM.....MMD.',
    '.LMD.....DMD.',
    '..DD.....DD..',
  ],
  hair: [
    '....LL..LL....',
    '...LLLLLLLL...',
    '..LLLMMMMLMD..',
    '.LLMMMMMMMMMD.',
    '.LMMMMMMMMMMD.',
    '.LMMMD..MMMMD.',
    'LMMMD....MMMDD',
    'LMMD......MMDD',
    '.MD........MD.',
  ],
  face: [
    '.LLLLLLLLLL.',
    'LLMMMMMMMMMD',
    'LMMMMMMMMMMD',
    'LM..DMMD..MD',
    'LMM..MM..MMD',
    '.MMMMMMMMMD.',
    '..MMMMMMMD..',
    '...MMDDMD...',
    '....DDDD....',
  ],
  torso: [
    'LLLL..LL..LLLL',
    'LLLLLLLLLLLLLD',
    'LLMMMMMMMMMMDD',
    'LMMMMMMMMMMMDD',
    '.MMMMMMMMMMMD.',
    '..MMMMMMMMMD..',
    '..MMMMMMMMMD..',
    '..MMMMMMMMDD..',
    '..MMMMMMMDDD..',
  ],
  belt: [
    'LLLLLLLLLLLLLL',
    'MMMMMLLLLMMMMD',
    'MMMMLMMMMLMMMD',
    'MMMMLMLLMLMMMD',
    'MMMMLMMMMLMMMD',
    'DDDDDLLLLDDDDD',
  ],
  legs: [
    'LLLLLLLLLLLL',
    'LMMMMMMMMMMD',
    'LMMMMMMMMMMD',
    'LMMMMMMMMMMD',
    'LMMMM..MMMMD',
    'LMMMM..MMMMD',
    'LMMMD..MMMMD',
    'LMMMD..MMMMD',
    'LMMDD..MMDDD',
    'DDDD....DDDD',
  ],
  feet: [
    '.LLLL.......',
    '.LMMD.......',
    '.LMMD.......',
    '.LMMD.......',
    '.LMMDD......',
    '.LMMMMDDD...',
    'LMMMMMMMMDD.',
    'LMMMMMMMMMDD',
    'DDDDDDDDDDDD',
  ],
  mainHand: [
    '.....L.....',
    '....LMD....',
    '....LMD....',
    '....LMD....',
    '....LMD....',
    '....LMD....',
    '....LMD....',
    '..LLLLLDD..',
    '....BBD....',
    '....BBD....',
    '...DBBDD...',
  ],
  offHand: [
    'LLLLLLLLLLLL',
    'LMMMMMLMMMMD',
    'LMMMMMLMMMMD',
    'LMMMLLLLMMMD',
    'LMMMMMLMMMMD',
    'LMMMMMLMMMMD',
    '.MMMMMMMMMD.',
    '..MMMMMMMD..',
    '...MMMMMD...',
    '....DDDD....',
  ],
  back: [
    '..LLLLLLLL..',
    '.LLMMMMMMMD.',
    '.LMMMMMMMMD.',
    'LLMMMMMMMMMD',
    'LMMMMMMMMMMD',
    'LMMMMMMMMMMD',
    'LMMMMMMMMMMD',
    'MMMMMMMMMMMD',
    'MD.MMD.MMD.D',
  ],
  aura: [
    '.....L......',
    '.....L......',
    '....LML.....',
    '....LML..L..',
    'LLLLLMMMLLLD',
    '....LMD.....',
    '.L..LMD.....',
    '.....MD.....',
    '.....D......',
  ],
};
export const GLYPH_SLOTS = Object.keys(GLYPHS);

const mix = (hex, to, k) => {
  const [r, g, b] = rgba(hex), [r2, g2, b2] = rgba(to);
  const c = (a, z) => Math.round(a + (z - a) * k).toString(16).padStart(2, '0');
  return `#${c(r, r2)}${c(g, g2)}${c(b, b2)}`;
};

// glyph(slot, color) -> baked 24x24: the slot's glyph in a rarity colour (light / base / shadow ramp) with an ink outline.
export function glyph(slot, color = '#9d9d9d') {
  const rows = GLYPHS[slot] ?? GLYPHS.torso;
  const pal = { L: mix(color, '#ffffff', 0.45), M: color, D: mix(color, '#000000', 0.45), B: '#8a5a34' };
  const fill = strBake(rows, pal);
  const col = new Array(ICON * ICON).fill(null);
  const ox = Math.floor((ICON - fill.w) / 2), oy = Math.floor((ICON - fill.h) / 2);
  for (let y = 0; y < fill.h; y++) for (let x = 0; x < fill.w; x++) col[(y + oy) * ICON + x + ox] = fill.col[y * fill.w + x];
  const solid = (x, y) => x >= 0 && y >= 0 && x < ICON && y < ICON && col[y * ICON + x];
  const ink = [];
  for (let y = 0; y < ICON; y++) for (let x = 0; x < ICON; x++) if (!col[y * ICON + x] && (solid(x, y - 1) || solid(x - 1, y) || solid(x + 1, y) || solid(x, y + 1))) ink.push(y * ICON + x);
  for (const i of ink) col[i] = K;
  return { w: ICON, h: ICON, col };
}

// silhouette(baked, color) -> the same shape in one flat colour (a locked item).
export const silhouette = (b, color = '#120e1a') => ({ w: b.w, h: b.h, col: b.col.map((c) => (c ? color : null)) });
