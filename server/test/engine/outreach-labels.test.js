// Who an outreach row is with, as players read it. A LinkedIn party's prospect key is its provider id, which means
// nothing to a person: the row carries the party's name (label), and every list players see shows it. Email,
// calendar and signed rows keep their readable prospect (a domain).
import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { fromPGlite } from '../../src/core/db.js';
import { migrate } from '../../src/core/migrate.js';
import { Store } from '../../src/engine/store.js';
import { createOutreachPipeline } from '../../src/engine/outreach-pipeline.js';
import { readPlayerWeek, recentEvents } from '../../src/engine/view.js';
import { weekOf } from '../../src/engine/weeks.js';
import { listEvents } from '../../src/admin/events.js';
import { configure, outbound, meeting } from './helpers.js';

const AT = '2026-11-18T12:00:00Z';
const PROFILE = 'acoaaf27bsgbttjusxyscjqeisy2z_qtcc-8nb0';
async function fresh(t) {
  const db = fromPGlite(new PGlite());
  await migrate(db); await db.exec("SET timezone = 'UTC'"); await configure(db);
  t.after(() => db.close());
  const clock = { at: new Date(AT) };
  return { db, clock, store: new Store(db, { now: () => clock.at }) };
}
// A LinkedIn chat as the Unipile adapter builds it: the player wrote to a named profile and the profile answered.
const linkedin = (ref, player, profile, at, name) => ({
  channel: 'linkedin', ref, player, owner: `${player}-profile`,
  participants: [{ role: 'player', identity: `${player}-profile` }, { role: 'party', identity: profile, ...(name ? { name } : {}) }],
  messages: [{ sender: `${player}-profile`, at: new Date(Date.parse(at) - 3_600_000).toISOString(), text: 'Hi' }, { sender: profile, at, text: 'Hello' }],
});
const labels = async (store) => (await store.query('SELECT prospect, stage, label FROM outreach ORDER BY prospect, stage')).rows;

test('a LinkedIn party is shown by name; email and calendar rows keep their domain', async (t) => {
  const { store, clock } = await fresh(t);
  const pipeline = createOutreachPipeline({ store, now: () => clock.at });
  const receipt = await pipeline.offer([
    linkedin('li1', 'ada', PROFILE, '2026-11-18T10:00:00Z', '  Keaton Smith '),
    linkedin('li2', 'ada', 'nameless-profile', '2026-11-18T10:00:00Z'),
    outbound('t1', 'ada', 'pat@acme.example', '2026-11-18T09:00:00Z'),
    meeting('m1', 'ada', 'kim@initech.example', '2026-11-18T11:00:00Z'),
  ]);
  assert.equal(receipt.counted, 7);
  assert.deepEqual(await labels(store), [
    { prospect: 'acme.example', stage: 'outreach', label: null },
    { prospect: 'acme.example', stage: 'reply', label: null },
    { prospect: PROFILE, stage: 'outreach', label: 'Keaton Smith' },
    { prospect: PROFILE, stage: 'reply', label: 'Keaton Smith' },
    { prospect: 'initech.example', stage: 'meeting', label: null },
    { prospect: 'nameless-profile', stage: 'outreach', label: null },
    { prospect: 'nameless-profile', stage: 'reply', label: null },
  ]);

  // The WORK list: the name for LinkedIn, the domain for email and calendar, the key when nothing better is known.
  const week = await readPlayerWeek(store, 'ada', weekOf(new Date(AT)), new Date(AT));
  const titles = week.items.map((i) => [i.prospect, i.stage, i.title]).sort((a, b) => `${a[0]}${a[1]}`.localeCompare(`${b[0]}${b[1]}`));
  assert.deepEqual(titles, [
    ['acme.example', 'outreach', 'acme.example'], ['acme.example', 'reply', 'acme.example'],
    [PROFILE, 'outreach', 'Keaton Smith'], [PROFILE, 'reply', 'Keaton Smith'],
    ['initech.example', 'meeting', 'initech.example'],
    ['nameless-profile', 'outreach', 'nameless-profile'], ['nameless-profile', 'reply', 'nameless-profile'],
  ]);

  // The match history and the Slack feed read the board's recent events, titled from the event labels.
  const recent = recentEvents((await store.ledgerRows()).filter((r) => r.kind === 'outreach').map((r) => ({ at: r.event_at, kind: r.kind, ref: r.ref, points: r.points, gain: 1 })), await store.eventLabels());
  const byRef = Object.fromEntries(recent.map((e) => [e.ref, e.title]));
  assert.equal(byRef[`${PROFILE}:outreach`], 'Keaton Smith');
  assert.equal(byRef['pat@acme.example:reply'], 'acme.example');
  assert.equal(byRef['kim@initech.example#m1:meeting'], 'initech.example');

  // The admin Events page.
  const page = await listEvents(store, { player: 'ada', kind: 'outreach' });
  const admin = Object.fromEntries(page.events.map((e) => [e.ref, e.title]));
  assert.equal(admin[`${PROFILE}:reply`], 'Keaton Smith');
  assert.equal(admin['pat@acme.example:reply'], 'Hello', 'an email keeps its subject');
});

test('migration 100 backfills LinkedIn names from the candidates the rows were settled from, and is idempotent', async (t) => {
  const db = fromPGlite(new PGlite());
  t.after(() => db.close());
  await migrate(db); await db.exec("SET timezone = 'UTC'"); await configure(db);
  await db.exec(`ALTER TABLE outreach DROP COLUMN label; DELETE FROM schema_migrations WHERE version = '100_outreach_label';`);
  const row = (entryKey, prospect, stage, ref, source) => db.query(`INSERT INTO outreach (entry_key, dedup_key, prospect, stage, status, occurred_at, source, ref, title)
    VALUES ($1, $1, $2, $3, 'counted', '2026-11-14T10:00:00Z', $5, $4, '')`, [entryKey, prospect, stage, ref, source]);
  const candidate = (ref, prospect, stage, source, parties) => db.query(`INSERT INTO outreach_candidates (source, ref, prospect, entry_key, stage, occurred_at, payload, state, settled)
    VALUES ($4, $1, $2, $2, $3, '2026-11-14T10:00:00Z', $5, 'ready', true)`, [ref, prospect, stage, source, JSON.stringify({ source, ref, prospect, party: prospect, stage,
    conversation: { channel: source, participants: [{ role: 'player', identity: 'ada-profile', name: 'Ada' }, ...parties] } })]);
  // A LinkedIn row and its candidate; a LinkedIn reply whose own candidate is gone but another names the party;
  // an old per-thread LinkedIn key; an email row with a named person (stays the domain); a nameless party.
  await row(PROFILE, PROFILE, 'outreach', 'li1:outreach', 'linkedin');
  await candidate('li1:outreach', PROFILE, 'outreach', 'linkedin', [{ role: 'party', identity: PROFILE, name: 'Keaton Smith' }, { role: 'party', identity: 'other', name: 'Someone Else' }]);
  await row(PROFILE, PROFILE, 'reply', 'li9', 'linkedin');
  await row(`${PROFILE}#li1`, PROFILE, 'qualified', 'li1:x', 'linkedin');
  await row('pat@acme.example', 'acme.example', 'outreach', 't1:outreach', 'email');
  await candidate('t1:outreach', 'acme.example', 'outreach', 'email', [{ role: 'party', identity: 'pat@acme.example', name: 'Pat Lee' }]);
  await row('nameless', 'nameless', 'outreach', 'li2:outreach', 'linkedin');
  await candidate('li2:outreach', 'nameless', 'outreach', 'linkedin', [{ role: 'party', identity: 'nameless' }]);
  await migrate(db);
  const after = (await db.query('SELECT prospect, stage, label FROM outreach ORDER BY prospect, stage')).rows;
  assert.deepEqual(after, [
    { prospect: 'acme.example', stage: 'outreach', label: null },
    { prospect: PROFILE, stage: 'outreach', label: 'Keaton Smith' },
    { prospect: PROFILE, stage: 'qualified', label: 'Keaton Smith' },
    { prospect: PROFILE, stage: 'reply', label: 'Keaton Smith' },
    { prospect: 'nameless', stage: 'outreach', label: null },
  ]);
  // Run again (as a re-applied script would): nothing changes.
  await db.exec(await (await import('node:fs/promises')).readFile(new URL('../../migrations/100_outreach_label.sql', import.meta.url), 'utf8'));
  assert.deepEqual((await db.query('SELECT prospect, stage, label FROM outreach ORDER BY prospect, stage')).rows, after);
});

test('an unanswered LinkedIn outreach is shown by name, and the judge sees who it went to', async (t) => {
  const { store, clock } = await fresh(t);
  const seen = [];
  const judge = { async classify(candidate) { seen.push(candidate); return { valid: true, stage: candidate.stage }; } };
  // LinkedIn chat messages carry no recipient list: the opener is addressed to everyone in the chat.
  const chat = {
    channel: 'linkedin', ref: 'li9', player: 'ada', owner: 'ada-profile',
    participants: [{ role: 'player', identity: 'ada-profile' }, { role: 'party', identity: PROFILE, name: 'Keaton Smith' }],
    messages: [{ sender: 'ada-profile', at: '2026-11-18T10:00:00Z', text: 'Hi Keaton, free for 20 minutes?' }],
  };
  const pipeline = createOutreachPipeline({ store, judge, now: () => clock.at });
  await pipeline.offer([chat]);
  assert.deepEqual(await labels(store), [{ prospect: PROFILE, stage: 'outreach', label: 'Keaton Smith' }]);
  const { rows } = await store.query(`SELECT payload FROM outreach_candidates WHERE source = 'linkedin'`);
  assert.ok(rows[0].payload.conversation.participants.some((p) => p.role === 'party' && p.identity === PROFILE),
    'the conversation kept for the judge names the person the outreach went to');
});

test('migration 100 also names LinkedIn rows from the LinkedIn chat cache', async (t) => {
  const { db } = await fresh(t);
  // An unanswered LinkedIn outreach recorded before labels: its candidate named nobody, only the chat cache does.
  await db.query(`INSERT INTO outreach (entry_key, prospect, stage, status, occurred_at, source, ref) VALUES ($1, $1, 'outreach', 'counted', now(), 'linkedin', 'li7:outreach')`, [PROFILE]);
  const cache = { conversations: { li7: { channel: 'linkedin', ref: 'li7', participants: [{ role: 'player', identity: 'ada-profile' }, { role: 'party', identity: PROFILE, name: 'Keaton  Smith' }] } } };
  await db.query(`INSERT INTO sync_state (key, value) VALUES ('unipile_chats:acc1', $1)`, [JSON.stringify(cache)]);
  const sql = (await import('node:fs')).readFileSync(new URL('../../migrations/100_outreach_label.sql', import.meta.url), 'utf8');
  await db.exec(sql); await db.exec(sql);
  const { rows } = await db.query(`SELECT label FROM outreach WHERE prospect = $1`, [PROFILE]);
  assert.deepEqual(rows, [{ label: 'Keaton Smith' }]);
});
