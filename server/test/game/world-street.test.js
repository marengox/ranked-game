import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addPlayer, removePlayer, updatePlayer } from '../../src/api/players.js';
import { createSession, SESSION_COOKIE } from '../../src/core/sessions.js';
import { seedDemo } from '../../src/demo/seed.js';
import { engineFor } from '../../src/engine/service.js';
import { SYSTEM } from '../../src/game/index.js';
import { buildEstate } from '../../src/game/shared/estate.js';
import { startApp } from '../helpers.js';

test('a visitor learns only the built stage, and a deliberate plot move invalidates the street without changing scores', async t => {
  const app = await startApp();
  const { db } = app;
  const engine = engineFor({ db });
  t.after(() => { engine.close(); return app.close(); });
  await seedDemo(db, { now: new Date() });
  async function member(id) {
    const { rows: [user] } = await db.query('SELECT user_id FROM players WHERE id = $1', [id]);
    const client = app.client();
    client.jar.set(SESSION_COOKIE, await createSession(db, user.user_id));
    return client;
  }
  const ada = await member('ada'), ben = await member('ben');
  const versions = async () => (await ben.get('/play/api/versions')).data;
  const street = async () => {
    const reply = await ben.get('/play/api/world?district=1');
    assert.equal(reply.status, 200);
    assert.deepEqual(Object.keys(reply.data), ['district']);
    assert.doesNotMatch(JSON.stringify(reply.data), /objects|spaces|guestbook|earned|held|grants|loadout/);
    return reply.data.district;
  };
  const find = district => district.addresses.find(a => a.id === 'ada');
  const before = await street();
  const plot = (await ada.get('/play/api/plots')).data;
  assert.equal(before.surveySize, plot.available.at(-1) + 1);
  assert.equal(find(before).stage, 0);
  const initial = (await ada.get('/play/api/home/ada')).data;
  const item = 'challenger-radiance';
  await engine.game.act(SYSTEM, { type: 'grant', payload: { player: 'ada', item, week: '2026-12-04' } });
  assert.equal(find(await street()).stage, 0, 'no automatic construction');
  const first = await versions();
  const build = buildEstate(initial.home, 'study', new Set([item]));
  assert.ok(build.ok);
  const saved = await ada.post('/play/api/game/actions', {
    type: 'home.set', key: 'my-new-study', baseVersion: initial.version, payload: { home: build.home },
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.data.errors));
  const afterBuild = await versions();
  assert.notEqual(first.worldVersion, afterBuild.worldVersion);
  assert.equal(find(await street()).stage, 1);
  const choice = plot.available.at(-1);
  const move = await ada.post('/play/api/plots', { from: plot.slot, slot: choice });
  assert.equal(move.status, 200);
  const afterMove = await versions();
  assert.notEqual(afterMove.worldVersion, afterBuild.worldVersion);
  assert.equal(afterMove.gameVersion, afterBuild.gameVersion);
  const moved = await street();
  assert.deepEqual(find(moved), { id: 'ada', slot: choice, stage: 1 });
  assert.equal(moved.surveySize, before.surveySize);
  assert.deepEqual((await ben.get('/play/api/world')).data.district, moved);
  assert.deepEqual(moved.addresses.filter(a => a.id !== 'ada'), before.addresses.filter(a => a.id !== 'ada'));
  assert.equal((await ben.get('/play/api/home/ada')).data.home.spaces[1].id, 'study');
  const demo = await ben.get('/play/api/world?demo=1&district=1');
  assert.equal(find(demo.data.district).stage, 0);
});

test('an open Village learns of new, inactive and returning neighbours without a Home save or move', async t => {
  const app = await startApp();
  const { db } = app;
  const engine = engineFor({ db });
  t.after(() => { engine.close(); return app.close(); });
  await seedDemo(db, { now: new Date() });
  const { rows: [ada] } = await db.query("SELECT user_id FROM players WHERE id = 'ada'");
  const viewer = app.client();
  viewer.jar.set(SESSION_COOKIE, await createSession(db, ada.user_id));
  const version = async () => (await viewer.get('/play/api/versions')).data.worldVersion;
  const gate = async () => (await viewer.get('/play/api/world?district=1')).data.district.addresses.find(a => a.id === 'wren');

  const before = await version();
  assert.equal(await gate(), undefined);
  await addPlayer(db, { name: 'Finch', active: false });
  await updatePlayer(db, 'ada', { lane: 'design' });
  assert.equal(await version(), before, 'no change to active Gates');
  await addPlayer(db, { name: 'Wren' });
  const added = await version(), first = await gate();
  assert.ok(first);
  assert.notEqual(added, before, 'new Gate');
  await updatePlayer(db, 'wren', { active: false });
  const away = await version();
  assert.equal(await gate(), undefined);
  assert.notEqual(away, added, 'inactive Gate');
  await updatePlayer(db, 'wren', { active: true });
  assert.deepEqual(await gate(), first);
  const restored = await version();
  assert.notEqual(restored, away, 'restored Gate');
  await removePlayer(db, 'wren');
  assert.equal(await gate(), undefined);
  assert.notEqual(await version(), restored, 'deleted Gate');
});
