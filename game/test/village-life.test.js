import test from 'node:test';
import assert from 'node:assert/strict';
import { Scene } from 'three';
import { setImmediate as tick } from 'node:timers/promises';
import { createDistrict } from '../src/world/district.js';
import { createJournalStore } from '../src/world/journal.js';
import { memoryStorage } from '../src/game/inventory.js';
import { createVillageLife } from '../src/village/life.js';

function setup(t) {
  const context = new Proxy({}, { get: (o, k) => o[k] ?? (() => {}) });
  class Element extends EventTarget {
    ownerDocument = doc;
    textContent = '';
    children = [];
    style = {};
    dataset = {};
    constructor(tagName) { super(); this.tagName = tagName; }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = children; }
    setAttribute(name, value) { this[name] = value; }
    getContext() { return context; }
    remove() {}
    get all() { return [this, ...this.children.flatMap(el => el.all)]; }
  }
  const doc = { createElement: tag => new Element(tag) };
  const old = globalThis.document;
  globalThis.document = doc;
  const root = doc.createElement('div'), scene = new Scene();
  const district = createDistrict({ seed: 'demo', surveySize: 68, addresses: [{ id: 'ada', slot: 0 }] });
  const data = { me: 'ada', source: 'fixture' };
  const store = createJournalStore({ data, storage: memoryStorage(), seed: district.seed });
  const moves = [];
  let panel, ms = Date.parse('2026-03-02T12:00:00Z');
  const hud = {
    root, get busy() { return !!panel; },
    closePanel() {
      if (!panel) return false;
      panel.onClose?.();
      panel = null;
      return true;
    },
    notify() {},
    openPanel(next) {
      assert.ok(!panel);
      panel = next;
      return () => {
        if (panel !== next) return;
        panel = null;
        next.onClose?.();
      };
    },
  };
  const names = new Map([['ada', 'Ada']]);
  const life = createVillageLife({
    district, me: 'ada', store, names,
    hud, view: { scene, addScenery(group) { scene.add(group); } },
    now: () => ms, sunLongitude: 0, reducedMotion: true,
    ride: () => moves.push('mount'), launchBoat: () => moves.push('boat'),
    travelTo: point => moves.push(point), visitHome: id => moves.push(id),
  });
  function update(point, dt = 0.05) {
    const pose = { x: point.x, z: point.z, yaw: 0, mode: 'idle' };
    life.update(dt, pose);
    life.draw(dt, pose, { night: 0 });
    return pose;
  }
  function click(label) {
    const button = panel.content.all.find(el => el.tagName === 'button' && el.textContent === label);
    assert.ok(button, 'Missing ' + label);
    button.dispatchEvent(new Event('click'));
  }
  t.after(() => {
    life.dispose();
    if (!old) delete globalThis.document; else globalThis.document = old;
  });
  return { life, store, scene, district, names, update, moves, click, get panel() { return panel; }, advance(n) { ms += n; } };
}

test('a keeper, a working counter and a landmark dispatch through the same picker; disposal removes their meshes', async t => {
  const h = setup(t);
  const { district, scene, life, update } = h;
  update(district.spawn);
  assert.equal(life.roots.length, 3);
  assert.ok(life.roots.every(root => scene.children.includes(root)));
  update(life.target('guild'));
  const person = life.target('villager-guild');
  assert.ok(person);
  update(person);
  life.use(person);
  assert.equal(h.panel.title, person.name);
  h.click('Heard a rumour?');
  assert.ok(life.busy);
  life.cancel();
  const stable = life.target('stable');
  assert.equal(life.target('no-such-target'), undefined);
  update(stable);
  assert.equal(life.nearby(stable), stable);
  life.use(stable);
  assert.deepEqual(h.moves, ['mount']);
  const cairn = life.target('pass-cairn');
  update(cairn.landing);
  assert.equal(life.nearby(cairn.landing), cairn);
  life.use(cairn);
  await tick();
  assert.equal((await h.store.get()).records[cairn.id].count, 1);
  h.click('Map');
  h.click('Travel');
  assert.deepEqual(h.moves.at(-1), cairn.landing);
  assert.ok(!life.busy);
  life.dispose();
  assert.equal(scene.children.length, 0);
});

test('Homes keeps the search open as the board and active Gates arrive in either order', t => {
  const h = setup(t);
  const { life, district, moves, click, names } = h;
  const ada = { id: 'ada', slot: 0 }, wren = { id: 'wren', slot: 1 };
  life.open('homes');
  const find = name => h.panel.content.all.find(n => n.textContent === name);
  const search = h.panel.content.all.find(n => n.tagName === 'input');
  search.value = 'wre';
  search.dispatchEvent(new Event('input'));
  assert.ok(find('0 Homes'));

  // The street may arrive before a new player's board entry.
  district.syncHomes([ada, wren]);
  life.syncHomes();
  assert.ok(find('0 Homes'));
  names.set('wren', 'Wren');
  life.syncHomes();
  assert.ok(find('Wren'));
  // A player with historical scores can stay on the board while inactive.
  district.syncHomes([ada]);
  life.syncHomes();
  assert.ok(find('0 Homes'));
  assert.equal(find('Visit'), undefined);
  district.syncHomes([ada, wren]);
  life.syncHomes();
  assert.equal(h.panel.content.all.find(n => n.tagName === 'input'), search);
  assert.equal(search.value, 'wre');
  assert.ok(find('Wren'));
  click('Visit');
  assert.deepEqual(moves, ['wren']);
});

test('a player opts in from shore, sees a peer, finishes at rest and can start a skiff without leaking the session', async t => {
  const h = setup(t);
  const { life, update, click } = h;
  const harbour = life.target('harbour');
  assert.ok(!update(harbour).activity);
  assert.equal(h.panel, undefined);
  life.use(harbour);
  assert.ok(!update(harbour).activity);
  click('Cast line');
  assert.equal(update(harbour).activity, harbour.id);
  life.setPeers([{ ...harbour, id: 'ben', activity: harbour.id }]);
  assert.ok(h.panel.content.all.some(n => n.textContent === '1 other playing nearby'));
  h.advance(4100);
  assert.equal(update(harbour).activity, harbour.id);
  click('Reel in');
  assert.ok(!update(harbour).activity);
  await tick();
  assert.equal((await h.store.get()).records.fishing.count, 1);
  click('Launch skiff');
  assert.deepEqual(h.moves, ['boat']);
  assert.ok(!life.busy);
  life.open('map');
  click('Your Gate');
  assert.deepEqual(h.moves.at(-1), h.district.homes[0].gate);
});
