import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadHome } from '../src/game/home-client.js';
import { defaultHome, validateHome } from '../src/game/home.js';
import { createEditor } from '../src/home/edit/editor.js';
import { withOutfit, withTrophy, withoutTrophy } from '../src/home/edit/cards.js';
import { objectOf, setStyle } from '../src/home/edit/placement.js';

const style = (h) => h.spaces[0].style;
const finish = (home, patch) => setStyle(home, 'main', patch);
const pick = (x, z) => ({ space: 'main', cell: [x, z] });
const options = { owner: 'cleo', me: 'cleo', preview: true };
function editing(client) {
  const world = { home: client.home, setHome(h) { this.home = h; } };
  const editor = createEditor({ world, client, getContext: () => ({ trophies: new Set(client.earned) }) });
  editor.start();
  return editor;
}

async function tabs(game) {
  const data = new Map(), earned = [];
  const storage = { getItem: (k) => data.get(k), setItem: (k, v) => data.set(k, v) };
  const open = () => loadHome({ ...options, storage, earned, game, fetch: null });
  const a = await open(), b = await open();
  return { a, b, earned, open };
}

test('local client: an explicit stale revision is rejected even after a refresh', async () => {
  const { a, b, open } = await tabs();
  const mine = finish(a.home, { walls: 'brick' });
  await b.save(finish(b.home, { floor: 'straw' }));
  await a.refresh();
  await assert.rejects(a.save(mine, { baseVersion: 0 }), { code: 'conflict' });
  assert.equal(style((await open()).home).floor, 'straw');
});

for (const refresh of [false, true]) {
  test(`independent finishes and a new trophy survive ${refresh ? 'refresh during editing' : 'a stale save'}`, async () => {
    const { a, b, open, earned } = await tabs();
    const ed = editing(a);
    ed.setStyle({ walls: 'brick' });
    earned.push('trophy-echo');
    await b.save(finish(b.home, { floor: 'stone-tiles' }));
    if (refresh) await a.refresh();
    assert.equal(ed.state().baseVersion, 0);
    assert.equal(await ed.save(), true);
    const visitor = await open();
    assert.deepEqual(style(visitor.home), { walls: 'brick', floor: 'stone-tiles' });
    assert.equal(objectOf(visitor.home, 'trophy-1').ref, 'trophy-echo');
    assert.equal(visitor.version, 2);
  });
}

for (const choice of ['mine', 'saved']) {
  test(`a competing floor requires an explicit choice (${choice}) without losing unrelated changes`, async () => {
    const { a, b, open, earned } = await tabs();
    const ed = editing(a);
    ed.setStyle({ walls: 'brick' });
    ed.setStyle({ floor: 'stone-tiles' });
    earned.push('trophy-echo');
    await b.save(finish(b.home, { floor: 'straw' }));
    assert.equal(await ed.save(), false);
    assert.match(ed.state().conflict.details.join(' '), /floor.*stone tiles.*straw/i);
    assert.equal(objectOf(ed.home, 'trophy-1').ref, 'trophy-echo');
    assert.equal(await ed.save(), false); // pressing Save again is not a choice
    assert.equal((await open()).version, 1);
    ed.resolve(choice);
    assert.equal(ed.state().conflict, null);
    assert.equal((await open()).version, 1); // choices only affect the private preview
    assert.equal(await ed.save(), true);
    const visitor = await open();
    assert.deepEqual(style(visitor.home), { walls: 'brick', floor: choice === 'mine' ? 'stone-tiles' : 'straw' });
    assert.equal(objectOf(visitor.home, 'trophy-1').ref, 'trophy-echo');
  });
}

test('a choice does not authorize overwriting another intervening version', async () => {
  const { a, b, open } = await tabs();
  const ed = editing(a);
  ed.setStyle({ floor: 'stone-tiles' });
  await b.save(finish(b.home, { floor: 'straw' }));
  assert.equal(await ed.save(), false);
  ed.resolve('mine');
  await b.save(finish(b.home, { floor: 'plum-carpet' }));
  assert.equal(await ed.save(), false);
  assert.match(ed.state().conflict.details.join(' '), /plum carpet/i);
  ed.resolve('saved');
  assert.equal(ed.state().dirty, false);
  assert.equal((await open()).version, 2);
});

test('two valid moves that overlap when combined stay private until repaired', async () => {
  const { a, b, open } = await tabs();
  const ed = editing(a), other = editing(b);
  ed.beginMove('chair'); assert.equal(ed.commit(pick(2, 2)), true);
  other.beginMove('plant'); assert.equal(other.commit(pick(2, 2)), true);
  assert.equal(await other.save(), true);
  assert.equal(await ed.save(), false);
  assert.match(ed.state().error.details.join(' '), /overlap/i);
  assert.equal(await ed.save(), false);
  const visitor = await open();
  assert.deepEqual(objectOf(visitor.home, 'chair').at, [8, 5]);
  assert.deepEqual(objectOf(ed.home, 'plant').at, [2, 2]);
  ed.beginMove('chair'); assert.equal(ed.commit(pick(3, 2)), true);
  assert.equal(await ed.save(), true);
  assert.equal(validateHome((await open()).home).ok, true);
});

test('stand and trophy cards pin the revision shown when opened; never replay over a replaced trophy', async () => {
  const { a, b, open, earned } = await tabs();
  earned.push('trophy-echo', 'trophy-lich');
  await a.refresh();
  await b.refresh();
  const ed = createEditor({ client: a, world: { home: a.home } });
  const outfit = ed.openCard(), trophy = ed.openCard();
  await b.save(finish(withoutTrophy(b.home, 'trophy-2'), { walls: 'brick' }));
  await b.save(withTrophy(b.home, 'trophy-1', 'trophy-lich', earned));
  await a.refresh();
  await outfit((h) => withOutfit(h, 'stand-1', { head: 'diamond-circlet' }));
  await assert.rejects(trophy((h) => withoutTrophy(h, 'trophy-1')), /reopen/i);
  const visitor = await open();
  assert.equal(objectOf(visitor.home, 'trophy-1').ref, 'trophy-lich');
  assert.equal(objectOf(visitor.home, 'stand-1').data.loadout.head, 'diamond-circlet');
  assert.equal(style(visitor.home).walls, 'brick');
});

test('a move and a removal compete; taking the saved move preserves a private finish', async () => {
  const { a, b, open } = await tabs();
  const ed = editing(a), other = editing(b);
  ed.select('chair'); ed.remove();
  ed.setStyle({ floor: 'straw' });
  other.beginMove('chair'); assert.equal(other.commit(pick(2, 2)), true);
  assert.equal(await other.save(), true);
  assert.equal(await ed.save(), false);
  assert.match(ed.state().conflict.details.join(' '), /chair.*removed.*column 3, row 3/i);
  ed.resolve('saved');
  assert.deepEqual(objectOf(ed.home, 'chair').at, [2, 2]);
  assert.equal(await ed.save(), true);
  const visitor = await open();
  assert.equal(style(visitor.home).floor, 'straw');
  assert.deepEqual(objectOf(visitor.home, 'chair').at, [2, 2]);
});

test('two tabs placing the same kind of furniture keep separate pieces', async () => {
  const { a, b, open } = await tabs();
  const ed = editing(a), other = editing(b);
  for (const [e, x] of [[ed, 2], [other, 3]]) {
    e.beginPlace({ kind: 'furniture', ref: 'stool' });
    assert.equal(e.commit(pick(x, 2)), true);
  }
  assert.equal(await other.save(), true);
  assert.equal(await ed.save(), true);
  const visitor = await open();
  const stools = visitor.home.objects.filter((o) => o.ref === 'stool');
  assert.deepEqual(stools.map((o) => o.at[0]).sort(), [2, 3]);
  assert.equal(new Set(stools.map((o) => o.uid)).size, 2);
});

test('undo or removal after submitting one of two new stools always targets the private stool', async () => {
  const { a, b, open } = await tabs();
  const ed = editing(a), other = editing(b);
  for (const [e, x] of [[ed, 2], [other, 3]]) {
    e.beginPlace({ kind: 'furniture', ref: 'stool' });
    assert.equal(e.commit(pick(x, 2)), true);
  }
  await other.save();
  const saving = ed.save();
  ed.remove();
  assert.equal(await saving, false);
  const stools = (h) => h.objects.filter((o) => o.ref === 'stool').map((o) => o.at[0]).sort();
  assert.deepEqual(stools(ed.home), [3]);
  assert.equal(ed.state().conflict, null);
  ed.undo(); assert.deepEqual(stools(ed.home), [2, 3]); assert.equal(ed.state().dirty, false);
  ed.redo(); assert.equal(await ed.save(), true);
  assert.deepEqual(stools((await open()).home), [3]);
});

test('moving and dressing the same stand, even in different slots, are independent', async () => {
  const { a, b, open } = await tabs();
  const ed = editing(a), other = editing(b);
  ed.setLoadout('stand-1', { head: 'diamond-circlet' });
  other.setLoadout('stand-1', { torso: 'rag-tunic' });
  other.beginMove('stand-1'); assert.equal(other.commit(pick(2, 2)), true);
  assert.equal(await other.save(), true);
  assert.equal(await ed.save(), true);
  const stand = objectOf((await open()).home, 'stand-1');
  assert.deepEqual(stand.at, [2, 2]);
  assert.deepEqual(stand.data.loadout, { head: 'diamond-circlet', torso: 'rag-tunic' });
});

function server(onRetry) {
  const posts = [];
  let current = { home: defaultHome(), version: 0, gameVersion: 0, earned: [], guestbook: [] };
  const publish = (home) => { current = { ...current, home, version: current.version + 1, gameVersion: current.gameVersion + 1 }; };
  const response = (status, data) => ({ ok: status === 200, status, json: async () => data });
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  const fetch = async (_, init) => {
    if (!init.body) return response(200, current);
    const post = JSON.parse(init.body);
    posts.push(post);
    if (posts.length === 1) await held;
    else if (posts.length === 2) onRetry?.(publish, current.home);
    if (post.baseVersion !== current.version) return response(409, { code: 'stale', home: current });
    publish(post.payload.home);
    return response(200, { home: current });
  };
  return { open: () => loadHome({ ...options, fetch, storage: null }), posts, publish, release, get home() { return current.home; } };
}

test('HTTP client uses the supplied base, not a more recent refresh', async () => {
  const api = server(), client = await api.open();
  const old = client.home;
  api.publish(finish(old, { walls: 'brick' }));
  await client.refresh();
  api.release();
  await assert.rejects(client.save(old, { baseVersion: 0 }), { code: 'conflict' });
  assert.equal(api.posts[0].baseVersion, 0);
});

test('a held stale reply retries only submitted edits, rebases undo and keeps later edits private', async () => {
  const api = server(), ed = editing(await api.open());
  ed.setStyle({ walls: 'brick' });
  const saving = ed.save();
  assert.equal(api.posts.length, 1);
  ed.select('chair'); ed.remove();
  api.publish(finish(api.home, { floor: 'straw' }));
  api.release();
  assert.equal(await saving, false);
  assert.deepEqual(api.posts.map((p) => p.baseVersion), [0, 1]);
  assert.ok(objectOf(api.home, 'chair'));
  assert.deepEqual(style(api.home), { walls: 'brick', floor: 'straw' });
  assert.equal(ed.state().baseVersion, 2);
  assert.equal(ed.home.objects.some((o) => o.uid === 'chair'), false);
  ed.undo(); assert.equal(ed.state().dirty, false);
  ed.undo(); assert.deepEqual(style(ed.home), { walls: 'plaster', floor: 'straw' });
  ed.redo(); ed.redo();
  assert.equal(await ed.save(), true);
  assert.equal(api.home.objects.some((o) => o.uid === 'chair'), false);
});

test('a second stale reply stops retries, preserves edits and checks for a competing change', async () => {
  const api = server((publish, home) => publish(finish(home, { walls: 'logs' })));
  const ed = editing(await api.open());
  ed.setStyle({ walls: 'brick' });
  const saving = ed.save();
  api.publish(finish(api.home, { floor: 'straw' }));
  api.release();
  assert.equal(await saving, false);
  assert.deepEqual(api.posts.map((p) => p.baseVersion), [0, 1]);
  assert.match(ed.state().conflict.details.join(' '), /brick.*logs/i);
  assert.deepEqual(style(ed.home), { floor: 'straw', walls: 'brick' });
  assert.equal(await ed.save(), false);
  assert.equal(api.posts.length, 2);
  ed.resolve('mine');
  assert.equal(await ed.save(), true);
  assert.equal(api.posts[2].baseVersion, 2);
});

test('a later private edit competing with an independently merged finish still needs a choice', async () => {
  const api = server(), ed = editing(await api.open());
  ed.setStyle({ walls: 'brick' });
  const saving = ed.save();
  ed.setStyle({ floor: 'stone-tiles' });
  api.publish(finish(api.home, { floor: 'straw' }));
  api.release();
  assert.equal(await saving, false);
  assert.deepEqual(style(api.home), { floor: 'straw', walls: 'brick' });
  assert.match(ed.state().conflict.details.join(' '), /stone tiles.*straw/i);
  ed.resolve('saved');
  assert.equal(ed.state().dirty, false);
});

test('removing a freshly placed item during save is not a conflict with server sanitization', async () => {
  const api = server(), ed = editing(await api.open());
  ed.beginPlace({ kind: 'furniture', ref: 'stool' });
  assert.equal(ed.commit(pick(2, 2)), true);
  const saving = ed.save();
  ed.remove();
  api.release();
  assert.equal(await saving, false);
  assert.equal(ed.state().conflict, null);
  assert.equal(await ed.save(), true);
  assert.equal(api.home.objects.some((o) => o.ref === 'stool'), false);
});

test('a discarded pending save cannot retry a stale reply from another session', async () => {
  const api = server(), ed = editing(await api.open());
  ed.setStyle({ walls: 'brick' });
  const saving = ed.save();
  ed.cancel(); ed.start(); ed.setStyle({ walls: 'logs' });
  api.publish(finish(api.home, { floor: 'straw' }));
  api.release();
  assert.equal(await saving, false);
  assert.equal(api.posts.length, 1);
  assert.equal(style(ed.home).walls, 'logs');
  assert.equal(ed.state().error, null);
});

async function builders() {
  const grants = [{ item: 'riveted-vest' }, { item: 'bronze-buckle' }];
  const { a, b, open, earned } = await tabs({ inventory: { cleo: grants } });
  const edit = (client) => {
    const ed = createEditor({ world: { home: client.home }, client, getContext: () => ({
      owned: new Set(grants.map((e) => e.item)), trophies: new Set(client.earned),
    }) });
    ed.start();
    return ed;
  };
  return { mine: edit(a), other: edit(b), open, earned };
}
const expand = (ed, index = 0) => assert.equal(ed.build(ed.plans().filter((p) => p.available)[index].id), true);

test('a private wing keeps its doorway and furnishings when a finish and trophy arrive', async () => {
  const { mine, other, open, earned } = await builders();
  expand(mine);
  mine.placeAuto({ kind: 'furniture', ref: 'stool' });
  const stool = mine.state().selectedObject;
  other.setStyle({ walls: 'brick' });
  earned.push('trophy-echo');
  assert.equal(await other.save(), true);
  assert.equal(await mine.save(), true);
  const { home } = await open();
  assert.equal(style(home).walls, 'brick');
  assert.equal(home.spaces.length, 2);
  assert.ok(home.spaces[0].openings.some((o) => o.to === stool.space));
  assert.equal(objectOf(home, stool.uid).space, stool.space);
  assert.equal(objectOf(home, 'trophy-1').ref, 'trophy-echo');
  assert.equal(validateHome(home).ok, true);
});

test('the same plan in both tabs merges independent finishes and a longer saved extension', async () => {
  const { mine, other, open } = await builders();
  expand(mine); expand(other);
  mine.setStyle({ walls: 'brick' });
  other.setStyle({ floor: 'straw' });
  expand(other);
  assert.equal(await other.save(), true);
  assert.equal(await mine.save(), true);
  const { home } = await open();
  assert.equal(home.spaces.length, 3);
  assert.deepEqual(home.spaces[1].style, { walls: 'brick', floor: 'straw' });
  assert.equal(validateHome(home).ok, true);
});

test('divergent plans require review, retaining saved rooms and independent private edits', async () => {
  const { mine, other, open } = await builders();
  mine.setStyle({ floor: 'straw' });
  expand(mine);
  mine.placeAuto({ kind: 'furniture', ref: 'stool' });
  expand(other, 1);
  other.placeAuto({ kind: 'furniture', ref: 'stool' });
  const savedPiece = other.state().selectedObject;
  assert.equal(await other.save(), true);
  assert.equal(await mine.save(), false);
  assert.equal(mine.state().conflict.plan, true);
  assert.equal(validateHome(mine.home).ok, true);
  mine.resolve('mine'); // a permanent plan cannot be overwritten
  assert.equal(await mine.save(), false);
  assert.equal((await open()).version, 1);
  mine.resolve('saved');
  assert.equal(validateHome(mine.home).ok, true);
  assert.equal(mine.home.spaces[1].id, savedPiece.space);
  assert.equal(objectOf(mine.home, savedPiece.uid).space, savedPiece.space);
  assert.equal(await mine.save(), true);
  const { home } = await open();
  assert.equal(style(home).floor, 'straw');
  assert.equal(home.spaces[1].id, savedPiece.space);
});
