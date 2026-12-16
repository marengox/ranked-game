import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultHome, validateHome, checkHomeSet, LIMITS } from '../src/game/home.js';
import { SLOT_IDS, ITEMS } from '../src/game/catalog.js';
import { FURNITURE } from '../src/game/furniture.js';
import {
  specFor, snapToPick, snapFloor, snapWall, evaluate, rotated, nudged, addObject, removeObject, canRemove, setStyle,
  setStandLoadout, objectOf, doorCells, GHOST_UID, firstFree,
} from '../src/home/edit/placement.js';
import { createHistory } from '../src/home/edit/history.js';
import { catalogTabs } from '../src/home/edit/catalog.js';
import { STAND_SLOTS, choicesFor, withItem, previewLoadout, missingItems } from '../src/home/edit/stand.js';
import { createEditor, describeSaveError } from '../src/home/edit/editor.js';

const room = (home) => home.spaces[0];
const pickCell = (x, z) => ({ object: null, space: 'main', cell: [x, z], wall: null });
const pickWall = (wall, along, y) => ({ object: null, space: 'main', cell: [0, 0], wall: { wall, along, y } });

test('floor snapping centres the piece on the cell and keeps it in the room', () => {
  const home = defaultHome();
  const sofa = specFor('furniture', 'sofa', 'main');
  assert.deepEqual(snapFloor(home, sofa, [6, 5]).at, [5, 5]);        // 2 wide: the cell is its second cell
  assert.deepEqual(snapFloor(home, sofa, [9, 7]).at, [8, 7]);        // clamped at the corner
  assert.deepEqual(snapFloor(home, sofa, [0, 0]).at, [0, 0]);
  const turned = { ...sofa, rot: 1 };
  assert.deepEqual(snapFloor(home, turned, [3, 7]).at, [3, 6]);      // 1 x 2 after rotation, clamped to the south edge
});

test('placing is valid on free cells and invalid on overlaps, with a readable reason', () => {
  const home = defaultHome();
  const ok = evaluate(home, snapToPick(home, specFor('furniture', 'sofa', 'main'), pickCell(3, 4)));
  assert.equal(ok.ok, true);
  const bad = evaluate(home, snapToPick(home, specFor('furniture', 'chest', 'main'), pickCell(0, 0))); // on the bed
  assert.equal(bad.ok, false);
  assert.match(bad.reason, /^Overlaps the bed$/i);
  // the pre-existing objects do not make a candidate invalid
  const messy = addObject(home, { kind: 'furniture', ref: 'stool', space: 'main', at: [0, 0], rot: 0 }); // overlaps the bed
  assert.equal(validateHome(messy).ok, false);
  assert.equal(evaluate(messy, snapToPick(messy, specFor('furniture', 'stool', 'main'), pickCell(5, 5))).ok, true);
});

test('rugs go under furniture; only other rugs block them', () => {
  const home = defaultHome();
  assert.equal(evaluate(home, snapToPick(home, specFor('furniture', 'rug-long', 'main'), pickCell(8, 5))).ok, true);
  assert.equal(evaluate(home, snapToPick(home, specFor('furniture', 'rug-long', 'main'), pickCell(5, 3))).ok, false); // on the round rug
});

test('doorways stay clear', () => {
  const home = defaultHome();
  assert.deepEqual([...doorCells(room(home))].sort(), ['4,7', '5,7']);
  const r = evaluate(home, snapToPick(home, specFor('furniture', 'stool', 'main'), pickCell(4, 7)));
  assert.equal(r.ok, false); assert.match(r.reason, /doorway/i);
  assert.equal(evaluate(home, snapToPick(home, specFor('furniture', 'rug-round', 'main'), pickCell(5, 7))).ok, true); // rugs are walkable
});

test('wall pieces snap to the wall cell and height under the pointer', () => {
  const home = defaultHome();
  const banner = specFor('furniture', 'banner', 'main'); // 1 wide, 2 high
  const s = snapWall(home, banner, pickWall('e', 4, 1));
  assert.deepEqual([s.wall, s.at[0], s.y], ['e', 4, 1]);       // an even size hangs from the pointer cell up
  const top = snapWall(home, banner, pickWall('e', 4, 2));
  assert.equal(top.y, 1);                                      // 1..2, inside the 3-cell storey
  const shelf = snapWall(home, specFor('furniture', 'wall-shelf', 'main'), pickWall('n', 9, 1));
  assert.equal(shelf.at[0], 8);                                // 2 wide, clamped to the wall's end
  assert.equal(evaluate(home, snapWall(home, specFor('furniture', 'mirror', 'main'), pickWall('n', 5, 1))).ok, true);
  // over the existing painting (n wall, cell 1, y 1)
  const over = evaluate(home, snapWall(home, specFor('furniture', 'mirror', 'main'), pickWall('n', 1, 1)));
  assert.equal(over.ok, false); assert.match(over.reason, /painting/i);
  // over the door (s wall 4..5) is not allowed: a door is an opening, a window would be too
  const door = evaluate(home, snapWall(home, specFor('furniture', 'mirror', 'main'), pickWall('s', 4, 1)));
  assert.equal(door.ok, false); assert.match(door.reason, /door/i);
});

test('a wall piece with only the floor under the pointer goes on the nearest wall', () => {
  const home = defaultHome();
  const s = snapToPick(home, specFor('furniture', 'mirror', 'main'), pickCell(9, 4), { y: 2 });
  assert.equal(s.wall, 'e'); assert.equal(s.at[0], 4); assert.equal(s.y, 2);
});

test('against-wall pieces swing to the nearest wall and stand flush', () => {
  const home = removeObject(defaultHome(), 'fireplace');
  const f = specFor('furniture', 'fireplace', 'main');
  const n = snapFloor(home, f, [6, 1]); assert.deepEqual([n.rot, n.at], [0, [5, 0]]);
  const w = snapFloor(home, f, [1, 5]); assert.deepEqual([w.rot, w.at[0]], [1, 0]);   // back to the west wall, 1 x 2 after rotation
  const s = snapFloor(home, f, [4, 6]); assert.deepEqual([s.rot, s.at[1]], [2, 7]);
  const e = snapFloor(home, f, [8, 3]); assert.deepEqual([e.rot, e.at[0]], [3, 9]);
  assert.equal(evaluate(home, e).ok, true);
  const mid = { ...f, at: [4, 3], rot: 0 };
  assert.match(evaluate(home, mid).reason, /against a wall/);
});

test('rotation turns about the centre, clamps, and leaves wall pieces alone', () => {
  const home = defaultHome();
  const sofa = { uid: 's', kind: 'furniture', ref: 'sofa', space: 'main', at: [3, 3], rot: 0 };
  const r = rotated(home, sofa);
  assert.equal(r.rot, 1); assert.deepEqual(r.at, [3, 2]);
  assert.equal(rotated(home, sofa, 4).rot, 0);
  const corner = { ...sofa, at: [8, 7] }; // 2 x 1 in the south-east corner
  assert.deepEqual(rotated(home, corner).at, [8, 6]);
  const painting = objectOf(home, 'painting');
  assert.equal(rotated(home, painting), painting);
  const f = objectOf(home, 'fireplace'), rf = rotated(home, f);
  assert.equal(rf.rot, 1); assert.equal(rf.at[0], 0); // the back follows to the west wall
});

test('nudging moves a cell, wall pieces move along and up', () => {
  const home = defaultHome();
  assert.deepEqual(nudged(home, objectOf(home, 'table'), 1, 0).at, [9, 4]);
  assert.deepEqual(nudged(home, objectOf(home, 'table'), 1, 0).at, [9, 4]);
  assert.deepEqual(nudged(home, objectOf(home, 'lamp'), 1, 0).at, [9, 0]); // already at the east edge
  const p = nudged(home, objectOf(home, 'painting'), 1, -1);
  assert.deepEqual([p.at[0], p.y], [2, 2]);
  assert.equal(nudged(home, p, 0, -1).y, 2);                // storey is 3 tall: y 2 is the top row for a 1-high piece
});

test('only the guestbook lectern cannot be removed', () => {
  const home = defaultHome();
  assert.equal(canRemove(objectOf(home, 'guestbook')).ok, false);
  assert.equal(canRemove(objectOf(home, 'table')).ok, true);
  assert.equal(canRemove({ kind: 'trophy', ref: 'trophy-echo' }).ok, true);
});

test('limits: a full home, the guestbook and stands', () => {
  let home = defaultHome();
  assert.equal(catalogTabs(home)[0].groups.flatMap((g) => g.items).find((i) => i.ref === 'guestbook-lectern').disabled.length > 0, true);
  for (let i = 0; i < LIMITS.stands - 1; i++) home = addObject(home, { kind: 'stand', ref: 'armor-stand', space: 'main', at: [i, 7], rot: 0, data: { loadout: {} } });
  assert.equal(catalogTabs(home)[2].groups[0].items[0].disabled, 'At most 8 armor stands');
  assert.equal(validateHome(home).ok, true);
  const nine = evaluate(home, { kind: 'stand', ref: 'armor-stand', space: 'main', at: [9, 6], rot: 0, data: { loadout: {} } });
  assert.equal(nine.ok, false); assert.match(nine.reason, /8 armor stands/);
});

test('trophies: only earned ones are offered, a placed one moves', () => {
  let home = defaultHome();
  const tabs = catalogTabs(home, { earned: ['trophy-echo', 'trophy-season-haunted'] });
  assert.deepEqual(tabs[1].groups[0].items.map((i) => i.ref), ['trophy-echo', 'trophy-season-haunted']);
  home = addObject(home, { kind: 'trophy', ref: 'trophy-echo', space: 'main', at: [2, 7], rot: 0 });
  assert.deepEqual(catalogTabs(home, { earned: ['trophy-echo'] })[1].groups.map((g) => g.id), ['placed']);
  const ctx = { trophies: new Set() }; // not earned: the same rule as the server
  const cand = snapToPick(home, specFor('trophy', 'trophy-season-haunted', 'main'), pickCell(6, 6));
  assert.match(evaluate(home, cand, ctx).reason, /not earned/);
  assert.equal(evaluate(home, cand, { trophies: new Set(['trophy-season-haunted']) }).ok, true);
  const moved = { ...objectOf(home, 'trophy-1'), at: [3, 7] };
  assert.equal(evaluate(home, moved, { trophies: new Set(['trophy-echo']) }).ok, true);
  assert.notEqual(GHOST_UID, 'trophy-1');
});

test('room styles change through the format only', () => {
  const home = defaultHome();
  const next = setStyle(home, 'main', { floor: 'stone-tiles' });
  assert.deepEqual(next.spaces[0].style, { floor: 'stone-tiles', walls: 'plaster' });
  assert.equal(home.spaces[0].style.floor, 'oak-planks');
  assert.equal(validateHome(next).ok, true);
  assert.equal(validateHome(setStyle(home, 'main', { walls: 'lava' })).ok, false);
});

test('history: undo, redo, branch drop, dirty against the saved state', () => {
  const a = defaultHome(), b = removeObject(a, 'chair'), c = removeObject(b, 'table');
  const h = createHistory(a);
  assert.equal(h.dirty, false); assert.equal(h.push(a), false);
  h.push(b); h.push(c);
  assert.equal(h.dirty, true); assert.equal(h.canUndo, true); assert.equal(h.canRedo, false);
  assert.equal(h.undo(), b); assert.equal(h.canRedo, true);
  assert.equal(h.undo(), a); assert.equal(h.dirty, false);
  assert.equal(h.redo(), b);
  h.push(c); assert.equal(h.canRedo, false); // new edit drops the redo branch
  h.markSaved(); assert.equal(h.dirty, false);
  h.undo(); assert.equal(h.dirty, true);
  const small = createHistory(a, { limit: 3 });
  for (let i = 0; i < 6; i++) small.push(setStyle(a, 'main', { floor: i % 2 ? 'straw' : 'stone-tiles' }).spaces[0].name ? { ...a, v: 1, spaces: [{ ...a.spaces[0], name: 'n' + i }], objects: a.objects } : a);
  assert.ok(small.steps <= 2);
});

test('stands: slots, owned choices, rejected items', () => {
  const owned = new Set(['rag-tunic', 'bronze-buckle', 'gilded-aegis', 'diamond-circlet']);
  assert.ok(STAND_SLOTS.every((s) => SLOT_IDS.includes(s)) && !STAND_SLOTS.includes('aura') && !STAND_SLOTS.includes('hair'));
  assert.deepEqual(choicesFor('belt', owned).map((i) => i.id), ['bronze-buckle']);
  assert.deepEqual(choicesFor('head', owned).map((i) => i.id), ['diamond-circlet']);
  assert.deepEqual(choicesFor('feet', owned), []);
  assert.deepEqual(withItem({}, 'head', 'diamond-circlet', owned), { head: 'diamond-circlet' });
  assert.equal(withItem({}, 'head', 'gilded-aegis', owned), null);            // wrong slot
  assert.equal(withItem({}, 'feet', 'silver-greaves', owned), null);          // not owned
  assert.equal(withItem({}, 'aura', 'challenger-aura', owned), null);
  assert.deepEqual(withItem({ head: 'diamond-circlet', belt: 'x' }, 'head', null, owned), { belt: 'x' });
  assert.deepEqual(previewLoadout({ head: 'a', aura: 'b', belt: null }), { head: 'a' });
  assert.deepEqual(missingItems({ head: 'diamond-circlet', belt: 'zzz' }, owned), ['zzz']);
  let home = setStandLoadout(defaultHome(), 'stand-1', { head: 'diamond-circlet', belt: null });
  assert.deepEqual(objectOf(home, 'stand-1').data.loadout, { head: 'diamond-circlet' });
  assert.equal(validateHome(home, { owned }).ok, true);
  assert.equal(validateHome(home, { owned: new Set() }).ok, false);
});

// ---- the controller against a fake world ----
function fakeWorld(home) {
  const w = { home, ghost: null, selected: null, editing: false, calls: [], setHome(h) { w.home = h; w.calls.push('home'); }, setGhost(g) { w.ghost = g; }, setSelected(u) { w.selected = u; }, setEditMode(b) { w.editing = b; } };
  return w;
}
const ctxOf = () => ({ owned: new Set(['diamond-circlet']), trophies: new Set(['trophy-echo']) });

test('editor: place a sofa, rotate, move, remove, undo and redo', () => {
  const world = fakeWorld(defaultHome()), saved = [];
  const ed = createEditor({ world, client: { save: async (h) => { saved.push(h); } }, getContext: ctxOf });
  ed.start();
  assert.equal(world.editing, true); assert.equal(ed.state().dirty, false);
  ed.beginPlace({ kind: 'furniture', ref: 'sofa' });
  ed.hover(pickCell(3, 5));
  assert.equal(world.ghost.valid, true); assert.deepEqual(world.ghost.at, [2, 5]);
  ed.rotate();                                                  // rotating the piece in hand
  assert.equal(world.ghost.rot, 1);
  ed.hover(pickCell(0, 0));                                     // over the bed
  assert.equal(world.ghost.valid, false);
  assert.equal(ed.commit(), false); assert.match(ed.state().notice, /Overlaps/);
  ed.hover(pickCell(3, 4));
  assert.equal(ed.commit(), true);
  const s = ed.state(); assert.equal(s.selectedObject.ref, 'sofa'); assert.equal(s.selectedObject.rot, 1); assert.equal(s.dirty, true);
  assert.equal(world.ghost, null);
  ed.rotate(); assert.equal(ed.state().selectedObject.rot, 2);
  ed.beginMove(s.selected);
  assert.equal(world.home.objects.some((o) => o.uid === s.selected), false); // lifted out of the room while in hand
  ed.hover(pickCell(6, 6)); assert.equal(world.ghost.valid, true);
  assert.equal(ed.commit(), true);
  assert.equal(world.home.objects.some((o) => o.uid === s.selected), true);
  const at = ed.state().selectedObject.at;
  ed.nudge(1, 0); assert.equal(ed.state().selectedObject.at[0], at[0] + 1);
  ed.remove(); assert.equal(ed.state().selectedObject, null); assert.match(ed.state().notice, /Sofa removed/);
  ed.undo(); assert.equal(ed.state().home.objects.filter((o) => o.ref === 'sofa').length, 1);
  ed.redo(); assert.equal(ed.state().home.objects.filter((o) => o.ref === 'sofa').length, 0);
  while (ed.state().canUndo) ed.undo();
  assert.equal(ed.state().dirty, false);
});

test('editor: the lectern stays, a held piece can be dropped with Remove, cancel restores the world', () => {
  const home = defaultHome(), world = fakeWorld(home);
  const ed = createEditor({ world, client: { save: async () => {} }, getContext: ctxOf });
  ed.start();
  ed.select('guestbook'); ed.remove();
  assert.equal(ed.state().home.objects.some((o) => o.uid === 'guestbook'), true); assert.match(ed.state().notice, /guestbook stays/);
  ed.beginPlace({ kind: 'furniture', ref: 'stool' }); ed.remove(); assert.equal(ed.state().tool, null);
  ed.select('table'); ed.remove();
  assert.equal(world.home.objects.some((o) => o.uid === 'table'), false);
  ed.cancel();
  assert.equal(world.editing, false); assert.equal(world.home.objects.some((o) => o.uid === 'table'), true); assert.equal(world.ghost, null);
});

test('editor: save sends a valid home and leaves edit mode; failures stay readable', async () => {
  const world = fakeWorld(defaultHome()), saved = [];
  let fail = null;
  // the client resolves with the stored copy: the server may have added an earned trophy
  const ed = createEditor({ world, client: { save: async (h) => { if (fail) throw fail; saved.push(h); return { home: { ...h, stored: true } }; } }, getContext: ctxOf });
  ed.start(); ed.select('chair'); ed.remove();
  fail = Object.assign(new Error('x'), { code: 'conflict' });
  assert.equal(await ed.save(), false);
  assert.match(ed.state().error.message, /press Save again/); assert.equal(ed.state().active, true); assert.equal(ed.state().dirty, true);
  fail = Object.assign(new Error('bad'), { errors: [{ path: 'objects[0]', message: 'Overlaps "side-table"' }] });
  assert.equal(await ed.save(), false);
  assert.match(ed.state().error.details[0], /^Bed: Overlaps the side table/);
  fail = new Error('Server said no'); assert.equal(await ed.save(), false); assert.equal(ed.state().error.message, 'Server said no');
  fail = null;
  assert.equal(await ed.save(), true);
  assert.equal(saved.length, 1); assert.equal(world.home.stored, true); assert.equal(saved[0].objects.some((o) => o.uid === 'chair'), false);
  assert.equal(ed.state().active, false); assert.equal(world.editing, false); assert.equal(ed.state().notice, 'Home saved');
  assert.equal(validateHome(saved[0]).ok, true);
});

function heldSave() {
  const world = fakeWorld(defaultHome()), sent = [];
  const reply = {};
  const pending = new Promise((resolve, reject) => { reply.resolve = resolve; reply.reject = reject; });
  const client = {
    home: world.home,
    async save(home) {
      sent.push(home);
      client.home = sent.length === 1 ? await pending : home;
      return { home: client.home };
    },
  };
  const ed = createEditor({ world, client, getHome: () => client.home, getContext: ctxOf });
  ed.start();
  ed.setStyle({ walls: 'brick' });
  const saving = ed.save();
  return { ed, world, client, sent, reply, saving };
}

test('editor: a wall save leaves a later floor change private and undoable until the next save', async () => {
  const { ed, world, client, sent, reply, saving } = heldSave();
  const walls = { walls: 'brick', floor: 'oak-planks' }, both = { ...walls, floor: 'stone-tiles' };
  assert.equal(ed.state().changedWhileSaving, false);
  ed.setStyle({ floor: 'stone-tiles' });
  assert.deepEqual(room(world.home).style, both);
  assert.equal(ed.state().saving, true);
  assert.equal(ed.state().changedWhileSaving, true);
  assert.equal(await ed.save(), false); // Ctrl+S while the Save button is disabled
  assert.equal(sent.length, 1);
  assert.deepEqual(room(sent[0]).style, walls);
  reply.resolve(sent[0]);
  assert.equal(await saving, false); // neither button nor keyboard should run onLeave
  assert.deepEqual(room(client.home).style, walls);
  assert.deepEqual(room(world.home).style, both);
  assert.equal(ed.active && world.editing, true);
  assert.equal(ed.state().saving, false);
  assert.equal(ed.state().dirty, true);
  assert.notEqual(ed.state().notice, 'Home saved');
  ed.undo();
  assert.deepEqual(room(world.home).style, walls);
  assert.equal(ed.state().dirty, false);
  ed.redo();
  assert.deepEqual(room(world.home).style, both);
  assert.equal(ed.state().dirty, true);
  assert.equal(await ed.save(), true);
  assert.equal(sent.length, 2);
  assert.deepEqual(room(client.home).style, both);
  assert.equal(ed.active || world.editing, false);
  assert.equal(ed.state().notice, 'Home saved');
});

test('editor: undo during save is private even when it returns to the initial home', async () => {
  const { ed, world, sent, reply, saving } = heldSave();
  ed.undo();
  reply.resolve(sent[0]);
  assert.equal(await saving, false);
  assert.equal(room(world.home).style.walls, 'plaster');
  assert.equal(ed.state().dirty, true);
  ed.redo();
  assert.equal(room(world.home).style.walls, 'brick');
  assert.equal(ed.state().dirty, false);
});

test('editor: undoing a later edit before the reply leaves redo available', async () => {
  const { ed, world, sent, reply, saving } = heldSave();
  ed.setStyle({ floor: 'stone-tiles' });
  ed.undo();
  reply.resolve(sent[0]);
  assert.equal(await saving, false);
  assert.equal(ed.state().dirty, false);
  ed.redo();
  assert.equal(room(world.home).style.floor, 'stone-tiles');
});

test('editor: a failed pending save keeps both changes and the previous undo checkpoint', async () => {
  const { ed, world, reply, saving } = heldSave();
  ed.setStyle({ floor: 'stone-tiles' });
  reply.reject(new Error('Not saved'));
  assert.equal(await saving, false);
  assert.equal(ed.state().saving, false);
  assert.equal(ed.state().error.message, 'Not saved');
  assert.deepEqual(room(world.home).style, { walls: 'brick', floor: 'stone-tiles' });
  ed.undo(); assert.equal(ed.state().dirty, true);
  ed.undo(); assert.equal(ed.state().dirty, false);
  ed.redo(); ed.redo();
  assert.equal(await ed.save(), true);
});

for (const result of ['success', 'failure']) {
  test(`editor: a discarded session's late ${result} cannot finish or change a new edit`, async () => {
    const { ed, world, sent, reply, saving } = heldSave();
    ed.setStyle({ floor: 'straw' });
    ed.cancel();
    assert.equal(ed.active, false);
    assert.equal(ed.state().saving, false);
    assert.equal(room(world.home).style.floor, 'oak-planks');
    ed.start();
    ed.setStyle({ floor: 'stone-tiles' });
    if (result === 'success') reply.resolve(sent[0]);
    else reply.reject(new Error('Stale failure'));
    assert.equal(await saving, false);
    assert.equal(ed.active && world.editing, true);
    assert.equal(ed.state().saving, false);
    assert.equal(ed.state().dirty, true);
    assert.equal(ed.state().error, null);
    assert.notEqual(ed.state().notice, 'Home saved');
    assert.equal(room(world.home).style.floor, 'stone-tiles');
    ed.undo(); assert.equal(room(world.home).style.floor, 'oak-planks');
    ed.redo(); assert.equal(room(world.home).style.floor, 'stone-tiles');
    ed.cancel();
    assert.deepEqual(world.home, result === 'success' ? sent[0] : defaultHome());
  });
}

test('editor: a trophy placed by the save survives later edits, undo, redo and discard', async () => {
  const { ed, world, sent, reply, saving } = heldSave();
  ed.setStyle({ floor: 'stone-tiles' });
  const stored = checkHomeSet(sent[0], { earned: ['trophy-echo'] }).home;
  reply.resolve(stored);
  assert.equal(await saving, false);
  assert.deepEqual(world.home.objects, stored.objects);
  ed.undo();
  assert.deepEqual(world.home, stored);
  assert.equal(ed.state().dirty, false);
  ed.undo(); assert.deepEqual(world.home.objects, stored.objects);
  ed.redo(); ed.redo();
  assert.deepEqual(world.home.objects, stored.objects);
  assert.equal(room(world.home).style.floor, 'stone-tiles');
  ed.cancel(); assert.deepEqual(world.home, stored);
});

test('editor: a later placement and a newly awarded trophy can share the next save, not the same cell', async () => {
  const { ed, world, sent, reply, saving } = heldSave();
  const stored = checkHomeSet(sent[0], { earned: ['trophy-echo'] }).home;
  const trophy = stored.objects.find((o) => o.kind === 'trophy');
  ed.beginPlace({ kind: 'furniture', ref: 'stool' });
  assert.equal(ed.commit(pickCell(...trophy.at)), true);
  reply.resolve(stored);
  assert.equal(await saving, false);
  assert.deepEqual(ed.state().selectedObject.at, trophy.at);
  assert.notDeepEqual(objectOf(world.home, trophy.uid).at, trophy.at);
  assert.equal(await ed.save(), true);
  assert.equal(validateHome(sent[1], ctxOf()).ok, true);
  assert.equal(objectOf(sent[1], trophy.uid).ref, 'trophy-echo');
});

test('editor: stand outfits and room styles are undoable steps', () => {
  const world = fakeWorld(defaultHome());
  const ed = createEditor({ world, client: { save: async () => {} }, getContext: ctxOf });
  ed.start();
  ed.setLoadout('stand-1', { head: 'diamond-circlet' });
  assert.deepEqual(objectOf(world.home, 'stand-1').data.loadout, { head: 'diamond-circlet' });
  ed.setStyle({ walls: 'brick' }); assert.equal(world.home.spaces[0].style.walls, 'brick');
  ed.undo(); assert.equal(world.home.spaces[0].style.walls, 'plaster');
  ed.undo(); assert.deepEqual(objectOf(world.home, 'stand-1').data.loadout, {});
});

test('describeSaveError covers offline and plain errors', () => {
  assert.match(describeSaveError(new TypeError('Failed to fetch')).message, /reach the server/);
  assert.match(describeSaveError({}).message, /Saving failed/);
  assert.ok(FURNITURE.length > 0 && ITEMS.length > 0);
});

test('keyboard placement finds a free spot, near the middle, wall pieces on a wall', () => {
  const home = defaultHome(), ctx = {};
  const sofa = firstFree(home, specFor('furniture', 'sofa', 'main'), ctx);
  assert.equal(evaluate(home, sofa, ctx).ok, true);
  assert.ok(sofa.at[0] >= 2 && sofa.at[0] <= 6);
  const mirror = firstFree(home, specFor('furniture', 'mirror', 'main'), ctx);
  assert.ok(mirror.wall && evaluate(home, mirror, ctx).ok);
  const world = fakeWorld(home);
  const ed = createEditor({ world, client: { save: async () => {} }, getContext: ctxOf });
  ed.start();
  assert.equal(ed.placeAuto({ kind: 'furniture', ref: 'bench' }), true);
  assert.equal(ed.state().selectedObject.ref, 'bench'); assert.equal(ed.state().dirty, true);
  // a full home refuses
  let full = home;
  for (let i = 0; i < 150; i++) full = { ...full, objects: [...full.objects, { uid: 'f' + i, kind: 'furniture', ref: 'rug-long', space: 'main', at: [0, 0], rot: 0 }] };
  const fw = fakeWorld(full), fe = createEditor({ world: fw, client: { save: async () => {} }, getContext: ctxOf });
  fe.start(); assert.equal(fe.placeAuto({ kind: 'furniture', ref: 'stool' }), false); assert.match(fe.state().notice, /no free spot/);
});
