// The demo company, Northwind Labs, as made-up numbers for previews (?demo=1), the game's offline fixture and running
// without data. Runs through the real scoring code, so the demo can't drift from the rules. Fictional players, work and
// prospects only (northwind.example, *.example).
import { RULES } from '../engine/rules.js';
import { seasonWeeks, addDays, addWeeks, calendar, closeInstant, daysBetween, weekOfDay } from '../engine/weeks.js';
import { scoreRoster, standings, weekRows } from '../engine/scoring.js';
import { publicPlayer, publicRules, recentEvents, seasonDays } from '../engine/view.js';
import { seasonRaids } from '../engine/raids.js';

export const DEMO_COMPANY = Object.freeze({
  name: 'Northwind Labs',
  domain: 'northwind.example',
  description: 'Northwind Labs builds scheduling software for small clinics. Impact is shipped product work that clinics notice, and new clinic customers.',
  timezone: 'Europe/London',
});
// Ids match the game's demo looks and locations (game/shared/appearance.js, locations.js).
export const DEMO_PLAYERS = Object.freeze([
  { id: 'ada', name: 'Ada', email: 'ada@northwind.example', lane: 'engineering' },
  { id: 'ben', name: 'Ben', email: 'ben@northwind.example', lane: 'engineering' },
  { id: 'cleo', name: 'Cleo', email: 'cleo@northwind.example', lane: 'outreach' },
  { id: 'dev', name: 'Dev', email: 'dev@northwind.example', lane: 'design' },
].map(Object.freeze));
// The demo's season: Q4 2026. Its boss months are October (beaten), November (live) and December (upcoming).
export const DEMO_SEASON = Object.freeze({ number: 1, name: 'Season 1', start: '2026-10-01', end: '2026-12-31', theme: 'haunted' });

const RAW = {
  ben: [105, 95, 110, 120, 100, 115, 125, 110, 130], // steady: a little over the team's median most days
  ada: [80, 140, 55, 120, 150, 65, 135, 170, 110], // uneven: big weeks, quiet weeks
  cleo: [70, 85, 95, 110, 130, 160, 190, 230, 300], // improving every week, so she pulls ahead of the median
  dev: [60, 70, 90, 40, 85, 95, 100, 80, 120], // a slower start, then regular
};
const REPO = 'northwind/clinic-app';
const pr = (player, number, title, size, summary, reason, extra = {}) => ({ kind: 'pr', ref: `${REPO}#${number}`, repo: REPO, number, player, title, url: '#', type: size, points: RULES.sizes[size], summary, reason, judgeSize: size, shipClaimed: false, shipConfirmed: false, reverted: false, ...extra });
const stage = (name, kind, type, source) => ({ kind: 'outreach', ref: `${name}:${kind}`, prospect: name, stage: kind, player: 'cleo', title: name, type, source, points: RULES.outreach[kind], status: 'counted' });
const ITEMS = {
  ben: [
    pr('ben', 301, 'Rebuild the booking sync', 'L', 'Replaces the polling sync with an event-driven engine.', 'Changes how data flows through several services and carries real migration risk.'),
    pr('ben', 302, 'Add retry queue to webhooks', 'M', 'Failed webhooks now retry with backoff.', 'A contained feature that customers would notice.'),
    pr('ben', 303, 'Move billing to usage events', 'M', 'Billing now reads usage events.', 'One area, but needed care around double counting.', { shipClaimed: true }),
    pr('ben', 304, 'Audit log export', 'M', 'Admins can export the audit log.', 'A complete small feature.'),
    pr('ben', 305, 'Fix time zone bug in reports', 'S', 'Reports use the clinic time zone.', 'A small, targeted fix.'),
    pr('ben', 306, 'Tighten upload validation', 'S', 'Rejects malformed uploads earlier.', 'A small, targeted fix.'),
    pr('ben', 307, 'Bump SDK client', 'none', 'Updates a dependency.', 'A version bump with no behaviour change.'),
  ],
  ada: [
    pr('ada', 401, 'Waiting-list matching', 'L', 'Offers cancelled slots to the waiting list automatically.', 'A new system that opens up work the team could not do before.', { shipConfirmed: true, shipClaimed: true }),
    pr('ada', 402, 'Streaming calendar API', 'M', 'The API can stream calendar changes.', 'A contained feature with a real protocol change.'),
    pr('ada', 403, 'Clinic staff roles', 'M', 'Adds roles to clinic workspaces.', 'A contained feature.'),
  ],
  cleo: [
    stage('lakeside-clinic.example', 'qualified', 'Qualified', 'claim'),
    stage('harbor-health.example', 'meeting', 'Meeting', 'calendar'),
    stage('elm-dental.example', 'reply', 'Reply', 'gmail'),
    stage('summit-physio.example', 'reply', 'Reply', 'gmail'),
  ],
  dev: [
    pr('dev', 501, 'Redesign the booking page', 'M', 'A clearer booking flow on mobile.', 'A visible improvement across the main patient flow.'),
    pr('dev', 502, 'Accessible colour palette', 'S', 'Raises contrast across the app.', 'A small, careful change.'),
  ],
};

// Made-up stage counts that add up to each demo week's points: mostly meetings, the rest replies.
const demoStages = (rows, openWeek) => Object.fromEntries([...rows.map((r) => [r.week, r.score]), [openWeek, 22]].map(([week, score]) => {
  const meetings = Math.floor(score / 5), replies = score - meetings * 5;
  return [week, { meeting: { n: meetings, points: meetings * 5 }, reply: { n: replies, points: replies } }];
}));
// Each demo week's points spread over its seven days, the day after the close first.
const SPLIT = [0.05, 0.05, 0.15, 0.2, 0.2, 0.25, 0.1];
// A day's points as scored events spread through the game day, biggest pieces first: PRs of 8, 3 and 1 points; outreach
// steps of 15, 5 and 1. The lane only picks the kind of work here; every point scores the same.
const PIECES = { work: [[8, 'L'], [3, 'M'], [1, 'S']], outreach: [[15, 'qualified'], [5, 'meeting'], [1, 'reply']] };
function dayEvents(lane, day, points) {
  const kind = lane === 'outreach' ? 'outreach' : 'work';
  const pieces = [];
  let left = points;
  for (const [value, label] of PIECES[kind]) for (; left >= value; left -= value) pieces.push({ value, label });
  const start = closeInstant(addDays(day, -1)).getTime(), length = closeInstant(day).getTime() - start;
  return pieces.map(({ value, label }, i) => ({
    at: new Date(start + ((i + 1) / (pieces.length + 1)) * length), points: value,
    kind: kind === 'outreach' ? 'outreach' : 'pr', ref: kind === 'outreach' ? `demo${day}${i}.example:${label}` : `${REPO}#${day}-${i}`,
    ...(kind === 'outreach' ? {} : { size: label }),
  }));
}
const DEMO_LABELS = (events) => ({ prs: new Map(events.filter((e) => e.size).map((e) => [e.ref, { title: `Demo ${e.size} PR`, size: e.size }])),
  outreach: new Map(events.filter((e) => e.kind === 'outreach').map((e) => [e.ref, e.ref.split(':')[0]])) });

// The demo board: the GET /play/api/board payload for Northwind Labs, nine weeks into its season.
export function demoBoard() {
  const info = { ...DEMO_SEASON };
  const allWeeks = seasonWeeks(info);
  const weeks = allWeeks.slice(0, 9);
  const closed = weeks.at(-1);
  const raidWeek = weeks[8]; // a raid win on the last close: +110 for everyone
  const days = daysBetween(addDays(weeks[0], -6), closed);
  // The demo's moment: 20 hours after the last close, with the open week's first items already scored.
  const open = addDays(closed, 1);
  const now = new Date(closeInstant(closed).getTime() + 20 * 3_600_000);
  const seasonOfDay = (day) => (day <= info.end ? 1 : null);
  const ledger = Object.fromEntries(DEMO_PLAYERS.map((p) => {
    const history = days.flatMap((day, i) => dayEvents(p.lane, day, Math.round(RAW[p.id][Math.floor(i / 7)] * SPLIT[i % 7])));
    const todays = ITEMS[p.id].filter((item) => item.points > 0).map((item, i, list) => ({
      at: new Date(closeInstant(closed).getTime() + ((i + 1) / (list.length + 1)) * 18 * 3_600_000), points: item.points, kind: item.kind, ref: item.ref,
    }));
    return [p.id, [...history, ...todays]];
  }));
  const matches = scoreRoster(DEMO_PLAYERS.map((p) => ({ id: p.id, events: ledger[p.id] })), { seasonOf: seasonOfDay, raidDays: [raidWeek], from: days[0], now });
  const players = standings(DEMO_PLAYERS.map((p) => {
    const events = ledger[p.id], scored = matches[p.id];
    const rows = weekRows(weeks.map((week, i) => ({ week, score: RAW[p.id][i] })), scored.days, { weekOfDay }).map((row, i) => ({ ...row, label: i + 1 }));
    const labels = DEMO_LABELS(events);
    for (const item of ITEMS[p.id]) { labels.prs.set(item.ref, { title: item.title, size: item.type }); if (item.prospect) labels.outreach.set(item.ref, item.prospect); }
    return { ...p, days: scored.days, events: scored.events, rows, recent: recentEvents(scored.events, labels) };
  }));
  const openItems = players.flatMap((p) => ITEMS[p.id]);
  const openWeek = addWeeks(closed, 1);
  const current = `${open.slice(0, 7)}-01`;
  const previous = `${weeks[3].slice(0, 7)}-01`;
  const goal = (month, text, extra = {}) => ({ month, goal: text, present: true, status: 'open', metric: null, target: null, direction: null, value: null, reason: null, judged_at: 'x', hit_week: null, ...extra });
  const bosses = seasonRaids({ seasonInfo: info, current, daysLeft: 3, rows: [
    // The month before: every goal beaten, so the game shows a boss drop.
    goal(previous, '20 new clinic sign-ups', { metric: 'signups', target: 20, direction: 'at_least', value: 23, hit_week: weeks[4] }),
    goal(previous, 'Launch the clinic case study', { status: 'hit', hit_week: weeks[4] }),
    goal(current, '30 new clinic sign-ups', { metric: 'signups', target: 30, direction: 'at_least', value: 18 }),
    goal(current, '10 posts about the product'),
    goal(current, 'Ship 4 releases', { metric: 'releases', target: 4, direction: 'at_least', value: 4, hit_week: closed }),
  ] });
  const next = { number: 2, name: 'Season 2', start: addDays(info.end, 1), end: '2027-03-31' };
  return {
    demo: true,
    zone: calendar().timezone, weekClose: calendar().weekClose,
    season: { ...info, weekNumber: 10, totalWeeks: allWeeks.length, closedWeeks: 9, weeksLeft: allWeeks.length - 9, days: seasonDays(info) },
    openWeek, lastClosed: closed, closesAt: null, openDay: open, dayClosesAt: null,
    rules: publicRules(),
    players: players.map((p) => ({ ...publicPlayer(p), openScore: ITEMS[p.id].reduce((sum, i) => sum + i.points, 0), ...(p.id === 'cleo' ? { stages: demoStages(p.rows, openWeek) } : {}) })),
    openItems,
    bosses,
    raid: bosses.find((b) => b.state === 'live') ?? null,
    seasons: [
      { number: 1, name: info.name, start: info.start, end: info.end, live: true, players: players.map((p) => ({ id: p.id, rank: p.rank, rankName: p.rankName })), winner: null, shame: null },
      { ...next, live: false, players: [], winner: null, shame: null },
    ],
    lastSync: null,
  };
}
export const demoItems = (id) => ({ week: 'demo', items: ITEMS[id] ?? [], waiting: [] });
