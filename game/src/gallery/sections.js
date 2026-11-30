// The gallery sections. Everything is discovered through the registries (icons, itemArt) and the catalog (ITEMS), so
// art that lands later shows up as is.
import { THEMES } from '../game/world.js';
import { ITEMS, RARITIES } from '../game/catalog.js';
import * as iconModule from '../assets/icons/index.js';
import { itemArt, itemArtIds } from '../assets/items/index.js';
import { el, stage, missing, isBaked } from './ui.js';

const section = (id, title, note, ...body) => el('section', { id }, el('h2', {}, title, el('small', {}, note ?? '')), ...body);
const safe = (fn, what) => { try { return fn(); } catch (e) { return el('div', { class: 'err' }, what + ' failed: ' + (e?.stack || e)); } };

// ---------------------------------------------------------------------------------------------- icons
function icons({ scale }) {
  const wrap = el('div', { class: 'grid' });
  const tile = (name, b) => el('div', { class: 'card tile' }, stage(b, scale), el('div', { class: 'name' }, name + ' ' + b.w + 'x' + b.h));
  const singles = [];
  for (const [name, fn] of Object.entries(iconModule)) {
    if (typeof fn !== 'function' || fn.length > 0) continue; // rank-indexed ones are shown below
    const out = safe(() => fn(), name);
    if (isBaked(out)) singles.push(tile(name, out)); else if (out instanceof Element) singles.push(out);
  }
  wrap.append(...singles);
  const rows = [];
  if (typeof iconModule.gem === 'function') rows.push(el('h3', {}, 'gem(rank)'), el('div', { class: 'grid' }, ...safe(() => [0, 1, 2, 3, 4, 5, 6, 7].map((r) => tile('gem(' + r + ')', iconModule.gem(r))), 'gem')));
  if (typeof iconModule.crown === 'function') rows.push(el('h3', {}, 'crown(theme)'), el('div', { class: 'grid' }, ...Object.keys(THEMES).map((t) => safe(() => tile('crown(' + t + ')', iconModule.crown(t)), 'crown'))));
  if (typeof iconModule.badge === 'function') for (const t of Object.keys(THEMES)) rows.push(el('h3', {}, 'badge(rank, ' + t + ')'), el('div', { class: 'grid' }, ...safe(() => [0, 1, 2, 3, 4, 5, 6, 7].map((r) => tile('badge(' + r + ')', iconModule.badge(r, t))), 'badge ' + t)));
  const tiers = Array.isArray(iconModule.TIER) ? el('div', { class: 'grid' }, ...iconModule.TIER.map((c, i) => el('div', { class: 'card tile' }, el('div', { class: 'empty', style: 'background:' + c + ';width:48px;height:48px' }), el('div', { class: 'name' }, 'TIER[' + i + '] ' + c)))) : null;
  return section('icons', 'Icons', 'src/assets/icons', wrap, ...rows, tiers && el('h3', {}, 'TIER colours'), tiers);
}

// ---------------------------------------------------------------------------------------------- items
function items({ scale }) {
  const rar = Object.fromEntries(RARITIES.map((r) => [r.id, r]));
  const grid = el('div', { class: 'grid' });
  let have = 0;
  const tileFor = (it, art) => {
    const color = rar[it.rarity]?.color ?? '#888';
    const icon = art?.icon;
    if (isBaked(icon)) have++;
    return el('div', { class: 'card tile rar', style: 'border-color:' + color },
      isBaked(icon) ? stage(icon, scale) : missing(it.id),
      el('div', { class: 'name' }, it.name), el('div', { class: 'name' }, it.slot + ' · ' + it.rarity));
  };
  for (const it of ITEMS) grid.append(safe(() => tileFor(it, itemArt(it.id)), 'item ' + it.id));
  const extra = itemArtIds().filter((id) => !ITEMS.some((i) => i.id === id));
  const more = extra.length ? [el('h3', {}, 'icon without a catalog item'), el('div', { class: 'grid' }, ...extra.map((id) => tileFor({ id, name: id, slot: '?', rarity: 'common' }, itemArt(id))))] : [];
  return section('items', 'Item icons', have + ' of ' + ITEMS.length + ' with an icon (src/assets/items/<id>.js)', grid, ...more);
}

export const SECTIONS = [['icons', icons], ['items', items]];
