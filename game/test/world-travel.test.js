import test from 'node:test';
import assert from 'node:assert/strict';
import { createTravel } from '../src/world/travel.js';
import { createPresence } from '../../server/src/game/presence.js';

const idle = { x: 0, z: 2, yaw: 0, mode: 'idle' };
const walk = { x: 1, z: 3, yaw: 1, mode: 'walk' };
const flush = () => new Promise((done) => setImmediate(done));
function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { resolve, promise };
}

function street(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let now = 0;
  const server = createPresence({ now: () => now, isPlayer: (id) => ['ada', 'ben'].includes(id) });
  t.after(server.close);
  function player(id) {
    const views = [], calls = [], statuses = [];
    let hold, offline = false;
    const travel = createTravel({
      enabled: true,
      fetchFn: async (url, init) => {
        const body = JSON.parse(init.body);
        calls.push(body);
        if (offline && body.type === 'move') {
          offline = false;
          throw Error('offline');
        }
        try {
          const data = await server.update(id, body);
          if (hold?.type === body.type) {
            const wait = hold;
            hold = null;
            wait.sent.resolve();
            await wait.release.promise; // let a late response through, even after abort
          }
          return { ok: true, status: 200, json: async () => data };
        } catch ({ code, status }) {
          return { ok: false, status, json: async () => ({ ok: false, code }) };
        }
      },
    });
    return {
      calls, views, statuses,
      dropMove() { offline = true; },
      hold(type) {
        hold = { type, sent: deferred(), release: deferred() };
        return { sent: hold.sent.promise, release: hold.release.resolve };
      },
      enter(place, signal) {
        return travel.enter({
          place, signal, initial: idle,
          onPeers: (peers, online) => views.push({ place, peers, online }),
          onStatus: (status) => statuses.push(status),
        });
      },
    };
  }
  return {
    player, update: server.update,
    async tick(ms) {
      now += ms;
      t.mock.timers.tick(ms);
      await flush();
    },
  };
}

test('two players walk into a Home and back using one lease each; obsolete handles cannot leave or move', async (t) => {
  const { player, tick } = street(t);
  const a = player('ada'), b = player('ben');
  const ada = await a.enter('village'), ben = await b.enter('village');
  assert.deepEqual(b.views.at(-1).peers, [{ id: 'ada', ...idle }]);
  const signal = new AbortController();
  const visitor = await b.enter('home/ada', signal.signal);
  signal.abort();
  ben.dispose();
  await flush();
  assert.deepEqual(b.views.at(-1), { place: 'home/ada', peers: [], online: true });
  const owner = await a.enter('home/ada');
  ada.dispose();
  await flush();
  assert.deepEqual(a.views.at(-1).peers, [{ id: 'ben', ...idle }]);
  visitor.move(walk);
  ben.move(idle);
  await tick(150);
  await tick(850);
  assert.deepEqual(a.views.at(-1).peers, [{ id: 'ben', ...walk }]);
  const outside = await b.enter('village');
  visitor.dispose();
  await flush();
  assert.deepEqual(b.views.at(-1), { place: 'village', peers: [], online: false });
  outside.dispose();
  owner.dispose();
  for (const client of [a, b]) {
    assert.equal(client.calls.filter((c) => c.type === 'join').length, 1);
    assert.equal(client.calls.filter((c) => c.type === 'leave').length, 1);
    assert.equal(new Set(client.calls.slice(1).map((c) => c.lease)).size, 1);
  }
});

test('aborting a held acceptance leaves the old body, latest motion and callbacks intact', async (t) => {
  const { player, tick } = street(t);
  const a = player('ada'), b = player('ben');
  const owner = await a.enter('village'), prior = await b.enter('village');
  const held = b.hold('transfer'), control = new AbortController();
  const pending = b.enter('home/ada', control.signal);
  await held.sent;
  await tick(1000);
  assert.deepEqual(a.views.at(-1).peers, [{ id: 'ben', ...idle }]);
  prior.move(walk);
  control.abort();
  await assert.rejects(pending, { code: 'aborted' });
  held.release();
  await flush();
  await tick(1000);
  assert.deepEqual(a.views.at(-1).peers, [{ id: 'ben', ...walk }]);
  assert.ok(b.views.every(({ place }) => place === 'village'));
  prior.dispose();
  owner.dispose();
});

test('overlap takes only the newest destination even if an old admission arrives last', async (t) => {
  const { player } = street(t);
  const a = player('ada');
  const prior = await a.enter('village');
  const held = a.hold('transfer');
  const first = a.enter('home/ada');
  await held.sent;
  const second = a.enter('home/ben');
  await assert.rejects(first, { code: 'aborted' });
  const room = await second;
  prior.dispose();
  held.release();
  await flush();
  assert.equal(a.views.at(-1).place, 'home/ben');
  assert.ok(!a.views.some(({ place }) => place === 'home/ada'));
  room.dispose();
});

test('home_full and a timed-out acceptance do not discard the prior room or release its slot', async (t) => {
  const { player, update, tick } = street(t);
  const a = player('ada');
  const prior = await a.enter('home/ada');
  for (let i = 0; i < 12; i++) await update(`guest${i}`, { type: 'join', place: 'home/ben', pose: idle });
  await assert.rejects(a.enter('home/ben'), { code: 'home_full' });
  const held = a.hold('transfer');
  const timeout = a.enter('village');
  await held.sent;
  const rejected = assert.rejects(timeout, { code: 'unavailable' });
  await tick(5000);
  await rejected;
  held.release();
  await flush();
  const visitor = await player('ben').enter('home/ada');
  await tick(1000);
  assert.deepEqual(a.views.at(-1), { place: 'home/ada', peers: [{ id: 'ben', ...idle }], online: true });
  prior.dispose();
  visitor.dispose();
});

test('even after a newer tab leaves, an older client cannot enter via explicit takeover', async (t) => {
  const { player } = street(t);
  const first = player('ada'), other = player('ada');
  const old = await first.enter('village');
  const newer = await other.enter('home/ada');
  newer.dispose();
  await assert.rejects(first.enter('home/ben'), { code: 'superseded' });
  old.dispose();
  await assert.rejects(first.enter('village'), { code: 'superseded' });
  assert.equal(first.calls.filter((c) => c.type === 'join' && !c.resume).length, 1);
});

test('disabled travel and pre-aborted transitions send nothing; abort during initial join releases a late lease', async (t) => {
  const off = createTravel({ enabled: false, fetchFn: () => assert.fail('preview') });
  const room = await off.enter({ place: 'village', initial: idle });
  room.move(walk);
  room.dispose();
  const { player } = street(t);
  const a = player('ada');
  await assert.rejects(a.enter('village', AbortSignal.abort()), { code: 'aborted' });
  assert.equal(a.calls.length, 0);
  const held = a.hold('join'), control = new AbortController();
  const opening = a.enter('village', control.signal);
  await held.sent;
  control.abort();
  await assert.rejects(opening, { code: 'aborted' });
  held.release();
  await flush();
  assert.deepEqual(a.calls.map((c) => c.type), ['join', 'leave']);
  assert.deepEqual(a.views, []);
});

test('a quick return waits for arrival acknowledgement and can still be canceled', async (t) => {
  const { player } = street(t);
  const a = player('ada');
  const streetRoom = await a.enter('village');
  const delayed = a.hold('move');
  const home = await a.enter('home/ada');
  await delayed.sent;
  streetRoom.dispose();
  const cancel = new AbortController();
  const canceled = a.enter('village', cancel.signal);
  cancel.abort();
  await assert.rejects(canceled, { code: 'aborted' });
  const back = a.enter('village');
  delayed.release();
  const outside = await back;
  home.dispose();
  await flush();
  assert.equal(a.views.at(-1).place, 'village');
  outside.dispose();
});

test('a transfer with an expired lease resumes the previous place without another takeover', async (t) => {
  const { player, tick } = street(t);
  const a = player('ada');
  const old = await a.enter('village');
  const held = a.hold('move');
  await tick(1000);
  await held.sent;
  await tick(15000);
  held.release();
  await tick(500);
  const inside = await a.enter('home/ada');
  old.dispose();
  await flush();
  assert.equal(a.views.at(-1).place, 'home/ada');
  const joins = a.calls.filter(({ type }) => type === 'join');
  assert.equal(joins.length, 2);
  assert.equal(joins[1].resume, a.calls[1].lease);
  inside.dispose();
});


test('lost arrival is retried before any further transfer can replace the hold', async (t) => {
  const { player, tick } = street(t);
  const a = player('ada');
  const outside = await a.enter('village');
  a.dropMove();
  const owner = await a.enter('home/ada');
  outside.dispose();
  await flush();
  assert.equal(a.statuses.at(-1), 'reconnecting');
  await assert.rejects(a.enter('home/ben'), { code: 'unavailable' });
  await tick(500);
  assert.equal(a.views.at(-1).place, 'home/ada');
  assert.equal(a.statuses.at(-1), 'online');
  owner.dispose();
});
