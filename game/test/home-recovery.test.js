import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { checkHomeSet, defaultHome } from '../src/game/home.js';
import { memoryStorage } from '../src/game/inventory.js';
import { createEditor } from '../src/home/edit/editor.js';
import { objectOf, setStyle } from '../src/home/edit/placement.js';

const style = (home) => home.spaces[0].style;
const signal = () => new AbortController().signal;
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

// The store represents one tab. Only save() changes what a visitor can read.
function fixture() {
  const storage = memoryStorage(), posts = [];
  const client = {
    source: 'server', owner: 'cleo', me: 'cleo', canEdit: true, version: 0, home: defaultHome(),
    async save(home, { baseVersion }) {
      posts.push(home);
      if (client.wait) await client.wait.promise;
      if (baseVersion !== client.version) throw Object.assign(new Error('Stale'), { code: 'conflict' });
      client.home = checkHomeSet(home, { earned: client.earned }).home;
      return { home: client.home, version: ++client.version };
    },
  };
  function open(decision = 'stay', options = {}) {
    const world = { home: client.home, setHome(h) { this.home = h; } };
    const drafts = { storage, owner: client.owner, me: client.me, ...options };
    const askLeave = typeof decision === 'function' ? decision : () => decision;
    return createEditor({ world, client, drafts, askLeave });
  }
  function edit(decision, options) {
    const ed = open(decision, options);
    ed.start();
    ed.setStyle({ walls: 'brick' });
    return ed;
  }
  return { storage, client, posts, open, edit };
}

test('clean approval freezes new sessions and active edits until abort, then allows editing', async () => {
  const { open } = fixture();
  const ed = open(() => assert.fail('clean edits never ask'));
  const first = new AbortController(), next = new AbortController();
  assert.equal(await ed.canLeave(first.signal), true);
  ed.start(); assert.equal(ed.active, false);
  first.abort(); ed.start(); assert.equal(ed.active, true);
  assert.equal(await ed.canLeave(next.signal), true);
  ed.setStyle({ walls: 'brick' });
  assert.equal(ed.state().dirty, false);
  next.abort();
  ed.setStyle({ walls: 'brick' });
  assert.equal(ed.state().dirty, true);
});

test('Stay, aborted and superseded decisions never approve or discard the draft', async () => {
  const { edit } = fixture();
  const first = deferred(), second = deferred(), calls = [];
  const ed = edit(({ signal }) => { calls.push(signal); return [first, second][calls.length - 1]?.promise ?? 'stay'; });
  const a = ed.canLeave(signal());
  const ctrl = new AbortController(), b = ed.canLeave(ctrl.signal);
  assert.equal(await a, false); assert.equal(calls[0].aborted, true);
  ctrl.abort(); assert.equal(await b, false); assert.equal(calls[1].aborted, true);
  first.resolve('discard'); second.resolve('save');
  assert.equal(await ed.canLeave(signal()), false);
  assert.equal(style(ed.home).walls, 'brick');
  ed.undo(); assert.equal(ed.state().dirty, false);
});

test('Save only approves after acknowledgement, clears recovery, and locks the room', async () => {
  const { edit, open, client } = fixture();
  client.wait = deferred();
  const ed = edit('save');
  const leaving = ed.canLeave(signal());
  await tick();
  assert.equal(ed.state().saving, true);
  assert.equal(style(client.home).walls, 'plaster');
  client.wait.resolve();
  assert.equal(await leaving, true);
  assert.equal(style(client.home).walls, 'brick');
  ed.start(); assert.equal(ed.active, false);
  ed.dispose(); assert.equal(open().resume(), false);
});

test('aborting a leave save returns immediately and a late acknowledgement cannot close editing', async () => {
  const { client, edit } = fixture();
  client.wait = deferred();
  const ed = edit('save'), ctrl = new AbortController();
  const leaving = ed.canLeave(ctrl.signal);
  await tick();
  ctrl.abort(); assert.equal(await leaving, false);
  client.wait.resolve(); await tick();
  assert.equal(ed.active, true);
  assert.equal(ed.state().dirty, false);
  ed.setStyle({ floor: 'straw' }); assert.equal(ed.state().dirty, true);
});

test('leave Save vetoes errors, conflicts and edits made after submission', async () => {
  const { edit, client } = fixture();
  const ed = edit('save');
  client.wait = deferred();
  const fail = ed.canLeave(signal());
  await tick(); client.wait.reject(new Error('Not now'));
  assert.equal(await fail, false);
  assert.equal(ed.state().error.message, 'Not now');
  client.wait = null;
  client.home = setStyle(client.home, 'main', { walls: 'logs' }); client.version++;
  assert.equal(await ed.canLeave(signal()), false);
  assert.match(ed.state().conflict.details[0], /brick.*logs/i);
  ed.resolve('mine');
  client.wait = deferred();
  const leave = ed.canLeave(signal());
  await tick();
  ed.setStyle({ floor: 'straw' });
  client.wait.resolve();
  assert.equal(await leave, false);
  assert.equal(style(ed.home).floor, 'straw');
  assert.equal(style(client.home).floor, 'oak-planks');
});

test('Discard lets a pending save finish but never restores later, discarded changes', async () => {
  const { edit, open, client } = fixture();
  client.wait = deferred();
  const ed = edit('discard'), saving = ed.save();
  ed.setStyle({ floor: 'straw' });
  assert.equal(await ed.canLeave(signal()), true);
  ed.dispose();
  client.wait.resolve(); await saving;
  assert.deepEqual(style(client.home), { walls: 'brick', floor: 'oak-planks' });
  assert.equal(open().resume(), false);
});

test('Keep Draft freezes edits until failed admission aborts; disposal preserves private work', async () => {
  const { edit, open, posts } = fixture();
  const ed = edit('keep'), ctrl = new AbortController();
  assert.equal(await ed.canLeave(ctrl.signal), true);
  ed.undo(); ed.setStyle({ floor: 'straw' });
  assert.deepEqual(style(ed.home), { walls: 'brick', floor: 'oak-planks' });
  ctrl.abort();
  ed.setStyle({ floor: 'stone-tiles' });
  assert.equal(await ed.canLeave(signal()), true);
  ed.dispose();
  const next = open();
  assert.equal(next.resume(), true);
  assert.deepEqual(style(next.home), { walls: 'brick', floor: 'stone-tiles' });
  assert.equal(posts.length, 0);
  next.cancel();
  assert.equal(open().resume(), false);
});

test('Keep Draft reopens a merged ninth stand for repair without losing the private finish', async () => {
  const { client, open, edit } = fixture();
  const initial = open();
  initial.start();
  const stand = { kind: 'stand', ref: 'armor-stand' };
  for (let i = 0; i < 6; i++) assert.equal(initial.placeAuto(stand), true);
  assert.equal(await initial.save(), true);

  const mine = edit('keep'), other = open('stay', { storage: memoryStorage() });
  other.start();
  for (const [editor, x] of [[mine, 2], [other, 3]]) {
    editor.beginPlace(stand);
    assert.equal(editor.commit({ space: 'main', cell: [x, 1] }), true);
  }
  const privateId = mine.state().selectedObject.uid;
  assert.equal(await other.save(), true);
  assert.equal(await mine.save(), false);
  assert.match(mine.state().error.details.join(' '), /8 armor stands/);
  assert.equal(await mine.canLeave(signal()), true);
  mine.dispose();

  const next = open();
  assert.equal(next.resume(), true);
  assert.equal(style(next.home).walls, 'brick');
  assert.equal(next.home.objects.filter(o => o.kind === 'stand').length, 9);
  assert.equal(checkHomeSet(next.home).ok, false);
  assert.equal(await next.save(), false, 'the public limit still applies');
  assert.equal(style(client.home).walls, 'plaster');
  next.select(privateId);
  next.remove();
  assert.equal(await next.save(), true);
  assert.equal(style(client.home).walls, 'brick');
  assert.equal(open().resume(), false);
});

test('reopening a crowded merge retains every piece and both copies of a disputed trophy', async () => {
  const { client, open, edit } = fixture();
  const home = defaultHome();
  home.spaces[0].size = [20, 20];
  home.objects = Array.from({ length: 148 }, (_, i) => ({
    uid: `plant-${i}`, kind: 'furniture', ref: 'potted-plant', space: 'main', at: [i % 20, Math.floor(i / 20)], rot: 0,
  }));
  client.home = checkHomeSet(home).home;
  const mine = edit('keep'), other = open('stay', { storage: memoryStorage() });
  other.start();
  for (const [editor, x] of [[mine, 1], [other, 2]]) {
    editor.beginPlace({ kind: 'trophy', ref: 'trophy-echo' });
    assert.equal(editor.commit({ space: 'main', cell: [x, 10] }), true);
    editor.beginPlace({ kind: 'furniture', ref: 'potted-plant' });
    assert.equal(editor.commit({ space: 'main', cell: [x, 11] }), true);
  }
  assert.equal(await other.save(), true);
  assert.equal(await mine.save(), false);
  assert.match(mine.state().error.details.join(' '), /150 objects/);
  assert.match(mine.state().error.details.join(' '), /placed twice/);
  const ids = mine.home.objects.map(o => o.uid);
  assert.equal(ids.length, 152);
  assert.equal(await mine.canLeave(signal()), true);
  mine.dispose();

  const next = open();
  assert.equal(next.resume(), true);
  assert.deepEqual(next.home.objects.map(o => o.uid), ids);
  assert.equal(next.home.objects.filter(o => o.kind === 'trophy').length, 2);
  assert.equal(checkHomeSet(next.home).ok, false);
  assert.equal(await next.save(), false);
  assert.equal(client.home.objects.length, 150);
});

test('recovery rejects malformed pieces and invalid saved bases even alongside a repairable overlap', () => {
  const { open } = fixture();
  const home = defaultHome();
  home.objects.push({ ...home.objects[0], uid: 'second-bed' });
  const snapshot = { home, base: { version: 0, home: defaultHome() } };
  const resume = () => open('stay', { storage: { getItem: () => JSON.stringify(snapshot) } }).resume();
  assert.equal(resume(), true);
  home.objects.at(-1).uid = home.objects[0].uid;
  assert.equal(resume(), false);
  home.objects.at(-1).uid = 'second-bed';
  snapshot.base.home = home;
  assert.equal(resume(), false);
});

test('blocked storage never reports Keep Draft as successful', async () => {
  const { edit } = fixture();
  const ed = edit('keep', { storage: { setItem() { throw new Error('full'); } } });
  assert.equal(await ed.canLeave(signal()), false);
  assert.equal(ed.active, true);
  assert.match(ed.state().error.message, /draft/i);
});

test('interrupted drafts are private per player, tab, live/demo and server/local', () => {
  const { edit, open, client, posts } = fixture();
  edit('stay'); // no dispose or beforeunload: simulate abrupt interruption
  assert.equal(open('stay', { owner: 'ada', me: 'ada' }).resume(), false);
  assert.equal(open('stay', { me: 'ada' }).resume(), false);
  assert.equal(open('stay', { preview: true }).resume(), false);
  const otherTab = memoryStorage();
  assert.equal(open('stay', { storage: otherTab }).resume(), false);
  edit('stay', { storage: otherTab }).setStyle({ floor: 'straw' });
  client.source = 'local'; assert.equal(open().resume(), false);
  client.source = 'server'; client.canEdit = false; assert.equal(open().resume(), false);
  client.canEdit = true;
  const next = open();
  assert.equal(next.resume(), true);
  assert.deepEqual(style(next.home), { walls: 'brick', floor: 'oak-planks' });
  next.cancel();
  const other = open('stay', { storage: otherTab });
  assert.equal(other.resume(), true);
  assert.equal(style(other.home).floor, 'straw');
  assert.equal(posts.length, 0);
});

test('recovery merges independent changes, retains new trophies and still asks about competing edits after reload', async () => {
  const { edit, open, client } = fixture();
  const ed = edit('keep');
  ed.select('chair'); ed.remove();
  await ed.canLeave(signal()); ed.dispose();
  client.home = checkHomeSet(setStyle(client.home, 'main', { walls: 'logs', floor: 'straw' }), { earned: ['trophy-echo'] }).home;
  client.version++;
  const first = open();
  assert.equal(first.resume(), true);
  assert.match(first.state().conflict.details[0], /brick.*logs/i);
  first.dispose();
  const second = open();
  assert.equal(second.resume(), true);
  assert.equal(await second.save(), false);
  assert.match(second.state().conflict.details[0], /brick.*logs/i);
  second.resolve('saved');
  assert.deepEqual(style(second.home), { walls: 'logs', floor: 'straw' });
  assert.equal(objectOf(second.home, 'trophy-1').ref, 'trophy-echo');
  assert.equal(objectOf(second.home, 'chair'), null);
  assert.equal(await second.save(), true);
  assert.equal(open().resume(), false);
});

test('interruption while saving: an acknowledged submission is not restored, but a later undo is', async () => {
  for (const undo of [false, true]) {
    const { edit, open, client } = fixture();
    client.wait = deferred(); client.earned = ['trophy-echo'];
    const ed = edit('keep'), saving = ed.save();
    if (undo) ed.undo();
    ed.dispose();
    client.wait.resolve(); await saving;
    const next = open();
    assert.equal(next.resume(), undo);
    if (undo) {
      assert.equal(style(next.home).walls, 'plaster');
      assert.equal(next.state().dirty, true);
      assert.equal(objectOf(next.home, 'trophy-1').ref, 'trophy-echo');
      next.undo(); assert.equal(next.state().dirty, false);
    }
  }
});


test('leave waits for an already submitted save without posting a duplicate or claiming later edits', async () => {
  const { edit, client, posts } = fixture();
  client.wait = deferred();
  const ed = edit('save'), saved = ed.save();
  ed.setStyle({ floor: 'straw' });
  const leaving = ed.canLeave(signal());
  await tick();
  assert.equal(posts.length, 1);
  client.wait.resolve();
  assert.equal(await leaving, false);
  assert.equal(await saved, false);
  assert.equal(ed.state().dirty, true);
  assert.equal(style(client.home).floor, 'oak-planks');
  assert.equal(style(ed.home).floor, 'straw');
});

test('dispose dismisses an outstanding decision and a stale choice cannot erase a replacement draft', async () => {
  const { edit, open } = fixture();
  const question = deferred();
  const previous = edit(() => question.promise), pending = previous.canLeave(signal());
  previous.dispose();
  assert.equal(await pending, false);
  const next = open();
  assert.equal(next.resume(), true);
  next.setStyle({ floor: 'straw' });
  question.resolve('discard'); await tick();
  next.dispose();
  const ed = open();
  assert.equal(ed.resume(), true);
  assert.equal(style(ed.home).floor, 'straw');
});

test('a second interruption keeps an unresolved choice without treating inherited finishes as private edits', async () => {
  const { edit, open, client } = fixture();
  edit('keep').dispose();
  client.home = setStyle(client.home, 'main', { walls: 'logs', floor: 'straw' }); client.version++;
  const previous = open();
  assert.equal(previous.resume(), true);
  assert.equal(previous.state().conflict.details.length, 1);
  previous.dispose();
  client.home = setStyle(client.home, 'main', { floor: 'stone-tiles' }); client.version++;
  const ed = open();
  assert.equal(ed.resume(), true);
  assert.equal(ed.state().conflict.details.length, 1);
  ed.resolve('mine');
  assert.deepEqual(style(ed.home), { walls: 'brick', floor: 'stone-tiles' });
});
