import test from 'node:test';
import assert from 'node:assert/strict';
import { Scene } from 'three';
import { createDistrict } from '../src/world/district.js';
import { createActivities } from '../src/village/activities.js';

class Element {
  children = [];
  textContent = '';
  style = {};
  dataset = {};
  constructor(tag) { this.tag = tag; }
  append(...nodes) {
    for (const node of nodes) {
      node.remove();
      this.children.push(node);
      node.parent = this;
    }
  }
  remove() {
    if (this.parent) this.parent.children = this.parent.children.filter(c => c !== this);
    this.parent = null;
  }
  setAttribute(key, value) { this[key] = value; }
  addEventListener(event, fn) {
    assert.equal(event, 'click');
    this.click = () => { if (!this.disabled) fn(); };
  }
  get all() { return this.hidden ? [] : [this, ...this.children.flatMap(node => node.all)]; }
}

const district = createDistrict();
const guild = district.venues?.find(v => v.kind === 'guild') ?? { x: -6, z: -2, kind: 'guild', id: 'guild' };
const venue = (kind, id = kind) => kind === 'guild' ? guild : { kind, id, name: kind, x: 2, z: 1 };
const walker = ({ x, z }) => ({ x, z, mode: 'walk', yaw: 0 });

test.beforeEach(t => {
  const old = globalThis.document;
  globalThis.document = { createElement: tag => new Element(tag) };
  t.after(() => {
    if (old === undefined) delete globalThis.document;
    else globalThis.document = old;
  });
});

function village(t, reducedMotion = false) {
  const scene = new Scene(), root = new Element('div');
  const log = [], calls = [], messages = [];
  let clock = 0, pose = walker(guild), dialog;
  const players = Object.freeze([Object.freeze({ id: 'me', name: 'Ana', lp: 100 })]);
  const games = createActivities({
    root, scene, district, players, me: 'me', reducedMotion,
    now: () => clock, notify: text => messages.push(text),
    openPanel(panel) {
      assert.ok(!dialog);
      dialog = panel;
      root.append(panel.content);
      return panel.close = () => {
        panel.content.remove();
        dialog = undefined;
        panel.onClose?.();
      };
    },
    openJournal: () => calls.push('journal'),
    launchBoat: () => calls.push('skiff'),
    ride: () => calls.push('mount'),
    record: (id, detail) => log.push([id, detail]),
  });
  t.after(() => games.dispose());
  function text() { return root.all.map(node => node.textContent).join(' '); }
  function button(label) {
    const node = root.all.find(n => n.tag === 'button' && n.textContent === label);
    assert.ok(node, `Missing button: ${label} in ${text()}`);
    return node;
  }
  function at(time, next = pose) {
    pose = next;
    clock = time;
    games.update(0.016, pose);
  }
  function use(kind, id) {
    const v = venue(kind, id);
    pose = walker(v);
    assert.equal(games.use(v, pose), true);
  }
  return { games, root, scene, at, log, calls, messages, text, button, use, close: () => dialog.close(), click: label => button(label).click() };
}

test('Guild runs only after opt-in, with a shared start, ordered physical checkpoints, time and reset', t => {
  const v = village(t);
  v.games.setPeers([{ ...walker(guild), id: 'pat', activity: 'guild' }]);
  v.at(1000);
  assert.equal(v.games.activity, undefined);
  assert.equal(v.scene.children.length, 0);
  v.use('guild');
  assert.match(v.text(), /1 other/);
  const join = v.button('Join run');
  join.click();
  join.click(); // a queued click on the old panel cannot start a second circuit
  assert.equal(v.games.activity, 'guild');
  const marker = () => v.scene.getObjectByName('Brook circuit');
  assert.ok(marker());
  const square = walker(marker().position);
  assert.ok(Math.abs(square.x) > 2 && Math.abs(square.x) < 5);
  assert.ok(district.clear(square.x, square.z));
  assert.match(v.text(), /4s/);
  v.at(5000);
  let time = 5000;
  function walk(from, to) {
    const steps = Math.ceil(Math.hypot(to.x - from.x, to.z - from.z) / 0.4);
    for (let i = 1; i <= steps; i++) {
      time += 100;
      v.at(time, walker({ x: from.x + (to.x - from.x) * i / steps, z: from.z + (to.z - from.z) * i / steps }));
    }
  }
  walk(guild, square);
  const bridge = walker(marker().position);
  assert.equal(district.ground(bridge.x, bridge.z), 'plank');
  walk(square, guild);
  assert.deepEqual(v.log, [], 'cannot skip the turn');
  walk(guild, bridge);
  assert.deepEqual(walker(marker().position), walker(guild));
  walk(bridge, guild);
  assert.equal(v.games.activity, undefined);
  assert.equal(v.scene.children.length, 0);
  assert.equal(v.root.children.length, 0);
  assert.equal(v.log.length, 1);
  const [[id, { ms }]] = v.log;
  assert.equal(id, 'race');
  assert.ok(ms <= time - 5000 && ms >= time - 5500);
  assert.match(v.messages.at(-1), /\d+\.\d+s/);
  v.use('guild');
  v.click('Join run');
  v.click('Leave run');
  assert.equal(v.scene.children.length, 0);
  assert.equal(v.log.length, 1);
});

test('Guild aborts on travel, teleport or disposal without logging a result; releases beacon', t => {
  const v = village(t, true);
  for (const pose of [{ ...walker(guild), travel: 'mount' }, walker(district.bridges[0]), null]) {
    v.use('guild');
    v.click('Join run');
    let released = false;
    v.scene.traverse(o => o.geometry?.addEventListener('dispose', () => { released = true; }));
    if (pose) v.at(5000, pose);
    else v.games.dispose();
    assert.ok(released);
    assert.equal(v.scene.children.length, 0);
    assert.equal(v.root.children.length, 0);
    assert.equal(v.games.activity, undefined);
  }
  assert.deepEqual(v.log, []);
});

test('Two nearby runners join the same start; an early departure affects only the local runner', t => {
  const a = village(t), b = village(t);
  for (const [participant, time] of [[a, 1600], [b, 2400]]) {
    participant.at(time);
    participant.use('guild');
    participant.click('Join run');
    participant.at(3200);
    assert.match(participant.text(), /Start in 2s/);
  }
  a.games.setPeers([{ ...walker(guild), id: 'ben', activity: b.games.activity }]);
  assert.match(a.text(), /1 other/);
  b.at(3950, { ...walker(guild), z: guild.z + 1 });
  assert.equal(b.games.activity, undefined);
  assert.match(b.messages.at(-1), /False start/);
  a.games.setPeers([]);
  a.at(5000);
  assert.match(a.text(), /Go!.*Square/);
  assert.equal(a.games.activity, 'guild');
  assert.equal(a.games.cancel(), true);
  assert.deepEqual([...a.log, ...b.log], []);
});

test('A cancelled panel cannot be played remotely or after travel, another booth, or disposal', t => {
  const v = village(t);
  assert.equal(v.games.use(venue('stable'), { x: 99, z: 99 }), false);
  assert.equal(v.games.use(guild, { x: 99, z: 99 }), false);
  v.use('harbour');
  v.click('Cast line');
  const stale = v.button('Reel in');
  v.close();
  assert.equal(v.games.activity, undefined);
  v.at(4000);
  stale.click();
  assert.deepEqual(v.log, []);
  v.use('tavern');
  v.click('Play tune');
  v.at(4750, { ...walker(venue('tavern')), travel: 'boat' });
  assert.equal(v.root.children.length, 0);
  v.use('forge');
  v.click('Heat iron');
  v.use('market');
  assert.equal(v.games.activity, undefined);
  v.click('Pear');
  v.at(5300, { x: 100, z: 100 });
  assert.equal(v.games.activity, undefined);
  v.games.dispose();
  assert.equal(v.games.use(guild, walker(guild)), false);
  assert.deepEqual(v.log, []);
  assert.deepEqual(v.calls, []);
});


test('Pier: early, missed and successful casts; travel starts only on request', t => {
  const v = village(t);
  v.use('harbour');
  assert.equal(v.games.activity, undefined);
  v.click('Cast line');
  assert.equal(v.games.activity, 'harbour');
  v.click('Reel in');
  assert.match(v.text(), /early/i);
  v.click('Cast line');
  v.at(5000);
  assert.match(v.text(), /escaped/i);
  assert.deepEqual(v.log, []);
  v.click('Cast line');
  v.at(8000);
  assert.match(v.text(), /bite/i);
  v.click('Reel in');
  assert.deepEqual(v.log, [['fishing', {}]]);
  assert.equal(v.games.activity, undefined);
  v.click('Launch skiff');
  assert.equal(v.root.children.length, 0);
  v.use('stable');
  assert.deepEqual(v.calls, ['skiff', 'mount']);
});

test('Forge: different join times, same hot beat. One strike per beat, three to finish', t => {
  const v = village(t, true);
  v.at(20);
  v.use('forge');
  v.click('Heat iron');
  v.click('Strike');
  assert.match(v.text(), /miss/i);
  v.at(1000);
  v.click('Strike');
  assert.match(v.text(), /0 \/ 3/, 'miss spent the first beat');
  const second = village(t);
  second.at(2300);
  second.use('forge');
  second.click('Heat iron');
  for (const time of [3000, 5000, 7000]) {
    for (const participant of [v, second]) {
      assert.deepEqual(participant.log, []);
      participant.at(time);
      assert.match(participant.text(), /Strike now/);
      participant.click('Strike');
      if (time < 7000) participant.click('Strike');
    }
  }
  assert.deepEqual(v.log, [['forge-work', {}]]);
  assert.deepEqual(second.log, v.log);
  assert.equal(v.games.activity, undefined);
});

test('Tavern: echo visible notes without audio; a wrong note allows replay', t => {
  const v = village(t);
  v.use('tavern');
  v.click('Play tune');
  const phrase = [];
  for (let i = 0; i < 4; i++) {
    v.at(i * 750 + 100);
    phrase.push(v.text().match(/Listen · ([A-G])/)[1]);
  }
  v.at(3000);
  v.click(phrase[0] === 'C' ? 'E' : 'C');
  assert.deepEqual(v.log, []);
  v.click('Replay');
  for (let i = 0; i <= 4; i++) v.at(3000 + i * 750);
  phrase.forEach(v.click);
  assert.deepEqual(v.log, [['music', {}]]);
  assert.equal(v.games.activity, undefined);
});

test('Market: peers are local to this booth, a complete order counts once, closed controls are inert', t => {
  const v = village(t);
  const peer = (id, activity, x = 2) => ({ id, activity, x, z: 1 });
  v.games.setPeers([peer('me', 'market-2'), peer('pat', 'market-2'), peer('tom', 'market'), peer('joe', 'market-2', 200)]);
  v.use('market', 'market-2');
  assert.match(v.text(), /1 other/);
  v.games.setPeers([]);
  assert.doesNotMatch(v.text(), /1 other/);
  v.click('Apple');
  assert.equal(v.games.activity, 'market-2');
  v.click('Apple');
  v.click('Pear');
  v.click('Carrot');
  assert.deepEqual(v.log, []);
  v.click('Carrot');
  assert.deepEqual(v.log, [['market-order', {}]]);
  assert.equal(v.games.activity, undefined);
  v.click('Next order');
  const apple = v.button('Apple');
  assert.equal(v.games.cancel(), true);
  apple.click();
  assert.equal(v.games.activity, undefined);
  assert.equal(v.games.cancel(), false);
  assert.equal(v.log.length, 1);
});

test('Library opens the personal Journal from a clue, never granting the discovery', t => {
  const v = village(t);
  v.use('library');
  assert.match(v.text(), /tide bell/i);
  v.click('Open journal');
  assert.deepEqual(v.log, []);
  assert.deepEqual(v.calls, ['journal']);
  assert.equal(v.root.children.length, 0);
});
