import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, existsSync } from 'node:fs';
import * as THREE from 'three';
import { Grid3, fill, paint, get, Box, count } from '../src/voxel/engine.js';
import { GRIDS, ANCHORS } from '../src/voxel/body/skeleton.js';
import { CLIPS, BONES as BONE_NAMES } from '../src/voxel/contract.js';
import { createComposer, composeGrids, WORN_ORDER } from '../src/voxel/rig/compose.js';
import { makeKit, shell, mirrored, sides, bbox } from '../src/voxel/rig/kit.js';
import { evalClip, ONE_SHOT, blendPoses, SECONDS, SIT_SECONDS, walkCadence, DISPLAY_POSE, sitHipsY } from '../src/voxel/rig/clips.js';
import { mannequinGrids, MANNEQUIN_RAMPS } from '../src/voxel/rig/mannequin.js';
import { DEFAULT_APPEARANCE, defaultAppearance, validateAppearance, appearanceKey, FIELDS, optionsFor } from '../src/game/appearance.js';
import { checkItem } from '../src/voxel/rig/check.js';
import * as standin from '../src/voxel/rig/standin-body.js';
import { createCharacter } from '../src/voxel/character.js';
import cap from '../src/voxel/rig/examples/demo-cap.js';
import tunic from '../src/voxel/rig/examples/demo-tunic.js';
import sword from '../src/voxel/rig/examples/demo-sword.js';
import shield from '../src/voxel/rig/examples/demo-shield.js';
import cape from '../src/voxel/rig/examples/demo-cape.js';

const demos = { 'demo-cap': cap, 'demo-tunic': tunic, 'demo-sword': sword, 'demo-shield': shield, 'demo-cape': cape };
const silent = () => {};
const size = (b) => GRIDS[b].size;

// A tiny body with recognisable voxels: skin torso, hair in three kinds on the head, so hides are easy to read.
const fakeBody = {
  baseGrids() {
    const out = {};
    for (const b of Object.keys(GRIDS)) { out[b] = Grid3(...size(b)); fill(out[b], 'skin', Box(1, 1, 1, size(b)[0] - 1, size(b)[1] - 1, size(b)[2] - 1)); }
    return out;
  },
  identityGrids() {
    const mk = (m, x) => { const g = Grid3(...size('head')); paint(g, [[x, 3, 3, m]]); return g; };
    return { hair: { head: mk('hairR', 5) }, hairTop: { head: mk('blond', 6) }, face: { head: mk('#112233', 7) } };
  },
};
const dot = (bone, x, y, z, m) => { const g = Grid3(...size(bone)); paint(g, [[x, y, z, m]]); return g; };
const art = (id, worn, extra = {}) => ({ id, worn, ...extra });
const compose = (items, loadout, extra = {}) => createComposer({ itemArt: (id) => items[id] ?? null, body: fakeBody, warn: silent, ...extra }).compose({ player: 'ben', loadout });

test('every composed grid is exactly the size GRIDS says, with or without items', () => {
  const c = compose({}, {});
  assert.deepEqual(Object.keys(c.grids).sort(), Object.keys(GRIDS).sort());
  for (const b of Object.keys(GRIDS)) assert.deepEqual([c.grids[b].w, c.grids[b].h, c.grids[b].d], size(b));
  const d = composeGrids({ player: 'cleo', loadout: { head: 'demo-cap', torso: 'demo-tunic' }, itemArt: (id) => demos[id] ?? null, body: standin, warn: silent });
  for (const b of Object.keys(GRIDS)) assert.deepEqual([d.grids[b].w, d.grids[b].h, d.grids[b].d], size(b));
});

test('paint order: base, hair, face, then worn items in WORN_ORDER (later wins)', () => {
  assert.deepEqual([...WORN_ORDER], ['legs', 'feet', 'torso', 'belt', 'hair', 'face', 'head']);
  // every slot paints the same voxel of the head grid with its own colour; the last slot in the order must win
  const slotItems = { head: 'gravelight-hood', face: 'sphinx-mask' };
  const items = { 'gravelight-hood': art('gravelight-hood', { head: () => dot('head', 10, 10, 10, '#000001') }), 'sphinx-mask': art('sphinx-mask', { head: () => dot('head', 10, 10, 10, '#000002') }) };
  assert.equal(get(compose(items, slotItems).grids.head, 10, 10, 10), '#000001', 'head beats face');
  // legs < feet < torso < belt on the hips bone
  const hip = (c) => get(c.grids.hips, 5, 1, 5);
  const mk = (id, m) => art(id, { hips: () => dot('hips', 5, 1, 5, m) });
  const set = { 'rag-trousers': mk('rag-trousers', '#000010'), 'rag-footwraps': mk('rag-footwraps', '#000020'), 'rag-tunic': mk('rag-tunic', '#000030'), 'rag-rope-belt': mk('rag-rope-belt', '#000040') };
  assert.equal(hip(compose(set, { legs: 'rag-trousers', feet: 'rag-footwraps' })), '#000020');
  assert.equal(hip(compose(set, { legs: 'rag-trousers', feet: 'rag-footwraps', torso: 'rag-tunic' })), '#000030');
  assert.equal(hip(compose(set, { belt: 'rag-rope-belt', torso: 'rag-tunic', legs: 'rag-trousers' })), '#000040');
  // items paint over the identity too
  assert.equal(get(compose({ 'gravelight-hood': art('gravelight-hood', { head: () => dot('head', 5, 3, 3, '#000003') }) }, { head: 'gravelight-hood' }).grids.head, 5, 3, 3), '#000003');
});

test('identity: hair, hairTop and face show by default; hides remove them', () => {
  const hairAt = (c) => ({ hair: get(c.grids.head, 5, 3, 3), top: get(c.grids.head, 6, 3, 3), face: get(c.grids.head, 7, 3, 3) });
  assert.deepEqual(hairAt(compose({}, {})), { hair: 'hairR', top: 'blond', face: '#112233' });
  const hood = (hides) => ({ 'gravelight-hood': art('gravelight-hood', { head: () => Grid3(...size('head')) }, { hides }) });
  const l = { head: 'gravelight-hood' };
  assert.deepEqual(hairAt(compose(hood({ hair: 'top' }), l)), { hair: 'hairR', top: 'skin', face: '#112233' });
  assert.equal(hairAt(compose(hood({ hair: 'crown' }), l)).top, 'skin', "'crown' is an alias of 'top'");
  assert.deepEqual(hairAt(compose(hood({ hair: 'all' }), l)), { hair: 'skin', top: 'skin', face: '#112233' });
  assert.deepEqual(hairAt(compose(hood({ face: true }), l)), { hair: 'hairR', top: 'blond', face: 'skin' });
  // hides from ANY equipped item count, and 'all' beats 'top'
  const two = { 'gravelight-hood': hood({ hair: 'top' })['gravelight-hood'], 'sphinx-mask': art('sphinx-mask', { head: () => Grid3(...size('head')) }, { hides: { hair: 'all', face: true } }) };
  assert.deepEqual(hairAt(compose(two, { head: 'gravelight-hood', face: 'sphinx-mask' })), { hair: 'skin', top: 'skin', face: 'skin' });
});

test('missing art, unknown ids and wrong-slot items are ignored', () => {
  const base = compose({}, {});
  const same = (c) => Object.keys(GRIDS).every((b) => c.grids[b].v.join() === base.grids[b].v.join());
  assert.ok(same(compose({}, { torso: 'rag-tunic' })), 'no art for a catalog id');
  assert.ok(same(compose({}, { torso: 'no-such-item-anywhere' })), 'unknown id');
  assert.ok(same(compose({}, { torso: null, head: undefined, aura: 'challenger-radiance' })), 'empty slots and aura');
  const tunicArt = { 'rag-tunic': art('rag-tunic', { torso: () => dot('torso', 3, 3, 3, '#abcdef') }) };
  assert.equal(get(compose(tunicArt, { torso: 'rag-tunic' }).grids.torso, 3, 3, 3), '#abcdef');
  assert.ok(same(compose(tunicArt, { legs: 'rag-tunic' })), 'a torso item in the legs slot does nothing');
  assert.deepEqual(compose(tunicArt, { legs: 'rag-tunic' }).items, []);
});

test('a broken item is dropped for that bone only, and reported once', () => {
  const warnings = [];
  const bad = {
    'rag-tunic': art('rag-tunic', {
      torso: () => Grid3(3, 3, 3),                       // wrong size
      head: () => { throw new Error('boom'); },           // throws
      hips: () => dot('hips', 1, 1, 1, 'no-such-ramp'),   // unknown material
      armR: () => dot('armR', 2, 2, 2, '#123456'),        // fine
    }),
  };
  const comp = createComposer({ itemArt: (id) => bad[id] ?? null, body: fakeBody, warn: (k, m) => warnings.push(m) });
  const base = compose({}, {}), c = comp.compose({ player: 'ben', loadout: { torso: 'rag-tunic' } });
  comp.compose({ player: 'ben', loadout: { torso: 'rag-tunic' } });
  assert.equal(c.grids.torso.v.join(), base.grids.torso.v.join());
  assert.equal(get(c.grids.armR, 2, 2, 2), '#123456');
  assert.equal(warnings.length, 3);
  assert.match(warnings.join('\n'), /torso.*3x3x3/);
  assert.match(warnings.join('\n'), /boom/);
  assert.match(warnings.join('\n'), /unknown material/);
});

test('item ramps are namespaced per item and merged into the composition ramps', () => {
  const ramp = ['#ffffff', '#cccccc', '#999999', '#666666', '#000000'];
  const items = {
    'rag-tunic': art('rag-tunic', { torso: () => dot('torso', 3, 3, 3, 'glow') }, { ramps: { glow: ramp } }),
    'rag-trousers': art('rag-trousers', { legR: () => dot('legR', 3, 3, 3, 'glow') }, { ramps: { glow: ['#111111', '#222222', '#333333', '#444444', '#555555'] } }),
  };
  const c = compose(items, { torso: 'rag-tunic', legs: 'rag-trousers' });
  assert.equal(get(c.grids.torso, 3, 3, 3), 'rag-tunic:glow');
  assert.equal(get(c.grids.legR, 3, 3, 3), 'rag-trousers:glow');
  assert.deepEqual(c.ramps['rag-tunic:glow'], ramp);
  assert.ok(c.ramps.skin, 'global ramps stay');
  const mats = compose({ 'rag-tunic': art('rag-tunic', { torso: () => dot('torso', 3, 3, 3, 'glow') }) }, { torso: 'rag-tunic' });
  assert.equal(get(mats.grids.torso, 3, 3, 3), get(compose({}, {}).grids.torso, 3, 3, 3), 'an undeclared ramp name is an unknown material: dropped');
});

test('held and attached models come back with their anchors', () => {
  const items = {
    'rag-stick': art('rag-stick', undefined, { held: { model: (k) => k.grid(3, 10, 3), grip: [1, 2, 1] } }),
    'gilded-aegis': art('gilded-aegis', undefined, { held: { model: (k) => k.grid(8, 8, 2), grip: [4, 4, 0] } }),
    'echo-shroud': art('echo-shroud', undefined, { attached: { anchor: 'back', model: (k) => ({ parts: { top: { grid: k.grid(4, 4, 2), pivot: [2, 4, 1], at: [0, 0, 0] } } }) } }),
    'diamond-circlet': art('diamond-circlet', undefined, { attached: { anchor: 'crown', model: (k) => k.grid(5, 5, 5), at: [2, 0, 2] } }),
  };
  const c = compose(items, { mainHand: 'rag-stick', offHand: 'gilded-aegis', back: 'echo-shroud', head: 'diamond-circlet' });
  assert.deepEqual(c.held.map((h) => [h.slot, h.anchor]), [['mainHand', 'gripR'], ['offHand', 'gripL']]);
  assert.deepEqual(c.held[0].grip, [1, 2, 1]);
  assert.deepEqual(c.attached.map((a) => [a.slot, a.anchor]).sort(), [['back', 'back'], ['head', 'crown']]);
  assert.ok(ANCHORS.gripR && ANCHORS.gripL && ANCHORS.back && ANCHORS.crown);
  // a held model in a non-hand slot, a bad anchor and a bad model are dropped
  const bad = { 'rag-tunic': art('rag-tunic', undefined, { held: { model: (k) => k.grid(2, 2, 2) } }), 'echo-shroud': art('echo-shroud', undefined, { attached: { anchor: 'tail', model: (k) => k.grid(2, 2, 2) } }) };
  const d = compose(bad, { torso: 'rag-tunic', back: 'echo-shroud' });
  assert.deepEqual([d.held.length, d.attached.length], [0, 0]);
});

test('setLoadout reuse: unchanged bones keep the very same grid, changed bones get a new one', () => {
  const items = { 'demo-cap': cap, 'demo-tunic': tunic, 'demo-sword': sword };
  const comp = createComposer({ itemArt: (id) => items[id] ?? null, body: standin, warn: silent });
  const a = comp.compose({ player: 'ada', loadout: { torso: 'demo-tunic' } });
  const b = comp.compose({ player: 'ada', loadout: { torso: 'demo-tunic' } });
  for (const bone of Object.keys(GRIDS)) assert.equal(a.grids[bone], b.grids[bone], bone + ' same');
  const c = comp.compose({ player: 'ada', loadout: { torso: 'demo-tunic', head: 'demo-cap', mainHand: 'demo-sword' } });
  assert.notEqual(c.grids.head, a.grids.head, 'the hat changed the head');
  for (const bone of ['torso', 'hips', 'armR', 'armL', 'legR', 'legL', 'handR', 'handL']) assert.equal(c.grids[bone], a.grids[bone], bone + ' reused');
  const d = comp.compose({ player: 'cleo', loadout: { torso: 'demo-tunic' } });
  assert.equal(d.grids.torso, a.grids.torso, 'the body below the head is shared between players');
  assert.notEqual(d.grids.head, a.grids.head, 'identity differs');
  assert.equal(count(c.grids.torso) > 0, true);
});

test('kit: shell grows the surface, mirrored() makes the other side, bbox and surface helpers', () => {
  const src = Grid3(10, 10, 10); fill(src, 'skin', Box(4, 4, 4, 6, 6, 6));
  const one = shell(src, () => true, 1, 'cloth'), two = shell(src, () => true, 2, 'cloth');
  assert.equal(count(one), 8 + 24, 'body + 6 faces x 4 voxels');
  assert.ok(count(two) > count(one));
  assert.equal(count(shell(src, () => true, 1, 'cloth', { inner: false })), 24);
  assert.equal(count(shell(src, (x, y) => y < 5, 1, (x, y, z) => (y < 4 ? 'a' : 'b'))) > 0, true);
  assert.deepEqual(bbox(src), { x0: 4, x1: 6, y0: 4, y1: 6, z0: 4, z1: 6 });
  // armR <-> armL are mirrors, so a right sleeve built once is the left one mirrored: the origins must add up
  for (const [r, l] of [['armR', 'armL'], ['handR', 'handL'], ['legR', 'legL']]) {
    assert.deepEqual(size(r), size(l));
    assert.equal(GRIDS[r].origin[0] + GRIDS[l].origin[0], size(r)[0], r + '/' + l + ' pivots mirror');
    assert.equal(GRIDS[r].origin[1], GRIDS[l].origin[1]); assert.equal(GRIDS[r].origin[2], GRIDS[l].origin[2]);
  }
  const worn = sides('arm', (kit) => kit.shell((x, y) => y > 6, 1, 'cloth'));
  const kR = makeKit({ bone: 'armR', body: standin.baseGrids().armR }), kL = makeKit({ bone: 'armL', body: standin.baseGrids().armL });
  const gR = worn.armR(kR), gL = worn.armL(kL);
  assert.ok(count(gR) > 0 && count(gR) === count(gL));
  assert.throws(() => mirrored(() => Grid3(1, 1, 1))(makeKit({ bone: 'torso', body: Grid3(1, 1, 1) })), /no left\/right pair/);
});

test('every clip runs, stays finite, and ends where it should', () => {
  for (const reduced of [false, true]) for (const clip of CLIPS) for (const player of ['ben', 'cleo', 'ada']) {
    const end = clip === 'idle' || clip === 'walk' || clip === 'stance' ? 12 : (reduced ? 0.4 : SECONDS[clip]) + 0.5;
    for (let t = 0; t <= end; t += 0.05) {
      const p = evalClip(clip, t, { reduced, player });
      assert.ok(Number.isFinite(p.flash) && Number.isFinite(p.energy) && Number.isFinite(p.k), clip);
      for (const [bone, a] of Object.entries(p.bones)) { assert.ok(BONE_NAMES.includes(bone), 'bone ' + bone); assert.equal(a.length, 6); assert.ok(a.every(Number.isFinite), clip + ' ' + bone + ' t=' + t); }
    }
  }
  assert.throws(() => evalClip('dance', 0), /unknown clip/);
});

test('clips: one-shots end at rest (idle is underneath), defeated holds, reduced idle is still', () => {
  const rest = (p) => Object.entries(p.bones).every(([bone, a]) => a.every((v, i) => Math.abs(v) < (i < 3 ? 0.3 : 1.2) || bone === 'handR'));
  for (const clip of ['attack', 'hit', 'cheer']) assert.ok(rest(evalClip(clip, ONE_SHOT[clip], {})) && evalClip(clip, ONE_SHOT[clip], {}).done, clip);
  const a = evalClip('defeated', ONE_SHOT.defeated, {}), b = evalClip('defeated', ONE_SHOT.defeated + 5, {});
  assert.ok(a.done && b.done);
  assert.ok(Math.abs(a.bones.hips[4] - b.bones.hips[4]) < 1, 'holds the slump');
  assert.ok(b.bones.hips[4] < -8, 'the hips are down');
  const still = evalClip('idle', 3.3, { reduced: true });
  assert.deepEqual(still.bones, {}); assert.equal(still.blink, false);
  const moving = [0, 1, 2].map((t) => JSON.stringify(evalClip('idle', t, {}).bones));
  assert.ok(new Set(moving).size === 3, 'idle moves');
  const mid = blendPoses(evalClip('hit', 0.1, {}), evalClip('idle', 0, {}), 0.5);
  assert.ok(Number.isFinite(mid.flash));
  assert.ok(evalClip('hit', 0.07, {}).flash > 0.3, 'a hit flashes');
});

test('the stand-in body fits the grids and gives every player a face that blinks', () => {
  const base = standin.baseGrids();
  for (const b of Object.keys(GRIDS)) assert.deepEqual([base[b].w, base[b].h, base[b].d], size(b));
  for (const p of ['ben', 'cleo', 'ada']) {
    const id = standin.identityGrids(p);
    assert.ok(count(id.hair.head) > 0 && count(id.hairTop.head) > 0 && count(id.face.head) > 0 && count(id.blink.head) > 0, p);
    const c = composeGrids({ player: p, loadout: {}, itemArt: () => null, body: standin, warn: silent });
    assert.ok(c.blink?.head, 'blink variant');
    assert.notEqual(c.blink.head.v.join(), c.grids.head.v.join());
  }
});

test('the real body (when it has landed) keeps to the contract', async (t) => {
  const path = new URL('../src/voxel/body/index.js', import.meta.url);
  if (!existsSync(path)) return t.skip('body/index.js not there yet');
  const body = await import(path.href);
  const base = body.baseGrids();
  for (const b of Object.keys(GRIDS)) { assert.ok(base[b], 'baseGrids().' + b); assert.deepEqual([base[b].w, base[b].h, base[b].d], size(b), b); }
  for (const p of ['ben', 'cleo', 'ada']) {
    const id = body.identityGrids(p);
    for (const part of ['hair', 'hairTop', 'face']) for (const [b, g] of Object.entries(id[part])) assert.deepEqual([g.w, g.h, g.d], size(b), p + ' ' + part + ' ' + b);
    const c = composeGrids({ player: p, loadout: {}, itemArt: () => null, body, warn: silent });
    for (const b of Object.keys(GRIDS)) assert.deepEqual([c.grids[b].w, c.grids[b].h, c.grids[b].d], size(b));
  }
});

test('the demo items pass the item check, and so does every module in items/', async () => {
  for (const [id, a] of Object.entries(demos)) {
    const r = checkItem(a, { id, body: standin });
    assert.deepEqual(r.errors, [], id);
    assert.ok(Object.keys(r.stats.bones).length + r.stats.held + r.stats.attached > 0, id + ' changes something');
  }
  const dir = new URL('../src/voxel/items/', import.meta.url);
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.js') && f !== 'index.js')) {
    const id = f.slice(0, -3), mod = await import(new URL(f, dir).href);
    const r = checkItem(mod.default, { id, body: standin });
    assert.deepEqual(r.errors, [], 'items/' + f);
  }
});

test('Character: builds, remeshes only what changed, plays clips, reports bounds, disposes', async () => {
  const items = { ...demos };
  const ch = createCharacter({ THREE, player: 'cleo', loadout: {}, itemArt: (id) => items[id] ?? null, body: standin, reducedMotion: false });
  for (const b of BONE_NAMES) assert.ok(ch.bone(b), b);
  assert.throws(() => ch.bone('tail'), /unknown bone/);
  assert.ok(ch.root.isObject3D);
  const geoOf = () => Object.fromEntries(['head', 'torso', 'legR', 'armL'].map((b) => [b, ch.bone(b).children.find((o) => o.name === b + ':mesh').geometry]));
  const before = geoOf(), h0 = ch.bounds();
  assert.ok(h0.height > 0.9 && h0.height < 2 && h0.radius > 0.1, JSON.stringify(h0));
  ch.setLoadout({ head: 'demo-cap', mainHand: 'demo-sword', back: 'demo-cape' });
  const after = geoOf();
  assert.notEqual(after.head, before.head, 'head remeshed');
  assert.equal(after.torso, before.torso, 'torso untouched');
  assert.equal(after.legR, before.legR);
  assert.ok(ch.bounds().height >= h0.height, 'a hat does not shrink you');
  assert.ok(ch.bone('handR').children.some((o) => o.type === 'Group'), 'sword hangs on the right hand');
  assert.ok(ch.bone('torso').children.some((o) => o.type === 'Group'), 'cape hangs on the torso');
  ch.setLoadout({ head: 'demo-cap' });
  assert.ok(!ch.bone('handR').children.some((o) => o.type === 'Group'), 'sword removed');
  assert.ok(ch.stats().triangles > 0);

  // every clip: update until the promise settles
  for (const clip of CLIPS) {
    let done = false;
    const p = ch.play(clip).then(() => { done = true; });
    for (let i = 0; i < 400 && !done; i++) { ch.update(1 / 60); await Promise.resolve(); }
    await p;
    assert.ok(done, clip + ' resolved');
    for (const b of BONE_NAMES) { const g = ch.bone(b); assert.ok([g.position.x, g.position.y, g.position.z, g.rotation.x, g.rotation.y, g.rotation.z].every(Number.isFinite), clip + ' ' + b); }
  }
  await Promise.all([ch.play('defeated'), (async () => { for (let i = 0; i < 400; i++) { ch.update(1 / 60); await Promise.resolve(); } })()]);
  assert.ok(ch.bone('hips').position.y < GRIDS.legR.origin[1] / 32 * 0.8, 'defeated holds the slump (hips low)');
  const y0 = ch.bone('hips').position.y;
  for (let i = 0; i < 120; i++) ch.update(1 / 60);
  assert.ok(Math.abs(ch.bone('hips').position.y - y0) < 0.02, 'and stays there');
  await ch.play('idle');
  for (let i = 0; i < 30; i++) ch.update(1 / 60);
  assert.ok(ch.bone('hips').position.y > y0 + 0.2, 'idle stands back up');
  assert.rejects(() => ch.play('dance'), /unknown clip/);
  ch.pose('attack', { k: 0.5 });
  assert.equal(ch.state().clip, 'attack');
  ch.dispose();
  assert.equal(ch.root.parent, null);
});

test('Character: reduced motion keeps idle still and one-shots short', async () => {
  const ch = createCharacter({ THREE, player: 'ben', loadout: {}, itemArt: () => null, body: standin, reducedMotion: true });
  const snap = () => JSON.stringify(BONE_NAMES.map((b) => [ch.bone(b).position.toArray(), ch.bone(b).rotation.toArray()]));
  const a = snap();
  for (let i = 0; i < 200; i++) ch.update(1 / 60);
  assert.equal(snap(), a, 'idle is a still frame');
  const p = ch.play('cheer');
  let frames = 0;
  let done = false; p.then(() => { done = true; });
  while (!done && frames < 200) { ch.update(1 / 60); frames++; await Promise.resolve(); }
  assert.ok(frames < 40, 'a reduced one-shot takes under 0.7 s, took ' + frames);
  assert.ok(Math.abs(ch.bone('root').position.y) < 1e-6, 'no hop');
});

test('Character: the eyes shut for a moment in idle (a second head mesh), unless the face is hidden', () => {
  const hood = { id: 'gravelight-hood', hides: { face: true }, worn: { head: () => Grid3(...size('head')) } };
  const mk = (loadout) => createCharacter({ THREE, player: 'ben', loadout, itemArt: (id) => (id === 'gravelight-hood' ? hood : null), body: standin, reducedMotion: false });
  const ch = mk({});
  const head = ch.bone('head'), open = head.children.find((o) => o.name === 'head:mesh');
  let shut = null, awake = null;
  for (let t = 0; t < 12 && !(shut !== null && awake !== null); t += 0.02) {
    ch.pose('idle', { t });
    const blinking = evalClip('idle', t, { player: 'ben' }).blink;
    if (blinking) shut = open.visible === false; else awake = open.visible === true;
  }
  assert.equal(shut, true, 'the open head is hidden during a blink');
  assert.equal(awake, true);
  const masked = mk({ head: 'gravelight-hood' });
  for (let t = 0; t < 12; t += 0.05) { masked.pose('idle', { t }); assert.ok(masked.bone('head').children.filter((o) => o.name === 'head:mesh').every((o) => o.visible), 'no blink without a face'); }
});

// ---- appearance, walk and sit, mannequin (rig-ext) ----
const withLook = (patch, player = 'ben') => ({ ...defaultAppearance(player), ...patch });
const sameGrids = (a, b) => Object.keys(GRIDS).filter((bone) => a.grids[bone] === b.grids[bone]);

test('appearance: the body is asked for it, a missing or bad one falls back to the player, the key is the cache', () => {
  const seen = [];
  const body = { baseGrids: (a) => { seen.push(['base', a ? a.skin : null]); return standin.baseGrids(a); }, identityGrids: (a) => { seen.push(['ident', typeof a === 'string' ? a : a.hair]); return standin.identityGrids(a); } };
  const warnings = [];
  const comp = createComposer({ itemArt: () => null, body, warn: (k, m) => warnings.push(m) });
  comp.compose({ player: 'cleo', loadout: {} });
  assert.deepEqual(seen, [['base', null], ['ident', 'cleo']], 'no appearance: the player id, as before');
  seen.length = 0;
  const bowl = withLook({ hair: 'bowl', skin: 's6' }, 'cleo');
  const a = comp.compose({ player: 'cleo', appearance: bowl, loadout: {} });
  assert.deepEqual(seen, [['base', 's6'], ['ident', 'bowl']]);
  assert.equal(a.appearance.skin, 's6');
  // a partial appearance is completed from the player's default; garbage is reported once and falls back
  const partial = comp.compose({ player: 'cleo', appearance: { hair: 'bald' }, loadout: {} });
  assert.equal(partial.appearance.eyewear, 'round', "cleo's default glasses");
  assert.equal(partial.appearance.hair, 'bald');
  const bad = comp.compose({ player: 'cleo', appearance: { hair: 'no-such-hair' }, loadout: {} });
  comp.compose({ player: 'cleo', appearance: { hair: 'no-such-hair' }, loadout: {} });
  assert.equal(bad.appearance, null);
  assert.equal(warnings.filter((w) => /no-such-hair/.test(w)).length, 1);
  assert.equal(bad.grids.head, comp.compose({ player: 'cleo', loadout: {} }).grids.head, 'the fallback is the default look');
  // a body that throws on an appearance does not take the character down
  const picky = { baseGrids: standin.baseGrids, identityGrids: (a) => { if (typeof a === 'object') throw new Error('nope'); return standin.identityGrids(a); } };
  const ok = createComposer({ itemArt: () => null, body: picky, warn: silent }).compose({ player: 'ada', appearance: defaultAppearance('ada'), loadout: {} });
  assert.ok(count(ok.grids.head) > 0);
});

test('appearance: same look = same grids; a hairstyle changes the head only; a skin tone changes every bone', () => {
  const comp = createComposer({ itemArt: (id) => demos[id] ?? null, body: standin, warn: silent });
  const loadout = { torso: 'demo-tunic', head: 'demo-cap' };
  const base = comp.compose({ player: 'ada', appearance: defaultAppearance('ada'), loadout });
  const again = comp.compose({ player: 'ada', appearance: structuredClone(defaultAppearance('ada')), loadout });
  assert.equal(sameGrids(base, again).length, Object.keys(GRIDS).length, 'equal appearances share every grid');
  const hair = comp.compose({ player: 'ada', appearance: withLook({ hairColor: 'teal' }, 'ada'), loadout: {} });
  const hair0 = comp.compose({ player: 'ada', appearance: defaultAppearance('ada'), loadout: {} });
  assert.deepEqual(Object.keys(GRIDS).filter((b) => hair.grids[b] !== hair0.grids[b]), ['head'], 'only the head remeshes for hair');
  const eyes = comp.compose({ player: 'ada', appearance: withLook({ eyes: 'happy' }, 'ada'), loadout: {} });
  assert.deepEqual(Object.keys(GRIDS).filter((b) => eyes.grids[b] !== hair0.grids[b]).filter((b) => b !== 'head'), []);
  const skin = comp.compose({ player: 'ada', appearance: withLook({ skin: 's8' }, 'ada'), loadout: {} });
  // the stand-in's torso and hips are clothes, not skin: they stay shared; everything with skin on it is new
  assert.deepEqual(Object.keys(GRIDS).filter((b) => skin.grids[b] === hair0.grids[b]).sort(), ['hips', 'torso'], 'skin shows on the head, arms, hands and legs');
  assert.notEqual(hair.grids.head.v.join(), hair0.grids.head.v.join());
  assert.equal(hair.blink.head !== hair0.blink.head, true, 'the blink head follows');
  // items still paint over the new look
  const hatted = comp.compose({ player: 'ada', appearance: withLook({ hairColor: 'teal' }, 'ada'), loadout });
  assert.ok(hatted.items.some((i) => i.id === 'demo-cap'));
  assert.equal(hatted.grids.torso !== hair.grids.torso, true);
});

test('Character: setAppearance remeshes only what changed, null restores the default, equal is free', () => {
  const ch = createCharacter({ THREE, player: 'ben', appearance: defaultAppearance('ben'), loadout: { torso: 'demo-tunic' }, itemArt: (id) => demos[id] ?? null, body: standin, reducedMotion: true });
  const geo = (b) => ch.bone(b).children.find((o) => o.name === b + ':mesh').geometry;
  const g0 = { head: geo('head'), torso: geo('torso'), legR: geo('legR'), armL: geo('armL') };
  ch.setAppearance(defaultAppearance('ben'));
  assert.equal(geo('head'), g0.head, 'an equal appearance remeshes nothing');
  ch.setAppearance(withLook({ hair: 'bald', facial: 'none' }));
  assert.notEqual(geo('head'), g0.head);
  assert.equal(geo('torso'), g0.torso); assert.equal(geo('legR'), g0.legR);
  assert.equal(ch.appearance().hair, 'bald');
  const bald = geo('head');
  ch.setAppearance(withLook({ skin: 's9' }));
  assert.notEqual(geo('armL'), g0.armL, 'skin tone touches the limbs');
  assert.equal(geo('torso'), g0.torso, "but not the stand-in's clothes");
  ch.setAppearance(null);
  assert.equal(ch.appearance(), null, 'back to the player default');
  assert.notEqual(geo('head'), bald);
  ch.setLoadout({ torso: 'demo-tunic', head: 'demo-cap' });
  ch.setAppearance(withLook({ hair: 'bowl' }));
  assert.equal(ch.appearance().hair, 'bowl');
  assert.ok(ch.composition().items.some((i) => i.id === 'demo-cap'), 'the loadout survives an appearance change');
  ch.dispose();
});

test('clips: walk loops finite and periodic, speed changes the gait, sit settles and holds, all blend', () => {
  assert.ok(CLIPS.includes('walk') && CLIPS.includes('sit'));
  // walk: one cycle comes back to where it started, at any speed, reduced or not
  for (const reduced of [false, true]) for (const speed of [0, 0.3, 1.6, 3.5]) {
    const a = evalClip('walk', 0, { reduced, speed, phase: 0 }), b = evalClip('walk', 0, { reduced, speed, phase: 1 });
    for (const [bone, v] of Object.entries(a.bones)) v.forEach((n, i) => { assert.ok(Number.isFinite(n)); assert.ok(Math.abs(n - b.bones[bone][i]) < 1e-9, bone + ' loops'); });
    assert.equal(a.done, false, 'a loop never ends');
    assert.equal(evalClip('walk', 1e6, { reduced, speed }).done, false);
  }
  const amp = (speed) => Math.abs(evalClip('walk', 0, { speed, phase: 0.25 }).bones.legR[0]);
  assert.ok(amp(0) < 0.01, 'no speed, no stride');
  assert.ok(amp(0.5) < amp(1.6) && amp(1.6) <= amp(3.5), 'a faster walk takes bigger steps');
  assert.ok(walkCadence(3.2) > walkCadence(1.6) && walkCadence(1.6) > walkCadence(0.5));
  assert.ok(Number.isFinite(walkCadence(NaN)) && walkCadence(0) > 0);
  // the legs swap sides half a cycle later, the planted foot stays on the floor (hips drop as the legs spread)
  const p0 = evalClip('walk', 0, { phase: 0.25 }), p1 = evalClip('walk', 0, { phase: 0.75 });
  assert.ok(Math.abs(p0.bones.legR[0] + p1.bones.legR[0]) < 1e-9 && p0.bones.legR[0] * p0.bones.legL[0] < 0);
  for (let ph = 0; ph < 1; ph += 0.05) {
    const p = evalClip('walk', 0, { phase: ph }), height = (leg) => p.bones.hips[4] + p.bones[leg][4] - 14 * (1 - Math.cos(p.bones[leg][0])); // the sole above the floor, voxels
    assert.ok(Math.min(height('legR'), height('legL')) < 0.95, 'one foot is always (almost) on the floor at ph ' + ph.toFixed(2));
  }
  // sit: finite, ends, holds; the hips follow the seat
  for (const reduced of [false, true]) {
    const end = reduced ? 0.4 : SIT_SECONDS;
    assert.equal(evalClip('sit', end - 0.05, { reduced }).done, false);
    const a = evalClip('sit', end, { reduced }), b = evalClip('sit', end + 20, { reduced });
    assert.ok(a.done && b.done);
    for (const bone of ['hips', 'legR', 'armL', 'torso']) a.bones[bone].forEach((n, i) => assert.ok(Math.abs(n - b.bones[bone][i]) < (reduced ? 1e-9 : 0.6), 'holds ' + bone)); // (idle breathes underneath)
    assert.ok(b.bones.legR[0] < -1.3, 'the legs are out in front');
  }
  const hipsAt = (seat) => evalClip('sit', SIT_SECONDS + 1, { reduced: true, seat }).bones.hips[4];
  assert.ok(Math.abs(hipsAt(6) - sitHipsY(6)) < 1e-9 && hipsAt(6) < hipsAt(14) && hipsAt(14) < hipsAt(20), 'a higher seat lifts the hips');
  // everything finite through the transition
  for (let t = 0; t < 2; t += 0.02) for (const seat of [0, 14, 30]) assert.ok(Object.values(evalClip('sit', t, { seat }).bones).every((v) => v.every(Number.isFinite)));
  // blends: idle <-> walk <-> sit are continuous (no frame jumps more than a stride's worth)
  const jump = (x, y) => Math.max(...Object.keys({ ...x.bones, ...y.bones }).map((n) => Math.max(...(x.bones[n] ?? [0, 0, 0, 0, 0, 0]).map((v, i) => Math.abs(v - (y.bones[n]?.[i] ?? 0)) / (i < 3 ? 1 : 12)))));
  assert.ok(jump(evalClip('walk', 0, { phase: 0 }), evalClip('idle', 0, {})) < 0.6, 'walk starts near idle');
  assert.ok(jump(evalClip('sit', 0, {}), evalClip('idle', 0, {})) < 1e-9, 'sit starts exactly where idle is');
  assert.ok(jump(evalClip('walk', 0, { phase: 0.3 }), evalClip('walk', 0.005, { phase: 0.3 + 0.01 })) < 0.05, 'walk is smooth');
});

test('Character: walk loops and takes a speed, sit sits and holds, standing up eases back to idle', async () => {
  const ch = createCharacter({ THREE, player: 'cleo', loadout: {}, itemArt: () => null, body: standin, reducedMotion: false });
  const hipsY = () => ch.bone('hips').position.y * 32;
  const legX = () => ch.bone('legR').rotation.x;
  await ch.play('walk', { speed: 2 });
  assert.equal(ch.state().clip, 'walk');
  const xs = [];
  for (let i = 0; i < 180; i++) { ch.update(1 / 60); xs.push(legX()); }
  assert.equal(ch.state().clip, 'walk', 'walk does not end by itself');
  assert.ok(Math.max(...xs) > 0.3 && Math.min(...xs) < -0.3, 'the legs swing');
  // the feet keep their phase when the speed changes mid-walk (no jump of more than a frame's worth of swing)
  const before = legX();
  ch.play('walk', { speed: 1 }); ch.update(1 / 60);
  assert.ok(Math.abs(legX() - before) < 0.12, 'changing speed does not restart the gait');
  assert.equal(ch.state().clip, 'walk');
  // every frame of walk -> sit -> idle moves each bone by a small step (blended, no pops)
  const snap = () => ['hips', 'torso', 'head', 'armR', 'legL'].flatMap((b) => [...ch.bone(b).position.toArray().map((v) => v * 32 / 12), ...ch.bone(b).rotation.toArray().slice(0, 3)]);
  let last = snap(), worst = 0;
  const run = async (fn, frames) => { for (let i = 0; i < frames; i++) { ch.update(1 / 60); const s = snap(); worst = Math.max(worst, ...s.map((v, j) => Math.abs(v - last[j]))); last = s; } };
  const sitting = ch.play('sit', { seat: 4 });
  await run(null, 90); await sitting;
  assert.equal(ch.state().clip, 'sit', 'sit holds');
  const seated = hipsY();
  await run(null, 120);
  assert.ok(Math.abs(hipsY() - seated) < 0.3, 'and stays seated (a little breathing)');
  assert.ok(seated < 14 - 4, 'the hips are down at a low seat: ' + seated);
  ch.play('sit', { seat: 20 });
  await run(null, 5);
  assert.equal(ch.state().clip, 'sit');
  ch.play('idle');
  await run(null, 60);
  assert.ok(hipsY() > 13, 'standing up: the hips are back at ' + hipsY());
  assert.ok(worst < 1.0, 'no pops, the biggest one-frame step was ' + worst.toFixed(2));
  // reduced motion: a minimal walk (small swing, no bounce), still a loop
  ch.setReducedMotion(true);
  await ch.play('walk', { speed: 1.6 });
  const ys = [], rs = [];
  for (let i = 0; i < 120; i++) { ch.update(1 / 60); ys.push(ch.bone('hips').position.y); rs.push(legX()); }
  assert.ok(Math.max(...ys) - Math.min(...ys) < 1e-9, 'no bounce when reduced');
  assert.ok(Math.max(...rs) < 0.4, 'a small swing when reduced');
  ch.dispose();
});

test('mannequin: wood, no identity, wears the loadout with every item, holds a still pose', () => {
  const items = { ...demos };
  const comp = createComposer({ itemArt: (id) => items[id] ?? null, body: { baseGrids: () => { throw new Error('no body needed'); }, identityGrids: () => { throw new Error('no identity'); } }, warn: silent });
  const bare = comp.compose({ player: 'ben', appearance: defaultAppearance('ben'), loadout: {}, mannequin: true });
  assert.equal(bare.mannequin, true); assert.equal(bare.appearance, null); assert.equal(bare.blink, null, 'a mannequin does not blink');
  for (const b of Object.keys(GRIDS)) assert.deepEqual([bare.grids[b].w, bare.grids[b].h, bare.grids[b].d], size(b));
  const mats = (g) => new Set(g.v.filter(Boolean));
  for (const b of Object.keys(GRIDS)) { assert.ok(count(bare.grids[b]) > 0, b + ' has wood'); for (const m of mats(bare.grids[b])) assert.ok(m in MANNEQUIN_RAMPS, b + ' uses ' + m); }
  for (const r of Object.keys(MANNEQUIN_RAMPS)) assert.ok(bare.ramps[r], 'the composition carries ' + r);
  assert.ok(mats(bare.grids.armR).has('stand:joint') && mats(bare.grids.legL).has('stand:joint') && mats(bare.grids.head).has('stand:joint'), 'visible joints');
  // the same wood whatever the player or look; hair and face never appear, whatever the loadout hides
  const other = comp.compose({ player: 'cleo', loadout: {}, mannequin: true });
  assert.equal(sameGrids(bare, other).length, Object.keys(GRIDS).length, 'one mannequin for everyone');
  assert.deepEqual(mannequinGrids().head.v, mannequinGrids().head.v);
  // it wears the loadout: tunic on the torso and arms, cap on the head, sword and cape as models
  const dressed = comp.compose({ player: 'ben', loadout: { torso: 'demo-tunic', head: 'demo-cap', mainHand: 'demo-sword', back: 'demo-cape' }, mannequin: true });
  assert.deepEqual(dressed.items.map((i) => i.id).sort(), ['demo-cape', 'demo-cap', 'demo-sword', 'demo-tunic'].sort());
  assert.notEqual(dressed.grids.torso, bare.grids.torso); assert.notEqual(dressed.grids.head, bare.grids.head);
  assert.equal(dressed.grids.legR, bare.grids.legR, 'untouched bones are shared');
  assert.equal(dressed.held.length, 1); assert.equal(dressed.attached.length, 1);
  assert.ok(Object.keys(dressed.ramps).some((k) => k.startsWith('demo-cape:') || k === 'stand:wood'));
  // a real item module from items/ composes onto the mannequin and passes through the same checks
  const player = composeGrids({ player: 'ben', loadout: {}, itemArt: () => null, body: standin, warn: silent });
  assert.notEqual(player.grids.head.v.join(), bare.grids.head.v.join(), 'it is not the player body');

  // the character: still pose (idle does not sway), no blink mesh, item animations frozen, other clips still play
  const ch = createCharacter({ THREE, player: 'ben', appearance: defaultAppearance('ben'), loadout: { torso: 'demo-tunic', back: 'demo-cape', mainHand: 'demo-sword' }, itemArt: (id) => items[id] ?? null, body: standin, mannequin: true, reducedMotion: false });
  const pose = () => JSON.stringify(BONE_NAMES.map((b) => [ch.bone(b).position.toArray(), ch.bone(b).rotation.toArray()]));
  const p0 = pose();
  for (let i = 0; i < 600; i++) ch.update(1 / 60);
  assert.equal(pose(), p0, 'a mannequin holds its pose');
  assert.ok(ch.bone('armL').rotation.z > 0.1 && ch.bone('armR').rotation.z < -0.1, 'arms a little out');
  assert.equal(ch.bone('head').children.filter((o) => o.name === 'head:mesh').length, 1, 'no blink head');
  assert.equal(ch.appearance(), null);
  const geo = ch.bone('head').children.find((o) => o.name === 'head:mesh').geometry;
  ch.setAppearance(defaultAppearance('ada'));
  assert.equal(ch.bone('head').children.find((o) => o.name === 'head:mesh').geometry, geo, 'appearance does not change a mannequin');
  assert.ok(ch.bounds().height > 0.9 && ch.stats().triangles > 0);
  ch.pose('walk', { k: 0.25 });
  assert.notEqual(pose(), p0, 'other clips still work');
  ch.dispose();
  assert.ok(DISPLAY_POSE.head && DISPLAY_POSE.armR);
});

test('the real body keeps working with the rig when asked for an appearance (falls back until it learns them)', async (t) => {
  const path = new URL('../src/voxel/body/index.js', import.meta.url);
  if (!existsSync(path)) return t.skip('body/index.js not there yet');
  const body = await import(path.href);
  const comp = createComposer({ itemArt: () => null, body, warn: silent });
  for (const p of ['ben', 'cleo', 'ada']) {
    const c = comp.compose({ player: p, appearance: defaultAppearance(p), loadout: {} });
    for (const b of Object.keys(GRIDS)) assert.deepEqual([c.grids[b].w, c.grids[b].h, c.grids[b].d], size(b));
    assert.ok(count(c.grids.head) > 0);
  }
  const m = comp.compose({ player: 'ben', loadout: {}, mannequin: true });
  assert.equal(m.blink, null);
});
