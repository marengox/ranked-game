// Equipment UI, pure helpers (no DOM, runs in node): how an item is earned, set progress, slot lists, the collection
// grouped by source, stat lines, rotation. The views (summary.js, wardrobe.js) only format what these return.
import { SLOTS, ITEMS, RARITIES, STATS_ACTIVE, DEFAULT_ITEMS, itemById, rarityOf } from '../../game/catalog.js';
import { THEMES, bossById } from '../../game/world.js';
import { DIRECTIONS } from '../../scene/logic.js';

export const TOTAL_ITEMS = ITEMS.length;
export const RANK_NAMES = Object.freeze(['Wood', 'Iron', 'Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Challenger']);
const rankOrder = (name) => RANK_NAMES.indexOf(name);
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const monthLong = (month) => MONTHS[month - 1] ?? '';
export const monthShort = (month) => monthLong(month).slice(0, 3);
export const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '');

// ---- slots ----
export const slotName = (id) => SLOTS.find((s) => s.id === id)?.name ?? id;
// Where each slot sits on the dress-up screen: the body from top to bottom on the left, the extras on the right.
export const SLOT_LAYOUT = Object.freeze({
  left: ['head', 'face', 'torso', 'belt', 'legs', 'feet'],
  right: ['hair', 'back', 'mainHand', 'offHand', 'aura'],
});
export const hasDefault = (slot) => DEFAULT_ITEMS.some((i) => i.slot === slot);
// Slots that may be left empty: the ones the rags do not fill. Hair is never an item (the player's own hair).
export const canWearNothing = (slot) => slot !== 'hair' && !hasDefault(slot);
export const isOwnHairSlot = (slot) => slot === 'hair' && !ITEMS.some((i) => i.slot === 'hair');

// ---- rarity ----
export const rarityIndex = (id) => RARITIES.findIndex((r) => r.id === id);
export const rarityName = (id) => rarityOf(id)?.name ?? id;
// How strongly an item's frame glows: none for the rags, more for each rarity.
export const glowPercent = (id) => [0, 0, 30, 55, 80][rarityIndex(id)] ?? 0;
export const rarityColor = (id) => rarityOf(id)?.color ?? '#9d9d9d';

// ---- inventory ----
export const ownedSet = (entries) => new Set((entries ?? []).map((e) => e.item).filter((id) => itemById(id)));
export const ownedCount = (entries) => ownedSet(entries).size;
export const entryOf = (entries, itemId) => (entries ?? []).find((e) => e.item === itemId) ?? null;
export const newItemIds = (unseen) => new Set((unseen ?? []).map((e) => e.item).filter((id) => itemById(id)));

// ---- how an item is earned ----
const seasonWord = (theme) => cap(theme);
export const ordinalPiece = (item) => item.source?.order ?? 0;
export const setPieces = (setName) => ITEMS.filter((i) => i.set === setName).sort((a, b) => a.source.order - b.source.order);

// One line: what to do to get the item.
export function howToEarn(item) {
  const s = item.source;
  switch (s.kind) {
    case 'default': return 'Everyone starts with it';
    case 'rank': return `Reach ${s.rank}`;
    case 'weekly': return `Win a week in the ${seasonWord(s.theme)} season (piece ${s.order} of ${setPieces(item.set).length})`;
    case 'boss': { const b = bossById(s.boss); return `Beat ${b?.name ?? s.boss} in ${monthLong(b?.month)}`; }
    case 'season': return `Win a ${seasonWord(s.theme)} season`;
    default: return '';
  }
}
// A second line with the exact rule, for the item details.
export function earnRule(item) {
  const s = item.source;
  switch (s.kind) {
    case 'default': return 'Rags: you always own them.';
    case 'rank': return 'Your first promotion ever into the rank (LP resets each season; it is earned once). Skipping ranks still earns the ones you pass.';
    case 'weekly': return 'Score the most points in a closed week (ties all win). Your n-th win of the season earns piece n.';
    case 'boss': return "The team beats every one of the month's goals. Every player gets the drop.";
    case 'season': return 'Finish the season with the highest LP at its last close. Ties all win.';
    default: return '';
  }
}
const fmtDate = (iso) => (iso ? new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');
// How an owned item was got: { reason, when } from an inventory entry ({ item, week, reason }).
export function grantText(entry) {
  if (!entry) return null;
  if (entry.week == null) return { reason: 'Starting gear', when: '' };
  return { reason: entry.reason || 'Earned', when: `Week closing ${fmtDate(entry.week)}` };
}

// ---- sets ----
// { name, theme, total, owned, pieces: [{ id, name, slot, owned, order }] } or null for an item outside a set.
export function setProgress(item, owned) {
  if (!item?.set) return null;
  const pieces = setPieces(item.set).map((p) => ({ id: p.id, name: p.name, slot: p.slot, owned: owned.has(p.id), order: p.source.order }));
  return { name: item.set, theme: item.source.theme, total: pieces.length, owned: pieces.filter((p) => p.owned).length, pieces };
}

// ---- stats (placeholders by rarity; no effect until the backend decides) ----
const STAT_LABELS = { raidDamage: 'Raid damage', lpBonus: 'LP bonus' };
export function statLines(item) {
  return Object.entries(STAT_LABELS).map(([key, label]) => ({ key, label, value: item.stats?.[key] ?? 0, text: `+${item.stats?.[key] ?? 0}`, active: STATS_ACTIVE }));
}

// ---- a slot's list ----
// The owned items for a slot: best rarity first, then the most recent grant, then catalog order.
export function slotItems(slot, entries) {
  const order = new Map(ITEMS.map((i, n) => [i.id, n]));
  return (entries ?? [])
    .map((entry) => ({ entry, item: itemById(entry.item) }))
    .filter((x) => x.item && x.item.slot === slot)
    .sort((a, b) => rarityIndex(b.item.rarity) - rarityIndex(a.item.rarity) || (b.entry.week ?? '').localeCompare(a.entry.week ?? '') || order.get(a.item.id) - order.get(b.item.id));
}
// The loadout with one slot changed (for the try-on preview); an unknown or misplaced item leaves it alone.
export function tryOn(loadout, slot, itemId) {
  if (itemId !== null && itemById(itemId)?.slot !== slot) return { ...loadout };
  return { ...loadout, [slot]: itemId };
}

// ---- the collection ----
// Short caption under a collection tile.
export function tileCaption(item) {
  const s = item.source;
  if (s.kind === 'rank') return s.rank;
  if (s.kind === 'boss') return monthShort(bossById(s.boss)?.month);
  if (s.kind === 'weekly') return `Piece ${s.order}`;
  if (s.kind === 'season') return cap(s.theme);
  return slotName(item.slot);
}

// All items grouped by where they come from: [{ id, title, groups: [{ id, title, note, items }] }].
export function collectionSections() {
  const themes = Object.values(THEMES);
  const by = (kind) => ITEMS.filter((i) => i.source.kind === kind);
  const bossMonth = (i) => bossById(i.source.boss)?.month ?? 0;
  return [
    { id: 'default', title: 'Starting gear', groups: [{ id: 'default', title: '', items: by('default') }] },
    { id: 'rank', title: 'Rank rewards', groups: [{ id: 'rank', title: '', items: by('rank').sort((a, b) => rankOrder(a.source.rank) - rankOrder(b.source.rank)) }] },
    { id: 'weekly', title: 'Weekly sets', groups: themes.map((t) => ({ id: t.id, theme: t.id, title: `${cap(t.id)} season`, note: `${t.quarter} · 1st place in a week`, items: by('weekly').filter((i) => i.source.theme === t.id).sort((a, b) => a.source.order - b.source.order) })) },
    { id: 'boss', title: 'Boss drops', groups: themes.map((t) => ({ id: t.id, theme: t.id, title: `${cap(t.id)} season`, note: t.months.map(monthShort).join(', '), items: by('boss').filter((i) => t.months.includes(bossMonth(i))).sort((a, b) => bossMonth(a) - bossMonth(b)) })) },
    { id: 'season', title: 'Season winners', groups: [{ id: 'season', title: '', items: by('season').sort((a, b) => themes.findIndex((t) => t.id === a.source.theme) - themes.findIndex((t) => t.id === b.source.theme)) }] },
  ];
}

// ---- rotation ----
export const rotate = (dir, step = 1) => DIRECTIONS[(((DIRECTIONS.indexOf(dir) + step) % DIRECTIONS.length) + DIRECTIONS.length) % DIRECTIONS.length];
// Dragging by dx pixels from a direction: one step every `stepPx`.
export const dragDirection = (from, dx, stepPx = 38) => rotate(from, Math.trunc(dx / stepPx));
export const DIRECTION_NAMES = Object.freeze({ S: 'Front', SE: 'Front right', E: 'Right', NE: 'Back right', N: 'Back', NW: 'Back left', W: 'Left', SW: 'Front left' });

// ---- misc ----
// Colours of an aura item's art, for the slot tile ([] when the art is not there yet).
export const auraColors = (art) => (Array.isArray(art?.aura?.colors) ? art.aura.colors.filter((c) => typeof c === 'string') : []);
// The title of a dress-up screen.
export const wardrobeTitle = (canEdit) => (canEdit ? 'Dress up' : 'Gear');
