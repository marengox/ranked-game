// Trophies: earned automatically from rewards, placed automatically in the home, then movable by the owner.
// Pure data shared by the game and the server. Art: src/home/art/trophies/<trophy id>.js.
import { BOSSES, THEMES } from './world.js';
import { ITEMS } from './catalog.js';

// One trophy per raid boss beaten (earned with that boss's drop) and one per season won (with the season legendary).
export const TROPHIES = Object.freeze([
  ...BOSSES.map((b) => ({ id: `trophy-${b.id}`, name: `${b.name} trophy`, kind: 'boss', boss: b.id, footprint: [1, 1] })),
  ...Object.values(THEMES).map((t) => ({ id: `trophy-season-${t.id}`, name: `${t.name} champion`, kind: 'season', theme: t.id, footprint: [1, 1] })),
]);
export const trophyById = (id) => TROPHIES.find((t) => t.id === id) ?? null;

// trophiesOf(inventoryEntries) -> trophy ids the player has earned (from their granted items).
export function trophiesOf(entries = []) {
  const items = new Set(entries.map((e) => e.item)), out = [];
  for (const t of TROPHIES) {
    const src = t.kind === 'boss' ? ITEMS.find((i) => i.source.kind === 'boss' && i.source.boss === t.boss) : ITEMS.find((i) => i.source.kind === 'season' && i.source.theme === t.theme);
    if (src && items.has(src.id)) out.push(t.id);
  }
  return out;
}
