import test from 'node:test';
import assert from 'node:assert/strict';
import { createNavigation } from '../src/world/navigation.js';

function deferred() {
  let resolve, reject;
  const promise = new Promise((ok, fail) => { resolve = ok; reject = fail; });
  return { promise, resolve, reject };
}

// Same-document session history: a new hash has no state, while Back restores its entry.
function setup(hash = '') {
  const entries = [{ hash }], events = [], requests = [], errors = [];
  let index = 0, listener, scene, tools;
  const document = { activeElement: null };
  const location = {
    pathname: '/game', search: '?demo',
    get hash() { return entries[index].hash; },
    set hash(value) { visit(value); },
  };
  function visit(hash) {
    entries.splice(++index, Infinity, { hash });
    return listener?.();
  }
  const history = {
    get state() { return entries[index].state; },
    replaceState(state, _, url) {
      entries[index] = { state, hash: new URL(url, 'https://example.org/game?demo').hash };
    },
    go(delta) {
      assert.ok(delta && entries[index + delta], 'stay within the game');
      index += delta;
      return listener?.();
    },
    back() { return this.go(-1); },
  };
  const browser = {
    location, history, document,
    addEventListener(type, fn) { assert.equal(type, 'hashchange'); listener = fn; },
    removeEventListener(type, fn) { if (listener === fn) listener = null; },
  };
  const app = {
    events, requests, errors, location, history, document, visit,
    get scene() { return scene; },
    get tools() { return tools; },
    sync: () => listener(),
    nav: createNavigation({
      browser, players: () => [{ id: 'ada' }, { id: 'max' }],
      leaveStage() { events.push('leave stage'); },
      returnToStage() { events.push('return stage'); },
      onError(error) { errors.push(error.message); },
      async load(route, signal) {
        requests.push(signal);
        await app.prepare?.(route);
        const mount = ({ back, door }) => {
          const { kind, id } = route;
          events.push(`open ${kind}`);
          if (kind === 'work') {
            tools = {
              setPlayer(to) { events.push(`player ${to}`); },
              setTab(tab) { events.push(`tab ${tab}`); },
              close() { events.push('close work'); back(); },
            };
            return tools;
          }
          if (app.mountError) throw app.mountError;
          scene = { id, back, door, ready: app.ready, dispose() { events.push(`dispose ${kind}`); } };
          return scene;
        };
        if (app.admit) mount.admit = () => app.admit(route, signal);
        return mount;
      },
    }),
  };
  return app;
}

test('Back during Home, Visit or Village import keeps the selected stage mounted and usable', async () => {
  for (const hash of ['#home/ada', '#home/max', '#village']) {
    const a = setup(), wait = deferred();
    await a.nav.start();
    a.prepare = () => wait.promise;
    const loading = a.visit(hash);
    await a.history.back();
    assert.ok(a.requests[0].aborted);
    wait.resolve();
    await loading;
    assert.deepEqual(a.events, []);
    await a.visit('#work/ada');
    a.tools.close();
    assert.equal(a.location.hash, '');
    assert.deepEqual(a.events, ['open work', 'close work']);
  }
});

test('only the latest import mounts; repeated target shares one load and one handle', async () => {
  const a = setup(), wait = deferred();
  await a.nav.start();
  a.prepare = ({ id }) => id === 'ada' ? wait.promise : null;
  const first = a.visit('#home/ada'), repeat = a.sync();
  await a.visit('#home/max');
  wait.reject(new Error('late'));
  await Promise.all([first, repeat, a.sync()]);
  assert.equal(a.requests.length, 2);
  assert.equal(a.scene.id, 'max');
  assert.deepEqual(a.errors, []);
  assert.deepEqual(a.events, ['leave stage', 'open home']);
});

test('a rejected load leaves the prior scene usable, restores its URL and allows retry', async () => {
  const a = setup('#village');
  await a.nav.start();
  a.prepare = () => { throw new Error('full'); };
  await a.visit('#home/ada');
  assert.ok(a.requests[1].aborted);
  assert.equal(a.location.hash, '#village');
  assert.deepEqual(a.events, ['leave stage', 'open village']);
  assert.deepEqual(a.errors, ['full']);
  a.prepare = null;
  await a.visit('#home/ada');
  assert.deepEqual(a.events.slice(2), ['dispose village', 'open home']);
});

test('Work stays over an edited Home, switches tabs in place and closes only once on Back', async () => {
  const a = setup('#home/max');
  await a.nav.start();
  a.scene.canLeave = () => assert.fail('Work must not ask to leave');
  await a.visit('#work/max');
  await a.visit('#work/ada/weeks');
  await a.history.back();
  await a.history.back();
  assert.equal(a.location.hash, '#home/max');
  assert.deepEqual(a.events, ['leave stage', 'open home', 'open work', 'player ada', 'tab weeks', 'player max', 'tab history', 'close work']);
});

test('Back can be declined without losing the Home or the previous history entry', async () => {
  const a = setup();
  await a.nav.start();
  await a.visit('#home/ada');
  a.scene.canLeave = async () => false;
  await a.history.back();
  assert.equal(a.location.hash, '#home/ada');
  assert.deepEqual(a.events, ['leave stage', 'open home']);
  let approved;
  a.scene.canLeave = (signal) => { approved = signal; return true; };
  await a.history.back();
  assert.equal(approved.aborted, false, 'a committed return to stage is not a cancelled departure');
  assert.equal(a.location.hash, '');
  assert.deepEqual(a.events.slice(2), ['dispose home', 'return stage']);
});

test('door leads to the owner’s gate; Back instead follows the original stage link and restores focus', async () => {
  const a = setup(), focused = [];
  a.document.activeElement = { isConnected: true, focus: (opts) => focused.push(opts) };
  await a.nav.start();
  await a.visit('#home/max');
  const home = a.scene;
  home.door();
  await a.sync();
  assert.equal(a.location.hash, '#village/max');
  assert.equal(a.scene.id, 'max');
  assert.deepEqual(a.events.slice(2), ['dispose home', 'open village']);
  await a.history.back();
  a.scene.back();
  await a.sync();
  assert.equal(a.location.hash, '');
  assert.deepEqual(focused, [{ preventScroll: true }]);
});

test('a superseded leave approval cannot later dispose the visible scene', async () => {
  const a = setup(), wait = deferred();
  await a.nav.start();
  await a.visit('#home/ada');
  a.scene.canLeave = () => wait.promise;
  const leaving = a.history.back();
  await a.history.go(1);
  wait.resolve(true);
  await leaving;
  assert.deepEqual(a.events, ['leave stage', 'open home']);
});

test('mount or startup failure recovers the stage; a stale ready rejection leaves the next scene alone', async () => {
  for (const failure of ['mount', 'ready', 'stale']) {
    const a = setup('#home/max'), ready = deferred();
    if (failure === 'mount') a.mountError = new Error('mount');
    else a.ready = ready.promise;
    await a.nav.start();
    if (failure === 'stale') { a.ready = null; await a.visit('#village'); }
    if (failure !== 'mount') { ready.reject(new Error('ready')); await ready.promise.catch(() => {}); }
    assert.equal(a.location.hash, failure === 'stale' ? '#village' : '');
    assert.equal(a.events.at(-1), failure === 'stale' ? 'open village' : 'return stage');
    assert.deepEqual(a.errors, failure === 'stale' ? [] : [failure]);
  }
});

test('direct links exit locally without navigating to the previous site', async () => {
  for (const hash of ['#home/ada', '#village/max', '#work/max']) {
    const a = setup(hash);
    await a.nav.start();
    await a.sync();
    if (a.tools) a.tools.close();
    else a.scene.back();
    await a.sync();
    assert.equal(a.location.hash, '');
    assert.deepEqual(a.events.slice(-2), a.tools ? ['open work', 'close work'] : [hash.startsWith('#home') ? 'dispose home' : 'dispose village', 'return stage']);
  }
});

test('stage return can focus a replacement Visit link after a standings refresh', async () => {
  const a = setup();
  let focused;
  a.document.activeElement = { isConnected: false };
  a.document.querySelector = (selector) => ({ focus() { focused = selector; } });
  await a.nav.start();
  await a.visit('#home/max');
  await a.history.back();
  assert.equal(focused, 'a[href="#home/max"]');
});

test('denied door departure releases the prepared room and leaves the edit intact', async () => {
  const a = setup('#home/ada');
  await a.nav.start();
  a.scene.canLeave = () => false;
  a.scene.door();
  await a.sync();
  assert.equal(a.location.hash, '#home/ada');
  assert.ok(a.requests[1].aborted);
  assert.deepEqual(a.events, ['leave stage', 'open home']);
});

test('disposing navigation aborts preparation and ignores stale scene callbacks', async () => {
  const a = setup('#home/max'), wait = deferred();
  await a.nav.start();
  a.prepare = () => wait.promise;
  const loading = a.visit('#village');
  a.nav.dispose();
  assert.ok(a.requests[1].aborted);
  await loading;
  wait.resolve();
  await nextTurn();
  a.scene.door();
  assert.equal(a.location.hash, '#village');
  assert.deepEqual(a.events, ['leave stage', 'open home', 'dispose home']);
});

test('using the visible Back action while preparing the next room cancels only that trip', async () => {
  const a = setup(), wait = deferred();
  await a.nav.start();
  await a.visit('#village');
  a.prepare = () => wait.promise;
  const loading = a.visit('#home/max');
  a.scene.back();
  wait.resolve();
  await loading;
  assert.equal(a.location.hash, '#village');
  assert.deepEqual(a.events, ['leave stage', 'open village']);
});

const nextTurn = () => new Promise((resolve) => setImmediate(resolve));

test('admission runs once after approval and before teardown, never for Work or a veto', async () => {
  const a = setup(), wait = deferred();
  a.admit = ({ kind }) => a.events.push(`admit ${kind}`);
  await a.nav.start();
  await a.visit('#home/ada');
  const home = a.scene;
  home.canLeave = (signal) => {
    assert.equal(signal, a.requests.at(-1));
    a.events.push('leave prompt');
    return wait.promise;
  };
  await a.visit('#work/ada');
  await a.history.back();
  const trip = a.visit('#village'), repeat = a.sync();
  await nextTurn();
  assert.deepEqual(a.events, ['admit home', 'leave stage', 'open home', 'open work', 'close work', 'leave prompt']);
  wait.resolve(true);
  await Promise.all([trip, repeat]);
  assert.deepEqual(a.events.slice(6), ['admit village', 'dispose home', 'open village']);
  a.scene.canLeave = () => false;
  await a.visit('#home/max');
  assert.equal(a.events.at(-1), 'open village');
  assert.equal(a.location.hash, '#village');
});

test('a full room keeps the original scene, its focus and a retryable route', async () => {
  const a = setup('#village');
  await a.nav.start();
  const village = a.scene;
  const opener = a.document.activeElement = { isConnected: true };
  a.admit = async () => { throw new Error('home_full'); };
  await a.visit('#home/max');
  assert.deepEqual(a.errors, ['home_full']);
  assert.equal(a.scene, village);
  assert.equal(a.document.activeElement, opener);
  assert.ok(a.requests[1].aborted);
  assert.equal(a.location.hash, '#village');
  a.admit = async () => {};
  await a.visit('#home/max');
  assert.deepEqual(a.events.slice(2), ['dispose village', 'open home']);
});

test('Back aborts an unresolved leave prompt, releases the trip and allows retry', async () => {
  const a = setup('#home/ada'), wait = deferred();
  await a.nav.start();
  a.admit = () => a.events.push('admit');
  a.scene.canLeave = (signal) => {
    signal.addEventListener('abort', () => a.events.push('dismiss prompt'));
    return wait.promise;
  };
  const trip = a.visit('#village');
  await nextTurn();
  await a.history.back();
  await trip; // must not wait for the abandoned prompt
  assert.deepEqual(a.events.slice(2), ['dismiss prompt']);
  a.scene.canLeave = () => true;
  await a.visit('#village');
  wait.resolve(true);
  await nextTurn();
  assert.deepEqual(a.events.slice(3), ['admit', 'dispose home', 'open village']);
});

test('Back, a newer target or teardown interrupts hung admission; no late mount', async () => {
  for (const action of ['back', 'work', 'dispose']) {
    const a = setup(), wait = deferred();
    await a.nav.start();
    a.admit = () => wait.promise;
    const trip = a.visit('#home/max');
    await nextTurn();
    assert.deepEqual(a.events, []);
    if (action === 'back') await a.history.back();
    if (action === 'work') await a.visit('#work/max');
    if (action === 'dispose') a.nav.dispose();
    await trip;
    assert.ok(a.requests[0].aborted);
    wait.resolve();
    await nextTurn();
    assert.deepEqual(a.events, action === 'work' ? ['open work'] : []);
    assert.deepEqual(a.errors, []);
  }
});

test('admission deadline releases a hung direct link without hiding the stage', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const a = setup('#village'), wait = deferred();
  a.admit = () => wait.promise;
  const opening = a.nav.start();
  await nextTurn();
  t.mock.timers.tick(10_000);
  await opening;
  assert.ok(a.requests[0].aborted);
  assert.match(a.errors[0], /timed out/i);
  assert.equal(a.location.hash, '');
  assert.deepEqual(a.events, []);
  wait.reject(new Error('late'));
  await nextTurn();
  assert.equal(a.errors.length, 1);
});


test('doorway crossfade keeps the old scene until admission, then waits for the first painted room', async () => {
  const a = setup('#village'), admission = deferred(), firstFrame = deferred();
  await a.nav.start();
  const steps = [];
  a.admit = () => admission.promise;
  a.ready = firstFrame.promise;
  a.document.startViewTransition = update => {
    steps.push('capture');
    const updateCallbackDone = Promise.resolve().then(update).then(() => steps.push('reveal'));
    return { updateCallbackDone, ready: updateCallbackDone };
  };
  const visiting = a.visit('#home/ada');
  await nextTurn();
  assert.deepEqual(a.events, ['leave stage', 'open village']);
  assert.deepEqual(steps, []);
  admission.resolve();
  await nextTurn();
  assert.deepEqual(steps, ['capture']);
  assert.deepEqual(a.events.slice(-2), ['dispose village', 'open home']);
  firstFrame.resolve();
  await visiting;
  assert.deepEqual(steps, ['capture', 'reveal']);
});
