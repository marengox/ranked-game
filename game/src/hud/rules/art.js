// What the rule book's image directives draw: ![kind:id](caption). All of it is the game's own art (pixel sprites, voxel renders), no files.
//   rank:<wood..challenger>   the rank gem                      item:<catalog id>   the item's inventory icon, framed in its rarity colour
//   boss:<boss id>            the voxel boss (offscreen render)  player:<id>         the voxel hero's head and shoulders
//   icon:<name>               a HUD pictogram (heart, sword, ...) or a button icon     rarity:<id>   a coloured rarity chip
//   fig:<name>                a small scene drawn for the book (below)
// A directive in a figure row (block) gets a caption (the text in brackets, or the name); inline it is only the picture.
import { svg } from '../../pixel/engine.js';
import { ICONS } from '../../assets/icons/index.js';
import { UI_ICONS, sprite } from '../../assets/icons/ui.js';
import { RARITIES, itemById } from '../../game/catalog.js';
import { bossById, PLAYERS } from '../../game/world.js';
import { gem } from '../../assets/icons/index.js';
import { bossIconHtml, portraitHtml } from '../art.js';
import { itemIconUrl } from '../equipment/icons.js';
import { esc } from './markdown.js';

const RANKS = ['wood', 'iron', 'bronze', 'silver', 'gold', 'platinum', 'diamond', 'challenger'];

// ---- the book's own little scenes, drawn by hand (rows hold the fill; the outline is added around them) ----
const FIGS = {
  // a pull request: two commits and a branch merging back
  merge: () => sprite([
    '.gg.......gg.',
    'gGGg.....gGGg',
    'gGGg.....gGGg',
    '.gg.......gg.',
    '.bb......bb..',
    '.bb.....bb...',
    '.bb....bb....',
    '.bb...bb.....',
    '.bb..bb......',
    '.bbbbb.......',
    '.bb..........',
    '.bb..........',
    '.gg..........',
    'gGGg.........',
    'gGGg.........',
    '.gg..........',
  ], { g: '#2f8f55', G: '#7be3a0', b: '#c58a4c' }),
  // a letter with a red seal
  envelope: () => sprite([
    'WWWWWWWWWWWWWW',
    'WnWWWWWWWWWWnW',
    'WWnWWWWWWWWnWW',
    'WWWnWWWWWWnWWW',
    'WWWWnWWWWnWWWW',
    'WWWWWnrrnWWWWW',
    'WWWWWWrRrWWWWW',
    'WWWWWWWrWWWWWW',
    'WWWWWWWWWWWWWW',
    'dddddddddddddd',
  ], { W: '#f8eed6', d: '#c9b38a', n: '#a88c58', r: '#b8321e', R: '#e8643a' }),
  // a round clock showing the daily close
  clock: () => sprite([
    '....yyyyyy....',
    '..yyPPPPPPyy..',
    '.yyPPPPnPPPyy.',
    '.yPPPPPnPPPPy.',
    'yyPPPPPnPPPPyy',
    'yPPPPPPnPPPPPy',
    'yPPPPPPnnnnPPy',
    'yPPPPPPPPPPPPy',
    'yyPPPPPPPPPPyy',
    '.yPPPPPPPPPPy.',
    '.yyPPPPPPPPyy.',
    '..yyPPPPPPyy..',
    '....yyyyyy....',
  ], { y: '#d89a2a', P: '#fff6dc', n: '#33281a' }),
};
const bakedFig = (name) => FIGS[name]?.() ?? null;

const fig = (inner, caption, block, cls = '', style = '') => (block
  ? `<figure class="rb-fig ${cls}" ${style ? `style="${style}"` : ''}><span class="rb-pic">${inner}</span>${caption && caption !== '-' ? `<figcaption>${esc(caption)}</figcaption>` : ''}</figure>`
  : `<span class="rb-ic ${cls}" ${style ? `style="${style}"` : ''} ${caption ? `title="${esc(caption)}"` : ''}>${inner}</span>`);

// A baked sprite in a box of whole sprite pixels (--u CSS px each, set by the CSS: bigger in a figure, smaller in a line of text).
const px = (b) => `<span class="rb-sp" style="--w:${b.w};--h:${b.h}">${svg(b)}</span>`;
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

export function directive(kind, id, caption, { block }) {
  switch (kind) {
    case 'rank': {
      const rank = RANKS.indexOf(id);
      if (rank < 0) return '';
      return fig(px(gem(rank)), caption || (block ? cap(id) : ''), block, 'rb-gem');
    }
    case 'item': {
      const item = itemById(id);
      if (!item) return '';
      const rarity = RARITIES.find((r) => r.id === item.rarity);
      return fig(`<img src="${itemIconUrl(id)}" alt="" draggable="false">`, caption || item.name, block, 'rb-item', `--rar:${rarity?.color ?? '#9d9d9d'}`);
    }
    case 'boss': {
      const boss = bossById(id);
      if (!boss) return '';
      const art = bossIconHtml(id, 3) || `<span class="rb-tile">${esc(boss.name.replace('The ', '').slice(0, 1))}</span>`;
      return fig(art, caption || boss.name, block, 'rb-boss');
    }
    case 'player': {
      const player = PLAYERS.find((p) => p.id === id);
      if (!player) return '';
      return fig(portraitHtml(id), caption || player.name, block, 'rb-player');
    }
    case 'icon': {
      const make = ICONS[id] ?? UI_ICONS[id];
      return make ? fig(px(make()), caption, block, 'rb-sprite') : '';
    }
    case 'rarity': {
      const r = RARITIES.find((x) => x.id === id);
      return r ? `<span class="rb-rarity" style="--rar:${r.color}">${esc(r.name)}</span>` : '';
    }
    case 'fig': {
      const b = bakedFig(id);
      return b ? fig(px(b), caption, block, 'rb-sprite rb-scene') : '';
    }
    default: return '';
  }
}
