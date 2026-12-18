import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createDistrict } from '../src/world/district.js';
import { createVenues } from '../src/village/art/venues.js';
import { tavern } from '../src/village/art/halls/tavern.js';
import { guildHall } from '../src/village/art/halls/guild.js';
import { mapRoom } from '../src/village/art/halls/library.js';
import { buildHallExterior } from '../src/village/art/halls/index.js';
import { fairStall } from '../src/village/art/fair.js';
import { squareBench, flowerPot, stoneUrn, buntingPost, barrelCluster, buntingRun } from '../src/village/art/square-flair.js';
import { createVillageInput } from '../src/village/input.js';
import { createActivities } from '../src/village/activities.js';
import { mountHud } from '../src/village/hud.js';

const roster = count => Array.from({ length: count }, (_, slot) => ({ id: 'owner-' + slot, slot }));

function assertFiniteGeometry(geo, label) {
  const pos = geo.attributes.position;
  assert.ok(pos && pos.count > 0, `${label}: empty geometry`);
  for (let i = 0; i < pos.count; i++) {
    assert.ok(
      Number.isFinite(pos.getX(i)) && Number.isFinite(pos.getY(i)) && Number.isFinite(pos.getZ(i)),
      `${label}: non-finite vertex at ${i}`,
    );
  }
}

test('enterable shared halls spawn with exact footprints, return doorways, and village coverage', () => {
  for (const [seed, count] of [['demo', 124], ['ranked', 0], ['aster', 36], ['cedar', 4], ['glacier', 58]]) {
    const d = createDistrict({ seed, addresses: roster(count) });
    const taverns = d.venues.filter(v => v.kind === 'tavern');
    const guilds = d.venues.filter(v => v.kind === 'guild');
    const libraries = d.venues.filter(v => v.kind === 'library');

    assert.equal(guilds.length, 1, `${seed}: single capital guild`);
    assert.equal(guilds[0].village, 0);
    assert.deepEqual(guilds[0].footprint, [12, 10]);

    assert.equal(libraries.length, 1, `${seed}: single capital library`);
    assert.equal(libraries[0].village, 0);
    assert.deepEqual(libraries[0].footprint, [10, 8]);

    assert.equal(taverns.length, d.villages.length, `${seed}: tavern in every village`);
    for (let v = 0; v < d.villages.length; v++) {
      assert.ok(taverns.some(t => t.village === v), `${seed}: missing tavern in village ${v}`);
    }

    for (const hall of [...guilds, ...libraries, ...taverns]) {
      const [w, depth] = hall.footprint;
      assert.equal(hall.enterable, true, hall.id);
      assert.equal(hall.hallKind, hall.kind, hall.id);
      assert.equal(hall.hint, 'Enter ' + hall.name, hall.id);
      assert.ok(hall.door && Number.isFinite(hall.door.x) && Number.isFinite(hall.door.z), hall.id);
      assert.equal(hall.door.x, hall.x);
      assert.equal(hall.door.y, hall.y);
      assert.equal(hall.door.z, hall.z);
      assert.ok(Math.abs(hall.door.yaw - Math.atan2(hall.front.x, hall.front.z)) < 1e-6, hall.id);
      assert.ok(d.clear(hall.door.x, hall.door.z), `${hall.id}: door landing clear`);
      assert.equal(d.height(hall.door.x, hall.door.z), hall.door.y, `${hall.id}: door y matches terrain`);
      assert.notEqual(d.ground(hall.door.x, hall.door.z), 'water', `${hall.id}: door dry`);

      // Solid footprint blocks interior and corners, while front steps stay clear.
      const f = hall.front;
      const clearLocal = (u, v) => d.clear(
        hall.center.x + f.z * u + f.x * v,
        hall.center.z - f.x * u + f.z * v,
      );
      assert.equal(clearLocal(0, 0), false, `${hall.id}: center solid`);
      assert.equal(clearLocal(-(w / 2 - 1), -(depth / 2 - 1.5)), false, `${hall.id}: rear hall body solid`);
      assert.equal(clearLocal(0, depth / 2 + 1.5), true, `${hall.id}: doorway step clear`);
    }
  }
});

test('medieval fair booths and village square flair spawn deterministically without overlapping lots, gates, spawn, or water', () => {
  const variants = new Set(['bakery', 'florist', 'potter', 'weaver', 'curios']);
  for (const [seed, count] of [['demo', 124], ['ranked', 0], ['aster', 36], ['glacier', 58]]) {
    const a = createDistrict({ seed, addresses: roster(count) });
    const b = createDistrict({ seed, addresses: roster(count).reverse() });
    assert.deepEqual(a.flair, b.flair, `${seed}: deterministic flair`);
    assert.deepEqual(a.venues, b.venues, `${seed}: deterministic venues`);

    const capitalFair = a.venues.filter(v => v.kind === 'fair' && v.village === 0);
    assert.ok(capitalFair.length >= 5 && capitalFair.length <= 6, `${seed}: capital fair count=${capitalFair.length}`);
    for (const v of variants) {
      assert.ok(capitalFair.some(s => s.variant === v), `${seed}: capital fair missing variant ${v}`);
    }
    if (a.villages.length > 1) {
      const outFair = a.venues.filter(v => v.kind === 'fair' && v.village === 1);
      assert.ok(outFair.length >= 2 && outFair.length <= 3, `${seed}: village 1 fair count=${outFair.length}`);
    }

    assert.ok(Array.isArray(a.flair) && a.flair.length >= 10, `${seed}: flair populated`);
    const flairKinds = new Set(a.flair.map(f => f.kind));
    for (const kind of ['bench', 'flower-pot', 'stone-urn', 'bunting-post', 'barrel-cluster']) {
      assert.ok(flairKinds.has(kind), `${seed}: missing flair kind ${kind}`);
    }
    if (a.villages.length > 1) {
      assert.ok(a.flair.some(f => f.village === 1), `${seed}: outlying village flair`);
    }

    // Never block spawn, fountain clearance, or any Home Gate.
    assert.ok(a.clear(a.spawn.x, a.spawn.z), `${seed}: spawn clear`);
    assert.ok(a.clear(a.fountain.radius + 0.25, 0), `${seed}: fountain rim walkable`);
    for (const { center: home, gate, door } of a.homes) {
      assert.ok(a.clear(gate.x, gate.z), `${seed}: gate clear`);
      assert.ok(a.clear(door.x, door.z), `${seed}: home door clear`);
      for (const item of a.flair) {
        assert.ok(
          Math.abs(item.x - home.x) >= 6 || Math.abs(item.z - home.z) >= 6,
          `${seed}: flair ${item.id} inside home yard`,
        );
        assert.ok(Math.hypot(item.x - gate.x, item.z - gate.z) >= 2.2, `${seed}: flair ${item.id} near gate`);
      }
    }
    for (const item of a.flair) {
      assert.notEqual(a.ground(item.x, item.z), 'water', `${seed}: flair ${item.id} in water`);
      assert.equal(a.height(item.x, item.z), item.y, `${seed}: flair ${item.id} grounded`);
      assert.ok(Math.hypot(item.x - a.spawn.x, item.z - a.spawn.z) >= 1.5, `${seed}: flair ${item.id} on spawn`);
      if (item.radius > 0) assert.equal(a.clear(item.x, item.z), false, `${seed}: solid flair ${item.id}`);
    }
  }
});

test('hall exteriors, fair stalls, and square flair art modules build finite geometries within footprint seams', t => {
  // Check exact Nitocris module contracts
  for (const [kind, fn] of [['tavern', tavern], ['guild', guildHall], ['library', mapRoom]]) {
    const out = fn();
    assert.ok(out.frame?.grid && out.roof?.grid && out.lights?.grid && out.scale > 0, kind);
    const viaRegistry = buildHallExterior(kind);
    assert.ok(viaRegistry?.body && viaRegistry?.canopy && viaRegistry?.panes, kind);
    viaRegistry.body.dispose();
    viaRegistry.canopy.dispose();
    viaRegistry.panes.dispose();
  }
  for (const variant of ['bakery', 'florist', 'potter', 'weaver', 'curios']) {
    const stall = fairStall(variant);
    assert.ok(stall.frame?.grid && stall.roof?.grid && stall.lights?.grid && stall.scale > 0, variant);
  }
  for (const [name, fn] of [
    ['bench', squareBench], ['flower-pot', flowerPot], ['stone-urn', stoneUrn], ['barrel-cluster', barrelCluster],
  ]) {
    const prop = fn();
    assert.ok(prop.grid && Array.isArray(prop.min) && prop.min.length === 3, name);
  }
  const post = buntingPost();
  assert.ok(post.body?.grid && post.light?.grid, 'bunting-post');
  const garland = buntingRun(4);
  assert.ok(garland.grid && Array.isArray(garland.min), 'bunting-run');

  // Mount full district in createVenues and verify every mesh has finite geometry and clean disposal
  const district = createDistrict({ seed: 'demo', addresses: roster(12) });
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 12, 18);
  const { root, update, dispose } = createVenues({ district, camera });
  t.after(dispose);
  update(0.016, district.spawn, { night: 0.8 });
  for (const hall of district.venues.filter(v => v.enterable && v.village === 0)) {
    update(0.016, hall.door, { night: 0.8 });
  }
  root.updateMatrixWorld();

  const resources = new Set();
  let meshCount = 0;
  root.traverse(o => {
    if (!o.isMesh) return;
    meshCount++;
    assertFiniteGeometry(o.geometry, o.name || o.parent?.name || 'mesh');
    resources.add(o.geometry);
    resources.add(o.material);
  });
  assert.ok(meshCount >= 10, `expected rendered venues & flair, got ${meshCount}`);
  let disposed = 0;
  for (const r of resources) r.addEventListener('dispose', () => disposed++);
  dispose();
  assert.equal(disposed, resources.size, 'every geometry and material disposed cleanly');
});

test('entering an enterable hall via E or click invokes onEnterHall and shows Enter <Hall Name>', t => {
  const district = createDistrict({ seed: 'demo' });
  const tavern = district.venues.find(v => v.kind === 'tavern' && v.village === 0);
  const guild = district.venues.find(v => v.kind === 'guild');
  const library = district.venues.find(v => v.kind === 'library');
  assert.ok(tavern && guild && library);

  // Verify HUD prompt labels for all 3 enterable halls
  const oldDoc = globalThis.document;
  class El {
    children = []; style = {}; dataset = {}; textContent = ''; hidden = false;
    constructor(tag) { this.tag = tag; }
    set innerHTML(_) {
      this._canvas = new El('canvas');
      this._back = new El('button');
      this._plots = new El('button');
      this._status = new El('div');
      this._toast = new El('div');
      this._walk = new El('span');
      this._enter = new El('button');
      this._enterSpan = new El('span');
      this._prompt = new El('div');
      this._enter.querySelector = () => this._enterSpan;
    }
    querySelector(sel) {
      if (sel === 'canvas') return this._canvas;
      if (sel === '[data-back]') return this._back;
      if (sel === '[data-page="plots"]') return this._plots;
      if (sel === '.village-status') return this._status;
      if (sel === '.village-toast') return this._toast;
      if (sel === '[data-walk]') return this._walk;
      if (sel === '[data-enter]') return this._enter;
      if (sel === '.village-prompt') return this._prompt;
      return new El('span');
    }
    setAttribute() {}
    addEventListener() {}
    append() {}
    remove() {}
  }
  globalThis.document = { createElement: tag => new El(tag) };
  t.after(() => { if (oldDoc === undefined) delete globalThis.document; else globalThis.document = oldDoc; });

  const hud = mountHud(new El('div'), new Map(), 'me', () => {}, false);
  t.after(hud.dispose);
  for (const [hall, expected] of [
    [tavern, 'Enter The Amber Bell'],
    [guild, 'Enter Swallow Guild Hall'],
    [library, 'Enter The Map Room'],
  ]) {
    hud.prompt(hall, false);
    assert.equal(hud.enter.querySelector('span:not(.ui-ic)').textContent, expected);
    // Also verify even without pre-populated hint, enterable produces the same prompt.
    const { hint: _ignored, ...bare } = hall;
    hud.prompt(bare, false);
    assert.equal(hud.enter.querySelector('span:not(.ui-ic)').textContent, expected);
  }

  // Verify createVillageInput invokes onEnterHall on E when standing at hall doorway
  const keys = new EventTarget(), canvas = new EventTarget();
  canvas.ownerDocument = { defaultView: keys };
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 600 });
  const camera = new THREE.PerspectiveCamera(60, 4 / 3, 0.1, 100);
  camera.position.set(tavern.door.x, 8, tavern.door.z + 8);
  camera.lookAt(tavern.door.x, 0, tavern.door.z);
  camera.updateMatrixWorld();

  const entered = [];
  const life = {
    roots: [],
    busy: false,
    running: false,
    target: id => district.venues.find(v => v.id === id),
    nearby: pose => Math.hypot(pose.x - tavern.x, pose.z - tavern.z) <= tavern.radius ? tavern : null,
    use: () => assert.fail('enterable hall should route through onEnterHall'),
    cancel: () => false,
  };
  const input = createVillageInput({
    canvas, camera, district, spawn: tavern.door,
    onEnter: () => assert.fail('hall should not call home onEnter'),
    onEnterHall: venue => entered.push(venue),
    onExit: () => {},
    life,
  });
  t.after(input.dispose);
  assert.equal(input.nearby(), tavern);
  input.enter();
  assert.deepEqual(entered, [tavern]);

  // Verify createActivities also dispatches enterable halls to onEnterHall while keeping market intact
  const viaActivities = [];
  const market = district.venues.find(v => v.kind === 'market');
  let openedPanel = null;
  const activities = createActivities({
    root: new El('div'), scene: new THREE.Scene(), district, me: 'me',
    now: () => 0, notify: () => {},
    openPanel: panel => { openedPanel = panel; return () => { openedPanel = null; }; },
    openJournal: () => {}, ride: () => {}, launchBoat: () => {}, record: () => {},
    onEnterHall: venue => viaActivities.push(venue),
  });
  t.after(activities.dispose);
  assert.equal(activities.use(guild, guild.door), true);
  assert.deepEqual(viaActivities, [guild]);
  assert.equal(openedPanel, null);
  assert.equal(activities.use(market, market), true);
  assert.equal(openedPanel?.kicker, 'Orchard Market');
});
