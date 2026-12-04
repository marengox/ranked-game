// PTO from Calendar out-of-office events (the Google connector's admin option): each connected player's out-of-office
// events mark the game days they cover as PTO, from the open game day on; a day an event no longer covers clears.
import test from 'node:test';
import assert from 'node:assert/strict';
import { testStore } from '../../engine/helpers.js';
import { createPto, outOfOfficeDays } from '../../../src/connectors/google/pto.js';
import { createKeys } from '../../../src/core/crypto.js';
import { buildContext } from '../../../src/connectors/context.js';
import { saveOAuthConnection } from '../../../src/connectors/connections.js';
import { loadConnectors } from '../../../src/connectors/registry.js';
import google, { scopesFor } from '../../../src/connectors/google/index.js';

// Wednesday 2026-11-18, 12:00 in Los Angeles (the test company's time zone): the game day 2026-11-18 is open.
const NOW = '2026-11-18T20:00:00Z';
const ADA = 'ada@northwind.example', BEN = 'ben@northwind.example';
const allDay = (id, start, end, extra = {}) => ({ id, eventType: 'outOfOffice', status: 'confirmed', start: { date: start }, end: { date: end }, ...extra });
const timed = (id, start, end, extra = {}) => ({ id, eventType: 'outOfOffice', status: 'confirmed', start: { dateTime: start }, end: { dateTime: end }, ...extra });
const ADA_EVENTS = [
  allDay('trip', '2026-11-19', '2026-11-21'), // Thursday and Friday
  timed('workday', '2026-11-24T17:00:00Z', '2026-11-25T01:00:00Z'), // 09:00 to 17:00 on the 24th
  timed('dentist', '2026-11-25T18:00:00Z', '2026-11-25T20:00:00Z'), // two hours: not a day off
  allDay('cancelled', '2026-11-26', '2026-11-27', { status: 'cancelled' }),
  allDay('meeting', '2026-11-27', '2026-11-28', { eventType: 'default' }),
  allDay('past', '2026-11-16', '2026-11-18'),
  timed('long', '2026-11-30T08:00:00Z', '2026-12-02T08:00:00Z'), // midnight to midnight: the 30th and the 1st
  allDay('far', '2026-12-20', '2026-12-21'), // past the horizon
];

function fakeGoogle(calendars) {
  const calls = [];
  return {
    calls,
    calendarScope: 'calendar-scope',
    async get(subject, scope, raw) {
      const url = new URL(raw);
      calls.push({ subject, scope, url });
      const events = calendars[subject];
      if (events instanceof Error) throw events;
      const page = Number(url.searchParams.get('pageToken') ?? 0);
      // Two pages: the first event, then the rest.
      return page === 0 ? { items: events.slice(0, 1), nextPageToken: '1' } : { items: events.slice(1) };
    },
  };
}

test('out-of-office days: whole days, and timed events covering at least half a working day', () => {
  const window = { from: '2026-11-18', to: '2026-12-15' };
  assert.deepEqual(ADA_EVENTS.flatMap((e) => outOfOfficeDays(e, window)),
    ['2026-11-19', '2026-11-20', '2026-11-24', '2026-11-30', '2026-12-01']);
});

test('the sync marks each player\'s out-of-office days and clears the ones that are gone', async (t) => {
  const { store } = await testStore(t, NOW);
  const calendars = { [ADA]: [...ADA_EVENTS], [BEN]: Object.assign(new Error('Google is down'), { status: 503 }) };
  const g = fakeGoogle(calendars), logs = [];
  const pto = createPto({ google: g, players: [{ id: 'ada', email: ADA }, { id: 'ben', email: BEN }] });
  const result = await pto.sync({ store, now: new Date(NOW), log: (event, details) => logs.push({ event, ...details }) });
  assert.deepEqual(result, { players: 1, marked: 5, cleared: 0, pending: 1 });
  assert.deepEqual((await store.ptoDays()).map((d) => [d.player, d.day, d.source]), [
    ['ada', '2026-11-19', 'calendar'], ['ada', '2026-11-20', 'calendar'], ['ada', '2026-11-24', 'calendar'],
    ['ada', '2026-11-30', 'calendar'], ['ada', '2026-12-01', 'calendar'],
  ]);
  assert.deepEqual(logs.map((l) => [l.event, l.player, l.status]), [['ranked_pto_pending', 'ben', 503]]);
  // Each player's own calendar, out-of-office events only, expanded, from the open day to the horizon.
  const first = g.calls.find((c) => c.subject === ADA);
  assert.equal(first.scope, 'calendar-scope');
  assert.equal(first.url.pathname, '/calendar/v3/calendars/primary/events');
  assert.equal(first.url.searchParams.get('eventTypes'), 'outOfOffice');
  assert.equal(first.url.searchParams.get('singleEvents'), 'true');
  assert.ok(Date.parse(first.url.searchParams.get('timeMax')) > Date.parse('2026-12-15T00:00:00Z'));

  // The trip is cancelled: its days clear; Ada's own unmark of the 24th holds.
  await store.unmarkPto({ player: 'ada', day: '2026-11-24', by: 'ada' });
  calendars[ADA] = ADA_EVENTS.filter((e) => e.id !== 'trip');
  assert.deepEqual(await pto.sync({ store, now: new Date(NOW) }), { players: 1, marked: 0, cleared: 2, pending: 1 });
  assert.deepEqual((await store.ptoDays()).map((d) => d.day), ['2026-11-30', '2026-12-01']);
});

test('the admin option turns the out-of-office sync on in the Google connector', async (t) => {
  await loadConnectors(); // registers the connector's settings
  const { store, db, users } = await testStore(t, NOW);
  const keys = createKeys('test-secret-0123456789abcdef0123456789abcdef');
  const settings = { enabled: true, auth: 'oauth', gmail: false, calendar: false, push: false };
  const setup = async (values) => {
    for (const [name, value] of Object.entries(values)) {
      await db.query('INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [`connectors.google.${name}`, JSON.stringify(value)]);
    }
    const seen = [];
    const fetch = async (url, init = {}) => {
      const u = new URL(url);
      seen.push(u.pathname + ' ' + u.searchParams.get('eventTypes') + ' ' + init.headers?.Authorization);
      return new Response(JSON.stringify({ items: [allDay('trip', '2026-11-19', '2026-11-20')] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };
    const ctx = await buildContext({ connector: google, db, keys, fetch, now: () => new Date(NOW), appUrl: 'http://localhost:3000', store, request: async () => {} });
    return { ctx, seen };
  };
  await saveOAuthConnection(db, keys, { connector: 'google', userId: users.ada, scopes: scopesFor(settings),
    tokens: { access_token: 'tok-ada', refresh_token: 'refresh-ada', expires_at: Date.parse('2030-01-01T00:00:00Z') },
    profile: { externalId: '1001', email: ADA, label: ADA } });
  let { ctx } = await setup(settings);
  assert.equal(google.sources(ctx).pto, undefined, 'off by default');
  assert.ok(!google.reconcile(ctx).some(([key]) => key === 'pto:scan'));

  const on = await setup({ ...settings, ptoFromCalendar: true });
  ctx = on.ctx;
  assert.deepEqual(google.reconcile(ctx).filter(([key]) => key.startsWith('pto')), [['pto:scan', {}]]);
  assert.deepEqual(await google.sources(ctx).pto({}), { players: 1, marked: 1, cleared: 0, pending: 0 });
  assert.deepEqual(on.seen, ['/calendar/v3/calendars/primary/events outOfOffice Bearer tok-ada']);
  assert.deepEqual((await store.ptoDays()).map((d) => [d.player, d.day, d.source]), [['ada', '2026-11-19', 'calendar']]);
});
