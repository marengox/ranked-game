import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDistrict } from '../src/world/district.js';
import { createFieldbook } from '../src/village/journal/progress.js';

test('the six landmarks sit on their landforms, with dry, open visitor landings', () => {
  for (const seed of ['demo', 'ranked', 'aster', 'beech']) {
    const addresses = Array.from({ length: 18 }, (_, slot) => ({ id: String(slot), slot }));
    const district = createDistrict({ seed, addresses });
    const sites = district.discoveries;
    assert.equal(sites.length, 6, seed);
    assert.equal(new Set(sites.map(s => s.id)).size, sites.length);
    for (const { id, x, y, z, landing, radius } of sites) {
      assert.equal(y, district.height(x, z));
      assert.equal(district.clear(x, z), false, 'the carving blocks walking through it');
      assert.ok(!['path', 'cobble', 'plank', 'water'].includes(district.ground(x, z)), id);
      for (const { center } of district.homes) {
        assert.ok(Math.abs(center.x - x) > 6 || Math.abs(center.z - z) > 6, id);
      }
      assert.ok(district.clear(landing.x, landing.z));
      assert.notEqual(district.ground(landing.x, landing.z), 'water');
      const distance = Math.hypot(landing.x - x, landing.z - z);
      assert.ok(distance >= 1 && distance <= radius);
      if (id === 'pass-cairn') assert.ok(y >= 7 && z < -60);
      if (id === 'summit-light') assert.ok(y >= 14 && x < 0);
      if (id === 'tide-bell') assert.equal(district.ground(x, z), 'sand');
      if (['pool-heron', 'spring-lotus', 'reef-wheel'].includes(id)) {
        assert.ok([[1,0],[-1,0],[0,1],[0,-1]].some(([dx, dz]) =>
          district.ground(x + dx, z + dz) === 'water'), id);
      }
    }
  }
});

function fixture() {
  const district = createDistrict({ addresses: [{ id: 'me', slot: 0 }, { id: 'guest', slot: 1 }] });
  const cells = [], records = {}, pending = [];
  const store = {
    async get() { return { cells: [...cells], records: { ...records } }; },
    async reveal(keys) { cells.push(...keys); return this.get(); },
    async record(id, detail) {
      pending.push([id, detail]);
      records[id] = { count: (records[id]?.count ?? 0) + 1, bestMs: detail?.ms };
      return this.get();
    },
  };
  const start = () => createFieldbook({ district, me: 'me', store });
  return { district, cells, pending, start };
}

test('reveal is sparse and local even across a jump, idle frames and a later visit', async () => {
  const { start, cells } = fixture();
  const book = start();
  await book.ready;
  for (let i = 0; i < 120; i++) book.update({ x: -0.2, z: 0 });
  assert.ok(cells.includes('-1,0'));
  const first = cells.length;
  assert.ok(first > 1 && first < 12);
  book.update({ x: 4095, z: 4095 });
  assert.ok(cells.includes('255,255'));
  assert.ok(cells.every(k => k.split(',').every(v => v >= -256 && v <= 255)));
  assert.ok(cells.length < first + 12);
  const next = start();
  await next.ready;
  next.update({ x: -0.2, z: 0 });
  assert.equal(new Set(cells).size, cells.length, 'do not resend known cells');
});

test('only interaction unlocks a hidden site; safe destinations are resolved from the district, not caller coordinates', async () => {
  const { start, district, pending } = fixture();
  const book = start();
  await book.ready;
  const site = district.discoveries[0];
  book.update(district.spawn);
  assert.equal(book.inspect(site), false);
  assert.equal(book.destination(site.id), undefined);
  assert.deepEqual(book.destination('centre').point, district.spawn);
  assert.deepEqual(book.destination('gate').point, district.homes[0].gate);
  assert.equal(book.destination('place-guild'), undefined);
  const guild = district.venues.find(v => v.kind === 'guild');
  book.update(guild);
  assert.equal(book.destination('place-guild').point.x, guild.x);
  book.update(site.landing);
  assert.equal(book.nearby(site.landing), site);
  assert.equal(book.destination(site.id), undefined);
  assert.equal(book.record(site.id), false);
  assert.equal(book.inspect(site), true);
  assert.equal(book.inspect(site), true);
  assert.equal(pending.filter(([id]) => id === site.id).length, 1);
  assert.deepEqual(book.destination(site.id).point, site.landing);
  const next = start();
  await next.ready;
  assert.deepEqual(next.destination(site.id).point, site.landing);
  district.clear = () => false;
  assert.equal(next.destination(site.id), undefined);
});

test('completed games retain best time; swims are personal one-time notes, not activity counts', async () => {
  const { start, pending } = fixture();
  const book = start();
  await book.ready;
  book.update({ x: 0, z: 45, travel: 'swim' });
  book.update({ x: 0, z: 46, travel: 'swim' });
  await book.record('race', { ms: 13501 });
  assert.deepEqual(pending, [['swim', undefined], ['race', { ms: 13501 }]]);
  assert.equal(book.records.race.bestMs, 13501);
  const other = fixture().start();
  await other.ready;
  assert.equal(other.records.swim, undefined);
});

test('each landmark is a single clickable voxel sculpt with an illustrated face and shared, disposable material', async () => {
  const { createDiscoveryArt } = await import('../src/village/art/discovery.js');
  const { district } = fixture();
  const sites = district.discoveries;
  const art = createDiscoveryArt(sites);
  assert.equal(art.root.children.length, sites.length);
  let freed = 0;
  const material = art.root.children[0].material;
  material.addEventListener('dispose', () => freed++);
  for (const site of sites) {
    const mesh = art.root.children.find(m => m.userData.interactionId === site.id);
    assert.deepEqual(mesh.position.toArray(), [site.x, site.y, site.z]);
    assert.equal(mesh.material, material);
    const g = mesh.geometry;
    g.computeBoundingBox();
    assert.ok(g.boundingBox.max.y > 0.8 && g.boundingBox.max.y < 3);
    assert.ok(g.attributes.color.count > 200);
    g.addEventListener('dispose', () => freed++);
    const face = art.faces.get(site.id);
    assert.ok(face.length > 500 && face.length < 2400);
  }
  art.dispose();
  assert.equal(freed, sites.length + 1);
});

function mockDocument() {
  class Element extends EventTarget {
    constructor(tag) {
      super();
      this.tagName = tag;
      this.children = [];
      this.style = {};
      this.ownerDocument = doc;
    }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = children; }
    setAttribute(key, value) { this[key] = value; }
    getContext() { return context; }
    remove() {}
    focus() {}
  }
  const context = new Proxy({}, { get: (o, k) => o[k] ?? (() => {}) });
  const doc = { createElement: tag => new Element(tag) };
  return doc;
}

test('drawing the chart samples only revealed terrain, caching each tile across pans and zooms', async () => {
  const { createChart } = await import('../src/village/journal/map.js');
  const doc = mockDocument(), canvas = doc.createElement('canvas');
  const samples = [];
  const district = {
    homes: [], venues: [], trees: [],
    site(x, z) {
      samples.push([x, z]);
      return { y: 0, surface: x === -1 ? 'path' : 'grass', green: 0.5 };
    },
  };
  const pose = { x: 0, z: 0, yaw: 0 };
  const book = { cells: new Set(['-1,0', '200,200']), pose, destinations: () => [] };
  const chart = createChart(canvas, district, book, () => {});
  chart.centre(pose);
  chart.zoom(1);
  assert.equal(samples.length, 16 * 16);
  assert.ok(samples.every(([x, z]) => x < 0 && z >= 0 && x >= -16 && z < 16));
  book.cells.add('0,0');
  chart.centre(pose);
  assert.equal(samples.length, 2 * 16 * 16);
});

test('the public journal routes visits, opens an illustrated note, and never turns a clue into fast travel', async () => {
  const { createJournal } = await import('../src/village/journal.js');
  const { Scene, Raycaster, Vector3 } = await import('three');
  const { district } = fixture(), scene = new Scene();
  const root = mockDocument().createElement('div');
  const trips = [], visits = [], saved = [];
  const players = [{ id: 'me', name: 'One' }, { id: 'guest', name: '<two>' }];
  // The directory must remain searchable past the first visible batch.
  for (let i = 2; i < 500; i++) {
    const id = 'owner-' + i;
    players.push({ id, name: 'Owner ' + i });
    district.homes.push({ id, center: { x: i * 20, z: -500 } });
  }
  let panel;
  const journal = createJournal({
    root, scene, district, me: 'me', players,
    store: {
      async get() { return { cells: [], records: {} }; },
      async record(id) { saved.push(id); return { records: { [id]: { count: 1 } } }; },
      async reveal() {},
    },
    openPanel(next) {
      panel = next;
      return () => { next.onClose?.(); panel = null; };
    },
    notify() {}, travelTo: point => { trips.push(point); return true; }, visitHome: id => visits.push(id),
  });
  assert.ok(journal.root === scene.children[0], 'public discovery root is the attached mesh group');
  journal.root.updateMatrixWorld();
  for (const { x, y, z, id } of journal.targets) {
    const ray = new Raycaster(new Vector3(x, y + 4, z), new Vector3(0, -1, 0));
    assert.equal(ray.intersectObject(journal.root, true)[0]?.object.userData.interactionId, id);
  }
  function find(test, node = panel.content) {
    if (test(node)) return node;
    for (const child of node.children) {
      const found = find(test, child);
      if (found) return found;
    }
  }
  const button = text => find(n => n.tagName === 'button' && n.textContent === text);
  const click = label => button(label).dispatchEvent(new Event('click'));
  journal.update(0, district.spawn);
  await Promise.resolve();
  journal.open();
  click('Your Gate');
  assert.deepEqual(trips, [district.homes[0].gate]);
  journal.open('journal');
  assert.equal(button('Travel'), undefined);
  click('Guide');
  journal.update(0.016, district.spawn);
  assert.equal(root.children[0].hidden, false);
  assert.match(root.children[0].textContent, /Blue Pass/);
  journal.update(0.016, { ...district.spawn, activity: 'guild' });
  assert.equal(root.children[0].hidden, true);
  journal.update(0.016, district.venues.find(v => v.kind === 'guild'));
  journal.open('journal');
  click('Activities');
  assert.ok(find(n => n.textContent.includes('Guild Hall')));
  click('Homes');
  assert.ok(find(n => n.textContent === '<two>'));
  assert.equal(find(n => n.textContent === 'Owner 499'), undefined);
  const search = find(n => n.tagName === 'input');
  search.value = 'Owner 499';
  search.dispatchEvent(new Event('input'));
  assert.ok(find(n => n.textContent === 'Owner 499'));
  click('Visit');
  assert.deepEqual(visits, ['owner-499']);
  const site = journal.targets[0];
  assert.equal(journal.use(site), false);
  journal.update(0, site.landing);
  assert.equal(journal.use(site), true);
  assert.ok(find(n => n.textContent === site.note));
  assert.ok(find(n => n.tagName === 'canvas'));
  assert.ok(saved.includes(site.id));
  click('Map');
  click('Travel');
  assert.deepEqual(trips.at(-1), site.landing);
  journal.dispose();
  assert.equal(scene.children.length, 0);
});

test('early movement and activity retries reconcile with the real fixture store, even across a visit to a Home', async () => {
  const { createJournalStore } = await import('../src/world/journal.js');
  const { district } = fixture();
  const map = new Map();
  const store = createJournalStore({
    data: { source: 'fixture', me: 'me' }, seed: 'ranked',
    storage: { getItem: key => map.get(key) ?? null, setItem: (key, value) => map.set(key, value) },
  });
  const start = () => createFieldbook({ district, me: 'me', store });
  const book = start();
  const site = district.discoveries[1];
  book.update(site.landing);
  book.inspect(site);
  await book.record('race', { eventId: 'one', ms: 21001 });
  await book.record('race', { eventId: 'two', ms: 21338 });
  await book.record('race', { eventId: 'two', ms: 21338 });
  assert.deepEqual(book.records.race, { count: 2, bestMs: 21001 });
  book.dispose();
  const reopened = start();
  await reopened.ready;
  assert.deepEqual(reopened.cells, book.cells);
  assert.deepEqual(reopened.records, book.records);
  assert.ok(reopened.destination(site.id));
});

test('a denied store never takes down exploration or claims a successful save', async () => {
  const { district } = fixture(), warnings = [];
  async function deny() { throw new Error('storage blocked'); }
  const book = createFieldbook({
    district, me: 'me', notify: text => warnings.push(text),
    store: { get: deny, reveal: deny, record: deny },
  });
  await book.ready;
  const site = district.discoveries[2];
  book.update(site.landing);
  assert.ok(book.inspect(site));
  await book.record('fishing', {});
  assert.equal(warnings.length, 1);
  assert.equal(book.failed, true);
  assert.ok(book.destination(site.id));
});
