// Loadouts, pure: what a player wears given what they own and what they chose. Shared by the game (inventory.js) and
// the server (internal/app/src/ranked/game/), so both resolve a loadout the same way. Imports only catalog.js.
//
// A player's stored choices are explicit only: { [slot]: itemId | null } for the slots they set (null = nothing worn).
// Every other slot, and a choice they no longer own, shows their best owned item, so a new reward shows up at once.
// Except the head: a hat covers the hair and the face, so it is worn only when the player chooses one.
import { ITEMS, SLOT_IDS, RARITIES, itemById, defaultLoadout } from './catalog.js';

const catalogIndex = new Map(ITEMS.map((item, i) => [item.id, i]));
// Slots that are never filled automatically: they stay empty until the player picks an item for them.
export const CHOSEN_SLOTS = Object.freeze(['head']);
const rarityIndex = (id) => RARITIES.findIndex((r) => r.id === id);

// A loadout cleaned against what a player owns. A slot holds an owned item that fits it, or an explicit null
// (nothing worn); anything else falls back to `fallback` for that slot (the defaults unless given).
export function sanitizeLoadout(raw, owned, fallback = defaultLoadout()) {
  const base = fallback;
  const out = {};
  for (const slot of SLOT_IDS) {
    const v = raw && typeof raw === 'object' ? raw[slot] : undefined;
    if (v === null && raw && Object.hasOwn(raw, slot)) out[slot] = null;
    else if (typeof v === 'string' && owned.has(v) && itemById(v)?.slot === slot) out[slot] = v;
    else out[slot] = base[slot];
  }
  return out;
}

// The best owned item for each slot (none for CHOSEN_SLOTS): highest rarity, then the most recent grant, then catalog order (independent of the input order). Deterministic.
export function bestLoadout(entries) {
  const out = Object.fromEntries(SLOT_IDS.map((slot) => [slot, null]));
  const best = {};
  for (const entry of entries) {
    const item = itemById(entry.item);
    if (!item || CHOSEN_SLOTS.includes(item.slot)) continue;
    const key = [rarityIndex(item.rarity), entry.week ?? '', -catalogIndex.get(item.id)];
    const cur = best[item.slot];
    if (!cur || compareKeys(key, cur.key) > 0) best[item.slot] = { id: item.id, key };
  }
  for (const [slot, b] of Object.entries(best)) out[slot] = b.id;
  return out;
}
function compareKeys(a, b) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] > b[i] ? 1 : -1;
  return 0;
}

// What a player wears: their explicit choices where they still own the item, else their best owned item per slot
// (the head stays empty unless chosen).
// entries: the player's inventory ([{ item, week, reason }]); choices: { [slot]: itemId | null } (only the set slots).
export function resolveLoadout(choices, entries) {
  const owned = new Set((entries ?? []).map((g) => g.item));
  return sanitizeLoadout(choices, owned, sanitizeLoadout(bestLoadout(entries ?? []), owned));
}
