// What the stand and trophy cards say, pure: the outfit of a stand line by line (item, rarity, how it was earned), a trophy's story
// (which boss or season, when, by whom) and the changes the owner can make to a home from those cards (set an outfit, swap the trophy
// on a plinth, put it away). The DOM is in ui/stand-card.js, ui/trophy-card.js and ui/index.js. OWNER: home-fixes.
import { ITEMS, itemById, rarityOf } from '../../game/catalog.js';
import { TROPHIES, trophyById } from '../../game/trophies.js';
import { BOSSES, THEMES, PLAYERS, bossById } from '../../game/world.js';
import { entryOf, grantText, monthLong } from '../../hud/equipment/model.js';
import { STAND_SLOTS, slotLabel, previewLoadout } from './stand.js';
import { removeObject, replaceObject, setStandLoadout, objectOf } from './placement.js';

const nameOfPlayer = (id) => PLAYERS.find((p) => p.id === id)?.name ?? String(id ?? 'Someone');

// How the owner got an item: 'Beat The Gatekeeper (November)' and 'Week closing 13 Nov 2026'; starting gear has no date.
export function earnedLine(entries, itemId) {
  const entry = entryOf(entries, itemId);
  if (!entry) return { owned: false, reason: 'Not in the owner\'s items any more', when: '' };
  const g = grantText(entry);
  return { owned: true, reason: g.reason, when: g.when };
}

// The worn items of a stand, in slot order: [{ slot, slotName, id, name, rarity, rarityName, reason, when, owned }]
export function outfitLines(loadout, entries) {
  const worn = previewLoadout(loadout);
  return STAND_SLOTS.filter((slot) => worn[slot]).map((slot) => {
    const id = worn[slot], item = itemById(id), got = earnedLine(entries, id);
    return { slot, slotName: slotLabel(slot), id, name: item?.name ?? id, rarity: item?.rarity ?? 'common', rarityName: rarityOf(item?.rarity)?.name ?? 'Common', ...got };
  });
}

const sourceItem = (trophy) => ITEMS.find((i) => (trophy.kind === 'boss' ? i.source.kind === 'boss' && i.source.boss === trophy.boss : i.source.kind === 'season' && i.source.theme === trophy.theme)) ?? null;

// A trophy's card: { id, name, kind, title, what, rows: [[label, value]], earned } for the owner's items (entries) and the home's owner.
//   boss:   the raid boss, its month and goal; when (the week the team beat it); by the whole team, the owner got the drop
//   season: the season's theme and quarter; when; by the owner (the season winner)
export function trophyCard(trophyId, { entries = [], owner = null } = {}) {
  const t = trophyById(trophyId);
  if (!t) return null;
  const item = sourceItem(t), got = item ? earnedLine(entries, item.id) : { owned: false, reason: '', when: '' };
  const who = nameOfPlayer(owner), team = PLAYERS.map((p) => p.name);
  const rows = [];
  if (t.kind === 'boss') {
    const b = bossById(t.boss);
    rows.push(['For', b ? `Beating ${b.name}, the raid boss of ${monthLong(b.month)}` : 'A raid boss']);
    rows.push(['The fight', `Every one of ${b ? monthLong(b.month) : 'the month'}'s goals beaten`]);
    rows.push(['Won by', `The whole team: ${team.slice(0, -1).join(', ')} and ${team.at(-1)}. Everyone gets the drop; ${who} has this trophy.`]);
  } else {
    const th = THEMES[t.theme];
    rows.push(['For', th ? `Winning the ${th.name} season (${th.quarter})` : 'Winning a season']);
    rows.push(['Won by', `${who}, with the highest LP at the season's last close`]);
  }
  rows.push(['When', got.owned ? (got.when || 'At launch') : 'Not earned yet']);
  if (got.owned && got.reason) rows.push(['How', got.reason]);
  return { id: t.id, name: t.name, kind: t.kind, title: t.kind === 'boss' ? 'Raid boss trophy' : 'Season trophy', rows, earned: got.owned, item: item?.id ?? null };
}

// The trophies that may stand on the plinth `uid`: every earned one that is not placed elsewhere, the one there now first.
// earned: trophy ids the owner has earned (client.earned).
export function swapChoices(home, uid, earned = []) {
  const here = objectOf(home, uid)?.ref, placed = new Set(home.objects.filter((o) => o.kind === 'trophy' && o.uid !== uid).map((o) => o.ref));
  const ids = new Set(earned);
  if (here) ids.add(here);
  return TROPHIES.filter((t) => ids.has(t.id) && !placed.has(t.id)).sort((a, b) => (a.id === here ? -1 : b.id === here ? 1 : 0));
}

// The home after the owner's change (a new document; the stored one is untouched). Each throws when the object is not what it should be.
export function withOutfit(home, uid, loadout) {
  const o = objectOf(home, uid);
  if (o?.kind !== 'stand') throw new Error('That is not an armor stand any more');
  return setStandLoadout(home, uid, loadout);
}
export function withTrophy(home, uid, ref, earned = []) {
  const o = objectOf(home, uid);
  if (o?.kind !== 'trophy') throw new Error('That trophy is not here any more');
  if (!swapChoices(home, uid, earned).some((t) => t.id === ref)) throw new Error('You cannot put that trophy here');
  return replaceObject(home, uid, { ...o, ref });
}
export function withoutTrophy(home, uid) {
  if (objectOf(home, uid)?.kind !== 'trophy') throw new Error('That trophy is not here any more');
  return removeObject(home, uid);
}
