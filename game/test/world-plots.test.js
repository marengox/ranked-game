import test from 'node:test';
import assert from 'node:assert/strict';
import { memoryStorage } from '../src/game/inventory.js';
import { createDistrict } from '../src/world/district.js';
import { createPlots } from '../src/world/plots.js';

function fixture(ids = ['ada', 'ben', 'cleo'], seed = 'demo') {
  return { me: 'ada', demo: true, source: 'fixture', seed, board: { players: ids.map(id => ({ id })) } };
}

test('fixture choices span surveyed villages and persist at the same Gate after a roster reorder', async () => {
  const storage = memoryStorage(), data = fixture();
  const local = createPlots({ data, live: false, storage });
  assert.equal(local.canChoose, true);
  const { owner, slot, available, district } = await local.read();
  assert.equal(owner, 'ada');
  assert.equal(slot, 0);
  assert.deepEqual(district, local.fixtureDistrict());
  assert.deepEqual(district.addresses, [{ id: 'ada', slot: 0 }, { id: 'ben', slot: 1 }, { id: 'cleo', slot: 2 }]);
  const survey = createDistrict({ seed: district.seed, addresses: available.map(slot => ({ id: String(slot), slot })) });
  assert.ok(new Set(survey.homes.map(h => h.village)).size > 1);
  const destination = survey.homes.at(-1);
  const moved = await local.select({ from: slot, slot: destination.slot });
  assert.equal(moved.slot, destination.slot);
  assert.ok(moved.available.includes(slot));
  assert.ok(!moved.available.includes(destination.slot));
  assert.equal(data.board.players[0].id, 'ada');
  const revisit = createPlots({ data: fixture(['cleo', 'ada', 'ben']), storage });
  assert.deepEqual(revisit.fixtureDistrict(), moved.district);
  const find = (d, id) => createDistrict(d).homes.find(h => h.id === id);
  assert.deepEqual(find(moved.district, 'ada').gate, destination.gate);
  assert.deepEqual(find(moved.district, 'ben'), find(district, 'ben'));
  assert.equal((await createPlots({ data: fixture(undefined, 'cedar'), storage }).read()).slot, slot);
});

test('local selection refuses stale, occupied, absent-player and unsurveyed plots and skips new-player collisions', async () => {
  const storage = memoryStorage(), data = fixture();
  const a = createPlots({ data, storage }), b = createPlots({ data, storage });
  const before = await b.read();
  await assert.rejects(a.select({ from: 0, slot: 1 }), { status: 409 });
  await assert.rejects(a.select({ from: 0, slot: 0 }), { status: 400 });
  await assert.rejects(a.select({ from: 0, slot: before.available.at(-1) + 1 }), { status: 400 });
  await a.select({ from: 0, slot: 3 });
  await assert.rejects(b.select({ from: before.slot, slot: 4 }), { status: 409 });
  const c = createPlots({ data: fixture(['ada', 'dee']), storage });
  const { district, available } = await c.read();
  assert.deepEqual(district.addresses, [{ id: 'ada', slot: 3 }, { id: 'dee', slot: 4 }]);
  assert.ok(!available.includes(1));
  await assert.rejects(c.select({ from: 3, slot: 1 }), { status: 409 });
  assert.ok((await c.select({ from: 3, slot: 0 })).available.includes(3));
});

test('fixture reservations survive roster changes before a move; storage failures never report success', async () => {
  const storage = memoryStorage();
  const initial = createPlots({ data: fixture(), storage }).fixtureDistrict();
  const reordered = createPlots({ data: fixture(['ben', 'ada', 'cleo']), storage });
  assert.deepEqual(reordered.fixtureDistrict(), initial);
  const before = await reordered.read();
  storage.setItem = () => { throw new Error('full'); };
  await assert.rejects(reordered.select({ from: 0, slot: 3 }));
  assert.deepEqual(await reordered.read(), before);
});

test('live calls use only the authenticated route, never a local fallback after conflict', async () => {
  const requests = [];
  const snapshot = { owner: 'ada', slot: 0, available: [3], district: { seed: 'demo', addresses: [{ id: 'ada', slot: 0 }] } };
  const fetch = async (url, init) => {
    requests.push([url, init.method ?? 'GET', init.body && JSON.parse(init.body)]);
    return requests.length === 1 ? Response.json(snapshot) : Response.json({}, { status: 409 });
  };
  const live = createPlots({ data: { source: 'api', me: 'ada', demo: false }, live: true, fetch });
  assert.equal(live.canChoose, true);
  assert.deepEqual(await live.read(), snapshot);
  await assert.rejects(live.select({ from: 0, slot: 3 }), { status: 409 });
  assert.deepEqual(requests, [['api/plots', 'GET', undefined], ['api/plots', 'POST', { from: 0, slot: 3 }]]);
});

test('server demos, read-only sessions and missing fixture owners cannot make a change', async () => {
  const data = { me: 'ada', source: 'api', demo: false };
  for (const opts of [{ data, live: false }, { data: { ...data, demo: true }, live: true },
    { data: { ...data, me: null }, live: true }, { data: fixture(['ben']), storage: memoryStorage() },
    { data: fixture(), storage: null }]) {
    const plots = createPlots({ ...opts, fetch: () => assert.fail('unexpected request') });
    assert.equal(plots.canChoose, false);
    await assert.rejects(plots.read(), { status: 403 });
    await assert.rejects(plots.select({ from: 0, slot: 3 }), { status: 403 });
  }
});
