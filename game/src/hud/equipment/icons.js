// Item icons as crisp data URLs (an <img> scales them by whole pixels with image-rendering: pixelated, so a tile can be
// 1x, 2x or 3x without a canvas per tile). Browser only. An item without art gets a rarity-coloured slot glyph.
import { toCanvas } from '../../pixel/engine.js';
import { itemArt } from '../../assets/items/index.js';
import { itemById } from '../../game/catalog.js';
import { glyph, silhouette } from './glyphs.js';
import { rarityColor } from './model.js';

const isBaked = (b) => b && Number.isInteger(b.w) && Number.isInteger(b.h) && Array.isArray(b.col) && b.col.length === b.w * b.h;
const urls = new Map();
const remember = (key, make) => { if (!urls.has(key)) urls.set(key, make()); return urls.get(key); };
export const bakedUrl = (b) => toCanvas(b, 1).toDataURL();

// The baked 24x24 icon of an item: its art, or a placeholder glyph in its rarity colour.
export function itemIcon(id) {
  const item = itemById(id);
  const art = itemArt(id)?.icon;
  if (isBaked(art)) return art;
  return glyph(item?.slot ?? 'torso', rarityColor(item?.rarity));
}
export const hasIconArt = (id) => isBaked(itemArt(id)?.icon);
export const itemIconUrl = (id) => remember(`item:${id}`, () => bakedUrl(itemIcon(id)));
// A locked item: its shape, black. Without art the slot glyph's shape still tells which slot it is.
export const lockedIconUrl = (id) => remember(`lock:${id}`, () => bakedUrl(silhouette(itemIcon(id))));
// An empty slot: the glyph in a dim neutral, drawn as a ghost.
export const emptySlotUrl = (slot) => remember(`empty:${slot}`, () => bakedUrl(silhouette(glyph(slot, '#9d9d9d'), '#6f6a86')));
export const slotGlyphUrl = (slot, color) => remember(`glyph:${slot}:${color}`, () => bakedUrl(glyph(slot, color)));
