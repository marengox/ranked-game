// Edit mode catalog: what the owner can put in the room, grouped for the panel. Pure. OWNER: home-edit.
//   catalogTabs(home, { room, earned }) -> [{ id, name, groups: [{ id, name, items: [item] }] }]
//   item = { kind: 'furniture' | 'stand' | 'trophy', ref, name, footprint, mount, placed, limit?, disabled: reason | '' }
// Furniture is free and unlimited except the guestbook (one) and the home's object limit; stands are limited (LIMITS.stands);
// trophies are one each: the catalog lists the earned ones that are not in the home (a removed trophy is put back from here).
import { fitsRoom } from './placement.js';
import { FURNITURE, FLOOR_STYLES, WALL_STYLES } from '../../game/furniture.js';
import { TROPHIES } from '../../game/trophies.js';
import { LIMITS, STAND } from '../../game/home.js';

export const CATEGORIES = Object.freeze([
  ['seating', 'Seating'], ['tables', 'Tables'], ['storage', 'Beds and storage'], ['lighting', 'Lighting'],
  ['plants', 'Plants'], ['rugs', 'Rugs'], ['decor', 'Wall decor'], ['features', 'Features'],
]);
export const categoryName = (id) => CATEGORIES.find(([c]) => c === id)?.[1] ?? id;

export function catalogTabs(home, { earned = [], room = home.spaces[0] } = {}) {
  const full = home.objects.length >= LIMITS.objects ? `The home holds at most ${LIMITS.objects} objects` : '';
  const placedRef = (kind, ref) => home.objects.filter((o) => o.kind === kind && o.ref === ref).length;
  const furniture = CATEGORIES.map(([id, name]) => ({
    id, name,
    items: FURNITURE.filter((f) => !f.hallOnly && f.category === id && fitsRoom(room, f)).map((f) => {
      const placed = placedRef('furniture', f.id), one = f.special === 'guestbook' && placed >= 1;
      return { kind: 'furniture', ref: f.id, name: f.name, footprint: f.footprint, mount: f.mount, placed, disabled: one ? 'Only one guestbook; move the one you have' : full };
    }),
  })).filter((g) => g.items.length);
  const standsPlaced = home.objects.filter((o) => o.kind === 'stand').length;
  const stands = [{
    id: 'stands', name: 'Armor stands',
    items: [{ kind: 'stand', ref: STAND, name: 'Armor stand', footprint: [1, 1], mount: 'floor', placed: standsPlaced, limit: LIMITS.stands,
      disabled: standsPlaced >= LIMITS.stands ? `At most ${LIMITS.stands} armor stands` : full }],
  }];
  const have = new Set(home.objects.filter((o) => o.kind === 'trophy').map((o) => o.ref)), earnedSet = new Set(earned);
  const mk = (t) => ({ kind: 'trophy', ref: t.id, name: t.name, footprint: [1, 1], mount: 'floor', placed: have.has(t.id) ? 1 : 0, disabled: have.has(t.id) ? 'Already in your home' : full });
  const unplaced = TROPHIES.filter((t) => earnedSet.has(t.id) && !have.has(t.id)).map(mk);
  const placed = TROPHIES.filter((t) => have.has(t.id)).map(mk);
  const trophies = [
    { id: 'unplaced', name: 'Earned, not in your home', items: unplaced },
    { id: 'placed', name: 'In your home', items: placed },
  ].filter((g) => g.items.length);
  return [
    { id: 'furniture', name: 'Furniture', groups: furniture },
    { id: 'trophies', name: 'Trophies', groups: trophies, empty: 'Beat a raid boss or win a season to earn a trophy.', unearned: TROPHIES.length - earnedSet.size },
    { id: 'stands', name: 'Stands', groups: stands },
    { id: 'rooms', name: 'Room', groups: [] },
  ];
}
export const ROOM_STYLES = Object.freeze({ floor: FLOOR_STYLES, walls: WALL_STYLES });
