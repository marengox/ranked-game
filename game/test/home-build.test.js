import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ITEMS } from '../src/game/catalog.js';
import { loadHome } from '../src/game/home-client.js';
import { validateHome } from '../src/game/home.js';
import { memoryStorage } from '../src/game/inventory.js';
import { ownedSet } from '../src/hud/equipment/model.js';
import { createEditor } from '../src/home/edit/editor.js';
import { buildMenu, roomOptions } from '../src/home/ui/build-menu.js';

const grants = ITEMS.filter((i) => i.source.kind === 'rank').map((i) => ({ item: i.id, week: 1, reason: i.source.rank }));
const stool = { kind: 'furniture', ref: 'stool' };
const room = (editor) => editor.home.spaces.find((r) => r.id === editor.state().space);
const options = (editor) => editor.plans().filter((p) => p.available);

async function fixture(entries = grants) {
  const game = { inventory: { cleo: entries, ada: grants } };
  const store = memoryStorage(), session = memoryStorage();
  const open = () => loadHome({ owner: 'cleo', me: 'cleo', game, preview: true, storage: store, fetch: null });
  const client = await open();
  const world = {
    home: client.home,
    setHome(home) { this.home = home; },
    setLevel(level) { this.level = level; },
    frameRoom(id) {
      assert.equal(this.home.spaces.find((r) => r.id === id).level, this.level);
      this.framed = id;
    },
  };
  const edit = () => createEditor({
    world, client, getContext: () => ({ owned: ownedSet(game.inventory.cleo), trophies: new Set(client.earned) }),
    drafts: { owner: 'cleo', me: 'cleo', preview: true, storage: session }, askLeave: () => 'keep',
  });
  const ed = edit();
  ed.start();
  return { ed, game, world, client, edit, open };
}

test('plans reflect permanent owner grants; preview, failed build and navigation are not edits', async () => {
  const { ed, game, world } = await fixture([]);
  assert.equal(options(ed).length, 0);
  assert.equal(ed.build(ed.plans()[0].id), false);
  game.inventory.cleo = [{ item: 'riveted-vest', week: 1, reason: 'Iron' }];
  const [first, second] = options(ed);
  assert.equal(first.rank, 'Iron');
  assert.notEqual(first.id, second.id);
  assert.ok(second.preview.length);
  assert.equal(world.home.spaces.length, 1);
  assert.equal(ed.state().canUndo, false);
  assert.equal(ed.build(second.id), true);
  assert.deepEqual(room(ed), second.preview[0]);
  assert.equal(options(ed).length, 0);
  assert.equal(ed.plans().find((p) => p.id === first.id).built, false);
  ed.undo();
  assert.equal(ed.state().dirty, false);
  assert.equal(world.framed, 'main');
  ed.redo();
  assert.equal(world.framed, room(ed).id);
  ed.cancel();
  assert.equal(world.home.spaces.length, 1);
});

test('build upstairs, decorate, keep private across a reload, then publish and revisit', async () => {
  const { ed, world, edit, open } = await fixture();
  for (let i = 0; i < 3; ++i) assert.equal(ed.build(options(ed)[1].id), true);
  const upper = room(ed).id;
  assert.equal(world.level, 1);
  assert.equal(world.framed, upper);
  assert.equal(ed.placeAuto(stool), true);
  const piece = ed.state().selectedObject;
  assert.equal(piece.space, upper);
  ed.setStyle({ floor: 'straw' });
  assert.equal(ed.selectRoom('missing'), false);
  assert.equal(ed.selectRoom('main'), true);
  assert.equal(ed.state().selected, null);
  assert.equal(world.level, 0);
  ed.select(piece.uid);
  assert.equal(world.framed, upper);
  assert.equal(await ed.canLeave(new AbortController().signal), true);
  ed.dispose();
  assert.equal((await open()).home.spaces.length, 1);
  const next = edit();
  assert.equal(next.resume(), true);
  assert.equal(world.framed, upper);
  assert.equal(room(next).style.floor, 'straw');
  assert.equal(await next.save(), true);
  const saved = (await open()).home;
  assert.equal(saved.spaces.length, 4);
  assert.equal(saved.objects.find((o) => o.uid === piece.uid).space, upper);
  assert.equal(edit().resume(), false);
  next.start();
  next.selectRoom(upper);
  assert.equal(next.state().dirty, false);
  next.setStyle({ walls: 'brick' });
  assert.equal(await next.save(), true);
  assert.equal((await open()).home.spaces.find((r) => r.id === upper).style.walls, 'brick');
});

test('pointer drops use the picked room, including a move to another floor', async () => {
  const { ed, world } = await fixture();
  ed.build(options(ed)[0].id);
  const wing = room(ed);
  ed.selectRoom('main');
  ed.beginPlace(stool);
  assert.equal(ed.commit({ space: wing.id, cell: [2, 2] }), true);
  const { uid, space } = ed.state().selectedObject;
  assert.equal(space, wing.id);
  assert.equal(world.framed, wing.id);
  // In a cutaway the visible wall can be in front of a different room's floor.
  ed.beginPlace({ kind: 'furniture', ref: 'painting' });
  assert.equal(ed.commit({ space: 'main', wallSpace: wing.id, wall: { wall: 's', along: 3, y: 1 } }), true);
  assert.equal(ed.state().selectedObject.space, wing.id);
  assert.equal(ed.build(options(ed)[0].id), true);
  assert.equal(ed.build(options(ed)[0].id), true);
  const upper = room(ed);
  ed.select(uid);
  ed.beginMove(uid);
  ed.selectRoom(upper.id);
  assert.equal(ed.commit({ space: upper.id, cell: [1, 1] }), true);
  assert.equal(ed.state().selectedObject.space, upper.id);
  assert.equal(world.level, 1);
  assert.equal(validateHome(ed.home).ok, true);
});

test('a private plan added during Save stays undoable without removing the acknowledged plan', async () => {
  const { ed, open } = await fixture();
  ed.build(options(ed)[0].id);
  const saving = ed.save();
  ed.build(options(ed)[0].id);
  assert.equal(await saving, false);
  assert.equal((await open()).home.spaces.length, 2);
  assert.equal(ed.home.spaces.length, 3);
  ed.undo();
  assert.equal(ed.state().dirty, false);
  ed.undo();
  assert.equal(ed.home.spaces.length, 2);
  ed.redo(); ed.redo();
  assert.equal(await ed.save(), true);
  assert.equal((await open()).home.spaces.length, 3);
});

test('through Challenger every addition can be framed, decorated and saved', async () => {
  const { ed, world, open } = await fixture();
  for (let i = 0; i < 7; i++) assert.equal(ed.build(options(ed)[0].id), true);
  assert.equal(options(ed).length, 0);
  assert.equal(world.level, 3);
  for (const r of ed.home.spaces.slice(1)) {
    assert.equal(ed.selectRoom(r.id), true);
    assert.equal(world.level, r.level);
    assert.equal(ed.placeAuto(stool), true);
    assert.equal(ed.state().selectedObject.space, r.id);
  }
  const count = ed.home.spaces.length;
  assert.equal(await ed.save(), true);
  assert.equal((await open()).home.spaces.length, count);
});

test('blocked plans explain which piece to move and the menu refreshes after the move', async () => {
  const { ed } = await fixture([{ item: 'riveted-vest' }]);
  const menu = () => buildMenu(ed.state(), ed.plans());
  const door = { space: 'main', cell: [0, 5] };
  ed.beginPlace(stool);
  assert.equal(ed.commit(door), true);
  assert.match(menu(), /Move the Stool.*doorway/i);
  assert.match(menu(), /Reach Bronze/);
  assert.equal(ed.build(options(ed)[0].id), false);
  ed.remove();
  assert.match(menu(), /ADD TO DRAFT/);
  assert.equal(ed.build(options(ed)[0].id), true);
  assert.match(menu(), /Iron · Draft/);
  assert.match(roomOptions(ed.home.spaces), /Floor 1 · Oak study/);
});

test('a merged doorway obstruction is recoverable and can be repaired after another reload', async () => {
  const { ed, edit, open } = await fixture();
  const other = await open();
  ed.build(options(ed)[0].id);
  const h = structuredClone(other.home);
  h.objects.push({ uid: 'blocker', ...stool, rot: 0, at: [0, 5], space: 'main' });
  await other.save(h);
  assert.equal(await ed.save(), false);
  assert.match(ed.state().error.details.join(' '), /doorway/);
  assert.equal(ed.home.spaces.length, 2);
  ed.dispose();
  const next = edit();
  assert.equal(next.resume(), true);
  next.beginMove('blocker');
  assert.equal(next.commit({ space: 'main', cell: [2, 2] }), true);
  assert.equal(await next.save(), true);
  assert.equal((await open()).home.spaces.length, 2);
});

test('a saved plan choice survives two interruptions and keeps unrelated edits after resolution', async () => {
  const { ed, client, edit, open } = await fixture();
  const other = await open();
  ed.setStyle({ floor: 'straw' });
  ed.build(options(ed)[0].id);
  ed.dispose();
  const second = createEditor({ client: other, world: { home: other.home }, getContext: () => ({ owned: ownedSet(grants) }) });
  second.start();
  second.build(options(second)[1].id);
  assert.equal(await second.save(), true);
  await client.refresh();
  const review = edit();
  assert.equal(review.resume(), true);
  assert.equal(review.state().conflict.plan, true);
  review.dispose();
  const next = edit();
  assert.equal(next.resume(), true);
  assert.equal(next.state().conflict.plan, true);
  next.resolve('saved');
  assert.equal(next.home.spaces[0].style.floor, 'straw');
  assert.equal(next.home.spaces[1].id, client.home.spaces[1].id);
  assert.equal(await next.save(), true);
});

test('gardens take floor decorations, but do not offer invisible walls for a painting', async () => {
  const { ed } = await fixture();
  ed.build(options(ed)[0].id);
  ed.build(options(ed)[0].id);
  assert.equal(room(ed).kind, 'garden');
  assert.equal(ed.placeAuto({ kind: 'furniture', ref: 'painting' }), false);
  const garden = room(ed).id;
  ed.beginMove('painting');
  ed.selectRoom(garden);
  assert.equal(ed.commit({ space: garden, cell: [2, 2] }), false);
  ed.endTool();
  assert.equal(ed.placeAuto(stool), true);
});
