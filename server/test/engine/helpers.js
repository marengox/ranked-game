// Engine test harness: a real Postgres engine in memory (PGlite) with the real migrations, so the SQL is actually run.
// The company is configured like the original deployment the tests were written against (America/Los_Angeles, weeks
// closing Friday 16:00, Season 1 from 2026-10-16 to 2026-12-31 then quarterly seasons, history backfilled until
// 2026-11-13), with three demo players in the original order and lanes: cleo and ben (engineering), ada (outreach).
import { PGlite } from '@electric-sql/pglite';
import { fromPGlite } from '../../src/core/db.js';
import { migrate } from '../../src/core/migrate.js';
import { Store } from '../../src/engine/store.js';
import { loadEngine } from '../../src/engine/config.js';
import { createEvaluator } from '../../src/engine/relevance.js';
import { createJudge } from '../../src/engine/judge.js';
import { DEFAULT_RULES, setPlayers } from '../../src/engine/rules.js';
import { useCalendar } from '../../src/engine/weeks.js';
import { setOwnDomains } from '../../src/engine/counterparty-intake.js';

export const TEST_PLAYERS = [
  { id: 'cleo', name: 'Cleo', email: 'cleo@northwind.example', lane: 'engineering' },
  { id: 'ben', name: 'Ben', email: 'ben@northwind.example', lane: 'engineering' },
  { id: 'ada', name: 'Ada', email: 'ada@northwind.example', lane: 'outreach' },
];
export const TEST_SETTINGS = {
  'company.name': 'Northwind Labs',
  'company.timezone': 'America/Los_Angeles',
  'company.weekClose': { day: 'friday', time: '16:00' },
  'engine.backfillUntil': '2026-11-13',
  'game.launchWeek': '2026-11-13',
  // 1.0 from the first day of Season 1: the tests run the median-gap model and MMR throughout.
  'engine.launchDay': '2026-10-10',
  'access.allowedDomains': ['northwind.example'],
  // The suites pin the pre-1.0 points table and PR sizes, so their point and LP assertions stay about stages, dedup,
  // credit and the curve rather than the defaults (stage-points.test.js covers the defaults and the table itself).
  'rules.scoring': { ...DEFAULT_RULES, outreach: { outreach: 1, reply: 1, meeting: 5, qualified: 15, deal: 50 }, sizes: { none: 0, S: 1, M: 3, L: 8 } },
};
export const TEST_SEASONS = [{ name: 'Season 1', start: '2026-10-16', end: '2026-12-31' }];

// Pure tests (no database) get the same company on import.
useCalendar({ timezone: TEST_SETTINGS['company.timezone'], weekClose: TEST_SETTINGS['company.weekClose'], seasons: TEST_SEASONS, backfillUntil: TEST_SETTINGS['engine.backfillUntil'] });
setPlayers(TEST_PLAYERS);
setOwnDomains(['northwind.example']);

// Configures a migrated database as the test company. Returns the user ids by player id.
export async function configure(db, { players = TEST_PLAYERS, settings = {}, seasons = TEST_SEASONS } = {}) {
  for (const [key, value] of Object.entries({ ...TEST_SETTINGS, ...settings })) {
    await db.query('INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [key, JSON.stringify(value)]);
  }
  const users = {};
  for (const [i, p] of players.entries()) {
    const { rows } = await db.query('INSERT INTO users (email, name) VALUES ($1, $2) ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name RETURNING id', [p.email, p.name]);
    users[p.id] = rows[0].id;
    await db.query('INSERT INTO players (id, user_id, name, lane, position) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (id) DO NOTHING', [p.id, rows[0].id, p.name, p.lane, i]);
  }
  for (const s of seasons) await db.query('INSERT INTO seasons (name, starts_on, ends_on, theme) VALUES ($1, $2, $3, $4)', [s.name, s.start, s.end, s.theme ?? null]);
  await loadEngine(db);
  return users;
}

export async function freshEngineDb(options) {
  const db = fromPGlite(new PGlite());
  await migrate(db);
  await db.exec("SET timezone = 'UTC'");
  const users = await configure(db, options);
  return { db, users };
}

// { store, clock, db }: a Store whose clock the test moves (clock.at).
export async function testStore(t, at, options) {
  const { db, users } = await freshEngineDb(options);
  t.after(() => db.close());
  const clock = { at: new Date(at) };
  const store = new Store(db, { now: () => clock.at });
  return { store, clock, db, users };
}

// The original tests drove the judge through a probability classifier (client) and a judge runner (run). This adapts
// them to the runner contract: role 'gate' asks client('decisions') and turns its answers into the gate's structured
// output; roles 'score' and 'judge', and the gate's other calls (sorting signed-document notices), call run().
export function legacyRunner({ client = async () => ({ answers: [] }), run = async () => ({}) } = {}) {
  return {
    async run({ role, prompt, schema, schemaName, effort }) {
      if (role !== 'gate' || schemaName !== 'relevance_gate') return { output: await run({ prompt, schema, effort }), provider: 'fake', model: role };
      const questions = [...(schema.properties.category ? [{ type: 'choice', name: 'category' }] : []), { type: 'predicate', name: 'real' }];
      const answers = (await client('decisions', { input: prompt, questions })).answers ?? [];
      const real = answers.find((a) => a.name === 'real');
      const category = answers.find((a) => a.name === 'category');
      const none = category?.probabilities?.find((o) => o.value === 'not_relevant')?.probability;
      const choice = category?.choice ?? 'not_relevant';
      const output = { real_probability: real?.type === 'predicate' ? real.probability : 0, reason: 'fake' };
      if (schema.properties.category) Object.assign(output, { category: choice, category_probability: choice === 'not_relevant' ? (none ?? 1) : (none != null ? 1 - none : 1) });
      return { output, provider: 'fake', model: role };
    },
  };
}
export const fakePrompts = async (name) => ({ text: `[${name}]`, version: `v-${name}` });
export const legacyEvaluator = ({ client, run, ...rest }) => createEvaluator({ runner: legacyRunner({ client, run }), prompts: fakePrompts, ...rest });
export const legacyJudge = ({ run, evaluator = null, ...rest }) => createJudge({ runner: legacyRunner({ run }), prompts: fakePrompts, evaluator, ...rest });

// Outreach pipeline items (engine/outreach-pipeline.js), as a channel adapter offers them. Times are ISO strings.
const mailOf = (player) => TEST_PLAYERS.find((p) => p.id === player)?.email ?? player;
const hourBefore = (at) => new Date(Date.parse(at) - 3_600_000).toISOString();
// An email conversation read from `player`'s mailbox; messages: [{ from, to: [identities], at, text?, automated? }].
export function conversation(ref, player, messages, { title = 'Hello' } = {}) {
  const identities = [...new Set(messages.flatMap((m) => [m.from, ...(m.to ?? [])]))];
  return {
    channel: 'email', ref, title, player, owner: mailOf(player),
    participants: identities.map((identity) => ({ role: identity.endsWith('@northwind.example') ? 'player' : 'party', identity })),
    messages: messages.map(({ from, to, at, text = 'Hello', automated }) => ({ sender: from, to, at, text, ...(automated ? { automated: true } : {}) })),
  };
}
// The player wrote to `party` an hour before `at`, and `party` answered at `at`: an outreach and a reply.
export const outbound = (ref, player, party, at, options) => conversation(ref, player, [
  { from: mailOf(player), to: [party], at: hourBefore(at), text: 'Our owner message' }, { from: party, to: [mailOf(player)], at, text: 'Their reply' }], options);
// `party` wrote an hour before `at`, and the player answered at `at`: a reply only.
export const inbound = (ref, player, party, at, options) => conversation(ref, player, [
  { from: party, to: [mailOf(player)], at: hourBefore(at), text: 'Their message' }, { from: mailOf(player), to: [party], at, text: 'Our owner message' }], options);
// A meeting with `party` that ended at `at`, from `player`'s calendar.
export const meeting = (ref, player, party, at, title = 'Call') => ({
  channel: 'calendar', ref, player, stage: 'meeting', at, title,
  participants: [{ role: 'player', identity: mailOf(player) }, { role: 'party', identity: party }],
  attendees: [{ email: mailOf(player), self: true, responseStatus: 'accepted' }, { email: party, responseStatus: 'accepted' }],
});
// A signing platform's notice in `player`'s mailbox.
export const notice = (ref, player, at, subject, extra = {}) => ({ channel: 'email', stage: 'deal', ref, document: ref, player, at, subject, sender: 'dse@docusign.net', snippet: '', ...extra });
// A new folder in the customers folder.
export const folder = (id, name, at, player = 'ada') => ({ channel: 'drive', stage: 'qualified', ref: `drive:${id}`, name, at, player, counterparty: name, subject: `New customer folder: ${name}`, reason: 'A new folder in the customers folder.' });
// A judge whose evaluator returns the same verdict for every event, or what verdict(event) returns.
export const scriptedJudge = (verdict = {}, extra = {}) => ({
  ...extra,
  evaluator: { evaluate: async (event) => ({ kind: event.kind, ref: event.ref, relevant: true, category: 'customer', points: 1, tier: 'minimal', gateAnswers: [], rationale: 'Real.', gateVersion: 'v', gateModel: 'm', scorePending: false,
    ...(typeof verdict === 'function' ? await verdict(event) : verdict) }) },
});
