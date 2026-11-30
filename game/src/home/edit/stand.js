// Armor stand outfits, pure: which slots a stand shows, which owned items fit a slot, and the preview loadout. OWNER: home-edit.
// Same slots and rules as the wardrobe (src/hud/equipment/model.js): items of the owner's inventory only, one per slot,
// hair and aura are not shown on a stand (validateHome rejects them). Unlike the wardrobe a stand may show nothing anywhere.
import { SLOTS, ITEMS, itemById, RARITIES } from '../../game/catalog.js';

export const STAND_SLOTS = Object.freeze(['head', 'face', 'torso', 'belt', 'legs', 'feet', 'back', 'mainHand', 'offHand']);
export const slotLabel = (slot) => SLOTS.find((s) => s.id === slot)?.name ?? slot;
const rank = (id) => RARITIES.findIndex((r) => r.id === itemById(id)?.rarity);

// The owner's items for one slot, rarest first, then by name. owned: Set of item ids.
export function choicesFor(slot, owned) {
  return ITEMS.filter((i) => i.slot === slot && owned.has(i.id)).sort((a, b) => rank(b.id) - rank(a.id) || a.name.localeCompare(b.name));
}
// loadout with one slot set (id null/undefined clears it); an item that does not fit the slot or is not owned is refused (returns null).
export function withItem(loadout, slot, id, owned) {
  if (!STAND_SLOTS.includes(slot)) return null;
  const next = { ...loadout };
  if (!id) { delete next[slot]; return next; }
  if (itemById(id)?.slot !== slot || (owned && !owned.has(id))) return null;
  next[slot] = id;
  return next;
}
// What the stand wears, as a loadout the mannequin can take: only what is set.
export const previewLoadout = (loadout) => Object.fromEntries(Object.entries(loadout ?? {}).filter(([s, id]) => id && STAND_SLOTS.includes(s)));
export const wornCount = (loadout) => Object.keys(previewLoadout(loadout)).length;
// Items in a stand's loadout the owner no longer has (inventory can shrink on a test reset); the panel flags them.
export const missingItems = (loadout, owned) => Object.values(previewLoadout(loadout)).filter((id) => !owned.has(id));
