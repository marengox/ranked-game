import test from 'node:test';
import assert from 'node:assert/strict';
import { testStore } from '../engine/helpers.js';
import { ACTIONS, SYSTEM, MemoryGameStore, PgGameStore, runAction, replay } from '../../src/game/index.js';
import { defaultHome } from '../../src/game/shared/home.js';
import { buildEstate, estatePlans, estateStage } from '../../src/game/shared/estate.js';

const owned = new Set(['challenger-radiance']);
const players = new Set(['ben', 'ada']);
const act = (db, request) => runAction(db, ACTIONS, request, { players, now: new Date('2027-07-01T12:00:00Z') });
const grant = (db, player, item) => act(db, { actor: SYSTEM, type: 'grant', payload: { player, item, week: '2026-12-04' } });
const save = (db, home, baseVersion = 0, extra = {}) => act(db, { actor: 'ben', type: 'home.set', baseVersion, payload: { home, ...extra } });
const bad = (e) => e.status === 400 && e.code === 'bad_home';

function build(steps, choice = 0) {
  let home = defaultHome();
  for (let n = 0; n < steps; n++) {
    const plan = estatePlans(home, owned).filter((p) => p.available)[choice];
    home = buildEstate(home, plan.id, owned).home;
  }
  return home;
}

test('home.set only trusts stored rank grants of the owner, even across seasons and replay', async (t) => {
  const { store } = await testStore(t, '2027-07-01T12:00:00Z');
  const db = new PgGameStore(store);
  await grant(db, 'ada', 'challenger-radiance');
  await grant(db, 'ben', 'echo-shroud');
  const home = build(7);
  const fake = { rank: 'Challenger', stage: 7, previous: home, owned: [...owned] };
  await assert.rejects(save(db, { ...home, ...fake }, 0, fake), bad);
  assert.equal(await db.home('ben'), null);
  await grant(db, 'ben', 'riveted-vest');
  await assert.rejects(save(db, build(2)), bad);
  const iron = await save(db, build(1));
  assert.ok(iron.event.payload.home.objects.some((o) => o.ref === 'trophy-echo'));
  await grant(db, 'ben', 'challenger-radiance');
  home.objects = iron.event.payload.home.objects;
  await save(db, home, iron.version);
  const restored = await replay(await db.events(), new MemoryGameStore());
  const saved = await restored.home('ben');
  assert.equal(estateStage(saved.home), 7);
  assert.deepEqual(saved.home, home);
  assert.equal((await restored.grants()).length, 4);
  saved.home.spaces.at(-1).style.floor = 'straw';
  await save(restored, saved.home, saved.version);
});

test('even Challenger cannot forge geometry, skip stages, switch saved choices, or close a route', async () => {
  const db = new MemoryGameStore();
  await grant(db, 'ben', 'challenger-radiance');
  const iron = await save(db, build(1));
  const prior = await db.home('ben');
  for (const edit of [
    (h) => h.spaces.pop(),
    (h) => h.spaces.splice(3, 1),
    (h) => h.spaces[0].openings.pop(),
    (h) => h.spaces[0].openings[0].at++,
    (h) => h.spaces[2].openings[0].to = 'main',
    (h) => h.spaces[3].origin[0]++,
    (h) => h.spaces[3].level = 9,
    (h) => h.spaces[4].size[0]++,
    (h) => h.spaces[5].kind = 'yard',
    (h) => h.spaces[6].id = 'extra',
    (h) => h.objects.push({ uid: 'seat', kind: 'furniture', ref: 'stool', space: 'main', at: [0, 5], rot: 0 }),
  ]) {
    const home = build(7);
    edit(home);
    await assert.rejects(save(db, home, iron.version), bad);
  }
  await assert.rejects(save(db, defaultHome(), iron.version), bad);
  await assert.rejects(save(db, build(7, 1), iron.version), bad);
  assert.deepEqual(await db.home('ben'), prior);
});

test('a trusted legacy structure remains editable, not a template for unearned building', async () => {
  const db = new MemoryGameStore(), home = defaultHome();
  home.spaces[0].size = [14, 12];
  home.spaces.push({ ...home.spaces[0], id: 'annex', origin: [20, 0] });
  await assert.rejects(save(db, home, 0, { previous: home }), bad);
  await db.setHome({ player: 'ben', home, version: 1, placed: [] });
  home.spaces[0].style.walls = 'logs';
  home.objects[0].at = [11, 0];
  const saved = await save(db, home, 1);
  assert.deepEqual(saved.event.payload.home, home);
  assert.equal(estateStage(home), 0);
  home.spaces[1].size = [15, 12];
  await assert.rejects(save(db, home, saved.version), bad);
  await assert.rejects(save(db, build(1), saved.version), bad);
});
