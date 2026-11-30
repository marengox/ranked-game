// Small HUD sprites, baked once (pure: no DOM): rank gems, crown, flame, the season badges (badges.js) and hand-drawn pictograms,
// all in the same style (1-px ink outline, light from the top-left).
import { K, strBake, recolor } from '../../pixel/engine.js';
import { BADGES } from './badges.js';

const GEM_ROWS = ['...kkkkkk...', '..kHLLmmmdk.', '.kHLLLmmmmdk', 'kLLLmmmmmddk', 'kLLmmmmmmddk', 'kLmmmmmmdddk', '.kmmmmmdddk.', '..kmmmdddk..', '...kmmddk...', '....kddk....', '.....kk.....'];
const GEM_PAL = [['#d9b48a', '#9a6a3e', '#5c3a1c'], ['#e0dad2', '#9a948c', '#5a554f'], ['#ffc28c', '#c86c34', '#8a4220'], ['#ffffff', '#c6cdda', '#7f8aa0'], ['#ffe28c', '#f2b632', '#b97b12'], ['#ccfff4', '#4fd6c0', '#1f8f86'], ['#d8edff', '#6fb3ff', '#2e62d9'], ['#ffc4ba', '#ff5a4a', '#a81d2a']];

// Rank colours, Wood .. Challenger (index = rank; 0 = Wood, a warm brown below Iron's grey)
export const TIER = ['#a0703f', '#a8a39c', '#d8925a', '#cfd6e2', '#f2b632', '#4fd6c0', '#6fb3ff', '#ff5a4a'];
export const gem = (rank) => strBake(GEM_ROWS, { k: K, H: '#ffffff', L: GEM_PAL[rank][0], m: GEM_PAL[rank][1], d: GEM_PAL[rank][2] });
const CROWN = () => strBake(['.k...k...k.', 'kyk.kyk.kyk', 'kyykyyykyyk', 'kyyyyryyyyk', 'kyryyyyyryk', 'kYYYYYYYYYk', 'kkkkkkkkkkk'], { k: K, y: '#ffd34d', Y: '#c28a1e', r: '#e8443a' });
export const flame = () => strBake(['....y....', '...yy....', '...yoy...', '..yooy...', '..yoroy..', '.yorrroy.', '.yorRrroy', 'yorRRRroy', 'yorRRRroy', '.yorrroy.', '..yyyyy..'], { y: '#c2410c', o: '#f97316', r: '#fbbf24', R: '#fff3b0' });

// crown(theme?): gold; the Frozen peak variant recolours it to ice.
export const crown = (theme) => (theme === 'glacier' ? recolor(CROWN(), { '#ffd34d': '#bff6ff', '#c28a1e': '#4aa4d8', '#e8443a': '#ffffff' }) : CROWN());

// badge(rank, theme): the season theme's rank emblem, rank 0..7 (Wood .. Challenger). Sizes differ per theme (11-12 x 12-14 px).
// Wood (0), the starting rank, has no drawn emblem in any theme: it shows its gem. Iron .. Challenger are the seven drawn badges.
export const badge = (rank, theme = 'haunted') => (rank === 0 ? gem(0) : (BADGES[theme] ?? BADGES.haunted)[rank - 1]);

// ---- hand-drawn pictograms. Rows hold the fill only; `icon` pads one pixel and draws the ink outline.
function icon(rows, pal) {
  const f = strBake(rows, pal), w = f.w + 2, h = f.h + 2, col = new Array(w * h).fill(null);
  for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) col[(y + 1) * w + x + 1] = f.col[y * f.w + x];
  const solid = (x, y) => x >= 0 && y >= 0 && x < w && y < h && col[y * w + x];
  const ink = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!col[y * w + x] && (solid(x, y - 1) || solid(x - 1, y) || solid(x + 1, y) || solid(x, y + 1))) ink.push(y * w + x);
  for (const i of ink) col[i] = K;
  return { w, h, col };
}

// Heart (HP pip): full and empty
const HEART = ['.RRR.rrr.', 'RWRRrrrrd', 'RRRrrrrrd', 'RRrrrrrrd', '.Rrrrrrd.', '..rrrrd..', '...rrd...', '....d....'];
export const heart = () => icon(HEART, { R: '#ff9a8a', W: '#ffffff', r: '#e8443a', d: '#a81d2a' });
export const heartEmpty = () => icon(HEART, { R: '#7a7292', W: '#8a82a6', r: '#554d6e', d: '#38314e' });

// Sword (damage): blade up, gold crossguard, leather grip
export const sword = () => icon(['...LL...', '..LLmd..', '..LLmd..', '..LLmd..', '..LLmd..', '..LLmd..', '..LLmd..', '..LLmd..', '..LLmd..', 'yyyyyyyy', 'yYYYYYYd', '..bbbd..', '..bbbd..', '..yYYd..'], { L: '#ffffff', m: '#c6cdda', d: '#7f8aa0', y: '#f2c94c', Y: '#c48c24', b: '#86583a' });

// Shield (defence): heater shield with a gold cross
export const shield = () => icon(['LLLLymmmm', 'LLLLymmmm', 'yyyyyyyyy', 'LLLLymmmm', 'LLLLymmmd', 'LLLLymmmd', '.LLLymmd.', '.LLLymmd.', '..LLymd..', '...LmD...', '....d....'], { L: '#8fb4ff', m: '#4469ba', d: '#233a6e', D: '#233a6e', y: '#f2c94c' });

// Scroll (log / quest): rolled parchment with ink lines
export const scroll = () => icon(['RRRRRRRRRR', '.PPPPPPPP.', '.PnnnnnnP.', '.PPPPPPPP.', '.PnnnnPPP.', '.PPPPPPPP.', '.PnnnnnnP.', '.pppppppp.', 'RRRRRRRRRR'], { R: '#b8864a', P: '#efe2c4', p: '#d8c69e', n: '#5a3a1c' });

// Star (bonus / MVP)
export const star = () => icon(['.....Y.....', '....yyy....', '....yyy....', 'yyyyyyyyyyy', '.yyyyyyyyy.', '..yyyyyyy..', '..yyyyyyd..', '.yyyyyyydd.', '.yyy...ddy.', 'yy.......yy'], { Y: '#fff6b8', y: '#f2c94c', d: '#c48c24' });

// Skull (defeat / zero week)
export const skull = () => icon(['..LLLLLL..', '.LLLLLLLL.', 'LLLLLLLLLm', 'LLnnLLnnLm', 'LLnnLLnnLm', 'LLLLnnLLLm', '.LLLLLLLm.', '..LnLnLm..', '..LLLLLm..'], { L: '#fffaf0', m: '#b09c74', n: '#2a1424' });

// Arrows (rank LP up / down)
export const arrowUp = () => icon(['....g....', '...ggg...', '..ggggg..', '.ggggggG.', 'ggggggggG', '...ggG...', '...ggG...', '...ggG...', '...ggG...'], { g: '#5ee08a', G: '#2e9a58' });
export const arrowDown = () => icon(['...rrR...', '...rrR...', '...rrR...', '...rrR...', 'rrrrrrrrR', '.rrrrrrR.', '..rrrrR..', '...rrR...', '....R....'], { r: '#ff6a5a', R: '#b4281c' });

// Everything by name, for the asset gallery. Rank-indexed entries are listed in RANK_ICONS.
export const ICONS = { heart, heartEmpty, sword, shield, scroll, star, skull, arrowUp, arrowDown, crown, flame };
export const RANK_ICONS = { gem, badge };
