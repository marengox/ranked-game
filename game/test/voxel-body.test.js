// The voxel body: skeleton numbers, base body, identities and the five rag items. Pure node tests (no WebGL).
import test from 'node:test';
import assert from 'node:assert/strict';
import { merge, clone, count, get } from '../src/voxel/engine.js';
import { BONES, GRIDS, ANCHORS, jointWorld } from '../src/voxel/body/skeleton.js';
import { baseGrids, identityGrids, PLAYER_IDS, HAT_LINE } from '../src/voxel/body/index.js';
import { boneFrame } from '../src/voxel/body/space.js';
import { PALETTES, DEFAULT_APPEARANCE } from '../src/game/appearance.js';
import { BONES as BONE_NAMES } from '../src/voxel/contract.js';
import { itemById, defaultLoadout } from '../src/game/catalog.js';
import tunic from '../src/voxel/items/rag-tunic.js';
import trousers from '../src/voxel/items/rag-trousers.js';
import footwraps from '../src/voxel/items/rag-footwraps.js';
import belt from '../src/voxel/items/rag-rope-belt.js';
import stick from '../src/voxel/items/rag-stick.js';

const RAGS = [tunic, trousers, footwraps, belt, stick];
const sizeOf = (g) => [g.w, g.h, g.d];
const filled = (g) => count(g);
const same = (a, b) => a.v.length === b.v.length && a.v.every((m, i) => m === b.v[i]);

// number of 6-connected components of the filled voxels of a grid
function components(g) {
  const seen = new Uint8Array(g.v.length), at = (x, y, z) => (z * g.h + y) * g.w + x;
  let n = 0;
  for (let z = 0; z < g.d; z++) for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
    if (!g.v[at(x, y, z)] || seen[at(x, y, z)]) continue;
    n++;
    const stack = [[x, y, z]]; seen[at(x, y, z)] = 1;
    while (stack.length) {
      const [cx, cy, cz] = stack.pop();
      for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
        const nx = cx + dx, ny = cy + dy, nz = cz + dz;
        if (nx < 0 || ny < 0 || nz < 0 || nx >= g.w || ny >= g.h || nz >= g.d) continue;
        if (g.v[at(nx, ny, nz)] && !seen[at(nx, ny, nz)]) { seen[at(nx, ny, nz)] = 1; stack.push([nx, ny, nz]); }
      }
    }
  }
  return n;
}
// how many voxels of bone a's grid lie inside a voxel of bone b's grid (the lattices of the head and the body are half a voxel apart, so compare centres)
function overlapCount(a, ga, b, gb, shift = [0, 0, 0]) {
  const fa = boneFrame(a), fb = boneFrame(b);
  let n = 0;
  for (let z = 0; z < ga.d; z++) for (let y = 0; y < ga.h; y++) for (let x = 0; x < ga.w; x++) {
    if (!ga.v[(z * ga.h + y) * ga.w + x]) continue;
    const [mx, my, mz] = fa.toModel(x + 0.5, y + 0.5, z + 0.5);
    if (fb.at(gb, mx + shift[0], my + shift[1], mz + shift[2])) n++;
  }
  return n;
}

test('skeleton: every bone of the contract has a joint, the grid bones have grids, and joints sit inside their grids', () => {
  assert.deepEqual(Object.keys(BONES).sort(), [...BONE_NAMES].sort());
  for (const [b, { size, origin }] of Object.entries(GRIDS)) {
    assert.ok(BONES[b], b);
    size.forEach((s, i) => assert.ok(origin[i] > 0 && origin[i] < s, `${b} origin ${i} inside the grid`));
  }
  for (const b of Object.keys(BONES)) if (b !== 'root') assert.ok(GRIDS[b], 'grid for ' + b);
  for (const a of Object.values(ANCHORS)) assert.ok(BONES[a.bone] && GRIDS[a.bone]);
  assert.deepEqual(jointWorld('handR'), [-9, 16, 0]);
});

test('base body: a grid of exactly GRIDS[bone].size per bone, about 44 voxels tall, symmetric, big head', () => {
  const base = baseGrids();
  assert.deepEqual(Object.keys(base).sort(), Object.keys(GRIDS).sort());
  let top = -1, bottom = 99, headBottom = 99, headTop = -1;
  for (const [b, g] of Object.entries(base)) {
    assert.deepEqual(sizeOf(g), GRIDS[b].size, b);
    assert.ok(filled(g) > 20, b + ' has voxels');
    const f = boneFrame(b);
    for (let z = 0; z < g.d; z++) for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (g.v[(z * g.h + y) * g.w + x]) {
      const my = y + f.offset[1];
      top = Math.max(top, my + 1); bottom = Math.min(bottom, my);
    }
  }
  assert.equal(bottom, 0, 'soles on the ground');
  assert.ok(top >= 43 && top <= 46, 'about 44 tall, got ' + top);
  // head ~40% of the height: the skull spans y 26..44
  const sk = boneFrame('head'), hg = base.head;
  for (let y = 0; y < hg.h; y++) for (let x = 0; x < hg.w; x++) for (let z = 0; z < hg.d; z++) if (get(hg, x, y, z) === 'skin') { headBottom = Math.min(headBottom, y + sk.offset[1]); headTop = Math.max(headTop, y + sk.offset[1] + 1); }
  assert.ok((headTop - headBottom) / top > 0.38 && (headTop - headBottom) / top < 0.45, 'head is about 40% of the height');
  // left and right limbs are the same shape (arms, hands, legs share a lattice, so the grids are identical)
  for (const [a, b] of [['armR', 'armL'], ['handR', 'handL'], ['legR', 'legL']]) assert.equal(count(base[a]), count(base[b]), a);
});

test('base body: no floating voxels (every grid is one connected piece) and joints overlap, so limbs bend without gaps', () => {
  const base = baseGrids();
  for (const [b, g] of Object.entries(base)) assert.equal(components(g), 1, b + ' is connected');
  const overlap = (a, b) => overlapCount(a, base[a], b, base[b]);
  for (const [child, { parent }] of Object.entries(BONES)) {
    if (!GRIDS[child] || !GRIDS[parent]) continue;
    if (child === 'armR' || child === 'armL') { // the shoulder: the arm's inner face touches the torso's side, and the rounded cap overlaps the shoulder
      const toward = child === 'armR' ? [1, 0, 0] : [-1, 0, 0];
      assert.ok(overlapCount(child, base[child], parent, base[parent], toward) >= 8, child + ' touches the torso');
      continue;
    }
    assert.ok(overlap(child, parent) >= 8, `${child} overlaps ${parent} at the joint (${overlap(child, parent)} voxels)`);
  }
});

const base0 = baseGrids();
test('identities: four different heads, hair and hairTop are disjoint (low hair and crown), faces have eyes of at least 2 x 2', () => {
  const ids = PLAYER_IDS.map((p) => [p, identityGrids(p)]);
  assert.deepEqual(PLAYER_IDS.slice().sort(), ['ada', 'ben', 'cleo', 'dev']);
  for (const [p, id] of ids) {
    for (const kind of ['hair', 'hairTop', 'face']) assert.deepEqual(sizeOf(id[kind].head), GRIDS.head.size, p + ' ' + kind);
    const { hair, hairTop } = { hair: id.hair.head, hairTop: id.hairTop.head };
    assert.ok(count(hair) > 150 && count(hairTop) > 400, p + ' hair is the low part, hairTop the crown');
    hairTop.v.forEach((m, i) => { if (m) assert.ok(!hair.v[i], p + ' hair and hairTop are disjoint at ' + i); });
    // hairTop is the crown: every voxel at y >= HAT_LINE or a spike, and hair never reaches above the hat line
    const hf = boneFrame('head');
    for (let z = 0; z < hair.d; z++) for (let y = 0; y < hair.h; y++) for (let x = 0; x < hair.w; x++) if (hair.v[(z * hair.h + y) * hair.w + x]) assert.ok(y + 0.5 + hf.offset[1] < HAT_LINE, p + ' hair stays below the hat line');
    assert.ok(count(id.face.head) > 20, p + ' has a face');
  }
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
    assert.ok(!same(ids[i][1].hair.head, ids[j][1].hair.head), ids[i][0] + ' and ' + ids[j][0] + ' have different hair');
    assert.ok(!same(ids[i][1].face.head, ids[j][1].face.head), ids[i][0] + ' and ' + ids[j][0] + ' have different faces');
  }
  // blink: the same face with only the eye cells changed (skin above, a lid line on the bottom row)
  for (const [p, id] of ids) {
    const face = id.face.head, blink = id.blink.head;
    assert.deepEqual(sizeOf(blink), GRIDS.head.size);
    const diff = []; face.v.forEach((m, i) => { if (m !== blink.v[i]) diff.push(i); });
    assert.equal(diff.length, 12, p + ' blink changes exactly the 2 x 3 x 2 eye voxels');
    const tone = PALETTES.skin.find((s) => s.id === DEFAULT_APPEARANCE[p].skin)?.hex; // the default skin is the 'skin' token, any other tone its hex
    for (const i of diff) assert.ok(['skin', tone, '#1c1430'].includes(blink.v[i]), p + ' closed eye colour');
  }
  // a cap that hides the crown leaves no hair voxel above the hat line, spikes included (the head still connects)
  for (const [p, id] of ids) { const g = clone(base0.head); merge(g, id.hair.head); assert.equal(components(g), 1, p + ' low hair is attached to the skull'); }
  // a fresh copy every call: mutating one does not leak into the next
  const a = identityGrids('ben'); a.hair.head.v.fill(0);
  assert.ok(count(identityGrids('ben').hair.head) > 0);
  const c = baseGrids(); c.head.v.fill(0);
  assert.ok(count(baseGrids().head) > 0);
  // any other player id gets a stable derived look
  assert.ok(count(identityGrids('nobody').face.head) > 20);
  assert.deepEqual(identityGrids('nobody').hair.head.v, identityGrids('nobody').hair.head.v);
});

test('identities: hair and face sit on the skull (connected to the head), the face is not hidden behind hair', () => {
  const base = baseGrids();
  for (const p of PLAYER_IDS) {
    const id = identityGrids(p), g = clone(base.head);
    merge(g, id.hair.head); merge(g, id.hairTop.head); merge(g, id.face.head);
    assert.equal(components(g), 1, p + ' head with hair and face is one piece');
    const bare = clone(base.head); merge(bare, id.hair.head); merge(bare, id.hairTop.head);
    // the eyes (face rows 33-35, columns +-3, 4) are on the surface: nothing of the hair covers them
    const f = boneFrame('head');
    for (const sx of [-1, 1]) for (const c of sx > 0 ? [3, 4] : [-4, -3]) for (const row of [33, 34, 35]) {
      const [gx, gy] = f.toGrid(c, row, 0).map(Math.floor);
      let zTop = -1; for (let z = bare.d - 1; z >= 0; z--) if (get(g, gx, gy, z)) { zTop = z; break; }
      assert.ok(id.face.head.v[(zTop * g.h + gy) * g.w + gx], `${p} eye voxel ${c},${row} is a face voxel on the surface`);
    }
  }
  // Cleo's glasses are gold and only his
  const hasGold = (p) => identityGrids(p).face.head.v.includes('#d09c2a');
  assert.ok(hasGold('cleo') && !hasGold('ben') && !hasGold('ada'));
});

test('rag items: modules with the item shape, bone grids of exactly GRIDS[bone].size, nothing floating', () => {
  const base = baseGrids();
  for (const m of RAGS) {
    assert.ok(itemById(m.id), m.id + ' is a catalog item');
    assert.ok(m.worn || m.held, m.id);
    for (const [bone, fn] of Object.entries(m.worn ?? {})) {
      assert.ok(GRIDS[bone], m.id + ' paints a bone that has a grid: ' + bone);
      const g = fn({});
      assert.deepEqual(sizeOf(g), GRIDS[bone].size, `${m.id} ${bone} size`);
      assert.ok(filled(g) > 30, m.id + ' ' + bone + ' has voxels');
      const onBody = clone(base[bone]); merge(onBody, g);
      assert.equal(components(onBody), 1, `${m.id} on ${bone}: every voxel connects to the body`);
      for (const v of g.v) assert.ok(!v || v === 'skin' || (typeof v === 'string' && /^(#[0-9a-f]{6}|[a-zA-Z0-9]+)$/.test(v)), 'material ' + v);
    }
  }
});

test('rag items: they fill the default loadout slots, the stick is held in the right fist with its foot on the ground', () => {
  const slots = Object.fromEntries(Object.entries(defaultLoadout()).filter(([, id]) => id));
  assert.deepEqual(new Set(Object.values(slots)), new Set(RAGS.map((m) => m.id)));
  assert.deepEqual(Object.keys(tunic.worn).sort(), ['armL', 'armR', 'hips', 'torso']);
  assert.deepEqual(Object.keys(trousers.worn).sort(), ['hips', 'legL', 'legR']);
  assert.deepEqual(Object.keys(footwraps.worn).sort(), ['legL', 'legR']);
  assert.deepEqual(Object.keys(belt.worn), ['torso']);
  const g = stick.held.model({});
  assert.equal(components(g), 1, 'the stick is one piece');
  assert.ok(filled(g) > 80);
  // the grip point is in the stick and the fist is 14 above the ground: grip y 14 puts the foot on the floor
  const [gx, gy, gz] = stick.held.grip;
  assert.ok(gx > 0 && gx < g.w && gz > 0 && gz < g.d);
  assert.ok(Math.abs(gy - (jointWorld('handR')[1] + ANCHORS.gripR.at[1])) < 1);
  assert.ok(get(g, Math.floor(gx), Math.floor(gy), Math.floor(gz)), 'the grip is on the wood');
  assert.ok(g.v.some((m, i) => m && Math.floor(i / g.w) % g.h === 0), 'the foot reaches y = 0');
});

test('rag items: they wear over the body without erasing it and look different from the bare body', () => {
  const base = baseGrids();
  for (const [bone, fn] of Object.entries(tunic.worn)) {
    const g = clone(base[bone]); merge(g, fn({}));
    assert.ok(!same(g, base[bone]), 'the tunic changes ' + bone);
  }
});
