import test from 'node:test';
import assert from 'node:assert/strict';
import { createWatches, meetingTimers, renewSoon } from '../../../src/connectors/google/watches.js';

const DAY = 86400_000, now = Date.parse('2026-11-10T12:00:00Z');
const players = [{ id: 'one', email: 'one@example.com' }, { id: 'two', email: 'two@example.com' }];
const config = { gmailEnabled: true, calendarEnabled: true, gmailTopic: 'projects/test/topics/gmail', calendarAddress: 'https://ranked.example.com/hooks/google/calendar', calendarToken: 'test-only' };
function setup(options = {}) {
  const state = new Map(), calls = [], logs = [];
  // Like ranked_v1.sync_state: the value column is text, so only strings go in and come out.
  const store = { getState: async (key) => state.get(key) ?? null, setState: async (key, value) => { calls.push(['state', key]); if (typeof value !== 'string') throw new TypeError('sync_state values are text'); state.set(key, value); } };
  const google = {
    calendarScope: 'calendar-scope',
    token: async (email, scope) => { calls.push(['token', email, scope]); return 'test-token'; },
    fetch: async (url, options) => {
      const body = JSON.parse(options.body); calls.push(['post', url, body]);
      if (url.endsWith('/stop')) return { ok: true, status: 204 };
      return { ok: true, status: 200, json: async () => url.endsWith('/watch') && url.includes('gmail') ?
        { expiration: String(now + 7 * DAY), historyId: '123' } :
        { id: body.id, resourceId: 'resource-' + body.id, expiration: String(now + 7 * DAY) } };
    },
    listEvents: async () => ({ items: [] }),
  };
  const watches = createWatches({ store, google, config, players, now: () => now, kick: () => {}, log: (...args) => logs.push(args), ...options });
  return { watches, state, calls, logs, google, store };
}
test('Renewal threshold is pure and safely handles missing/invalid expiration', () => {
  assert.equal(renewSoon(null, now), true);
  assert.equal(renewSoon({ expiration: 'bad' }, now), true);
  assert.equal(renewSoon({ expiration: String(now + DAY) }, now), true);
  assert.equal(renewSoon({ expiration: String(now + 3 * DAY) }, now), false);
});
test('Gmail and Calendar watches are created per player and stay idle until renewal', async () => {
  const { watches, calls, state } = setup();
  await watches.renew();
  const posts = calls.filter((c) => c[0] === 'post'); assert.equal(posts.length, 4);
  assert.deepEqual(posts[0][2], { topicName: config.gmailTopic, labelIds: ['INBOX'], labelFilterBehavior: 'include' });
  assert.equal(posts[1][2].address, config.calendarAddress);
  assert.equal(posts[1][2].token, config.calendarToken);
  assert.equal(posts[1][2].type, 'web_hook');
  assert.equal(JSON.parse(state.get('gmail_watch:' + players[0].email)).historyId, '123');
  assert.equal(await watches.hasChannel(posts[1][2].id), true);
  assert.equal(await watches.hasChannel('foreign'), false);
  await watches.renew(); assert.equal(calls.filter((c) => c[0] === 'post').length, 4);
  watches.close();
});
test('a second mailbox gets a Gmail watch, never a Calendar channel or meeting timer', async () => {
  const extra = { id: 'one', email: 'extra@example.com', connectionId: 17, primary: false };
  const { watches, calls, google, state } = setup({ players: [extra, players[0]] });
  state.set(`calendar_channel:${extra.email}`, JSON.stringify({ id: 'old' }));
  const calendars = [];
  google.listEvents = async (email) => { calendars.push(email); return { items: [] }; };
  await watches.renew();
  await watches.refreshTimers();
  assert.ok(state.has(`gmail_watch:${extra.email}`));
  assert.equal(calls.filter(([kind, email]) => kind === 'token' && email === extra.email).length, 1);
  assert.equal(await watches.hasChannel('old'), false);
  assert.equal(await watches.playerOfChannel('old'), null);
  assert.deepEqual(calendars, [players[0].email]);
  watches.close();
});

test('Calendar renewal creates and persists the new channel before stopping the old', async () => {
  const { watches, calls, state } = setup({ players: [players[0]], config: { ...config, gmailEnabled: false }, uuid: () => 'new' });
  state.set('calendar_channel:' + players[0].email, JSON.stringify({ id: 'old', resourceId: 'old-resource', expiration: String(now + DAY) }));
  await watches.renew();
  const flow = calls.filter((c) => c[0] !== 'token');
  assert.ok(flow[0][1].endsWith('/events/watch'));
  assert.equal(flow[1][0], 'state');
  assert.ok(flow[2][1].endsWith('/channels/stop'));
  assert.deepEqual(flow[2][2], { id: 'old', resourceId: 'old-resource' });
  assert.equal(JSON.parse(state.get('calendar_channel:' + players[0].email)).id, 'new');
  assert.equal(await watches.hasChannel('old'), false);
  watches.close();
});
test('Per-player failures are logged without preventing other watches; failed stops are retried', async () => {
  const { watches, google, state, logs } = setup({ players: [players[0]], uuid: () => 'new' });
  const normal = google.fetch;
  let stops = 0;
  google.fetch = async (url, options) => {
    if (url.includes('gmail')) throw new Error('fake Gmail failure');
    if (url.endsWith('/stop') && ++stops === 1) return { ok: false, status: 500 };
    return normal(url, options);
  };
  state.set('calendar_channel:' + players[0].email, JSON.stringify({ id: 'old', resourceId: 'old-resource', expiration: String(now) }));
  await watches.renew();
  assert.deepEqual(logs.map((l) => l[0]), ['ranked_gmail_watch_failed', 'ranked_calendar_channel_failed']);
  assert.equal(JSON.parse(state.get('calendar_channel:' + players[0].email)).retired.id, 'old');
  await watches.renew(); assert.equal(stops, 2);
  assert.equal(JSON.parse(state.get('calendar_channel:' + players[0].email)).retired, undefined);
  watches.close();
});
const event = (id, offset, extra = {}) => ({ id, mailbox: players[0].email, end: { dateTime: new Date(now + offset).toISOString() }, ...extra });
test('Meeting timer plan includes ongoing events, adds 60 seconds, drops cancelled/all-day/out-of-window, deduplicates and caps', () => {
  const events = [event('soon', 1000), event('ended', -30000), event('past', -120000), event('late', DAY + 1),
    event('cancelled', 1000, { status: 'cancelled' }), event('all-day', 1000, { end: { date: '2026-11-11' } }), event('soon', 1000)];
  assert.deepEqual(meetingTimers(events, now), [{ key: players[0].email + ':ended', at: now + 30000 }, { key: players[0].email + ':soon', at: now + 61000 }]);
  assert.equal(meetingTimers(events, now, 1).length, 1);
});
test('Meeting timers paginate, replace stale schedules, kick after end, and stop cleanly', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let kicks = 0, listing = 0; const kicked = [];
  const { watches, google } = setup({ players: [players[0]], kick: (key, payload) => { kicks++; kicked.push([key, payload]); } });
  google.listEvents = async (email, options) => {
    listing++;
    if (!options.pageToken) return { items: [event('one', 1000)], nextPageToken: 'next' };
    return { items: [event('two', 2000)] };
  };
  await watches.refreshTimers(); assert.equal(listing, 2);
  await watches.refreshTimers(); t.mock.timers.tick(61000); assert.equal(kicks, 1);
  assert.deepEqual(kicked[0], ['calendar:one', { player: 'one' }], 'a meeting end requests its calendar pass');
  watches.close(); t.mock.timers.tick(10000); assert.equal(kicks, 1);
});
test('Disabled watches never contact Google', async () => {
  const { watches, calls } = setup({ config: { gmailEnabled: false, calendarEnabled: false } });
  await watches.renew(); await watches.refreshTimers(); assert.equal(calls.length, 0); watches.close();
});
test('A Calendar notification during a timer refresh requests one more fresh snapshot', async () => {
  let release, reads = 0;
  const { watches, google } = setup({ players: [players[0]] });
  google.listEvents = async () => {
    if (++reads === 1) await new Promise((resolve) => { release = resolve; });
    return { items: [] };
  };
  const active = watches.refreshTimers();
  watches.refreshTimers(); watches.refreshTimers();
  release(); await active;
  assert.equal(reads, 2); watches.close();
});

test('A refused watch logs Google\'s reason, so a topic in the wrong project says so', async () => {
  const { watches, google, logs } = setup({ players: [players[0]] });
  const normal = google.fetch;
  google.fetch = async (url, options) => (url.includes('gmail')
    ? { ok: false, status: 400, json: async () => ({ error: { code: 400, status: 'INVALID_ARGUMENT', message: 'Invalid topicName does not match projects/other/topics/*' } }) }
    : normal(url, options));
  await watches.renew();
  const failed = logs.find((l) => l[0] === 'ranked_gmail_watch_failed');
  assert.match(failed[1].error, /HTTP 400\): INVALID_ARGUMENT Invalid topicName does not match projects\/other\/topics\/\*/);
  watches.close();
});

test('Stored watches are read back from text, so a fresh watch is not renewed and a known channel is recognised', async () => {
  const { watches, state, calls } = setup({ players: [players[0]], uuid: () => 'chan-1' });
  await watches.renew();
  const posts = () => calls.filter((c) => c[0] === 'post').length;
  const first = posts();
  assert.equal(typeof state.get('calendar_channel:' + players[0].email), 'string');
  await watches.renew(); // a second run, as after a restart: nothing is due for renewal
  assert.equal(posts(), first, 'no new Gmail watch and no new Calendar channel while the stored ones are fresh');
  assert.equal(await watches.hasChannel('chan-1'), true);
  assert.equal(await watches.hasChannel('someone-else'), false);
  watches.close();
});
