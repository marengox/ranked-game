import test from 'node:test';
import assert from 'node:assert/strict';
import { createAttendance } from '../../../src/connectors/google/attendance.js';
import { testStore } from '../../engine/helpers.js';

const MINUTE = 60_000, DAY = 24 * 60 * MINUTE;
const START = Date.parse('2026-11-10T10:00:00Z');
const iso = (at) => new Date(at).toISOString();
const players = [
  { id: 'one', email: 'one@example.com' },
  { id: 'two', email: 'two@example.com' },
  { id: 'three', email: 'three@example.com' },
];
const series = { calendar: 'organizer@example.com', seriesId: 'standup-series' };
// The connector's configuration: the standup series and each player's immutable Google account id.
const env = { series: [series], userIds: { one: '111', two: 'users/222', three: '333' } };
const MEET_SCOPE = 'https://www.googleapis.com/auth/meetings.space.readonly';
function occurrence(at = START, extra = {}) {
  return {
    id: 'standup_' + at, recurringEventId: series.seriesId, status: 'confirmed',
    originalStartTime: { dateTime: iso(at) }, start: { dateTime: iso(at) }, end: { dateTime: iso(at + 15 * MINUTE) },
    organizer: { email: series.calendar },
    hangoutLink: 'https://meet.google.com/abc-defg-hij',
    attendees: players.map((p) => ({ email: p.email, responseStatus: 'accepted' })),
    ...extra,
  };
}
function pages(values, field, token) {
  const index = Number(token || 0), items = values[index] || [];
  return { [field]: items, ...(index + 1 < values.length ? { nextPageToken: String(index + 1) } : {}) };
}
function setup(options = {}) {
  const h = {
    env: { ...env, ...options.env }, players: options.players || players,
    events: [occurrence()], calendarPages: null, conferences: [], participants: new Map(), sessions: new Map(),
    current: new Map(), calls: [], logs: [], state: new Map(), awards: new Map(), attempts: [], failure: null,
  };
  h.store = {
    getState: async (key) => h.state.get(key) ?? null,
    setState: async (key, value) => { assert.equal(typeof value, 'string'); h.state.set(key, value); },
    award: async (award) => {
      h.attempts.push(award);
      const key = award.kind + ':' + award.ref;
      if (h.awards.has(key)) return false;
      h.awards.set(key, structuredClone(award)); return true;
    },
  };
  h.google = {
    calendarScope: 'test-calendar-scope',
    async get(subject, scope, raw) {
      const url = new URL(raw); h.calls.push({ subject, scope, url });
      const failure = h.failure?.(url);
      if (failure) throw Object.assign(new Error('injected Google failure'), { status: failure });
      const token = url.searchParams.get('pageToken');
      if (url.hostname === 'www.googleapis.com') {
        assert.equal(scope, 'test-calendar-scope');
        if (url.pathname.endsWith('/instances')) return structuredClone(pages(h.calendarPages || [h.events], 'items', token));
        const id = decodeURIComponent(url.pathname.split('/').at(-1));
        const event = h.current.get(id) || h.events.find((e) => e.id === id);
        if (!event) throw Object.assign(new Error('missing event'), { status: 404 });
        return structuredClone(event);
      }
      assert.equal(url.hostname, 'meet.googleapis.com');
      assert.equal(scope, MEET_SCOPE);
      if (url.pathname === '/v2/conferenceRecords') return pages(h.conferences, 'conferenceRecords', token);
      if (url.pathname.endsWith('/participantSessions')) {
        const participant = url.pathname.slice(4, -'/participantSessions'.length);
        return pages(h.sessions.get(participant) || [[]], 'participantSessions', token);
      }
      if (url.pathname.endsWith('/participants')) {
        const conference = url.pathname.slice(4, -'/participants'.length);
        return pages(h.participants.get(conference) || [[]], 'participants', token);
      }
      throw new Error('Unexpected Google URL: ' + raw);
    },
  };
  h.restart = () => { h.attendance = createAttendance({ google: h.google, series: h.env.series, userIds: h.env.userIds, players: h.players }); };
  h.restart();
  h.sync = (at = START + 20 * MINUTE) => {
    h.at = at;
    return h.attendance.sync({ store: h.store, now: () => new Date(h.at), log: (...args) => h.logs.push(args) });
  };
  h.before = () => h.sync(START - 5 * MINUTE);
  return h;
}
function conference(h, id = 'today', people = [['111', 4], ['333', 1]], at = START) {
  const name = 'conferenceRecords/' + id;
  const record = { name, space: 'spaces/reused', startTime: iso(at - MINUTE), endTime: iso(at + 15 * MINUTE) };
  if (!h.conferences.length) h.conferences = [[]];
  h.conferences[0].push(record);
  const participants = people.map(([user, minute], index) => {
    const participant = {
      name: name + '/participants/' + index, signedinUser: { user: 'users/' + user, displayName: 'Not an identity' },
      earliestStartTime: iso(at + minute * MINUTE), latestEndTime: iso(at + 14 * MINUTE),
    };
    h.sessions.set(participant.name, [[{ name: participant.name + '/participantSessions/0', startTime: iso(at + minute * MINUTE), endTime: iso(at + 14 * MINUTE) }]]);
    return participant;
  });
  h.participants.set(name, [participants]);
  return { record, participants };
}
const awards = (h) => [...h.awards.values()].sort((a, b) => a.player.localeCompare(b.player));

test('disabled without an explicit nonempty recurring-series allowlist', () => {
  for (const value of [undefined, null, []]) assert.equal(createAttendance({ series: value }), null);
});
test('configuration is validated, including immutable, unambiguous user IDs', () => {
  for (const value of ['bad', {}, [{}], [{ calendar: 'x', seriesId: 'a' }], [{ calendar: 'organizer@example.com', seriesId: '' }]]) {
    assert.throws(() => createAttendance({ series: value }), /standup series/);
  }
  for (const ids of [{ one: 'one@example.com' }, { one: '111', two: '111' }, []]) {
    assert.throws(() => setup({ env: { userIds: ids } }), /Google user ids/);
  }
});
test('late and absent are negative LP awards, on-time is not; evidence is JSON', async () => {
  const h = setup(); conference(h);
  await h.before();
  const result = await h.sync();
  assert.equal(result.awarded, 2);
  assert.deepEqual(awards(h).map(({ player, points, kind }) => ({ player, points, kind })), [
    { player: 'one', points: -45, kind: 'attendance' }, { player: 'two', points: -150, kind: 'attendance' },
  ]);
  for (const award of awards(h)) {
    const note = JSON.parse(award.note);
    assert.equal(note.outcome, award.points === -45 ? 'late' : 'absent');
    assert.equal(note.calendar, series.calendar); assert.equal(note.seriesId, series.seriesId);
    assert.equal(note.snapshot.observedAt, iso(START - 5 * MINUTE));
    assert.equal(note.meetingCode, 'abc-defg-hij');
    assert.equal(note.conferences[0].name, 'conferenceRecords/today');
    assert.equal(note.userId, 'users/' + (award.player === 'one' ? '111' : '222'));
    assert.equal(new Date(award.eventAt).getTime(), START);
    for (const part of [series.calendar, series.seriesId, h.events[0].id, award.player]) assert.ok(decodeURIComponent(award.ref).includes(part));
  }
  assert.equal(JSON.parse(awards(h)[0].note).firstJoin, iso(START + 4 * MINUTE));
  assert.equal(JSON.parse(awards(h)[1].note).firstJoin, null);
});
test('the three-minute grace boundary is inclusive and first join wins over reconnects', async () => {
  const h = setup(); const { participants } = conference(h, 'today', [['111', 3], ['222', 3 + 1 / 60], ['333', 7]]);
  participants[2].earliestStartTime = iso(START - MINUTE);
  h.sessions.set(participants[2].name, [[
    { startTime: iso(START + 7 * MINUTE), endTime: iso(START + 14 * MINUTE) },
    { startTime: iso(START - MINUTE), endTime: iso(START + MINUTE) },
  ]]);
  await h.before(); await h.sync();
  assert.deepEqual(awards(h).map((a) => [a.player, a.points]), [['two', -45]]);
});
test('Calendar, conference records, participants and sessions all follow pagination', async () => {
  const h = setup();
  const { record, participants } = conference(h, 'today', [['111', 6], ['222', 2], ['333', 1]]);
  h.calendarPages = [[occurrence(START, { recurringEventId: 'other-series' })], [h.events[0]]];
  h.conferences = [[{ ...record, name: 'conferenceRecords/yesterday', startTime: iso(START - DAY), endTime: iso(START - DAY + 15 * MINUTE) }], [record]];
  h.participants.set(record.name, [[participants[0]], participants.slice(1)]);
  participants[0].earliestStartTime = iso(START + MINUTE);
  h.sessions.set(participants[0].name, [[{ startTime: iso(START + 6 * MINUTE), endTime: iso(START + 14 * MINUTE) }],
    [{ startTime: iso(START + MINUTE), endTime: iso(START + 2 * MINUTE) }]]);
  await h.before(); await h.sync();
  assert.equal(awards(h).length, 0);
  for (const suffix of ['/instances', '/conferenceRecords', '/participants', '/participantSessions']) {
    assert.ok(h.calls.some((c) => c.url.pathname.endsWith(suffix) && c.url.searchParams.get('pageToken') === '1'), suffix);
  }
  assert.ok(h.calls.every((c) => c.subject === series.calendar));
  const list = h.calls.find((c) => c.url.pathname === '/v2/conferenceRecords');
  assert.match(list.url.searchParams.get('filter'), /space\.meeting_code = "abc-defg-hij"/);
  assert.match(list.url.searchParams.get('filter'), /start_time/);
});
test('reused Meet codes cannot use yesterday or tomorrow as today’s evidence', async () => {
  const h = setup();
  conference(h, 'yesterday', [['111', 0], ['222', 0], ['333', 0]], START - DAY);
  conference(h, 'tomorrow', [['111', 0], ['222', 0], ['333', 0]], START + DAY);
  await h.before(); const result = await h.sync();
  assert.equal(result.awarded, 0); assert.ok(result.pending > 0);
  assert.equal(h.calls.filter((c) => c.url.pathname.endsWith('/participants')).length, 0);
  conference(h);
  await h.sync();
  assert.deepEqual(awards(h).map((a) => [a.player, a.points]), [['one', -45], ['two', -150]]);
});
test('all overlapping conferences contribute to first join; duplicate participants are combined', async () => {
  const h = setup();
  conference(h, 'first', [['111', 1], ['333', 1]]);
  conference(h, 'restart', [['111', 8], ['222', 9]]);
  await h.before(); await h.sync();
  assert.deepEqual(awards(h).map((a) => [a.player, a.points]), [['two', -45]]);
});
test('RSVP polls are persistent; an unverified later transition is pending, never an exemption', async () => {
  const h = setup(); conference(h);
  await h.before();
  h.events[0].attendees[1].responseStatus = 'declined';
  await h.sync(START - MINUTE);
  h.events[0].attendees[0].responseStatus = 'declined';
  h.restart();
  const result = await h.sync();
  assert.equal(awards(h).length, 0);
  assert.ok(result.pending > 0);
  const state = JSON.parse([...h.state.values()][0]);
  assert.equal(Object.values(state.occurrences)[0].snapshot.responses.one.responseStatus, 'accepted');
  assert.equal(Object.values(state.occurrences)[0].done.one, undefined);
});
test('needsAction, tentative and accepted invitees are expected; uninvited players are not', async () => {
  const h = setup();
  h.events[0].attendees = [
    { email: players[0].email.toUpperCase(), responseStatus: 'needsAction' },
    { email: players[1].email, responseStatus: 'tentative' },
  ];
  conference(h, 'today', [['999', 0]]);
  await h.before(); await h.sync();
  assert.deepEqual(awards(h).map((a) => [a.player, a.points]), [['one', -150], ['two', -150]]);
});
test('a player organizing the series is expected even when omitted from attendees', async () => {
  const h = setup({ players: [{ id: 'one', email: series.calendar }] });
  h.events[0].attendees = []; conference(h, 'today', [['999', 0]]);
  await h.before(); await h.sync();
  assert.equal(awards(h)[0].points, -150);
});
test('RSVP may be captured exactly at start, but never fabricated after start', async () => {
  const h = setup(); conference(h);
  h.events = []; await h.before(); h.events = [occurrence()];
  await h.sync(START); await h.sync();
  assert.equal(awards(h).length, 2);
  const missing = setup(); conference(missing);
  missing.events = []; await missing.before(); missing.events = [occurrence()];
  await missing.sync(START + 1); await missing.sync();
  assert.equal(awards(missing).length, 0);
});
test('a late first sync never backfills history, including after restart', async () => {
  const h = setup(); conference(h);
  await h.sync(); h.restart(); await h.sync(START + DAY);
  assert.equal(awards(h).length, 0);
  const state = JSON.parse([...h.state.values()][0]);
  assert.equal(state.enabledAt, iso(START + 20 * MINUTE));
});
test('enablement baselines are per series and persisted even when Google is unavailable', async () => {
  const h = setup();
  h.failure = () => 403;
  await h.before();
  assert.equal(JSON.parse([...h.state.values()][0]).enabledAt, iso(START - 5 * MINUTE));
  h.failure = null; conference(h);
  await h.sync(); assert.equal(awards(h).length, 0);
  h.env.series = [series, { ...series, seriesId: 'new-series' }];
  h.restart(); await h.sync();
  assert.equal(h.state.size, 2);
  assert.ok([...h.state.values()].some((v) => JSON.parse(v).enabledAt === iso(START + 20 * MINUTE)));
});
test('one-off events, other series, all-day events and pre-enablement original dates never score', async () => {
  const h = setup();
  h.events = [
    occurrence(START, { recurringEventId: undefined }),
    occurrence(START, { recurringEventId: 'another' }),
    occurrence(START, { start: { date: '2026-11-10' }, end: { date: '2026-11-11' } }),
    occurrence(START, { originalStartTime: { dateTime: iso(START - DAY) } }),
  ];
  conference(h); await h.before(); await h.sync();
  assert.equal(awards(h).length, 0);
});
test('cancelled instances are exempt even with a post-start cancellation and sparse data', async () => {
  for (const cancelBefore of [true, false]) {
    const h = setup(); conference(h);
    if (cancelBefore) h.events[0].status = 'cancelled';
    await h.before();
    h.events[0] = { id: h.events[0].id, recurringEventId: series.seriesId, status: 'cancelled', updated: iso(START + 19 * MINUTE) };
    await h.sync(); assert.equal(awards(h).length, 0);
  }
});
test('tracked occurrences outside the Calendar look-behind window are refreshed for late cancellation', async () => {
  const h = setup(); conference(h);
  await h.before();
  const event = h.events[0];
  h.current.set(event.id, { id: event.id, recurringEventId: series.seriesId, status: 'cancelled' });
  h.events = [];
  await h.sync(START + 20 * DAY);
  assert.equal(awards(h).length, 0);
  assert.ok(h.calls.some((c) => c.url.pathname.endsWith('/' + event.id)));
});
test('post-start rescheduling or Meet-code changes cannot reuse an old snapshot', async () => {
  for (const change of [
    { start: { dateTime: iso(START + MINUTE) } },
    { hangoutLink: 'https://meet.google.com/xyz-abcd-uvw' },
  ]) {
    const h = setup(); conference(h); await h.before(); Object.assign(h.events[0], change);
    const result = await h.sync(); assert.equal(awards(h).length, 0); assert.ok(result.pending > 0);
  }
});
test('omitted attendee lists and unknown RSVP states cannot establish absence', async () => {
  for (const extra of [{ attendeesOmitted: true }, { attendees: [{ email: players[0].email, responseStatus: 'unknown' }] }]) {
    const h = setup(); Object.assign(h.events[0], extra); conference(h, 'today', [['999', 0]]);
    await h.before(); await h.sync(); assert.equal(awards(h).length, 0);
  }
});
test('no record, missing permission or incomplete pagination is pending, and can retry', async () => {
  for (const failingPath of [null, '/conferenceRecords', '/participants', '/participantSessions', '/instances']) {
    const h = setup(); await h.before();
    if (failingPath) {
      conference(h);
      h.failure = (url) => url.pathname.endsWith(failingPath) ? 403 : null;
    }
    const result = await h.sync();
    assert.equal(awards(h).length, 0); assert.ok(result.pending > 0);
    h.failure = null;
    if (!failingPath) conference(h);
    await h.sync(); assert.equal(awards(h).length, 2);
  }
});
test('a failed second page never finalizes from partial participants or sessions', async () => {
  for (const suffix of ['/conferenceRecords', '/participants', '/participantSessions']) {
    const h = setup(); const { record, participants } = conference(h);
    if (suffix === '/conferenceRecords') h.conferences.push([]);
    if (suffix === '/participants') h.participants.get(record.name).push([]);
    if (suffix === '/participantSessions') h.sessions.get(participants[0].name).push([]);
    await h.before();
    h.failure = (url) => url.pathname.endsWith(suffix) && url.searchParams.has('pageToken') ? 403 : null;
    await h.sync(); assert.equal(awards(h).length, 0);
  }
});
test('unended records, participants or sessions and missing sessions remain pending', async () => {
  for (const missing of ['record', 'participant', 'session', 'sessions', 'participants']) {
    const h = setup(); const { record, participants } = conference(h);
    if (missing === 'record') delete record.endTime;
    if (missing === 'participant') participants[0].latestEndTime = null;
    if (missing === 'session') delete h.sessions.get(participants[0].name)[0][0].endTime;
    if (missing === 'sessions') h.sessions.set(participants[0].name, [[]]);
    if (missing === 'participants') h.participants.set(record.name, [[]]);
    await h.before(); const result = await h.sync();
    assert.equal(awards(h).length, 0, missing); assert.ok(result.pending > 0, missing);
  }
});
test('an additional unended conference blocks finalization of an ended one', async () => {
  const h = setup(); conference(h);
  const { record } = conference(h, 'still-running', [['999', 0]]);
  delete record.endTime;
  await h.before(); await h.sync(); assert.equal(awards(h).length, 0);
});
test('identity must be verified by immutable mapping, never email or display name', async () => {
  for (const identity of [null, { one: '111', three: '333' }]) {
    const h = setup({ env: { userIds: identity === null ? undefined : identity } });
    conference(h); await h.before(); await h.sync();
    assert.ok(awards(h).every((a) => a.player !== 'two'));
    if (identity === null) assert.equal(awards(h).length, 0);
  }
  for (const user of ['one@example.com', null]) {
    const h = setup(); const { participants } = conference(h);
    participants[0].signedinUser = { user, displayName: 'one@example.com' };
    await h.before(); const result = await h.sync();
    assert.ok(result.pending > 0);
    assert.equal(awards(h).length, 0);
  }
});
test('missing participant identity data remains pending rather than proving absence', async () => {
  const h = setup(); const { participants } = conference(h);
  delete participants[0].signedinUser;
  await h.before(); const result = await h.sync();
  assert.ok(result.pending > 0);
  assert.equal(awards(h).length, 0);
});
test('joining anonymously or by telephone does not count as linked-account attendance', async () => {
  for (const identity of [{ anonymousUser: { displayName: 'One' } }, { phoneUser: { displayName: '+1...' } }]) {
    const h = setup(); const { participants } = conference(h);
    delete participants[0].signedinUser; Object.assign(participants[0], identity);
    await h.before(); const result = await h.sync();
    assert.equal(result.pending, 0);
    assert.deepEqual(awards(h).map((a) => [a.player, a.points]), [['one', -150], ['two', -150]]);
  }
});
test('two linked accounts on time plus an anonymous notetaker leave only the missing player absent', async () => {
  const h = setup();
  const { record, participants } = conference(h, 'today', [['111', 42 / 60], ['222', 40 / 60]]);
  participants.unshift({ name: record.name + '/participants/bot', anonymousUser: { displayName: 'Northwind Notetaker' } });
  await h.before(); const result = await h.sync();
  assert.equal(result.pending, 0);
  assert.equal(result.awarded, 1);
  assert.deepEqual(awards(h).map((a) => [a.player, a.points]), [['three', -150]]);
  const note = JSON.parse(awards(h)[0].note);
  assert.equal(note.identityPolicy, 'linked_google_account_only');
  assert.equal(note.firstJoin, null);
  assert.deepEqual(new Set(note.sessions.map((session) => session.userId)), new Set(['users/111', 'users/222']));
  assert.ok(!h.calls.some((c) => c.url.pathname.includes('/participants/bot/')));
  h.restart(); await h.sync();
  assert.equal(awards(h).length, 1);
});
test('anonymous names cannot supply an earlier arrival for a late linked player', async () => {
  const h = setup(); const { record, participants } = conference(h);
  participants.unshift({
    name: record.name + '/participants/spoof', anonymousUser: { displayName: players[0].email },
    earliestStartTime: iso(START - MINUTE), latestEndTime: iso(START + 14 * MINUTE),
  });
  await h.before(); const result = await h.sync();
  assert.equal(result.pending, 0);
  assert.deepEqual(awards(h).map((a) => [a.player, a.points]), [['one', -45], ['two', -150]]);
  assert.equal(JSON.parse(awards(h)[0].note).firstJoin, iso(START + 4 * MINUTE));
});
test('unlinked guests do not require sessions, even when an extra identity exists outside the player roster', async () => {
  const h = setup({ env: { userIds: { one: '111', two: '222', three: '333', outsider: '999' } } });
  const { record, participants } = conference(h);
  participants.unshift({ name: record.name + '/participants/guest', signedinUser: { user: 'users/999', displayName: players[0].email } });
  await h.before(); const result = await h.sync();
  assert.equal(result.pending, 0);
  assert.deepEqual(awards(h).map((a) => [a.player, a.points]), [['one', -45], ['two', -150]]);
  assert.ok(!h.calls.some((c) => c.url.pathname.includes('/participants/guest/')));
});
test('an ended conference with only unlinked participants establishes no linked-account attendance', async () => {
  for (const identity of [{ anonymousUser: { displayName: 'Northwind Notetaker' } }, { phoneUser: { displayName: 'One' } }, { signedinUser: { user: 'users/999' } }]) {
    const h = setup(); const { record, participants } = conference(h, 'today', []);
    participants.push({ name: record.name + '/participants/guest', ...identity });
    await h.before(); const result = await h.sync();
    assert.equal(result.pending, 0);
    assert.deepEqual(awards(h).map((a) => [a.player, a.points]), [['one', -150], ['three', -150], ['two', -150]]);
  }
});
test('joining only after the scheduled occurrence ended is not attendance', async () => {
  const h = setup(); const { record } = conference(h, 'today', [['111', 16], ['222', 1], ['333', 1]]);
  record.endTime = iso(START + 30 * MINUTE);
  const participant = h.participants.get(record.name)[0][0];
  h.sessions.get(participant.name)[0][0].endTime = iso(START + 25 * MINUTE);
  participant.latestEndTime = iso(START + 25 * MINUTE);
  await h.before(); await h.sync(START + 31 * MINUTE);
  assert.deepEqual(awards(h).map((a) => [a.player, a.points]), [['one', -150]]);
});
test('a session ending before the occurrence starts is not attendance', async () => {
  const h = setup(); const { record, participants } = conference(h, 'today', [['111', -10], ['222', 1], ['333', 1]]);
  record.startTime = iso(START - 20 * MINUTE);
  h.sessions.get(participants[0].name)[0][0].endTime = iso(START - MINUTE);
  participants[0].latestEndTime = iso(START - MINUTE);
  await h.before(); await h.sync();
  assert.deepEqual(awards(h).map((a) => [a.player, a.points]), [['one', -150]]);
});
test('penalties are final and idempotent across repeats and process restart; no corrections', async () => {
  const h = setup(); conference(h); await h.before(); await h.sync();
  const initial = awards(h); h.restart(); await h.sync(); await h.sync();
  assert.deepEqual(awards(h), initial); assert.equal(h.attempts.length, 2);
  h.events[0].status = 'cancelled'; await h.sync();
  assert.deepEqual(awards(h), initial);
});
test('award-before-state-write crash retries the same idempotency ref', async () => {
  const h = setup(); conference(h); await h.before();
  const write = h.store.setState;
  h.store.setState = async (key, value) => {
    if (h.awards.size) throw new Error('injected persistence failure');
    return write(key, value);
  };
  await assert.rejects(h.sync(), /persistence failure/);
  h.store.setState = write; h.restart(); await h.sync();
  assert.equal(awards(h).length, 2);
  assert.ok(h.attempts.length > 2);
  assert.equal(new Set(h.attempts.map((a) => a.ref)).size, 2);
});
test('text state and negative attendance ledger rows work with the real Store', async (t) => {
  const h = setup(); conference(h);
  const { store } = await testStore(t, iso(START + 20 * MINUTE)); h.store = store;
  await h.before(); await h.sync(); h.restart(); await h.sync();
  const rows = await store.ledgerRows();
  assert.deepEqual(rows.map((r) => [r.player, r.points, r.kind]), [['one', -45, 'attendance'], ['two', -150, 'attendance']]);
});

test('a Calendar poll finishing after start never fabricates a pre-start snapshot', async () => {
  const h = setup(); conference(h);
  const get = h.google.get;
  h.google.get = async (...args) => {
    const page = await get(...args);
    if (new URL(args[2]).pathname.endsWith('/instances')) h.at = START + 1;
    return page;
  };
  await h.before(); h.google.get = get;
  const result = await h.sync();
  assert.equal(awards(h).length, 0); assert.ok(result.pending > 0);
});
test('RSVP observation time is tracked separately on each Calendar page', async () => {
  const h = setup(); conference(h);
  h.calendarPages = [[h.events[0]], []];
  const get = h.google.get;
  h.google.get = async (...args) => {
    const page = await get(...args);
    if (new URL(args[2]).searchParams.get('pageToken') === '1') h.at = START + 1;
    return page;
  };
  await h.before(); h.google.get = get;
  await h.sync();
  assert.equal(awards(h).length, 2);
});
test('a cancellation discovered during Meet collection is checked again before any award', async () => {
  const h = setup(); conference(h); await h.before();
  const get = h.google.get;
  h.google.get = async (...args) => {
    const page = await get(...args);
    if (new URL(args[2]).hostname === 'meet.googleapis.com') h.events[0].status = 'cancelled';
    return page;
  };
  await h.sync(); assert.equal(awards(h).length, 0);
});
test('participant session summaries must corroborate the complete session history', async () => {
  const h = setup(); const { participants } = conference(h);
  participants[0].earliestStartTime = iso(START);
  await h.before(); await h.sync(); assert.equal(awards(h).length, 0);
});
test('a stale parent sync-start Date cannot turn a post-start Calendar read into a snapshot', async () => {
  const h = setup(), realStart = Date.now() - MINUTE;
  h.events = [];
  await h.sync(realStart - MINUTE);
  h.events = [occurrence(realStart)];
  conference(h, 'today', [['111', 4], ['333', 1]], realStart);
  await h.attendance.sync({ store: h.store, now: new Date(realStart - MINUTE) });
  const state = JSON.parse([...h.state.values()][0]);
  assert.equal(state.occurrences[h.events[0].id].snapshot, undefined);
  await h.sync(realStart + 20 * MINUTE);
  assert.equal(awards(h).length, 0);
});
test('a failed later Calendar page cannot discard a pre-start decline across restart', async () => {
  const h = setup(); conference(h); await h.before();
  const declined = structuredClone(h.events[0]);
  declined.attendees[1].responseStatus = 'declined';
  h.calendarPages = [[declined], []];
  h.failure = (url) => url.pathname.endsWith('/instances') && url.searchParams.get('pageToken') === '1' ? 403 : null;
  const incomplete = await h.sync(START - MINUTE);
  assert.ok(incomplete.pending > 0); assert.equal(awards(h).length, 0);
  h.restart(); h.failure = null; h.calendarPages = null; // current RSVP is accepted again, but after start
  await h.sync();
  assert.deepEqual(awards(h).map((a) => [a.player, a.points]), [['one', -45]]);
});

test('a decline made before start but between polls cannot receive an absence penalty', async () => {
  const h = setup(); conference(h); await h.before();
  h.events[0].attendees[1].responseStatus = 'declined';
  const result = await h.sync();
  assert.ok(result.pending > 0);
  assert.ok(!awards(h).some((a) => a.player === 'two'));
});
test('an unverified acceptance after a declined snapshot is not finalized as exempt', async () => {
  const h = setup(); conference(h);
  h.events[0].attendees[1].responseStatus = 'declined';
  await h.before();
  h.events[0].attendees[1].responseStatus = 'accepted';
  const result = await h.sync();
  assert.ok(result.pending > 0);
  const state = JSON.parse([...h.state.values()][0]);
  assert.equal(Object.values(state.occurrences)[0].done.two, undefined);
});

test('title resolution tracks all recurring series with the same title, even with a legacy single-ID cache', async () => {
  const h = setup({ env: { ...env, series: [{ calendar: 'organizer@example.com', title: 'Standup' }] } });
  const weekly = occurrence(START - 2 * DAY, { id: 'weekly_old', recurringEventId: 'weekly-series', summary: 'Standup', hangoutLink: 'https://meet.google.com/aaa-bbbb-ccc' });
  const daily = occurrence(START, { id: 'daily_today', recurringEventId: 'daily-series', summary: 'Standup', hangoutLink: 'https://meet.google.com/abc-defg-hij' });
  const bySeries = { 'weekly-series': [weekly], 'daily-series': [daily] };
  // Legacy cache already pinned to the older weekly series (the exact production failure mode).
  await h.store.setState('ranked_attendance:title:' + encodeURIComponent('organizer@example.com') + ':standup', 'weekly-series');
  const baseGet = h.google.get;
  h.google.get = async (subject, scope, raw) => {
    const url = new URL(raw);
    if (url.hostname === 'www.googleapis.com' && url.pathname.endsWith('/events')) {
      return { items: [weekly, daily] };
    }
    const inst = /\/events\/([^/]+)\/instances$/.exec(url.pathname);
    if (url.hostname === 'www.googleapis.com' && inst) {
      return { items: structuredClone(bySeries[decodeURIComponent(inst[1])] || []) };
    }
    if (url.hostname === 'www.googleapis.com' && url.pathname.endsWith('/daily_today')) return structuredClone(daily);
    return baseGet(subject, scope, raw);
  };
  conference(h, 'today', [['111', 5], ['222', 1], ['333', 1]], START);
  await h.before();
  const result = await h.sync();
  assert.equal(result.pending, 0);
  assert.deepEqual(awards(h).map((a) => [a.player, a.points]), [['one', -45]]);
});

test('Meet conference records are read via the connected event organizer when standupCalendar is an attendee', async () => {
  const attendeeSeries = { calendar: 'one@example.com', seriesId: 'standup-series' };
  const h = setup({ env: { ...env, series: [attendeeSeries] } });
  h.events = [occurrence(START, {
    organizer: { email: 'two@example.com' },
    attendees: [
      { email: 'one@example.com', responseStatus: 'declined' },
      { email: 'two@example.com', responseStatus: 'accepted' },
      { email: 'three@example.com', responseStatus: 'accepted' },
    ],
  })];
  conference(h, 'today', [['222', 1], ['333', 6]], START);
  const baseGet = h.google.get;
  h.google.get = async (subject, scope, raw) => {
    const url = new URL(raw);
    // Attendee one@example.com declined and cannot see Meet records; organizer two@example.com can.
    if (url.hostname === 'meet.googleapis.com' && subject !== 'two@example.com') return { conferenceRecords: [] };
    return baseGet(subject, scope, raw);
  };
  await h.before();
  const result = await h.sync();
  assert.equal(result.pending, 0);
  assert.deepEqual(awards(h).map((a) => [a.player, a.points]), [['three', -45]]);
  assert.ok(h.calls.some((c) => c.url.hostname === 'meet.googleapis.com' && c.subject === 'two@example.com'));
});
