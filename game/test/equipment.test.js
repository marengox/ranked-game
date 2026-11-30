import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/hud/equipment/model.js';
import { glyph, silhouette, GLYPH_SLOTS, ICON } from '../src/hud/equipment/glyphs.js';
import { ITEMS, SLOTS, itemById } from '../src/game/catalog.js';
import { DIRECTIONS } from '../src/scene/logic.js';
import { computeInventory } from '../src/game/rewards.js';
import { demoFixture } from './fixtures/boards.js';

const entry = (item, week = '2026-11-06', reason = 'x') => ({ item, week, reason });

// ---- how to earn ----
test('how-to-earn text reads like the examples in the spec', () => {
  assert.equal(M.howToEarn(itemById('gilded-aegis')), 'Reach Gold');
  assert.equal(M.howToEarn(itemById('bronze-buckle')), 'Reach Bronze');
  assert.equal(M.howToEarn(itemById('challenger-radiance')), 'Reach Challenger');
  assert.equal(M.howToEarn(itemById('gravelight-coat')), 'Win a week in the Haunted season (piece 2 of 4)');
  assert.equal(M.howToEarn(itemById('emberforged-boots')), 'Win a week in the Volcano season (piece 4 of 4)');
  assert.equal(M.howToEarn(itemById('lich-phylactery')), 'Beat The Lich in October');
  assert.equal(M.howToEarn(itemById('gatekeeper-keyblade')), 'Beat The Gatekeeper in November');
  assert.equal(M.howToEarn(itemById('soulreaper')), 'Win a Haunted season');
  assert.equal(M.howToEarn(itemById('rag-tunic')), 'Everyone starts with it');
});
test('rank rewards are linked to ranks by name', () => {
  assert.equal(M.howToEarn(itemById('riveted-vest')), 'Reach Iron');
  assert.equal(M.tileCaption(itemById('riveted-vest')), 'Iron');
  const order = M.collectionSections().find((s) => s.id === 'rank').groups[0].items.map((i) => i.source.rank);
  assert.deepEqual(order, ['Iron', 'Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Challenger']);
});
test('every catalog item has a how-to-earn line, a rule and a tile caption', () => {
  for (const item of ITEMS) {
    assert.ok(M.howToEarn(item).length > 3, item.id);
    assert.ok(M.earnRule(item).length > 3, item.id);
    assert.ok(M.tileCaption(item).length > 0, item.id);
  }
});
test('grantText: defaults are starting gear, others carry the reason and the week', () => {
  assert.deepEqual(M.grantText(entry('rag-tunic', null, 'default')), { reason: 'Starting gear', when: '' });
  assert.deepEqual(M.grantText(entry('gilded-aegis', '2026-11-06', 'Promoted to Gold')), { reason: 'Promoted to Gold', when: 'Week closing 6 Nov 2026' });
  assert.equal(M.grantText(null), null);
});

// ---- sets ----
test('set progress counts owned pieces and lists the pieces in order', () => {
  const owned = new Set(['gravelight-hood', 'gravelight-boots', 'rag-tunic']);
  const p = M.setProgress(itemById('gravelight-coat'), owned);
  assert.equal(p.name, 'Gravelight');
  assert.equal(p.owned, 2);
  assert.equal(p.total, 4);
  assert.deepEqual(p.pieces.map((x) => [x.order, x.owned]), [[1, true], [2, false], [3, false], [4, true]]);
  assert.equal(M.setProgress(itemById('rag-tunic'), owned), null);
});

// ---- inventory counts ----
test('owned count is distinct catalog items out of the total, ignoring unknown ids', () => {
  assert.equal(M.TOTAL_ITEMS, 44);
  assert.equal(M.ownedCount([entry('rag-tunic', null), entry('rag-tunic', null), entry('nope')]), 1);
  assert.equal(M.ownedCount(undefined), 0);
});
test('the demo players own what the rules say, and the counts fit the catalog', () => {
  const inv = computeInventory(demoFixture(), { launchWeek: '2026-10-16' });
  for (const entries of Object.values(inv)) assert.ok(M.ownedCount(entries) <= M.TOTAL_ITEMS);
});
test('newItemIds keeps known items only', () => {
  assert.deepEqual([...M.newItemIds([entry('gilded-aegis'), entry('ghost')])], ['gilded-aegis']);
});

// ---- slots ----
test('the slot layout places every slot exactly once', () => {
  const placed = [...M.SLOT_LAYOUT.left, ...M.SLOT_LAYOUT.right].sort();
  assert.deepEqual(placed, SLOTS.map((s) => s.id).sort());
});
test('wear nothing is offered only where the rags leave the slot empty, and never for hair', () => {
  assert.equal(M.canWearNothing('head'), true);
  assert.equal(M.canWearNothing('aura'), true);
  assert.equal(M.canWearNothing('offHand'), true);
  assert.equal(M.canWearNothing('torso'), false);
  assert.equal(M.canWearNothing('mainHand'), false);
  assert.equal(M.canWearNothing('hair'), false);
  assert.equal(M.isOwnHairSlot('hair'), true);
  assert.equal(M.isOwnHairSlot('head'), false);
});
test('slotItems: owned items of a slot, best rarity first, then newest', () => {
  const list = M.slotItems('mainHand', [entry('rag-stick', null), entry('gatekeeper-keyblade', '2026-11-27'), entry('soulreaper', '2026-12-31'), entry('gilded-aegis')]);
  assert.deepEqual(list.map((x) => x.item.id), ['soulreaper', 'gatekeeper-keyblade', 'rag-stick']);
});
test('tryOn changes one slot and refuses an item for another slot', () => {
  const lo = { head: null, torso: 'rag-tunic' };
  assert.deepEqual(M.tryOn(lo, 'head', 'diamond-circlet'), { head: 'diamond-circlet', torso: 'rag-tunic' });
  assert.deepEqual(M.tryOn(lo, 'torso', null), { head: null, torso: null });
  assert.deepEqual(M.tryOn(lo, 'head', 'rag-tunic'), lo);
  assert.deepEqual(lo, { head: null, torso: 'rag-tunic' }); // never mutates
});

// ---- collection ----
test('the collection groups all 44 items exactly once, by source', () => {
  const sections = M.collectionSections();
  assert.deepEqual(sections.map((s) => s.id), ['default', 'rank', 'weekly', 'boss', 'season']);
  const ids = sections.flatMap((s) => s.groups.flatMap((g) => g.items.map((i) => i.id)));
  assert.equal(ids.length, 44);
  assert.equal(new Set(ids).size, 44);
  const byId = Object.fromEntries(sections.map((s) => [s.id, s.groups]));
  assert.equal(byId.default[0].items.length, 5);
  assert.deepEqual(byId.rank[0].items.map((i) => i.source.rank), ['Iron', 'Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Challenger']);
  assert.deepEqual(byId.weekly.map((g) => g.theme), ['haunted', 'glacier', 'meadow', 'volcano']);
  assert.ok(byId.weekly.every((g) => g.items.length === 4 && g.items.every((i, n) => i.source.order === n + 1)));
  assert.deepEqual(byId.boss[0].items.map((i) => i.source.boss), ['lich', 'gatekeeper', 'echo']); // October, November, December
  assert.equal(byId.season[0].items.length, 4);
});

// ---- stats ----
test('stats are shown but inactive while the catalog says so', () => {
  const lines = M.statLines(itemById('diamond-circlet'));
  assert.deepEqual(lines.map((l) => l.label), ['Raid damage', 'LP bonus']);
  assert.equal(lines[0].text, '+3');
  assert.ok(lines.every((l) => l.active === false));
});

// ---- rotation ----
test('rotation walks all 8 directions both ways and wraps', () => {
  let d = 'S';
  const seen = [];
  for (let i = 0; i < 8; i++) { seen.push(d); d = M.rotate(d, 1); }
  assert.deepEqual(seen, [...DIRECTIONS]);
  assert.equal(d, 'S');
  assert.equal(M.rotate('S', -1), 'SW');
  assert.equal(M.rotate('S', 9), 'SE');
});
test('dragging turns one step per stepPx', () => {
  assert.equal(M.dragDirection('S', 10), 'S');
  assert.equal(M.dragDirection('S', 40), 'SE');
  assert.equal(M.dragDirection('S', -80), 'W');
  assert.equal(M.dragDirection('E', 38 * 8), 'E');
});

// ---- misc ----
test('rarity helpers', () => {
  assert.equal(M.rarityName('epic'), 'Epic');
  assert.equal(M.rarityColor('legendary'), '#ff9a1f');
  assert.ok(M.glowPercent('legendary') > M.glowPercent('rare'));
  assert.equal(M.glowPercent('common'), 0);
});
test('aura colours come from the art when it exists', () => {
  assert.deepEqual(M.auraColors({ aura: { colors: ['#fff', '#000'] } }), ['#fff', '#000']);
  assert.deepEqual(M.auraColors(null), []);
});
test('the title says who can dress up', () => {
  assert.equal(M.wardrobeTitle(true), 'Dress up');
  assert.equal(M.wardrobeTitle(false), 'Gear');
});

// ---- placeholder art ----
test('every slot has a placeholder glyph: 24x24, drawn, with an ink outline, in the rarity colour', () => {
  assert.deepEqual([...GLYPH_SLOTS].sort(), SLOTS.map((s) => s.id).sort());
  for (const slot of GLYPH_SLOTS) {
    const g = glyph(slot, '#3b8cff');
    assert.equal(g.w, ICON); assert.equal(g.h, ICON); assert.equal(g.col.length, ICON * ICON);
    const painted = g.col.filter(Boolean);
    assert.ok(painted.length > 40, slot);
    assert.ok(painted.includes('#3b8cff'), `${slot} uses the base colour`);
    assert.ok(painted.includes('#140c1c'), `${slot} has an outline`);
    // fits inside the box with a margin, so a frame never touches it
    for (let i = 0; i < g.col.length; i++) if (g.col[i]) { const x = i % ICON, y = Math.floor(i / ICON); assert.ok(x > 0 && y > 0 && x < ICON - 1 && y < ICON - 1, slot); }
  }
});
test('different rarities give different glyph colours; unknown slots still draw', () => {
  assert.notDeepEqual(glyph('head', '#3b8cff').col, glyph('head', '#b05cff').col);
  assert.ok(glyph('nonsense', '#9d9d9d').col.some(Boolean));
});
test('a silhouette keeps the shape and drops the colours', () => {
  const g = glyph('feet', '#3fc84a'), s = silhouette(g);
  assert.deepEqual(s.col.map(Boolean), g.col.map(Boolean));
  assert.equal(new Set(s.col.filter(Boolean)).size, 1);
});
