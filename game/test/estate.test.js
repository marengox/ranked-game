import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ITEMS } from '../src/game/catalog.js';
import { TROPHIES } from '../src/game/trophies.js';
import { defaultHome, checkHomeSet, settleHome, validateHome } from '../src/game/home.js';
import { estatePlans, estateStage, buildEstate, stairsOf } from '../src/game/estate.js';
import { buildNav, findPath, lineClear, spawnOf } from '../src/home/grid.js';

const ranks = ITEMS.filter((i) => i.source.kind === 'rank');
const owned = new Set(ranks.map((i) => i.id));
const available = (home) => estatePlans(home, owned).filter((p) => p.available);
const area = (home) => home.spaces.reduce((n, s) => n + s.size[0] * s.size[1], 0);
const stool = (at, space = 'main') => ({ uid: 'seat', ref: 'stool', kind: 'furniture', at, space, rot: 0 });

function expand(stages, home = defaultHome()) {
  while (estateStage(home) < stages) {
    const built = buildEstate(home, available(home)[0].id, owned);
    assert.ok(built.ok, built.error);
    home = built.home;
  }
  return home;
}

test('plans use permanent catalog grants, not the Home or current standing; each addition requires its predecessors', () => {
  const starter = { ...defaultHome(), stage: 7, rank: 'Challenger', owned: [...owned] };
  assert.equal(estateStage(starter), 0);
  assert.deepEqual(stairsOf(starter), []);
  assert.equal(area(starter), 80);
  const options = estatePlans(starter, new Set(['rag-stick', 'echo-shroud']));
  assert.ok(options.every((p) => !p.unlocked && !p.available && !p.built));
  assert.ok(!buildEstate(starter, options[0].id, new Set()).ok);
  assert.ok(!buildEstate(starter, 'invented', owned).ok);
  assert.ok(!buildEstate(starter, options.at(-1).id, owned).ok);
  for (const [i, item] of ranks.entries()) {
    const grants = new Set([item.id]), stage = i + 1;
    const prior = expand(i), home = expand(stage, prior);
    const plans = estatePlans(prior, grants);
    assert.ok(plans.every((p) => p.unlocked === (p.stage <= stage)));
    assert.deepEqual(plans.filter((p) => p.available).map((p) => p.rank), [item.source.rank, item.source.rank]);
    assert.equal(checkHomeSet(home, { owned: grants }).ok, true);
    const lower = new Set(ranks.slice(0, i).map((r) => r.id));
    assert.equal(checkHomeSet(home, { owned: lower }).ok, false);
    assert.equal(buildEstate(prior, available(prior)[0].id, lower).ok, false);
    assert.equal(buildEstate(home, available(prior)[0].id, owned).ok, false);
  }
});

function walk(nav, level, from, x, z) {
  const path = findPath(nav, level, from, [Math.floor(x), Math.floor(z)]);
  assert.ok(path, `No route to ${level}:${x},${z}`);
  for (const point of path) {
    assert.ok(lineClear(nav, level, from, point), `Blocked segment ${level}:${from.x},${from.z} to ${point.x},${point.z}`);
    from = point;
  }
}

test('all choices lead from the original front door to usable rooms, outdoor space, and three flights up the castle', () => {
  const first = settleHome({ home: defaultHome() }, ['trophy-echo', 'trophy-lich']).home;
  first.spaces[0].style.walls = 'logs';
  first.spaces[0].name = 'Hearth';
  let castles = 0;
  function visit(home, stage) {
    assert.equal(estateStage(home), stage);
    assert.equal(estateStage({ spaces: home.spaces.map(({ id }) => ({ id })) }), stage);
    const choices = available(home);
    assert.equal(choices.length, stage < 7 ? 2 : 0);
    if (stage < 7) {
      for (const plan of choices) {
        const before = structuredClone(home), result = buildEstate(home, plan.id, owned);
        assert.equal(result.ok, true, result.error);
        assert.deepEqual(home, before);
        assert.notEqual(result.home.objects[0], home.objects[0]);
        assert.equal(area(result.home), area(home) + plan.area);
        assert.equal(Math.max(...result.home.spaces.slice(home.spaces.length).map((s) => s.level)), plan.level);
        assert.deepEqual(plan.rooms, result.home.spaces.slice(home.spaces.length).map(({ id, name, style }) => ({ id, name, style })));
        assert.ok(estatePlans(result.home, owned).find((p) => p.id === plan.id).built);
        visit(result.home, stage + 1);
      }
      return;
    }
    castles++;
    const saved = checkHomeSet(home, { owned, earned: ['trophy-echo', 'trophy-lich'] });
    assert.deepEqual(saved.errors, []);
    assert.deepEqual(saved.home.objects, first.objects);
    const main = saved.home.spaces[0];
    assert.deepEqual({ ...main, openings: main.openings.slice(0, 1) }, first.spaces[0]);
    assert.ok(area(home) >= 5 * area(first));
    assert.ok(home.spaces.some((s) => s.kind === 'garden' || s.kind === 'yard'));
    const stairs = stairsOf(home), nav = buildNav(home);
    assert.equal(stairs.length, 3);
    const starts = [spawnOf(home)];
    for (const { from, to } of stairs) {
      assert.equal(to.level, from.level + 1);
      for (const p of [from, to]) {
        assert.equal(nav.spaceAt(p.level, Math.floor(p.x), Math.floor(p.z)).id, p.space);
        assert.equal(nav.free(p.level, Math.floor(p.x), Math.floor(p.z)), false);
        assert.ok(nav.canLand(p.level, p.x, p.z + 1));
      }
      walk(nav, from.level, starts[from.level], from.x, from.z + 1);
      starts.push({ ...to, z: to.z + 1 });
    }
    for (const s of home.spaces) {
      walk(nav, s.level, starts[s.level], s.origin[0] + s.size[0] / 2, s.origin[1] + s.size[1] / 2);
      for (const op of s.openings.filter((o) => o.to)) {
        const peer = home.spaces.find((r) => r.id === op.to);
        assert.equal(peer.level, s.level);
        assert.ok(peer.openings.some((o) => o.to === s.id && o.width === op.width));
      }
    }
  }
  visit(first, 0);
  assert.equal(castles, 128);
});

test('blocked doorways, wall pieces, stair landings and disconnected routes are repairable, never silently moved', () => {
  for (const object of [stool([0, 5]), { ...stool([5, 0]), ref: 'painting', wall: 'w', y: 1 }]) {
    const h = defaultHome();
    h.objects.push(object);
    const result = buildEstate(h, available(h)[0].id, owned);
    assert.equal(result.ok, false);
    assert.match(result.error, /move.*(painting|stool).*door/i);
    assert.deepEqual(h.objects.at(-1), object);
  }
  const silver = expand(3), loft = stairsOf(silver)[0].to.space;
  for (const at of [[1, 5], [3, 5], [2, 6]]) silver.objects.push({ ...stool(at, loft), uid: 'chair-' + at });
  assert.equal(checkHomeSet(silver, { owned }).errors[0]?.code, 'blocked_access', 'cannot step off the only landing');

  const bronze = expand(2);
  bronze.objects.push(stool([2, 5]));
  assert.match(buildEstate(bronze, available(bronze)[0].id, owned).error, /move.*stool.*stair/i);
  const castle = expand(7);
  for (const { from, to } of stairsOf(castle)) for (const p of [from, to]) for (const dz of [0, 1]) {
    const s = castle.spaces.find((r) => r.id === p.space);
    const piece = stool([Math.floor(p.x) - s.origin[0], Math.floor(p.z) - s.origin[1] + dz], p.space);
    const blocked = { ...castle, objects: [...castle.objects, piece] };
    assert.equal(validateHome(blocked).ok, false);
    assert.equal(checkHomeSet(blocked, { owned }).ok, false);
  }
  for (let z = 0; z < 8; z++) castle.objects.push({ ...stool([1, z]), uid: 'fence' + z });
  castle.objects = castle.objects.filter((o) => o.uid !== 'side-table');
  assert.match(checkHomeSet(castle, { owned }).errors[0].message, /clear|path/i);
});

test('trophy settlement cannot sever an expanded route or put objects over stairs or doors', () => {
  const home = expand(7), earned = TROPHIES.map((t) => t.id);
  const decorated = settleHome({ home: defaultHome() }, earned);
  assert.deepEqual(decorated.added, earned);
  assert.deepEqual(expand(7, decorated.home).objects, decorated.home.objects, 'automatic placements leave future doors clear');
  const settled = settleHome({ home }, earned);
  assert.deepEqual(settled.added, earned);
  assert.deepEqual(validateHome(settled.home).errors, []);
  const crowded = expand(1);
  for (let z = 0; z < 7; z++) crowded.objects.push({ ...stool([2, z]), uid: 'row' + z });
  const saved = checkHomeSet(crowded, { owned, earned });
  assert.deepEqual(saved.errors, []);
  assert.ok(!saved.home.objects.some((o) => o.at[0] === 2 && o.at[1] === 7));
  assert.deepEqual(validateHome(saved.home).errors, []);
});


test('outdoor plans accept furniture but not wall hangings; merged obstructions stay identifiable for draft repair', () => {
  const iron = expand(1);
  for (const plan of available(iron)) {
    const home = buildEstate(iron, plan.id, owned).home;
    const painting = home.objects.find((o) => o.ref === 'painting');
    painting.space = home.spaces.at(-1).id;
    assert.match(validateHome(home).errors[0].message, /wall/i);
    painting.space = 'main';
    painting.wall = 'w';
    painting.at = [5, 0];
    assert.equal(validateHome(home).errors[0].code, 'blocked_access');
    painting.wall = 'n';
    home.objects.push(stool([0, 5]));
    assert.equal(validateHome(home).errors[0].code, 'blocked_access');
    home.objects.at(-1).space = home.spaces.at(-1).id;
    assert.deepEqual(validateHome(home).errors, []);
  }
});

test('legacy ids alone do not turn a custom layout into a plan; offline editing without grants cannot build', () => {
  const home = defaultHome();
  home.spaces.push({ ...home.spaces[0], id: available(home)[0].id, origin: [-12, 0], openings: [] });
  assert.ok(checkHomeSet(home, { owned: new Set(), previous: structuredClone(home) }).ok);
  assert.ok(!buildEstate(home, available(expand(1))[0].id, owned).ok);
  assert.ok(!checkHomeSet(expand(1), { previous: defaultHome() }).ok);
});
