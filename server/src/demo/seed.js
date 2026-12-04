// Seeds the demo company, Northwind Labs, into a database: company settings, users and players (Ada, Ben, Cleo, Dev),
// a season around `now`, this month's and last month's goals, and a few weeks of fictional work recorded through the
// real Store, as if it had arrived live. Used by tests, by `npm run seed-demo` (cli.js) and by trial installs.
// Idempotent per database: a second run adds nothing.
import { Store } from '../engine/store.js';
import { loadEngine } from '../engine/config.js';
import { RULES } from '../engine/rules.js';
import { addDays, closeInstant, daysBetween, dayOf, monthOf } from '../engine/weeks.js';
import { DEMO_COMPANY, DEMO_PLAYERS } from './demo.js';

const DAY = 86_400_000;
// A small deterministic random generator, so every seed of the same `now` produces the same data.
function random(seed) {
  let x = seed >>> 0 || 1;
  return () => { x ^= x << 13; x >>>= 0; x ^= x >> 17; x ^= x << 5; x >>>= 0; return x / 2 ** 32; };
}
const PR_TITLES = ['Speed up the calendar view', 'Add SMS reminders', 'Fix double booking on DST change', 'Clinic onboarding checklist', 'Export invoices as CSV',
  'Retry failed payment webhooks', 'Search patients by phone', 'Staff rota drag and drop', 'Reduce bundle size', 'Audit log filters', 'Waiting list emails', 'Bulk cancel appointments'];
const PROSPECTS = ['lakeside-clinic.example', 'harbor-health.example', 'elm-dental.example', 'summit-physio.example', 'maple-family-care.example', 'riverbend-vets.example'];
const SIZES = ['S', 'S', 'M', 'M', 'L', 'none'];

// options: { now, weeks: how many weeks of history (default 6), admin: also make Ada an admin }
export async function seedDemo(db, { now = new Date(), weeks = 6, admin = false } = {}) {
  const at = new Date(now);
  const { rows: existing } = await db.query("SELECT 1 FROM players WHERE id = 'ada'");
  if (existing.length) return { seeded: false };

  await db.tx(async (t) => {
    const settings = { 'company.name': DEMO_COMPANY.name, 'company.description': DEMO_COMPANY.description, 'company.timezone': DEMO_COMPANY.timezone, 'access.allowedDomains': [DEMO_COMPANY.domain] };
    for (const [key, value] of Object.entries(settings)) {
      await t.query(`INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, version = settings.version + 1, updated_at = now()`, [key, JSON.stringify(value)]);
    }
    for (const [i, p] of DEMO_PLAYERS.entries()) {
      const { rows } = await t.query(`INSERT INTO users (email, name, role) VALUES ($1, $2, $3)
        ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name RETURNING id`, [p.email, p.name, admin && i === 0 ? 'admin' : 'member']);
      await t.query('INSERT INTO players (id, user_id, name, lane, position, identities) VALUES ($1, $2, $3, $4, $5, $6)',
        [p.id, rows[0].id, p.name, p.lane, i, JSON.stringify({ github: `${p.id}-northwind`, emails: [p.email] })]);
    }
  });
  // The calendar needs the time zone before dates are computed.
  await loadEngine(db, { today: at.toISOString().slice(0, 10) });
  const today = dayOf(at);
  const start = addDays(today, -7 * weeks);
  const end = addDays(today, 7 * 6);
  await db.query('INSERT INTO seasons (name, starts_on, ends_on) VALUES ($1, $2, $3)', ['Season 1', start, end]);
  await loadEngine(db, { today: at.toISOString().slice(0, 10) });

  // Goals: last month's beaten (a boss drop), this month's live.
  const { month } = monthOf(at);
  const [y, m] = month.split('-').map(Number);
  const lastMonth = `${m === 1 ? y - 1 : y}-${String(m === 1 ? 12 : m - 1).padStart(2, '0')}-01`;
  const goal = (gmonth, title, position, extra = {}) => db.query(
    `INSERT INTO goals (month, title, position, status, metric, target, direction, value) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [gmonth, title, position, extra.status ?? 'open', extra.metric ?? null, extra.target ?? null, extra.direction ?? null, extra.value ?? null]);
  await goal(lastMonth, '20 new clinic sign-ups', 0, { metric: 'signups', target: 20, direction: 'at_least', value: 23 });
  await goal(lastMonth, 'Launch the clinic case study', 1, { status: 'hit' });
  await goal(month, '30 new clinic sign-ups', 0, { metric: 'signups', target: 30, direction: 'at_least', value: 18 });
  await goal(month, 'Ship 4 releases', 1, { metric: 'releases', target: 4, direction: 'at_least', value: 2 });

  // Work, day by day, recorded at the moment it happened (so each event lands in its own week).
  const rand = random(Math.floor(at.getTime() / DAY));
  let number = 100, counted = 0;
  for (const day of daysBetween(start, today)) {
    const from = closeInstant(addDays(day, -1)).getTime();
    const to = Math.min(closeInstant(day).getTime(), at.getTime() - 60_000);
    if (to <= from) continue;
    for (const p of DEMO_PLAYERS) {
      const busy = p.lane === 'design' ? 0.35 : 0.6;
      const n = rand() < busy ? 1 + Math.floor(rand() * (p.lane === 'outreach' ? 3 : 2)) : 0;
      for (let i = 0; i < n; i++) {
        const when = new Date(from + rand() * (to - from));
        const store = new Store(db, { now: () => new Date(when.getTime() + 60_000) });
        if (p.lane === 'outreach') {
          const prospect = PROSPECTS[Math.floor(rand() * PROSPECTS.length)];
          const stage = rand() < 0.6 ? 'outreach' : rand() < 0.75 ? 'reply' : 'meeting';
          if (await store.recordAutomatic({ prospect, stage, at: when, source: 'demo', ref: `demo-${number++}`, title: `Conversation with ${prospect}`, key: `contact-${number}@${prospect}`, player: p.id })) counted++;
        } else {
          const repo = p.lane === 'design' ? 'northwind/design-system' : 'northwind/clinic-app';
          const n2 = number++;
          await store.upsertPr({ repo, number: n2, player: p.id, author: `${p.id}-northwind`, title: PR_TITLES[Math.floor(rand() * PR_TITLES.length)], url: `https://example.com/${repo}/pull/${n2}`, mergedAt: when, isRevert: false, reverts: null });
          const size = SIZES[Math.floor(rand() * SIZES.length)];
          await store.applyRuling(repo, n2, { size, summary: 'Demo work.', reason: 'Fictional demo data.', promptVersion: 'demo', model: 'demo', points: RULES.sizes[size] });
          counted++;
        }
      }
    }
  }
  // Last month's goals were beaten in its last week.
  const paid = new Store(db, { now: () => at });
  const lastWeek = (await db.query("SELECT max(week)::text AS week FROM ledger WHERE week < $1", [month])).rows[0].week;
  for (const title of ['20 new clinic sign-ups', 'Launch the clinic case study']) if (lastWeek) await paid.markGoalHit(lastMonth, title, lastWeek);
  await paid.setState('last_sync', JSON.stringify({ at: at.toISOString(), steps: { demo: { counted } } }));
  return { seeded: true, events: counted, season: { start, end } };
}
