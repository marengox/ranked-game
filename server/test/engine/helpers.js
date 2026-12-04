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
import { setPlayers } from '../../src/engine/rules.js';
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
// output; roles 'score' and 'judge' call run().
export function legacyRunner({ client = async () => ({ answers: [] }), run = async () => ({}) } = {}) {
  return {
    async run({ role, prompt, schema, effort }) {
      if (role !== 'gate') return { output: await run({ prompt, schema, effort }), provider: 'fake', model: role };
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
