import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultHome, validateHome, autoPlaceTrophies, cellsOf } from '../src/game/home.js';
import { FURNITURE } from '../src/game/furniture.js';
import { TROPHIES, trophiesOf } from '../src/game/trophies.js';
import { validateAppearance, DEFAULT_APPEARANCE, STYLES, PALETTES, appearanceKey } from '../src/game/appearance.js';

test('the default home is valid', () => {
  const r = validateHome(defaultHome(), { owned: new Set(), trophies: new Set() });
  assert.deepEqual(r.errors, []);
});

test('overlaps, out-of-room, unknown refs and unearned trophies are rejected', () => {
  const h = defaultHome();
  h.objects.push({ uid: 'x1', kind: 'furniture', ref: 'stool', space: 'main', at: [0, 0], rot: 0 });
  h.objects.push({ uid: 'x2', kind: 'furniture', ref: 'sofa', space: 'main', at: [9, 7], rot: 0 });
  h.objects.push({ uid: 'x3', kind: 'furniture', ref: 'no-such', space: 'main', at: [5, 5], rot: 0 });
  h.objects.push({ uid: 'x4', kind: 'trophy', ref: 'trophy-echo', space: 'main', at: [5, 6], rot: 0 });
  const r = validateHome(h, { trophies: new Set() });
  assert.equal(r.ok, false);
  const msgs = r.errors.map((e) => e.message).join('\n');
  assert.match(msgs, /Overlaps/); assert.match(msgs, /Outside the room/); assert.match(msgs, /Unknown furniture/); assert.match(msgs, /not earned/);
});

test('rotation swaps the footprint; rugs share cells with furniture', () => {
  assert.deepEqual(cellsOf({ kind: 'furniture', ref: 'sofa', at: [1, 1], rot: 1 }), ['1,1', '1,2']);
  const h = defaultHome();
  h.objects.push({ uid: 'chair2', kind: 'furniture', ref: 'stool', space: 'main', at: [4, 3], rot: 0 }); // on the rug
  assert.equal(validateHome(h).ok, true);
});

test('armor stands only display owned items in the right slots', () => {
  const h = defaultHome();
  h.objects.find((o) => o.kind === 'stand').data.loadout = { head: 'gravelight-hood', mainHand: 'gilded-aegis' };
  const r = validateHome(h, { owned: new Set(['gravelight-hood']) });
  assert.equal(r.ok, false);
  assert.match(r.errors.map((e) => e.message).join(' '), /does not go in mainHand/);
});

test('earned trophies are placed automatically on free edge cells, once', () => {
  const { home, placed } = autoPlaceTrophies(defaultHome(), ['trophy-echo', 'trophy-lich', 'nope']);
  assert.deepEqual(placed, ['trophy-echo', 'trophy-lich']);
  assert.equal(validateHome(home, { trophies: new Set(['trophy-echo', 'trophy-lich']) }).ok, true);
  assert.deepEqual(autoPlaceTrophies(home, ['trophy-echo']).placed, []);
  assert.equal(TROPHIES.length, 16);
  assert.deepEqual(trophiesOf([{ item: 'echo-shroud' }, { item: 'soulreaper' }]), ['trophy-echo', 'trophy-season-haunted']);
});

test('catalogs: unique ids, 8-12 colours per palette', () => {
  assert.equal(new Set(FURNITURE.map((f) => f.id)).size, FURNITURE.length);
  for (const [k, list] of Object.entries(PALETTES)) assert.ok(list.length >= 8 && list.length <= 12, k);
  for (const [k, list] of Object.entries(STYLES)) assert.equal(new Set(list.map((o) => o.id)).size, list.length, k);
});

test('appearance validation normalizes and rejects unknown values', () => {
  for (const p of Object.keys(DEFAULT_APPEARANCE)) assert.deepEqual(validateAppearance(DEFAULT_APPEARANCE[p]), { ...DEFAULT_APPEARANCE[p], extras: [] });
  const a = validateAppearance({ hair: 'curly', junk: 1 }, DEFAULT_APPEARANCE.ada);
  assert.equal(a.hair, 'curly'); assert.equal(a.hairColor, 'blond'); assert.equal('junk' in a, false);
  assert.throws(() => validateAppearance({ hairColor: 'neon' }), /Unknown hairColor/);
  assert.notEqual(appearanceKey(DEFAULT_APPEARANCE.ben), appearanceKey(DEFAULT_APPEARANCE.cleo));
});
