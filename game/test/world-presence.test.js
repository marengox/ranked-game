import test from 'node:test';
import assert from 'node:assert/strict';
import { createPresence as createRooms } from '../../server/src/game/presence.js';
import { createPresence } from '../src/world/presence.js';

const idle = { x: 0, z: 2, yaw: 0, mode: 'idle' };
const walk = { x: 3, z: 4, yaw: 1, mode: 'walk' };
const ok = (body) => ({ ok: true, status: 200, json: async () => ({ ok: true, ...body }) });
const snapshot = (lease = 'one') => ok({ lease, place: 'village', peers: [] });
const denied = (status, code) => ({ ok: false, status, json: async () => ({ ok: false, code }) });

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

function clock(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  return async (ms = 0) => {
    t.mock.timers.tick(ms);
    await new Promise((resolve) => setImmediate(resolve));
  };
}

function start(reply, options = {}) {
  const page = new EventTarget(), document = new EventTarget();
  const calls = [], statuses = [], views = [];
  const client = createPresence({
    place: 'village', initial: idle, page, document,
    fetchFn: async (url, init) => {
      const body = JSON.parse(init.body);
      calls.push({ url, init, body });
      return reply(body);
    },
    onStatus: (status) => statuses.push(status),
    onPeers: (peers, ownerOnline, decision) => views.push({ peers, ownerOnline, decision }),
    ...options,
  });
  return {
    client, calls, statuses, views, page,
    visibility(state) {
      document.visibilityState = state;
      document.dispatchEvent(new Event('visibilitychange'));
    },
  };
}

test('movement is coalesced, pose-only and single-flight; idle polling slows down', async (t) => {
  const tick = clock(t);
  const pending = deferred();
  const a = start(({ seq }) => seq === 1 ? pending.promise : snapshot(), {
    initial: { ...idle, seat: 'sofa:0', id: 'other', draft: {} },
  });
  assert.equal(await a.client.ready, 'online');
  assert.equal(a.calls[0].url, 'api/presence');
  assert.equal(a.calls[0].init.method, 'POST');
  assert.deepEqual(a.calls[0].body, { type: 'join', place: 'village', pose: idle });
  for (let i = 0; i < 100; i++) a.client.move({ ...walk, x: i });
  const pose = { ...walk, id: 'other', note: 'not movement' };
  a.client.move(pose);
  pose.x = 99;
  await tick(149);
  assert.equal(a.calls.length, 1);
  await tick(1);
  assert.deepEqual(a.calls[1].body, { type: 'move', lease: 'one', seq: 1, pose: walk });
  a.client.move(idle);
  await tick(2000);
  assert.equal(a.calls.length, 2);
  pending.resolve(snapshot());
  await tick();
  await tick(150);
  assert.deepEqual(a.calls[2].body, { type: 'move', lease: 'one', seq: 2, pose: idle });
  await tick(999);
  assert.equal(a.calls.length, 3);
  await tick(1);
  assert.equal(a.calls.length, 4);
  assert.deepEqual(a.statuses, ['connecting', 'online']);
  a.client.dispose();
});


const home = (seat, lease = 'one') => ok({ lease, place: 'home/ada', peers: [], ownerOnline: true, seat });
const seated = { ...idle, seat: 'sofa:0' };

test('Home sends seat-only requests and releases; only a requested seat gets a decision', async (t) => {
  const tick = clock(t);
  const a = start(({ seq }) => home(seq === 1 ? seated.seat : null), { place: 'home/ada' });
  await a.client.ready;
  assert.equal(a.views.at(-1).decision, undefined);

  a.client.move(seated);
  await tick(150);
  assert.deepEqual(a.calls.at(-1).body.pose, seated);
  assert.deepEqual(a.views.at(-1).decision, { key: seated.seat, accepted: true });

  a.client.move(idle);
  await tick(150);
  assert.deepEqual(a.calls.at(-1).body.pose, idle);
  assert.equal(a.views.at(-1).decision, undefined);

  a.client.move(seated);
  await tick(150);
  assert.deepEqual(a.views.at(-1).decision, { key: seated.seat, accepted: false });
  a.client.move({ ...walk, seat: seated.seat });
  await tick(150);
  assert.deepEqual(a.calls.at(-1).body.pose, walk);
  assert.equal(a.views.at(-1).decision, undefined);
  a.client.dispose();
});

test('seat changes wait for the in-flight move, then flush without applying superseded replies', async (t) => {
  const tick = clock(t);
  const claim = deferred(), reclaim = deferred();
  const a = start(({ seq }) => {
    if (seq === 1) return claim.promise;
    if (seq === 2) return reclaim.promise;
    return home(null);
  }, { place: 'home/ada' });
  await a.client.ready;
  a.client.move(seated);
  await tick(150);
  a.client.move(idle);
  a.client.move(seated);
  await tick(1000);
  assert.equal(a.calls.length, 2);

  // A denial for the first attempt must not cancel a new attempt at the same seat.
  claim.resolve(home(null));
  await tick();
  assert.equal(a.views.at(-1).decision, undefined);
  assert.equal(a.calls.length, 3);
  assert.deepEqual(a.calls[2].body.pose, seated);

  a.client.move(idle);
  await tick(200);
  assert.equal(a.calls.length, 3);
  reclaim.resolve(home(seated.seat));
  await tick();
  assert.deepEqual(a.calls[3].body.pose, idle);
  assert.ok(a.views.every(({ decision }) => decision === undefined));
  a.client.dispose();
});

test('Home keeps the seat through hiding, retry and lease resume without false denials', async (t) => {
  const tick = clock(t);
  const a = start(({ seq, resume }) => {
    if (seq === 2) throw Error('offline');
    if (seq === 3) return denied(410, 'expired');
    return home(seated.seat, resume ? 'two' : 'one');
  }, { place: 'home/ada', initial: seated });
  await a.client.ready;
  a.visibility('hidden');
  a.visibility('visible');
  await tick();
  await tick(1000);
  await tick(500);
  assert.deepEqual(a.calls.map(({ body }) => body.pose), [seated, seated, seated, seated, seated]);
  assert.equal(a.calls.at(-1).body.resume, 'one');
  const accepted = { key: seated.seat, accepted: true };
  assert.deepEqual(a.views.map(({ decision }) => decision), [accepted, undefined, accepted, undefined, accepted]);
  a.client.dispose();
});

test('disabled preview is inert; denied or unconfirmed admissions never retry a takeover', async (t) => {
  const tick = clock(t);
  for (const [reply, reason] of [
    [() => denied(409, 'home_full'), 'home_full'],
    [() => denied(403, 'forbidden'), 'unavailable'],
    [() => { throw Error('offline'); }, 'unavailable'],
    [() => snapshot(), 'disabled'],
  ]) {
    const a = start(reply, { enabled: reason !== 'disabled' });
    assert.equal(await a.client.ready, reason);
    a.visibility('hidden');
    a.visibility('visible');
    a.client.move(walk);
    await tick(20000);
    assert.equal(a.calls.length, reason === 'disabled' ? 0 : 1);
    assert.deepEqual(a.views, []);
  }
});

test('a canceled or timed-out join releases late admission without publishing it', async (t) => {
  const tick = clock(t);
  for (const reason of ['disposed', 'unavailable']) {
    const pending = deferred();
    const a = start(() => pending.promise);
    if (reason === 'disposed') a.client.dispose();
    else await tick(5000);
    assert.equal(await a.client.ready, reason);
    assert.ok(a.calls[0].init.signal.aborted);
    pending.resolve(snapshot());
    await tick();
    assert.deepEqual(a.calls[1].body, { type: 'leave', lease: 'one' });
    assert.ok(a.calls[1].init.keepalive);
    assert.deepEqual(a.views, []);
    assert.ok(!a.statuses.includes('online'));
  }
});

test('network loss backs off on the same lease; expiry resumes safely and resets sequencing', async (t) => {
  const tick = clock(t);
  const a = start(({ resume, seq }) => {
    if (resume) return snapshot('two');
    if (seq === 1) throw Error('offline');
    if (seq === 2) return denied(503, 'busy');
    if (seq === 3) return denied(410, 'expired');
    return snapshot();
  });
  await a.client.ready;
  await tick(1000);
  a.client.move(walk);
  await tick(499);
  assert.equal(a.calls.length, 2);
  await tick(1);
  await tick(999);
  assert.equal(a.calls.length, 3);
  await tick(1);
  assert.deepEqual(a.calls.slice(1, 4).map(({ body }) => [body.lease, body.seq]), [['one', 1], ['one', 2], ['one', 3]]);
  assert.deepEqual(a.calls[4].body, { type: 'join', resume: 'one', place: 'village', pose: walk });
  assert.deepEqual(a.statuses, ['connecting', 'online', 'reconnecting', 'online']);
  await tick(150);
  assert.deepEqual(a.calls[5].body, { type: 'move', lease: 'two', seq: 1, pose: walk });
  a.client.dispose();
});

test('hide cancels polling, ignores late movement and checks the same lease on return', async (t) => {
  const tick = clock(t);
  const pending = deferred();
  const a = start(({ seq }) => seq === 1 ? pending.promise : snapshot());
  await a.client.ready;
  await tick(1000);
  a.visibility('hidden');
  assert.ok(a.calls[1].init.signal.aborted);
  a.client.move(walk);
  await tick(20000);
  assert.equal(a.calls.length, 2);
  a.visibility('visible');
  await tick();
  assert.deepEqual(a.calls[2].body, { type: 'move', lease: 'one', seq: 2, pose: walk });
  const count = a.views.length;
  pending.resolve(snapshot());
  await tick();
  assert.equal(a.views.length, count);
  assert.deepEqual(a.statuses, ['connecting', 'online', 'hidden', 'reconnecting', 'online']);
  a.page.dispatchEvent(new Event('pagehide'));
  assert.deepEqual(a.calls.at(-1).body, { type: 'leave', lease: 'one' });
  await tick(20000);
  assert.equal(a.calls.length, 4);
  a.page.dispatchEvent(new Event('pageshow'));
  await tick();
  assert.equal(a.calls.at(-1).body.lease, 'one');
  a.client.dispose();
  a.client.dispose();
  a.visibility('visible');
  await tick(20000);
  assert.equal(a.calls.length, 6);
});


// The player is selected by the server adapter, never by the request body.
function room(t, now = () => 0) {
  const server = createRooms({ now, isPlayer: (id) => ['ada', 'ben'].includes(id) });
  t.after(() => server.close());
  return (id, place = 'village') => start(async (body) => {
    try {
      return ok(await server.update(id, body));
    } catch (error) {
      return denied(error.status, error.code);
    }
  }, { place });
}

test('two clients meet, move and change places; Home shows only a flag for an absent owner', async (t) => {
  const tick = clock(t), enter = room(t);
  const ada = enter('ada'), ben = enter('ben');
  assert.equal(await ada.client.ready, 'online');
  assert.equal(await ben.client.ready, 'online');
  assert.deepEqual(ben.views.at(-1).peers, [{ id: 'ada', ...idle }]);

  ben.client.move(walk);
  await tick(150);
  await tick(850);
  assert.deepEqual(ada.views.at(-1).peers, [{ id: 'ben', ...walk }]);

  const visit = enter('ben', 'home/ada');
  assert.equal(await visit.client.ready, 'online');
  ben.client.dispose(); // the previous place cannot evict the new admission
  await tick(150);
  assert.deepEqual(ada.views.at(-1).peers, []);
  assert.deepEqual(visit.views.at(-1), { peers: [], ownerOnline: true, decision: undefined });

  const host = enter('ada', 'home/ada');
  assert.equal(await host.client.ready, 'online');
  ada.client.dispose();
  assert.deepEqual(host.views.at(-1).peers, [{ id: 'ben', ...idle }]);
  await tick(1000);
  assert.deepEqual(visit.views.at(-1).peers, [{ id: 'ada', ...idle }]);
  host.client.dispose();
  await tick(1000);
  assert.deepEqual(visit.views.at(-1), { peers: [], ownerOnline: false, decision: undefined });
  visit.client.dispose();
});

test('a superseded tab cannot reconnect or evict the new body after a visibility change', async (t) => {
  const tick = clock(t), enter = room(t);
  const first = enter('ada');
  await first.client.ready;
  first.visibility('hidden');
  const current = enter('ada');
  await current.client.ready;
  first.visibility('visible');
  await tick();
  assert.equal(first.statuses.at(-1), 'superseded');
  first.visibility('hidden');
  first.visibility('visible');
  first.client.move(walk);
  first.client.dispose();
  await tick(1000);
  assert.deepEqual(first.calls.map(({ body }) => body.type), ['join', 'move']);
  assert.equal(current.statuses.at(-1), 'online');
  const visitor = enter('ben');
  await visitor.client.ready;
  assert.deepEqual(visitor.views.at(-1).peers, [{ id: 'ada', ...idle }]);
  visitor.client.dispose();
  current.client.dispose();
});


test('after hidden expiry the client resumes once; a failed transfer keeps the old lease', async (t) => {
  let now = 0;
  const tick = clock(t), enter = room(t, () => now);
  const a = enter('ada');
  await a.client.ready;
  a.visibility('hidden');
  now = 16000;
  a.visibility('visible');
  await tick();
  assert.deepEqual(a.calls.map(({ body }) => body.type), ['join', 'move', 'join']);
  assert.equal(a.calls[2].body.resume, a.calls[1].body.lease);
  const missing = enter('ada', 'home/missing');
  assert.equal(await missing.client.ready, 'unavailable');
  await tick(1000);
  assert.equal(a.calls[3].body.seq, 1);
  assert.notEqual(a.calls[3].body.lease, a.calls[1].body.lease);
  assert.equal(a.statuses.at(-1), 'online');
  a.page.dispatchEvent(new Event('pagehide'));
  a.client.dispose();
  assert.equal(a.calls.filter(({ body }) => body.type === 'leave').length, 1);
});


test('every client gets a full 499-person snapshot through compact heartbeats and movement', async (t) => {
  const tick = clock(t);
  const server = createRooms({});
  t.after(server.close);
  const labels = new Map(Array.from({ length: 500 }, (_, i) => [`research-north_${i}`, `Researcher ${i}`]));
  const ids = [...labels.keys()];
  const clients = ids.map((id, i) => start(async body => {
    const data = await server.update(id, body);
    // Exercise both halves of the real JSON contract (including optional tuple slots).
    return ok(JSON.parse(JSON.stringify(data)));
  }, { initial: { ...idle, x: i } }));
  t.after(() => clients.forEach(a => a.client.dispose()));
  await Promise.all(clients.map(a => a.client.ready));
  await tick(1000); // everybody has seen the last arrival
  await tick(1000);
  for (const [i, a] of clients.entries()) {
    assert.ok(Number.isSafeInteger(a.calls.at(-1).body.since));
    const { peers } = a.views.at(-1);
    assert.equal(peers.length, 499);
    assert.equal(new Set(peers.map(p => p.id)).size, 499);
    for (const peer of peers) {
      assert.notEqual(peer.id, ids[i]);
      assert.equal(labels.get(peer.id), `Researcher ${peer.x}`);
    }
  }
  const changed = { ...idle, x: 250, travel: 'mount', activity: 'bell-race' };
  clients[250].client.move(changed);
  await tick(150);
  await tick(850);
  for (const [i, a] of clients.entries()) {
    if (i === 250) continue;
    const { peers } = a.views.at(-1);
    assert.equal(peers.length, 499);
    assert.deepEqual(peers.find(p => p.id === ids[250]), { id: ids[250], ...changed });
    assert.equal(a.views.at(-2).peers.find(p => p.id === ids[250]).travel, undefined);
  }
  clients[250].client.move({ ...idle, x: 250 });
  await tick(150);
  await tick(850);
  assert.deepEqual(clients[0].views.at(-1).peers[249], { id: ids[250], ...idle, x: 250 });

  for (const [i, a] of clients.entries()) {
    a.views.length = 0;
    a.client.move({ ...walk, x: i + 0.25, travel: 'boat' });
  }
  await tick(150); // everyone moves
  await tick(150); // even the first mover sees the last one
  for (const [i, a] of clients.entries()) {
    const { peers } = a.views.at(-1);
    assert.equal(peers.length, 499);
    for (const [index, peer] of peers.entries()) {
      const other = index < i ? index : index + 1;
      assert.equal(peer.id, ids[other]);
      assert.equal(peer.x, other + 0.25);
      assert.equal(peer.mode, 'walk');
      assert.equal(peer.travel, 'boat');
    }
  }
});

test('activity and travel survive expiry, not transfer; level-only changes reach Home', async (t) => {
  const tick = clock(t);
  const initial = { ...idle, activity: 'bell-race', travel: 'boat', level: 6 };
  const street = { ...idle, activity: 'bell-race', travel: 'boat' };
  const a = start(({ lease, seq, place, resume }) => {
    if (seq === 1 && lease === 'one') return denied(410, 'expired');
    if (place === 'home/ada' || seq > 1) return home(null, 'two');
    return snapshot(resume ? 'two' : 'one');
  }, { initial });
  await a.client.ready;
  await tick(1000);
  assert.deepEqual(a.calls.map(c => c.body.pose), [street, street, street]);
  assert.equal(await a.client.transfer({ place: 'home/ada', initial }, new AbortController().signal), 'online');
  await tick();
  assert.deepEqual(a.calls.at(-1).body.pose, { ...idle, level: 6 });
  a.client.move({ ...idle, level: 7 });
  await tick(150);
  assert.deepEqual(a.calls.at(-1).body.pose, { ...idle, level: 7 });
  a.client.dispose();
});

test('Village keeps neighbours through one retry, not sustained loss, hiding or takeover', async (t) => {
  const tick = clock(t);
  const ben = { id: 'ben', ...idle };
  for (const end of ['reconnecting', 'hidden', 'superseded']) {
    const a = start(({ seq }) => {
      if (!seq) return ok({ lease: 'one', place: 'village', peers: [ben] });
      if (seq === 2 && end === 'superseded') return denied(409, 'stale_lease');
      throw Error('offline');
    });
    await a.client.ready;
    await tick(1000);
    assert.equal(a.statuses.at(-1), 'reconnecting');
    assert.deepEqual(a.views.map(v => v.peers), [[ben]]);

    if (end === 'hidden') a.visibility('hidden');
    else await tick(500);
    assert.equal(a.statuses.at(-1), end);
    assert.deepEqual(a.views.at(-1).peers, []);
    await tick(1000);
    assert.deepEqual(a.views.map(v => v.peers), [[ben], []]);
    assert.equal(a.statuses.filter(s => s === 'reconnecting').length, 1);
    a.client.dispose();
  }
});


test('crowd patches retain exact labels after sorting; a missed reply requires a new base', async (t) => {
  const tick = clock(t);
  const ben = { id: 'research-team-ben', ...idle };
  const ada = { id: 'research-team-ada', ...idle };
  const base = { lease: 'one', place: 'village', revision: 40 };
  const a = start(({ seq }) => {
    if (!seq) return ok({ ...base, peers: [ben, ada] });
    if (seq === 1) return ok({ ...base, revision: 42, changes: [
      [0, 6.25, -4.875, 0.5, 'walk', null, 'guild'],
      [1, 10, 11, 1, 'walk', 'swim'],
    ] });
    if (seq === 2) throw Error('offline');
    if (seq === 3) return ok({ ...base, revision: 47, peers: [ada] });
    if (seq === 4) return ok({ ...base, revision: 48, changes: [[0]] });
    return ok({ ...base, revision: 49, peers: [] });
  });
  t.after(a.client.dispose);
  await a.client.ready;
  a.views.at(-1).peers.reverse();
  await tick(1000);
  assert.equal(a.calls.at(-1).body.since, 40);
  assert.deepEqual(a.views.at(-1).peers, [
    { id: ben.id, x: 6.25, z: -4.875, yaw: 0.5, mode: 'walk', activity: 'guild' },
    { id: ada.id, x: 10, z: 11, yaw: 1, mode: 'walk', travel: 'swim' },
  ]);
  await tick(150);
  assert.equal(a.calls.at(-1).body.since, 42);
  assert.equal(a.statuses.at(-1), 'reconnecting');
  assert.equal(a.views.length, 2, 'a missed reply is not an empty Village');
  await tick(500);
  assert.equal(a.calls.at(-1).body.since, undefined);
  assert.deepEqual(a.views.at(-1).peers, [ada]);
  await tick(1000);
  assert.equal(a.statuses.at(-1), 'reconnecting');
  assert.deepEqual(a.views.at(-1).peers, [ada], 'a malformed patch is not a departure');
  await tick(500);
  assert.equal(a.calls.at(-1).body.since, undefined);
  assert.deepEqual(a.views.at(-1).peers, []);
});
