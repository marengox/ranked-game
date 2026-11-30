// The armor stand and trophy cards (src/home/edit/cards.js) and what a click on a stand, trophy, seat or the lectern does (controller.js useKind).
import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultHome, validateHome, STAND } from '../src/game/home.js';
import { TROPHIES } from '../src/game/trophies.js';
import { itemById } from '../src/game/catalog.js';
import { furnitureById } from '../src/game/furniture.js';
import { ownedSet } from '../src/hud/equipment/model.js';
import { earnedLine, outfitLines, trophyCard, swapChoices, withOutfit, withTrophy, withoutTrophy } from '../src/home/edit/cards.js';
import { useKind } from '../src/home/controller.js';

const entries = [
  { item: 'rag-tunic', week: null, reason: 'default' },
  { item: 'gravelight-hood', week: '2026-10-16', reason: '1st place, Season 1 week 1' },
  { item: 'echo-shroud', week: '2026-12-18', reason: 'Beat The Echo (December)' },
  { item: 'soulreaper', week: '2027-01-01', reason: 'Season 1 winner' },
];
const withTrophies = (...refs) => {
  const home = defaultHome();
  refs.forEach((ref, i) => home.objects.push({ uid: `trophy-${i + 1}`, kind: 'trophy', ref, space: 'main', at: [i + 1, 7], rot: 0 }));
  return home;
};

test('how an item was earned: the reason and the week, or starting gear, or gone', () => {
  assert.deepEqual(earnedLine(entries, 'gravelight-hood'), { owned: true, reason: '1st place, Season 1 week 1', when: 'Week closing 16 Oct 2026' });
  assert.deepEqual(earnedLine(entries, 'rag-tunic'), { owned: true, reason: 'Starting gear', when: '' });
  assert.equal(earnedLine(entries, 'phoenix-plume').owned, false);
});

test('a stand outfit is listed slot by slot with rarity and how each item was earned', () => {
  const lines = outfitLines({ back: 'echo-shroud', head: 'gravelight-hood', torso: 'rag-tunic', feet: null, aura: 'phoenix-plume' }, entries);
  assert.deepEqual(lines.map((l) => l.slot), ['head', 'torso', 'back'], 'stand slot order, empty and non-stand slots left out');
  const head = lines[0];
  assert.equal(head.name, itemById('gravelight-hood').name);
  assert.equal(head.rarityName, 'Rare');
  assert.equal(head.reason, '1st place, Season 1 week 1');
  assert.equal(head.when, 'Week closing 16 Oct 2026');
  assert.deepEqual(outfitLines({}, entries), []);
  assert.equal(outfitLines({ aura: 'phoenix-plume' }, []).length, 0, 'the aura slot is not shown on a stand');
  assert.equal(outfitLines({ back: 'echo-shroud' }, [])[0].owned, false, 'an item the owner no longer has is flagged');
});

test('a boss trophy says which boss, when, and by whom (the whole team)', () => {
  const card = trophyCard('trophy-echo', { entries, owner: 'cleo' });
  assert.equal(card.name, 'The Echo trophy');
  assert.equal(card.kind, 'boss');
  const rows = Object.fromEntries(card.rows);
  assert.match(rows.For, /The Echo.*December/);
  assert.match(rows['The fight'], /December's goals beaten/);
  assert.match(rows['Won by'], /whole team.*Ben, Cleo, Ada and Dev/);
  assert.match(rows['Won by'], /Cleo has this trophy/);
  assert.equal(rows.When, 'Week closing 18 Dec 2026');
  assert.equal(rows.How, 'Beat The Echo (December)');
  assert.equal(card.earned, true);
});

test('a season trophy says which season, when, and that the owner won it', () => {
  const card = trophyCard('trophy-season-haunted', { entries, owner: 'ben' });
  assert.equal(card.kind, 'season');
  const rows = Object.fromEntries(card.rows);
  assert.match(rows.For, /Haunted tower.*Oct–Dec/);
  assert.match(rows['Won by'], /^Ben,/);
  assert.equal(rows.When, 'Week closing 1 Jan 2027');
  assert.equal(trophyCard('nope'), null);
  assert.equal(Object.fromEntries(trophyCard('trophy-echo', { entries: [], owner: 'cleo' }).rows).When, 'Not earned yet');
});

test('swap choices: every earned trophy not placed elsewhere, the current one first', () => {
  const home = withTrophies('trophy-gatekeeper', 'trophy-echo');
  const earned = ['trophy-gatekeeper', 'trophy-echo', 'trophy-lich', 'trophy-season-haunted'];
  assert.deepEqual(swapChoices(home, 'trophy-1', earned).map((t) => t.id), ['trophy-gatekeeper', 'trophy-lich', 'trophy-season-haunted']);
  assert.deepEqual(swapChoices(home, 'trophy-2', earned).map((t) => t.id), ['trophy-echo', 'trophy-lich', 'trophy-season-haunted']);
  assert.deepEqual(swapChoices(home, 'trophy-1', ['trophy-gatekeeper']).map((t) => t.id), ['trophy-gatekeeper'], 'nothing else earned: only the one already here');
});

test('the owner changes: the outfit, the trophy on a plinth, putting it away; each result is a valid home and the original is untouched', () => {
  const earned = ['trophy-gatekeeper', 'trophy-echo', 'trophy-lich'];
  const owned = ownedSet(entries);
  const home = withTrophies('trophy-gatekeeper', 'trophy-echo');
  const dressed = withOutfit(home, 'stand-1', { head: 'gravelight-hood', torso: 'rag-tunic', back: null });
  assert.deepEqual(dressed.objects.find((o) => o.uid === 'stand-1').data.loadout, { head: 'gravelight-hood', torso: 'rag-tunic' });
  assert.deepEqual(home.objects.find((o) => o.uid === 'stand-1').data.loadout, {});
  assert.ok(validateHome(dressed, { owned, trophies: new Set(earned) }).ok);
  assert.throws(() => withOutfit(home, 'trophy-1', {}), /not an armor stand/);

  const swapped = withTrophy(home, 'trophy-1', 'trophy-lich', earned);
  assert.deepEqual(swapped.objects.filter((o) => o.kind === 'trophy').map((o) => [o.uid, o.ref, o.at]), [['trophy-1', 'trophy-lich', [1, 7]], ['trophy-2', 'trophy-echo', [2, 7]]]);
  assert.ok(validateHome(swapped, { owned, trophies: new Set(earned) }).ok);
  assert.throws(() => withTrophy(home, 'trophy-1', 'trophy-echo', earned), /cannot put that trophy here/, 'placed elsewhere');
  assert.throws(() => withTrophy(home, 'trophy-1', 'trophy-hydra', earned), /cannot put that trophy here/, 'not earned');
  assert.throws(() => withTrophy(home, 'stand-1', 'trophy-lich', earned), /not here any more/);

  const away = withoutTrophy(home, 'trophy-2');
  assert.deepEqual(away.objects.filter((o) => o.kind === 'trophy').map((o) => o.ref), ['trophy-gatekeeper']);
  assert.equal(home.objects.filter((o) => o.kind === 'trophy').length, 2);
  assert.throws(() => withoutTrophy(home, 'bed'), /not here any more/);
});

test('every trophy has a card', () => {
  for (const t of TROPHIES) { const c = trophyCard(t.id, { entries: [], owner: 'ada' }); assert.ok(c && c.rows.length >= 3 && c.title, t.id); }
});

test('what a click uses: seats, the lectern, stands and trophies; nothing else', () => {
  const def = (ref) => furnitureById(ref);
  const o = (kind, ref) => ({ kind, ref });
  assert.equal(useKind(o('furniture', 'guestbook-lectern'), def('guestbook-lectern')), 'lectern');
  assert.equal(useKind(o('furniture', 'armchair'), def('armchair')), 'seat');
  assert.equal(useKind(o('stand', STAND), null), 'stand');
  assert.equal(useKind(o('trophy', 'trophy-echo'), null), 'trophy');
  assert.equal(useKind(o('furniture', 'round-table'), def('round-table')), null);
  assert.equal(useKind(undefined, undefined), null);
});
