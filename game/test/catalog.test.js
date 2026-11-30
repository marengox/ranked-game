import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ITEMS, SLOT_IDS, RARITIES, defaultLoadout } from '../src/game/catalog.js';
import { BOSSES, THEMES } from '../src/game/world.js';

test('item ids are unique, kebab-case, and use known slots and rarities', () => {
  assert.equal(new Set(ITEMS.map((i) => i.id)).size, ITEMS.length);
  for (const i of ITEMS) {
    assert.match(i.id, /^[a-z0-9]+(-[a-z0-9]+)*$/, i.id);
    assert.ok(SLOT_IDS.includes(i.slot), i.id);
    assert.ok(RARITIES.some((r) => r.id === i.rarity), i.id);
  }
});

test('every boss and season theme has exactly one reward, every rank Iron..Challenger one item (by name, none for Wood), every set 4 ordered pieces', () => {
  for (const b of BOSSES) assert.equal(ITEMS.filter((i) => i.source.kind === 'boss' && i.source.boss === b.id).length, 1, b.id);
  for (const t of Object.keys(THEMES)) {
    assert.equal(ITEMS.filter((i) => i.source.kind === 'season' && i.source.theme === t).length, 1, t);
    assert.deepEqual(ITEMS.filter((i) => i.source.kind === 'weekly' && i.source.theme === t).map((i) => i.source.order), [1, 2, 3, 4], t);
  }
  for (const r of ['Iron', 'Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Challenger']) assert.equal(ITEMS.filter((i) => i.source.kind === 'rank' && i.source.rank === r).length, 1, r);
  assert.equal(ITEMS.filter((i) => i.source.kind === 'rank' && i.source.rank === 'Wood').length, 0);
  assert.ok(ITEMS.filter((i) => i.source.kind === 'rank').every((i) => typeof i.source.rank === 'string'));
});

test('the default loadout fills every slot that has a default item', () => {
  const l = defaultLoadout();
  assert.deepEqual(Object.keys(l), SLOT_IDS);
  assert.equal(l.torso, 'rag-tunic');
  assert.equal(l.head, null);
});
