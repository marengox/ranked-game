// Asset checks that run in node: the HUD icons and every item's inventory icon and aura spec. The item registry uses
// import.meta.glob (Vite only), so the item modules are imported by file name here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { THEMES } from '../src/game/world.js';
import { ITEMS } from '../src/game/catalog.js';
import * as icons from '../src/assets/icons/index.js';
import { RAMPS } from '../src/pixel/engine.js';
import { iconGrid, bake, bakeThin, fill, R } from '../src/assets/items/lib/kit.js';

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const isBaked = (b) => b && Number.isInteger(b.w) && Number.isInteger(b.h) && b.w > 0 && b.h > 0 && Array.isArray(b.col) && b.col.length === b.w * b.h;
const checkColours = (b, what) => { for (const c of b.col) if (c !== null) assert.match(c, HEX, what + ': bad colour ' + c); };
const painted = (b) => b.col.filter(Boolean).length;

test('icons bake', () => {
  const seen = [];
  for (const [name, fn] of Object.entries(icons)) {
    if (typeof fn !== 'function') continue;
    const outs = fn.length === 0 || name === 'crown' ? [fn()] : name === 'gem' ? [0, 1, 2, 3, 4, 5, 6, 7].map((r) => fn(r)) : name === 'badge' ? Object.keys(THEMES).flatMap((t) => [0, 1, 2, 3, 4, 5, 6].map((r) => fn(r, t))) : [];
    for (const b of outs) { assert.ok(isBaked(b), name + ' bakes'); checkColours(b, name); assert.ok(painted(b) > 0, name + ' is not empty'); seen.push(name); }
  }
  for (const name of ['gem', 'crown', 'flame', 'badge', 'heart', 'sword', 'shield', 'scroll', 'star', 'skull', 'arrowUp', 'arrowDown']) assert.ok(seen.includes(name), 'icons exports ' + name);
  assert.equal(icons.TIER.length, 8);
  icons.TIER.forEach((c) => assert.match(c, HEX));
  for (const t of Object.keys(THEMES)) assert.ok(isBaked(icons.crown(t)));
});

const itemFiles = readdirSync(new URL('../src/assets/items/', import.meta.url)).filter((f) => f.endsWith('.js') && f !== 'index.js').map((f) => f.slice(0, -3));

test('every catalog item has an icon module, and no icon module is orphaned', () => {
  assert.deepEqual([...itemFiles].sort(), ITEMS.map((i) => i.id).sort());
});

for (const item of ITEMS) {
  test('item art: ' + item.id, async () => {
    const art = (await import('../src/assets/items/' + item.id + '.js')).default;
    assert.equal(art.id, item.id);
    assert.deepEqual(Object.keys(art).filter((k) => !['id', 'icon', 'aura'].includes(k)), [], 'only id, icon and aura (the character is a voxel model)');
    assert.ok(isBaked(art.icon), 'icon is a baked sprite');
    assert.deepEqual([art.icon.w, art.icon.h], [24, 24], 'icon is 24x24');
    checkColours(art.icon, item.id + ' icon');
    assert.ok(painted(art.icon) > 60, 'icon is not nearly empty');
    assert.equal(art.aura !== undefined, item.slot === 'aura', 'exactly the aura items carry an aura spec');
    if (art.aura) {
      assert.ok(['glow', 'rising', 'orbit'].includes(art.aura.kind), 'known aura kind');
      assert.ok(Array.isArray(art.aura.colors) && art.aura.colors.length > 0);
      art.aura.colors.forEach((c) => assert.match(c, HEX));
      assert.ok(art.aura.density > 0 && art.aura.density <= 1);
    }
  });
}

test('the icon kit: iconGrid is 24x24, bake shades with the shared materials and bakeThin keeps a 1-px rim', () => {
  const g = iconGrid();
  assert.deepEqual([g.w, g.h], [24, 24]);
  fill(g, 'wood', R(4, 4, 20, 20));
  const b = bake(g), t = bakeThin(g);
  for (const out of [b, t]) { assert.ok(isBaked(out)); assert.deepEqual([out.w, out.h], [24, 24]); }
  assert.equal(t.col[12 * 24 + 12], '#a07848', 'bakeThin keeps the base colour inside');
  assert.equal(b.col[3 * 24 + 10], '#22160a', 'a ring of outline colour around the shape');
  assert.equal(t.col[4 * 24 + 10], '#c8a070', 'bakeThin lights only the top rim');
  const bad = iconGrid(); fill(bad, 'nope', R(1, 1, 3, 3));
  assert.throws(() => bake(bad), 'an unknown material is an error');
  assert.ok(RAMPS.skin && bake((() => { const s = iconGrid(); fill(s, 'skin', R(1, 1, 3, 3)); return s; })()), 'the engine ramps stay available');
});
