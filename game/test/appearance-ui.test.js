import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as A from '../src/hud/equipment/appearance-model.js';
import { FIELDS, PALETTES, STYLES, DEFAULT_APPEARANCE, defaultAppearance, validateAppearance, optionsFor } from '../src/game/appearance.js';

const memStorage = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => void m.set(k, String(v)), m }; };

// ---- groups and labels ----
test('every appearance field is in exactly one group', () => {
  const seen = A.groupsFor().flatMap((g) => g.fields);
  assert.deepEqual([...seen].sort(), Object.keys(FIELDS).sort());
  assert.equal(new Set(seen).size, seen.length);
});
test('a field no group names lands in a trailing "More" group', () => {
  const groups = A.groupsFor({ ...FIELDS, mask: { kind: 'style', list: 'mask' } });
  assert.equal(groups.at(-1).id, 'more');
  assert.deepEqual(groups.at(-1).fields, ['mask']);
  assert.equal(A.groupsFor().some((g) => g.id === 'more'), false);
});
test('group ids are unique and every field has a label', () => {
  const ids = A.groupsFor().map((g) => g.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const f of Object.keys(FIELDS)) assert.ok(A.fieldLabel(f).length > 2, f);
  assert.equal(A.fieldLabel('capeColor'), 'Cape color'); // an unknown field still reads
});
test('option names come from the catalog', () => {
  assert.equal(A.optionName('hair', 'side-part'), 'Side part');
  assert.equal(A.optionName('skin', 's4'), 'Tone 4');
  assert.equal(A.optionName('hair', 'nope'), 'nope');
});

// ---- edits ----
test('withField and toggleExtra return new valid looks and never mutate', () => {
  const base = defaultAppearance('cleo'), frozen = structuredClone(base);
  const a = A.withField(base, 'hair', 'mohawk');
  assert.equal(a.hair, 'mohawk'); assert.deepEqual(base, frozen);
  assert.equal(A.withField(base, 'skin', 's9').skin, 's9');
  assert.throws(() => A.withField(base, 'hair', 'nope'), /Unknown hair/);
  assert.throws(() => A.withField(base, 'cape', 'red'), /Unknown appearance field/);
  const on = A.toggleExtra(base, 'freckles');
  assert.deepEqual(on.extras, ['freckles']); assert.deepEqual(base.extras, []);
  assert.deepEqual(A.toggleExtra(on, 'freckles').extras, []);
  assert.deepEqual(A.toggleExtra(on, 'freckles', true).extras, ['freckles']);
  assert.deepEqual(A.toggleExtra(A.toggleExtra(base, 'blush'), 'freckles').extras, ['blush', 'freckles']);
});
test('isChosen reads styles, colours and extras', () => {
  const a = A.toggleExtra(defaultAppearance('ben'), 'blush');
  assert.ok(A.isChosen(a, 'hair', 'spiky')); assert.ok(!A.isChosen(a, 'hair', 'mop'));
  assert.ok(A.isChosen(a, 'extras', 'blush')); assert.ok(!A.isChosen(a, 'extras', 'freckles'));
});

// ---- diff ----
test('isDirty ignores the order of extras; changedFields names the fields', () => {
  const saved = A.toggleExtra(A.toggleExtra(defaultAppearance('ada'), 'blush'), 'freckles');
  const same = { ...saved, extras: ['freckles', 'blush'] };
  assert.equal(A.isDirty(same, saved), false);
  assert.deepEqual(A.changedFields(same, saved), []);
  const draft = A.toggleExtra(A.withField(A.withField(saved, 'hair', 'bun'), 'eyeColor', 'green'), 'blush');
  assert.equal(A.isDirty(draft, saved), true);
  assert.deepEqual(A.changedFields(draft, saved).sort(), ['extras', 'eyeColor', 'hair']);
});

// ---- randomize ----
test('randomAppearance is valid, differs from the base, is repeatable with a seed, and does not touch the base', () => {
  const base = defaultAppearance('cleo'), frozen = structuredClone(base);
  for (let i = 1; i <= 200; i++) {
    const a = A.randomAppearance(A.seeded(i), base);
    assert.deepEqual(validateAppearance(a, base), a, `seed ${i}`);
    assert.ok(A.isDirty(a, base), `seed ${i} differs`);
  }
  assert.deepEqual(A.randomAppearance(A.seeded(7), base), A.randomAppearance(A.seeded(7), base));
  assert.notDeepEqual(A.randomAppearance(A.seeded(7), base), A.randomAppearance(A.seeded(8), base));
  assert.deepEqual(base, frozen);
});
test('randomAppearance reaches every option and colour, and is not mostly bald or bespectacled', () => {
  const rng = A.seeded(99), hits = {}, n = 3000;
  for (let i = 0; i < n; i++) {
    const a = A.randomAppearance(rng);
    for (const [f, spec] of Object.entries(FIELDS)) for (const v of spec.kind === 'multi' ? a[f] : [a[f]]) (hits[f] ??= new Map()).set(v, (hits[f].get(v) ?? 0) + 1);
  }
  for (const f of Object.keys(FIELDS)) for (const o of optionsFor(f)) assert.ok(hits[f]?.get(o.id) > 0, `${f}:${o.id} never rolled`);
  assert.ok(hits.hair.get('bald') / n < 0.06, 'bald is rare');
  assert.ok(hits.eyewear.get('none') / n > 0.3, 'most looks have no eyewear');
  assert.ok(hits.facial.get('none') / n > 0.2);
});
test('randomAppearance with a stuck rng still returns a different valid look', () => {
  const base = validateAppearance({ hair: STYLES.hair[0].id, hairColor: PALETTES.hairColor[0].id, facial: 'none', eyewear: 'none', eyes: 'round', brows: 'straight', skin: 's1', extras: [] });
  const a = A.randomAppearance(() => 0, base);
  assert.ok(A.isDirty(a, base)); assert.deepEqual(validateAppearance(a, base), a);
});

// ---- describing ----
test('describe lists every field once, with a hex for colours', () => {
  const rows = A.describe(A.toggleExtra(defaultAppearance('cleo'), 'freckles')); // cleo wears glasses
  assert.deepEqual(rows.map((r) => r.field), Object.keys(FIELDS));
  assert.deepEqual(A.describe(defaultAppearance('ben')).map((r) => r.field), Object.keys(FIELDS).filter((f) => f !== 'eyewearColor')); // none: no frame colour
  assert.equal(rows.find((r) => r.field === 'hairColor').hex, '#463e5e');
  assert.equal(rows.find((r) => r.field === 'hair').hex, null);
  assert.equal(rows.find((r) => r.field === 'extras').text, 'Freckles');
  assert.equal(A.describe(defaultAppearance('ben')).find((r) => r.field === 'extras').text, 'None');
});
test('inkOn picks a readable ink', () => {
  assert.equal(A.inkOn('#ffffff'), '#14101c'); assert.equal(A.inkOn('#000000'), '#ffffff'); assert.equal(A.inkOn('#f2d27a'), '#14101c'); assert.equal(A.inkOn('#3b2618'), '#ffffff');
  for (const c of Object.values(PALETTES).flat()) assert.match(A.inkOn(c.hex), /^#/);
});

// ---- saving ----
test('savedAppearance prefers the game, then the local fallback, then the default', () => {
  const storage = memStorage(), scope = 't1';
  assert.deepEqual(A.savedAppearance({}, 'ada', { storage, scope }), defaultAppearance('ada'));
  const mine = A.withField(defaultAppearance('ada'), 'hair', 'long');
  A.writeFallback(storage, scope, 'ada', mine);
  assert.deepEqual(A.savedAppearance({ appearances: {} }, 'ada', { storage, scope }), mine);
  const server = A.withField(defaultAppearance('ada'), 'hair', 'curly');
  assert.deepEqual(A.savedAppearance({ appearances: { ada: server } }, 'ada', { storage, scope }), server);
  storage.setItem(`${A.FALLBACK_PREFIX}${scope}:ben`, '{broken');
  assert.deepEqual(A.savedAppearance({}, 'ben', { storage, scope: 't1' }), defaultAppearance('ben'));
});
test('saveAppearance calls game.setAppearance with a complete look and returns what the game saved', async () => {
  const calls = [];
  const game = { setAppearance: async (a) => { calls.push(a); return { ...a, hair: 'wavy' }; } };
  const out = await A.saveAppearance(game, 'cleo', { hair: 'bun' }, { storage: memStorage(), scope: 't2' });
  assert.equal(calls.length, 1); assert.equal(calls[0].hair, 'bun'); assert.equal(calls[0].eyeColor, DEFAULT_APPEARANCE.cleo.eyeColor);
  assert.equal(out.hair, 'wavy');
  const keep = await A.saveAppearance({ setAppearance: async () => undefined }, 'cleo', { hair: 'bun' }, { storage: memStorage(), scope: 't2' });
  assert.equal(keep.hair, 'bun');
});
test('saveAppearance passes the game\'s refusal on, and validates before asking', async () => {
  await assert.rejects(A.saveAppearance({ setAppearance: async () => { throw new Error('Not your character'); } }, 'cleo', {}, { storage: memStorage() }), /Not your character/);
  let asked = false;
  await assert.rejects(A.saveAppearance({ setAppearance: async () => { asked = true; } }, 'cleo', { hair: 'nope' }, { storage: memStorage() }), /Unknown hair/);
  assert.equal(asked, false);
});
test('without game.setAppearance the look is kept locally and read back', async () => {
  const storage = memStorage(), scope = 't3', game = {};
  await A.saveAppearance(game, 'ben', { skin: 's8' }, { storage, scope });
  assert.equal(JSON.parse(storage.m.get(`${A.FALLBACK_PREFIX}${scope}:ben`)).skin, 's8');
  assert.equal(A.savedAppearance(game, 'ben', { storage, scope }).skin, 's8');
  assert.equal(A.savedAppearance(game, 'ben', { storage: memStorage(), scope }).skin, 's8'); // storage blocked: the page keeps it
});

// ---- voxel only ----
test('the wardrobe preview has no 2D sprite path left', () => {
  const src = readFileSync(new URL('../src/hud/equipment/preview.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /compose|getContext\('2d'\)|sprites=1|IDLE_FRAMES/);
  assert.match(src, /createCharacterView/);
});
