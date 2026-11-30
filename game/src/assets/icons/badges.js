// Themed rank badges: one 12-px shield or emblem per rank (Iron .. Challenger, index = rank) in each season theme.
import { K, strBake } from '../../pixel/engine.js';

// Haunted tower: tombstone, candle, bat, skull, lantern, eye, crowned flame
const haunted = (() => {
    const BADGE_ROWS = [
      ['...kkkkkk...', '..kLLLLLmk..', '.kLLmmmmmmk.', '.kLmmkkmmdk.', '.kLmkkkkmdk.', '.kLmmkkmmdk.', '.kLmmkkmmdk.', '.kLmmmmmmdk.', '.kLmmmmmmdk.', '.kLgmmmmddk.', 'kkkkkkkkkkkk', '............'], // tombstone
      ['.....yy.....'.slice(0, 12), '....yoyy....', '....yooy....', '.....kk.....', '...kLmmdk...', '...kLmmdk...', '...kLmmdk...', '...kLmmdk...', '...kLmmdk...', '..kLLmmddk..', '.kkkkkkkkkk.', '............'], // candle
      ['k....kk....k', 'kk..kLLk..kk', 'kLkkkLLkkkLk', 'kLLLLLLLLLLk', 'kLmLmrLLrmLk', '.kmkmmLLmmk.', '..k.kmmmk.k.', '.....kkk....', '............', '............', '............', '............'].map((r) => r.slice(0, 12)), // bat
      ['...kkkkkk...', '..kLLLLLmk..', '.kLLLLLLmmk.', '.kLkkLLkkmk.', '.kLkkLLkkmk.', '.kLLLkkLLmk.', '..kLLLLLmk..', '..kmkLkLkk..', '...kkkkkk...', '............', '............', '............'], // skull
      ['....kkkk....', '...k....k...', '..kkkkkkkk..', '..kLwwwwmk..', '..kLwyywmk..', '..kLwyywmk..', '..kLwwyymk..', '..kLwwwwmk..', '..kkkkkkkk..', '...kmmmmk...', '....kkkk....', '............'], // lantern
      ['............', '...kkkkkk...', '.kkLLLLLLkk.', 'kLLLwwwwLLLk', 'kLLwwkkwwLLk', 'kLLwwkkwwLmk', '.kmmwwwwmmk.', '..kkmmmmkk..', '....kkkk....', '............', '............', '............'], // eye
      ['k....k....k.', 'kk..kyk..kk.', 'kyk.kyyk.kyk', 'kyykyyyykyyk', 'kyyyyrryyyyk', 'kyyyyrryyyyk', '.kyyyyyyyyk.', '..kkkkkkkk..', '...kRkkRk...', '....kRRk....', '.....kk.....', '............'], // crowned flame
    ];
    const TIERC = [['#e6e2f0', '#9c96ac', '#5a5470'], ['#ffc08c', '#c8703a', '#7e3e20'], ['#ffffff', '#c6cee0', '#7c88a6'], ['#fff0a0', '#f2b632', '#a8700e'], ['#d2fff4', '#4fe0c8', '#1c8c86'], ['#e0f0ff', '#78b8ff', '#2e62d9'], ['#ffd0c4', '#ff5a4a', '#a81d2a']];
    const badges = BADGE_ROWS.map((rows, i) => { const t = TIERC[i]; return strBake(rows, { k: '#0a0714', L: t[0], m: t[1], d: t[2], w: '#ffffff', o: '#ff8a1a', y: i === 4 ? '#ffe28c' : i === 1 ? '#ffd34d' : '#fff3b0', g: '#5aa070', r: '#ff3a3a', R: '#a81d2a' }); });
  return badges;
})();

// Frozen peak: ice shield with a snowflake / star glyph
const glacier = (() => {
    const SHIELD = ['..kkkkkkk..', '.kFFFFFFFk.', 'kFfffffffgk', 'kFfiiiiifgk', 'kFfiiiiifgk', 'kFfiiiiifgk', 'kFfiiiiifgk', '.kfiiiiifk.', '.kgfiiifgk.', '..kgfifgk..', '...kgfgk...', '....kgk....'];
    const GLYPH = [
      ['.....', '.....', '..a..', '.a.a.', 'a...a'],
      ['.....', '..a..', '.a.a.', '..a..', '.a.a.'],
      ['..a..', '..a..', 'aabaa', '..a..', '..a..'],
      ['..a..', '.aba.', '.abb.', 'abbba', 'bbbbb'],
      ['a.a.a', '.aaa.', 'aabaa', '.aaa.', 'a.a.a'],
      ['.aaa.', 'abbba', '.abb.', '..b..', '.....'],
      ['a.a.a', 'aaaaa', 'abbba', 'aaaaa', '.....'],
    ];
    const TIERC = [['#c8d0da', '#8a95a6', '#5a6578'], ['#ffc38e', '#d1763a', '#8c4720'], ['#ffffff', '#c9d3e3', '#8794ae'], ['#fff1a0', '#f2b632', '#b97b12'], ['#d0fff6', '#4fd6c0', '#1f8f86'], ['#e0f0ff', '#6fb3ff', '#2e62d9'], ['#ffd0c8', '#ff5a4a', '#a81d2a']];
    function badge(r) {
      const rows = SHIELD.map((row, y) => (y >= 3 && y <= 7) ? row.slice(0, 3) + GLYPH[r][y - 3].replace(/\./g, 'i') + row.slice(8) : row);
      const t = TIERC[r];
      return strBake(rows, { k: '#0a1230', F: t[0], f: t[1], g: t[2], i: '#0e1f44', a: '#ffffff', b: t[1] });
    }
  return [0, 1, 2, 3, 4, 5, 6].map(badge);
})();

// Meadow route: shield with a meadow emblem (sprout, leaf, clover, daisy, ...)
const meadow = (() => {
    const SHIELD = ['.kkkkkkkkkk.', 'kRRRRRRRRRRk', 'kRffffffffdk', 'kRffffffffdk', 'kRffffffffdk', 'kRffffffffdk', 'kRffffffffdk', '.kRffffffdk.', '.kRffffffdk.', '..kRffffdk..', '..kRffffdk..', '...kRffdk...', '....kddk....', '.....kk.....'];
    const EMBLEM = [
      ['w......w', 'ww....ww', '.wwwwww.', '...ww...', '...ww...', '..wwww..'],            // Iron: sprout
      ['.....www', '...wwwww', '..wwwww.', '.wwwww..', 'wwww....', '.w......'],            // Bronze: leaf
      ['.ww..ww.', '.wwwwww.', '..wwww..', '...ww...', '...ww...', '...w....'],            // Silver: clover
      ['...ww...', '.w.ww.w.', '..wyyw..', '.wwyyww.', '..wyyw..', '.w.ww.w.'],            // Gold: daisy
      ['.ww..ww.', 'wwwkkwww', '.wwkkww.', '.wwkkww.', 'wwwkkwww', '.ww..ww.'],            // Platinum: four-leaf clover
      ['w......w', 'ww.kk.ww', 'wwwkkwww', '.wwkkww.', 'ww.kk.ww', 'w......w'],            // Diamond: butterfly
      ['y..yy..y', 'yy.yy.yy', 'yyyyyyyy', 'yywyywyy', 'yyyyyyyy', '.yyyyyy.'],            // Challenger: crown
    ];
    const FACE = [['#e0dad2', '#9a948c', '#5a554f'], ['#ffc28c', '#c86c34', '#8a4220'], ['#ffffff', '#c6cdda', '#7f8aa0'], ['#ffe28c', '#f2b632', '#b97b12'], ['#ccfff4', '#4fd6c0', '#1f8f86'], ['#d8edff', '#6fb3ff', '#2e62d9'], ['#ffc4ba', '#ff5a4a', '#a81d2a']];
    function badge(rank) {
      const t = FACE[rank], b = strBake(SHIELD, { k: '#1b2a18', R: t[0], f: t[1], d: t[2] });
      const em = EMBLEM[rank];
      for (let y = 0; y < 6; y++) for (let x = 0; x < 8; x++) {
        if (em[y][x] === '.') continue;
        const X = 3 + x, Y = 3 + y, below = em[y + 1] && em[y + 1][x + 1];
        if (X < 11 && Y < 13 && (!below || below === '.') && b.col[Y * 12 + X] && b.col[Y * 12 + X] !== '#1b2a18') b.col[Y * 12 + X] = t[2];
      }
      for (let y = 0; y < 6; y++) for (let x = 0; x < 8; x++) { const ch = em[y][x], X = 2 + x, Y = 2 + y; if (ch === 'w') b.col[Y * 12 + X] = '#ffffff'; else if (ch === 'y') b.col[Y * 12 + X] = rank === 3 ? '#e0701c' : '#ffd34d'; else if (ch === 'k') b.col[Y * 12 + X] = '#2a1e12'; }
      return b;
    }
  return [0, 1, 2, 3, 4, 5, 6].map(badge);
})();

// Volcanic cavern: forged shields with flame ornaments
const volcano = (() => {
    const SHIELD = ['.kkkkkkkkkk.', '.kaabbbbbck.', '.kabbbbbbck.', '.kabbbbbbck.', '.kabbbbbbck.', '.kabbbbbbck.', '.kabbbbbbck.', '..kbbbbbck..', '..kcbbbcck..', '...kcbbck...', '....kcck....', '.....kk.....'];
    const BADGE = [
      { p: { a: '#a89e98', b: '#7a7078', c: '#4a4248', e: '#d8d0c8', f: '#9a9098', g: '#5a5058', h: '#5a5058' }, orn: ['............', '............'], round: true, em: ['......', '..ee..', '.effg.', '.effg.', '..gg..', '......'] },
      { p: { a: '#f0b070', b: '#c07a34', c: '#7a4620', e: '#ffe0b0', f: '#fff0c8', g: '#8a4a1c', h: '#7a4620' }, orn: ['............', '............'], em: ['......', 'ff..ff', '.ffff.', '..ff..', '......', '......'] },
      { p: { a: '#f4f0f4', b: '#bcb8cc', c: '#7e7a94', e: '#ffffff', f: '#5a5674', g: '#6a6684', h: '#8a86a8' }, orn: ['..h......h..', '..hh....hh..'], em: ['ff..ff', '.ffff.', '..ff..', 'ff..ff', '.ffff.', '..ff..'] },
      { p: { a: '#ffe88a', b: '#f2b632', c: '#a8700c', e: '#fff6c0', f: '#ff8a1f', g: '#d0480e', h: '#ff7a14' }, orn: ['.....hh.....', '....hhhh....'], em: ['..e...', '.ee...', '.eeff.', 'eeffff', 'effggf', '.fggf.'] },
      { p: { a: '#a0f4e8', b: '#3cc0b0', c: '#1a6e6a', e: '#ffffff', f: '#c8fff8', g: '#0e4c4c', h: '#1ea898' }, orn: ['.h...hh...h.', '.hh.hhhh.hh.'], em: ['..ee..', '.eeff.', 'eefffg', '.ffgg.', '..gg..', '......'] },
      { p: { a: '#c8e4ff', b: '#5aa0f0', c: '#2a58b8', e: '#ffffff', f: '#d8ecff', g: '#16388a', h: '#4a90e8' }, orn: ['hh........hh', '.hhh....hhh.'], wings: true, em: ['.eeee.', 'eeffgg', 'effffg', '.fffg.', '..fg..', '......'] },
      { p: { a: '#ffb8a0', b: '#e83a1c', c: '#8a1010', e: '#fff6c0', f: '#ffc23a', g: '#ff8a1f', h: '#ffd34d' }, orn: ['.h..h..h..h.', '.hhhhhhhhhh.'], em: ['..e...', '.ee.e.', '.eeee.', 'eeffff', 'effggf', '.fggf.'] },
    ];
    const BADGES = BADGE.map((d) => {
      const rows = SHIELD.map((r) => r.split(''));
      if (d.round) { rows[0] = '..kkkkkkkk..'.split(''); }
      d.em.forEach((er, i) => { for (let j = 0; j < 6; j++) if (er[j] !== '.') rows[2 + i][3 + j] = er[j]; });
      const out = [...d.orn, ...rows.map((r) => r.join(''))];
      if (d.wings) for (let y = 4; y <= 8; y++) out[y] = 'h' + out[y].slice(1, 11) + 'h';
      const b = strBake(out, Object.assign({ k: K, w: '#ffffff' }, d.p));
      const o = b.col.slice();
      for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) if (!b.col[y * b.w + x]) { const n = [[x, y - 1], [x - 1, y], [x + 1, y], [x, y + 1]].some(([nx, ny]) => nx >= 0 && ny >= 0 && nx < b.w && ny < b.h && b.col[ny * b.w + nx] && b.col[ny * b.w + nx] !== K); if (n) o[y * b.w + x] = K; }
      return { w: b.w, h: b.h, col: o };
    });
  return BADGES;
})();

export const BADGES = { haunted, glacier, meadow, volcano };
