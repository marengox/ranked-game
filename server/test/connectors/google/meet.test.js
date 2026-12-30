import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { meetingCode, isNotetakerBot, bothSidesAttended, filterAttendedMeetings } from '../../../src/connectors/google/meet.js';
import { OutreachSource } from '../../../src/connectors/google/outreach.js';
import { createGoogleHandlers } from '../../../src/connectors/google/sync.js';
import { scopesFor } from '../../../src/connectors/google/index.js';
import { CALENDAR_SCOPE, GMAIL_SCOPE, MEET_SCOPE } from '../../../src/connectors/google/client.js';
import { DEFAULT_RULES } from '../../../src/engine/rules.js';
import { listLogs } from '../../../src/admin/logs.js';
import { readActivity } from '../../../src/engine/processing.js';
import { readBoard } from '../../../src/engine/view.js';
import { detect } from '../../../src/connectors/slack/detect.js';
import { testStore, scriptedJudge } from '../../engine/helpers.js';

const ADA = 'ada@northwind.example';
const BEN = 'ben@northwind.example';
const ADA_ID = '112964747759506979177';
const BEN_ID = '114834874406238613612';
const PROSPECT = 'pat@acme.com';
const PROSPECT_ID = '108943123116760609466';

const memory = () => {
  const values = new Map();
  return { getState: async (k) => values.get(k) ?? null, setState: async (k, v) => values.set(k, v) };
};

const meetEvent = (overrides = {}) => ({
  id: 'ev-1',
  status: 'confirmed',
  summary: '30 min with Ada (Pat)',
  start: { dateTime: '2026-12-11T12:00:00Z' },
  end: { dateTime: '2026-12-11T12:30:00Z' },
  hangoutLink: 'https://meet.google.com/aua-xfiq-zyw',
  organizer: { email: ADA },
  attendees: [
    { email: ADA, responseStatus: 'accepted' },
    { email: PROSPECT, responseStatus: 'accepted' },
  ],
  ...overrides,
});

function fakeMeetGoogle({ recordsByCode = {}, participantsByRecord = {}, errorFor = null } = {}) {
  const calls = [];
  const google = {
    get: async (subject, scope, raw) => {
      const url = new URL(raw);
      calls.push({ subject, scope, path: url.pathname, search: url.search });
      if (errorFor) {
        const err = errorFor({ subject, scope, url });
        if (err) throw err;
      }
      if (url.pathname === '/v2/conferenceRecords') {
        const filter = url.searchParams.get('filter') ?? '';
        const match = /space\.meeting_code = "([^"]+)"/.exec(filter);
        const code = match?.[1] ?? '';
        return { conferenceRecords: recordsByCode[code] ?? [] };
      }
      const pMatch = /^\/v2\/(conferenceRecords\/[^/]+)\/participants$/.exec(url.pathname);
      if (pMatch) return { participants: (participantsByRecord[pMatch[1]] ?? []).map((p, i) => ({ name: pMatch[1] + '/participants/' + i, ...p })) };
      const sessions = /^\/v2\/(conferenceRecords\/[^/]+)\/participants\/(\d+)\/participantSessions$/.exec(url.pathname);
      if (sessions) {
        const p = participantsByRecord[sessions[1]][sessions[2]];
        return { participantSessions: p.sessions ?? [{ startTime: p.earliestStartTime, endTime: p.latestEndTime }] };
      }
      throw new Error(`Unexpected Meet request: ${raw}`);
    },
  };
  return { google, calls };
}

test('meetingCode extracts code from hangoutLink, conferenceData entryPoints and conferenceId', () => {
  assert.equal(meetingCode({ hangoutLink: 'https://meet.google.com/AUA-XFIQ-ZYW' }), 'aua-xfiq-zyw');
  assert.equal(meetingCode({ conferenceData: { entryPoints: [{ entryPointType: 'video', uri: 'https://meet.google.com/zgp-hofn-fkc' }] } }), 'zgp-hofn-fkc');
  assert.equal(meetingCode({ conferenceData: { conferenceId: 'pqd-swvt-uoj', conferenceSolution: { key: { type: 'hangoutsMeet' } } } }), 'pqd-swvt-uoj');
  assert.equal(meetingCode({ hangoutLink: 'https://zoom.us/j/123456' }), null);
  assert.equal(meetingCode({ summary: 'In-person coffee' }), null);
});

test('isNotetakerBot flags notetaker bots without rejecting normal human names', () => {
  for (const bot of ['Marengo Notetaker', 'Fireflies.ai Notetaker', 'Otter.ai', 'Read.ai', 'Fathom', 'tl;dv', 'Avoma', 'Meeting Recorder', 'AI Assistant']) {
    assert.equal(isNotetakerBot(bot), true, `expected ${bot} to be flagged as a bot`);
  }
  for (const human of ['Jamie Roostan', 'ABHISHEK HIREMATH', 'Sergey Petrov', 'Paul Guevarra', 'Farhan Hawari Maznan']) {
    assert.equal(isNotetakerBot(human), false, `expected ${human} not to be flagged as a bot`);
  }
});

test('bothSidesAttended handles signed-in, guest, phone, no-shows, notetaker bots, teammates-only and non-overlap', () => {
  const rec = { name: 'conferenceRecords/c1', startTime: '2026-12-11T12:00:00Z', endTime: '2026-12-11T12:30:00Z' };
  const ada = { signedinUser: { user: `users/${ADA_ID}`, displayName: 'Ada' }, earliestStartTime: '2026-12-11T12:00:30Z', latestEndTime: '2026-12-11T12:30:00Z' };
  const ben = { signedinUser: { user: `users/${BEN_ID}`, displayName: 'Ben' }, earliestStartTime: '2026-12-11T12:01:00Z', latestEndTime: '2026-12-11T12:29:00Z' };
  const pat = { signedinUser: { user: `users/${PROSPECT_ID}`, displayName: 'Pat' }, earliestStartTime: '2026-12-11T12:01:00Z', latestEndTime: '2026-12-11T12:30:00Z' };
  const notetaker = { anonymousUser: { displayName: 'Marengo Notetaker' }, earliestStartTime: '2026-12-11T12:00:40Z', latestEndTime: '2026-12-11T12:30:00Z' };
  const anonGuest = { anonymousUser: { displayName: 'Sergey Petrov' }, earliestStartTime: '2026-12-11T12:05:00Z', latestEndTime: '2026-12-11T12:25:00Z' };
  const phoneGuest = { phoneUser: { displayName: '+44 7700 900123' }, earliestStartTime: '2026-12-11T12:05:00Z', latestEndTime: '2026-12-11T12:20:00Z' };
  const opts = { ownerGoogleId: ADA_ID, teamGoogleIds: [ADA_ID, BEN_ID], now: Date.parse('2026-12-11T12:35:00Z') };

  // Both attended (with notetaker present too)
  assert.equal(bothSidesAttended([{ record: rec, participants: [ada, pat, notetaker] }], opts), true);
  // External guest joined anonymously or by phone
  assert.equal(bothSidesAttended([{ record: rec, participants: [ada, anonGuest] }], opts), true);
  assert.equal(bothSidesAttended([{ record: rec, participants: [ada, phoneGuest] }], opts), true);
  // Player no-show (only prospect waited in the room)
  assert.equal(bothSidesAttended([{ record: rec, participants: [pat] }], opts), false);
  // Prospect no-show (only player + Marengo Notetaker)
  assert.equal(bothSidesAttended([{ record: rec, participants: [ada, notetaker] }], opts), false);
  // Teammates only (prospect no-showed)
  assert.equal(bothSidesAttended([{ record: rec, participants: [ada, ben, notetaker] }], opts), false);
  // Non-overlapping times in the same conference
  const earlyAda = { ...ada, earliestStartTime: '2026-12-11T12:00:00Z', latestEndTime: '2026-12-11T12:08:00Z' };
  const latePat = { ...pat, earliestStartTime: '2026-12-11T12:15:00Z', latestEndTime: '2026-12-11T12:25:00Z' };
  assert.equal(bothSidesAttended([{ record: rec, participants: [earlyAda, latePat] }], opts), false);
  // Still-active overtime call (no endTime yet)
  const activeRec = { name: 'conferenceRecords/c2', startTime: '2026-12-11T12:00:00Z' };
  const activeAda = { signedinUser: { user: `users/${ADA_ID}`, displayName: 'Ada' }, earliestStartTime: '2026-12-11T12:00:30Z' };
  const activePat = { signedinUser: { user: `users/${PROSPECT_ID}`, displayName: 'Pat' }, earliestStartTime: '2026-12-11T12:01:00Z' };
  assert.equal(bothSidesAttended([{ record: activeRec, participants: [activeAda, activePat] }], opts), true);
});

test('filterAttendedMeetings skips non-Meet and >28-day events, drops no-shows and reused old codes, and caches properly', async () => {
  const store = memory();
  const attendedEv = meetEvent({ id: 'attended', hangoutLink: 'https://meet.google.com/aaa-bbbb-ccc' });
  const noShowEv = meetEvent({ id: 'noshow', hangoutLink: 'https://meet.google.com/ddd-eeee-fff' });
  const reusedOldEv = meetEvent({ id: 'reused', hangoutLink: 'https://meet.google.com/ggg-hhhh-iii' });
  const inPersonEv = meetEvent({ id: 'coffee', hangoutLink: undefined, conferenceData: undefined, summary: 'Coffee with Pat' });
  const oldBackfillEv = meetEvent({
    id: 'backfill', hangoutLink: 'https://meet.google.com/jjj-kkkk-lll',
    start: { dateTime: '2026-11-01T12:00:00Z' }, end: { dateTime: '2026-11-01T12:30:00Z' },
  });

  const { google, calls } = fakeMeetGoogle({
    recordsByCode: {
      'aaa-bbbb-ccc': [{ name: 'conferenceRecords/ok', startTime: '2026-12-11T11:59:30Z', endTime: '2026-12-11T12:31:00Z' }],
      'ddd-eeee-fff': [{ name: 'conferenceRecords/solo', startTime: '2026-12-11T12:00:00Z', endTime: '2026-12-11T12:15:00Z' }],
      'ggg-hhhh-iii': [{ name: 'conferenceRecords/yesterday', startTime: '2026-12-10T12:00:00Z', endTime: '2026-12-10T12:30:00Z' }],
    },
    participantsByRecord: {
      'conferenceRecords/ok': [
        { signedinUser: { user: `users/${ADA_ID}`, displayName: 'Ada' }, earliestStartTime: '2026-12-11T12:00:10Z', latestEndTime: '2026-12-11T12:30:00Z' },
        { signedinUser: { user: `users/${PROSPECT_ID}`, displayName: 'Pat' }, earliestStartTime: '2026-12-11T12:01:00Z', latestEndTime: '2026-12-11T12:30:00Z' },
      ],
      'conferenceRecords/solo': [
        { signedinUser: { user: `users/${ADA_ID}`, displayName: 'Ada' }, earliestStartTime: '2026-12-11T12:00:10Z', latestEndTime: '2026-12-11T12:15:00Z' },
        { anonymousUser: { displayName: 'Marengo Notetaker' }, earliestStartTime: '2026-12-11T12:00:20Z', latestEndTime: '2026-12-11T12:15:00Z' },
      ],
      'conferenceRecords/yesterday': [
        { signedinUser: { user: `users/${ADA_ID}`, displayName: 'Ada' }, earliestStartTime: '2026-12-10T12:00:10Z', latestEndTime: '2026-12-10T12:30:00Z' },
        { signedinUser: { user: `users/${PROSPECT_ID}`, displayName: 'Pat' }, earliestStartTime: '2026-12-10T12:01:00Z', latestEndTime: '2026-12-10T12:30:00Z' },
      ],
    },
  });

  const players = [{ id: 'ada', email: ADA, googleId: ADA_ID }];
  const events = [attendedEv, noShowEv, reusedOldEv, inPersonEv, oldBackfillEv];

  // Pass 1: 10 minutes after scheduled end (within 2h grace -> negative results not cached yet)
  const pass1 = await filterAttendedMeetings({ google, events, owner: ADA, ownerGoogleId: ADA_ID, players, store, now: new Date('2026-12-11T12:40:00Z') });
  assert.equal(pass1.retry, false);
  assert.deepEqual(pass1.kept.map((e) => e.id), ['attended', 'coffee', 'backfill']);
  const callsAfterPass1 = calls.length;

  // Pass 2: 3 hours after scheduled end -> attended is served from cache; no-shows rechecked once and then cached
  const pass2 = await filterAttendedMeetings({ google, events, owner: ADA, ownerGoogleId: ADA_ID, players, store, now: new Date('2026-12-11T15:30:00Z') });
  assert.deepEqual(pass2.kept.map((e) => e.id), ['attended', 'coffee', 'backfill']);
  assert.ok(calls.slice(callsAfterPass1).every((c) => !c.search.includes('aaa-bbbb-ccc')), 'verified meeting is cached');
  const callsAfterPass2 = calls.length;

  // Pass 3: 3h05m after scheduled end -> finalized no-shows are now cached too (zero Meet API calls)
  const pass3 = await filterAttendedMeetings({ google, events, owner: ADA, ownerGoogleId: ADA_ID, players, store, now: new Date('2026-12-11T15:35:00Z') });
  assert.deepEqual(pass3.kept.map((e) => e.id), ['attended', 'coffee', 'backfill']);
  assert.equal(calls.length, callsAfterPass2, 'all finalized checks served from cache');
});

test('filterAttendedMeetings falls back on 403 insufficientPermissions and retries on transient 503', async () => {
  const ev = meetEvent();
  const players = [{ id: 'ada', email: ADA, googleId: ADA_ID }];

  const forbidden = fakeMeetGoogle({
    errorFor: () => Object.assign(new Error('missing scope'), { status: 403, reason: 'insufficientPermissions' }),
  });
  const r1 = await filterAttendedMeetings({ google: forbidden.google, events: [ev], owner: ADA, ownerGoogleId: ADA_ID, players, now: new Date('2026-12-11T12:40:00Z') });
  assert.equal(r1.retry, false);
  assert.deepEqual(r1.kept.map((e) => e.id), ['ev-1']);

  const outage = fakeMeetGoogle({
    errorFor: () => Object.assign(new Error('backend error'), { status: 503, reason: 'backendError' }),
  });
  const r2 = await filterAttendedMeetings({ google: outage.google, events: [ev], owner: ADA, ownerGoogleId: ADA_ID, players, now: new Date('2026-12-11T12:40:00Z') });
  assert.equal(r2.retry, true);
  assert.deepEqual(r2.kept, []);
});

test('filterAttendedMeetings queries connected organizer when owner lacks visibility, still verifying owner attended', async () => {
  const ev = meetEvent({ organizer: { email: BEN }, attendees: [{ email: BEN }, { email: ADA }, { email: PROSPECT }] });
  const players = [
    { id: 'ada', email: ADA, googleId: ADA_ID },
    { id: 'ben', email: BEN, googleId: BEN_ID },
  ];
  const { google } = fakeMeetGoogle({
    errorFor: ({ subject }) => (subject === ADA ? Object.assign(new Error('no scope'), { status: 403, reason: 'insufficientPermissions' }) : null),
    recordsByCode: {
      'aua-xfiq-zyw': [{ name: 'conferenceRecords/org', startTime: '2026-12-11T12:00:00Z', endTime: '2026-12-11T12:30:00Z' }],
    },
    participantsByRecord: {
      'conferenceRecords/org': [
        { signedinUser: { user: `users/${BEN_ID}`, displayName: 'Ben' }, earliestStartTime: '2026-12-11T12:00:00Z', latestEndTime: '2026-12-11T12:30:00Z' },
        { signedinUser: { user: `users/${PROSPECT_ID}`, displayName: 'Pat' }, earliestStartTime: '2026-12-11T12:01:00Z', latestEndTime: '2026-12-11T12:30:00Z' },
      ],
    },
  });
  // Ada did NOT join Ben's call with Pat -> Ada should not be credited.
  const res = await filterAttendedMeetings({ google, events: [ev], owner: ADA, ownerGoogleId: ADA_ID, players, now: new Date('2026-12-11T12:40:00Z') });
  assert.deepEqual(res.kept, []);
});

test('an extra mailbox is neither a calendar owner nor a fallback Meet organizer', async () => {
  const { google, calls } = fakeMeetGoogle();
  const calendars = [];
  google.listEvents = async (email) => {
    calendars.push(email);
    return { items: [meetEvent({ organizer: { email: BEN } })] };
  };
  const extra = { id: 'ada', email: BEN, googleId: BEN_ID, primary: false };
  const source = new OutreachSource({ google, players: [extra, { id: 'ada', email: ADA, googleId: ADA_ID }] });
  const range = ['ada', '2026-12-10T12:00:00Z', new Date('2026-12-11T12:45:00Z')];
  await source.meetings(...range);
  await new OutreachSource({ google, players: [extra] }).meetings(...range);
  assert.deepEqual(calendars, [ADA]);
  assert.deepEqual(calls.map((call) => call.subject), [ADA]);
});

test('a teammate joining with a Gmail-only identity does not stand in for an absent guest', async () => {
  const times = { earliestStartTime: '2026-12-11T12:00:00Z', latestEndTime: '2026-12-11T12:30:00Z' };
  const { google, calls } = fakeMeetGoogle({
    recordsByCode: { 'aua-xfiq-zyw': [{ name: 'conferenceRecords/team', startTime: times.earliestStartTime, endTime: times.latestEndTime }] },
    participantsByRecord: { 'conferenceRecords/team': [ADA_ID, BEN_ID].map((id) => ({ ...times, signedinUser: { user: 'users/' + id } })) },
  });
  google.listEvents = async () => ({ items: [meetEvent({ organizer: { email: BEN } })] });
  const source = new OutreachSource({ google, players: [
    { id: 'ada', email: ADA, googleId: ADA_ID }, { id: 'ben', email: BEN, googleId: BEN_ID, primary: false },
  ] });
  assert.deepEqual(await source.meetings('ada', '2026-12-10T12:00:00Z', new Date('2026-12-11T12:45:00Z')), []);
  assert.deepEqual([...new Set(calls.map((c) => c.subject))], [ADA]);
});

test('calendar handler awards only attended Meet calls and non-Meet meetings, rejecting no-shows', async (t) => {
  const now = new Date('2026-12-11T12:45:00Z');
  const { store } = await testStore(t, now.toISOString());
  const attended = meetEvent({ id: 'm-ok', hangoutLink: 'https://meet.google.com/aaa-bbbb-ccc', attendees: [{ email: ADA }, { email: 'ok@acme.com' }] });
  const noShow = meetEvent({ id: 'm-noshow', hangoutLink: 'https://meet.google.com/ddd-eeee-fff', attendees: [{ email: ADA }, { email: 'ghost@beta.com' }] });
  const inPerson = meetEvent({ id: 'm-coffee', hangoutLink: undefined, attendees: [{ email: ADA }, { email: 'coffee@gamma.com' }] });

  const { google: meetGoogle } = fakeMeetGoogle({
    recordsByCode: {
      'aaa-bbbb-ccc': [{ name: 'conferenceRecords/ok', startTime: '2026-12-11T12:00:00Z', endTime: '2026-12-11T12:25:00Z' }],
      'ddd-eeee-fff': [{ name: 'conferenceRecords/ghost', startTime: '2026-12-11T12:00:00Z', endTime: '2026-12-11T12:12:00Z' }],
    },
    participantsByRecord: {
      'conferenceRecords/ok': [
        { signedinUser: { user: `users/${ADA_ID}`, displayName: 'Ada' }, earliestStartTime: '2026-12-11T12:00:00Z', latestEndTime: '2026-12-11T12:25:00Z' },
        { signedinUser: { user: `users/${PROSPECT_ID}`, displayName: 'Pat' }, earliestStartTime: '2026-12-11T12:01:00Z', latestEndTime: '2026-12-11T12:25:00Z' },
      ],
      'conferenceRecords/ghost': [
        { signedinUser: { user: `users/${ADA_ID}`, displayName: 'Ada' }, earliestStartTime: '2026-12-11T12:00:00Z', latestEndTime: '2026-12-11T12:12:00Z' },
        { anonymousUser: { displayName: 'Marengo Notetaker' }, earliestStartTime: '2026-12-11T12:00:10Z', latestEndTime: '2026-12-11T12:12:00Z' },
      ],
    },
  });
  const google = { ...meetGoogle, listEvents: async () => ({ items: [attended, noShow, inPerson] }) };
  const players = [{ id: 'ada', email: ADA, googleId: ADA_ID }];
  const handlers = createGoogleHandlers({ store, createSource: () => new OutreachSource({ google, players }), now: () => now });

  assert.deepEqual(await handlers.calendar({ player: 'ada' }), {});
  assert.deepEqual((await store.ledgerRows()).map((r) => r.ref).sort(), ['coffee@gamma.com#m-coffee:meeting', 'ok@acme.com#m-ok:meeting']);
  assert.deepEqual(scopesFor({ calendar: true }), ['openid', 'email', 'profile', GMAIL_SCOPE, CALENDAR_SCOPE, MEET_SCOPE]);
  assert.deepEqual(scopesFor({ calendar: false }), ['openid', 'email', 'profile', GMAIL_SCOPE, CALENDAR_SCOPE]);
});

// Ada and Ben share a call with Pat. attended: the Google ids Meet saw in it; statuses: each one's answer to the invitation.
async function jointCall(t, { attended, hangoutLink, statuses = {}, googleIds = true }) {
  const clock = { at: new Date('2026-12-11T12:45:00Z') };
  const { store } = await testStore(t, clock.at.toISOString());
  const present = (id) => ({ signedinUser: { user: `users/${id}` }, earliestStartTime: '2026-12-11T12:00:00Z', latestEndTime: '2026-12-11T12:25:00Z' });
  const seen = { 'conferenceRecords/c': attended.map(present) };
  const { google: meet } = fakeMeetGoogle({
    recordsByCode: { 'aua-xfiq-zyw': [{ name: 'conferenceRecords/c', startTime: '2026-12-11T12:00:00Z', endTime: '2026-12-11T12:25:00Z' }] }, participantsByRecord: seen });
  const event = meetEvent({ ...(hangoutLink === null ? { hangoutLink: undefined } : {}),
    attendees: [{ email: ADA, responseStatus: statuses.ada ?? 'accepted' }, { email: BEN, responseStatus: statuses.ben ?? 'accepted' }, { email: PROSPECT, responseStatus: 'accepted' }] });
  const google = { ...meet, listEvents: async () => ({ items: [event] }) };
  const players = [{ id: 'ada', email: ADA, googleId: googleIds ? ADA_ID : null }, { id: 'ben', email: BEN, googleId: googleIds ? BEN_ID : null }];
  const { calendar } = createGoogleHandlers({ store, createSource: () => new OutreachSource({ google, players }), now: () => clock.at });
  return { clock, calendar, join: (id) => seen['conferenceRecords/c'].push(present(id)),
    paid: async () => (await store.ledgerRows()).map((r) => [r.player, r.ref.split(':').at(-1), r.points]) };
}

test('a joint call pays every teammate Meet saw in it, whichever calendar is read first, once', async (t) => {
  for (const order of [['ada', 'ben'], ['ben', 'ada']]) {
    const { calendar, paid } = await jointCall(t, { attended: [ADA_ID, BEN_ID, PROSPECT_ID] });
    for (const player of [...order, ...order]) await calendar({ player });
    assert.deepEqual(await paid(), [[order[0], 'meeting', 5], [order[1], `meeting@${order[1]}`, 5]]);
  }
});

test('a teammate Meet did not see is not paid, until it does', async (t) => {
  for (const order of [['ada', 'ben'], ['ben', 'ada']]) {
    const { clock, calendar, join, paid } = await jointCall(t, { attended: [ADA_ID, PROSPECT_ID] });
    for (const player of order) await calendar({ player });
    assert.deepEqual(await paid(), [['ada', 'meeting', 5]]);
    join(BEN_ID); // Meet's records catch up.
    clock.at = new Date('2026-12-11T13:00:00Z');
    for (const player of order) await calendar({ player });
    assert.deepEqual(await paid(), [['ada', 'meeting', 5], ['ben', 'meeting@ben', 5]]);
  }
});

test('with a Meet link that cannot tell who attended, only the first teammate is credited', async (t) => {
  const { calendar, paid } = await jointCall(t, { attended: [ADA_ID, BEN_ID, PROSPECT_ID], googleIds: false });
  for (const player of ['ada', 'ben']) await calendar({ player });
  assert.deepEqual(await paid(), [['ada', 'meeting', 5]]);
});

test('without a Meet link the first teammate is credited, and others when they accepted the invitation', async (t) => {
  const credited = async (statuses, order) => {
    const { calendar, paid } = await jointCall(t, { attended: [], hangoutLink: null, statuses });
    for (const player of order) await calendar({ player });
    return (await paid()).map((r) => r[0]);
  };
  assert.deepEqual(await credited({}, ['ben', 'ada']), ['ben', 'ada']);
  assert.deepEqual(await credited({ ben: 'needsAction' }, ['ada', 'ben']), ['ada']);
  assert.deepEqual(await credited({ ben: 'tentative' }, ['ada', 'ben']), ['ada']);
  assert.deepEqual(await credited({ ada: 'needsAction' }, ['ada', 'ben']), ['ada', 'ben']);
  assert.deepEqual(await credited({ ben: 'declined' }, ['ben', 'ada']), ['ada']);
});

const teammates = [{ id: 'ada', email: ADA, googleId: ADA_ID }, { id: 'ben', email: BEN, googleId: BEN_ID }];
const accepted = (email) => ({ email, responseStatus: 'accepted' });
const internal = (overrides = {}) => meetEvent({ summary: 'Team catch-up', attendees: [accepted(ADA), accepted(BEN)], ...overrides });
const clockAt = '2026-12-11T12:45:00Z';
const joined = (id, displayName) => ({
  signedinUser: { user: 'users/' + id, displayName },
  earliestStartTime: '2026-12-11T12:00:00Z', latestEndTime: '2026-12-11T12:21:00Z',
});
function teamCalendar(events, participants, options = {}) {
  const { google, calls } = fakeMeetGoogle({
    recordsByCode: { 'aua-xfiq-zyw': [{ name: 'conferenceRecords/team', startTime: '2026-12-11T11:59:00Z', endTime: '2026-12-11T12:22:00Z' }] },
    participantsByRecord: { 'conferenceRecords/team': participants }, ...options,
  });
  google.listEvents = async () => ({ items: events });
  return { google, calls };
}

test('internal Meet: a colleague without a player account attended an offer call; an invited player did not', async (t) => {
  const { store, db } = await testStore(t, clockAt, { settings: { 'rules.scoring': DEFAULT_RULES } });
  const event = internal({ summary: 'Offer catch-up', description: 'Private offer details', attendees: [
    accepted(ADA), accepted(BEN), { email: 'candidate@northwind.example', responseStatus: 'needsAction' },
    { email: 'notes@northwind.example', displayName: 'Northwind Notetaker' },
  ] });
  const participants = [joined(ADA_ID, 'Ada'), joined(PROSPECT_ID, 'Candidate'), joined('777', 'Northwind Notetaker')];
  const { google } = teamCalendar([event], participants);
  let asked = 0;
  const { calendar } = createGoogleHandlers({ store, judge: scriptedJudge(() => { asked++; return { relevant: false }; }),
    createSource: () => new OutreachSource({ google, players: teammates }), now: () => new Date(clockAt) });
  for (const player of ['ben', 'ada', 'ada', 'ben']) assert.deepEqual(await calendar({ player }), {});
  assert.deepEqual((await store.ledgerRows()).map((r) => [r.player, r.points, r.ref]), [['ada', 8, 'internal#ev-1:meeting']]);
  assert.equal(asked, 0, 'an internal meeting is not an external prospect for the judge');
  const logs = await listLogs(db, { days: 1, now: new Date(clockAt) });
  const entry = logs.players.find((p) => p.id === 'ada').entries.find((e) => e.stage === 'meeting');
  assert.deepEqual([entry.title, entry.outcome, entry.points], ['Offer catch-up', 'scored', 8]);
  assert.match(entry.why, /internal meeting/i);
  const payload = (await db.query("SELECT payload FROM outreach_candidates WHERE ref='ev-1'")).rows[0].payload;
  assert.doesNotMatch(JSON.stringify(payload), /Private offer details|candidate@/);
  const feed = detect(await readBoard(store, new Date(clockAt)), { now: new Date(clockAt) }).filter((i) => i.type === 'event');
  assert.deepEqual(feed.map((i) => i.event.title), ['Internal meeting']);
  await db.query("UPDATE outreach_candidates SET settled=false WHERE ref='ev-1'");
  const activity = await readActivity(store, { now: () => new Date(clockAt) });
  assert.equal(activity.items.find((i) => i.id === 'outreach:calendar:ev-1').title, 'Internal meeting');
  assert.doesNotMatch(JSON.stringify(activity), /Offer catch-up/);
});

test('two players alone in Meet earn their configured points once each; a real outside guest must still attend a mixed call', async (t) => {
  const { store } = await testStore(t, clockAt);
  const mixed = internal({ id: 'mixed', attendees: [accepted(ADA), accepted(BEN), accepted(PROSPECT)] });
  const team = internal({ attendees: [accepted(ADA), accepted(BEN), accepted('notetaker@bot.example')] });
  const botOnly = internal({ id: 'bot-only', hangoutLink: undefined, attendees: [accepted(ADA), accepted('notetaker@bot.example')] });
  const { google } = teamCalendar([team, mixed, botOnly], [joined(ADA_ID), joined(BEN_ID)]);
  const { calendar } = createGoogleHandlers({ store, createSource: () => new OutreachSource({ google, players: teammates }), now: () => new Date(clockAt) });
  for (const player of ['ben', 'ada', 'ada', 'ben']) await calendar({ player });
  assert.deepEqual((await store.ledgerRows()).map((r) => [r.player, r.points, r.ref]),
    [['ben', 5, 'internal#ev-1:meeting'], ['ada', 5, 'internal#ev-1:meeting@ada']]);
});

test('internal calls need two different people overlapping, including the identified player, even on a cached read', async () => {
  const alias = { id: 'ada', email: 'alt@northwind.example', googleId: '555', primary: false };
  const team = [...teammates, alias];
  const participants = [joined(ADA_ID), joined('555'), joined('777', 'Notetaker'),
    { ...joined(BEN_ID), earliestStartTime: '2026-12-11T12:21:01Z', latestEndTime: '2026-12-11T12:22:00Z' }];
  const { google } = teamCalendar([internal()], participants);
  const store = memory();
  const read = (players = team) => new OutreachSource({ google, players }).meetings('ada', '2026-12-10T12:00:00Z', new Date(clockAt), { store });
  assert.deepEqual(await read(), []);
  participants.push(joined(BEN_ID));
  assert.equal((await read()).length, 1);
  assert.deepEqual(await read([{ ...team[0], googleId: null }, team[1]]), []);
  google.listEvents = async () => ({ items: [meetEvent()] }); // Same event, now a mixed call.
  assert.deepEqual(await read(), [], 'the internal verification cannot stand in for an outside guest');
});

test('a pasted Meet link needs actual session overlap, even when both invitees accepted', async () => {
  const event = internal({ hangoutLink: undefined, location: 'https://meet.google.com/aua-xfiq-zyw?authuser=0' });
  const session = (a, b) => ({ startTime: '2026-12-11T12:' + a + ':00Z', endTime: '2026-12-11T12:' + b + ':00Z' });
  const ada = { ...joined(ADA_ID), sessions: [session('00', '03'), session('15', '21')] };
  const ben = { ...joined(BEN_ID), sessions: [session('03', '15')] };
  const { google } = teamCalendar([event], [ada, ben]);
  const source = new OutreachSource({ google, players: teammates });
  const read = (player) => source.meetings(player, '2026-12-10T12:00:00Z', new Date(clockAt));
  for (const player of ['ada', 'ben']) assert.deepEqual(await read(player), [], 'one joined only during a reconnect gap');
  ben.sessions.push(session('16', '17'));
  event.attendees[0].responseStatus = 'declined';
  for (const player of ['ada', 'ben']) assert.equal((await read(player))[0]?.attendance, 'verified', 'attendance overrides a declined RSVP');
});

test('internal Meet never falls back to a calendar acceptance when verification is unavailable', async () => {
  const { google } = teamCalendar([internal()], [], {
    errorFor: () => Object.assign(new Error('No access'), { status: 403, reason: 'insufficientPermissions' }),
  });
  const source = new OutreachSource({ google, players: teammates });
  for (const now of [clockAt, '2027-01-12T12:45:00Z']) {
    assert.deepEqual(await source.meetings('ada', '2026-12-10T12:00:00Z', new Date(now)), []);
  }
});

test('internal calendar excludes daily standups, solitary blocks and machines; in person both people must accept', async () => {
  const call = (id, props = {}) => internal({ id, hangoutLink: undefined, ...props });
  const events = [
    call('work', { summary: 'Working session' }), call('solo', { attendees: [accepted(ADA)] }),
    call('bot', { attendees: [accepted(ADA), { ...accepted('notes@northwind.example'), displayName: 'AI Notetaker' }] }),
    call('room', { attendees: [accepted(ADA), { ...accepted(BEN), resource: true }] }),
    call('pending', { attendees: [accepted(ADA), { email: BEN, responseStatus: 'needsAction' }] }),
    call('unanswered', { attendees: [{ email: ADA }, accepted(BEN)] }),
    call('all-day', { start: { date: '2026-12-10' }, end: { date: '2026-12-11' } }),
    call('daily', { summary: 'Daily stand-up' }), call('standup', { summary: 'Standup' }),
    call('configured', { summary: 'Morning roll call' }), call('renamed', { recurringEventId: 'seriesA', summary: 'Moved today' }),
    call('discussion', { summary: 'Redesign the standup process' }),
  ];
  const store = memory();
  await store.setState('ranked_attendance:title:ada%40northwind.example:morning%20roll%20call', '["seriesA"]');
  const { google } = teamCalendar(events, []);
  const read = (standup) => new OutreachSource({ google, players: teammates, standup })
    .meetings('ada', '2026-12-10T00:00:00Z', new Date(clockAt), { store });
  const calls = await read({ title: 'Morning roll call', calendar: ADA });
  assert.deepEqual(calls.map((c) => [c.ref, c.attendance]), [['work', 'accepted'], ['discussion', 'accepted']]);
  assert.equal((await read({ seriesId: 'seriesA' })).some((c) => c.ref === 'renamed'), false);
});

test('the upgrade does not backpay old internal meetings or stop a new internal meeting', async (t) => {
  const { store, db } = await testStore(t, clockAt);
  await store.award({ player: 'ben', kind: 'pr', ref: 'sample#1', points: 2, eventAt: '2026-12-11T10:00:00Z' });
  await db.exec(readFileSync(new URL('../../../migrations/113_internal_meetings.sql', import.meta.url), 'utf8'));
  await db.query("UPDATE scoring_since SET since='2026-12-11T12:31Z' WHERE rule='internal_meetings'");
  const { google } = teamCalendar([internal(), internal({ id: 'later', hangoutLink: undefined, end: { dateTime: '2026-12-11T12:40:00Z' } })], [joined(ADA_ID), joined(BEN_ID)]);
  const { calendar } = createGoogleHandlers({ store, createSource: () => new OutreachSource({ google, players: teammates }), now: () => new Date(clockAt) });
  await calendar({ player: 'ada' });
  await calendar({ player: 'ada' });
  assert.deepEqual((await store.ledgerRows()).map((r) => r.ref), ['sample#1', 'internal#later:meeting']);
});
