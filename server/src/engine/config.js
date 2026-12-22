// Loads the engine's company data from Postgres into the live bindings the engine reads: players (rules.js PLAYERS),
// rules and impact tiers (rules.js RULES / IMPACT_TIERS), and the calendar (weeks.js: time zone, week close, seasons).
// Call loadEngine(db) at boot and before serving engine reads; the automatic season origin is initialized only if needed.
import { readSettings, registerSettings } from '../core/settings.js';
import { PLAYERS, setPlayers, setRules } from './rules.js';
import { addDays, dayOf, useCalendar } from './weeks.js';
import { setOwnDomains } from './counterparty-intake.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const optionalDate = (v) => (v === '' || (typeof v === 'string' && DATE.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`))) ? null : 'must be a date (YYYY-MM-DD) or empty');
const place = (v) => {
  if (v === null) return null;
  if (!v || typeof v !== 'object' || Array.isArray(v)) return 'must be { lat, lon } or null';
  if (!Number.isFinite(v.lat) || !Number.isFinite(v.lon) || Math.abs(v.lat) > 90 || Math.abs(v.lon) > 180) return 'lat must be within -90..90 and lon within -180..180';
  return Object.keys(v).every((k) => k === 'lat' || k === 'lon') ? null : 'only lat and lon are allowed';
};

// Fixed world cells around the HQ fountain. Keep in sync with the place picker in web/src/pages/admin/Regions.jsx.
const PLACES = [[28, 0], [-28, 0], [0, -28], [0, 28]];
const regions = (value) => {
  if (!Array.isArray(value)) return 'must be a list of regions';
  if (value.length > PLACES.length) return `Choose at most ${PLACES.length} regions.`;
  const ids = new Set(['hq']);
  const used = new Set();
  for (const [i, region] of value.entries()) {
    const row = `Region ${i + 1}:`;
    if (!region || typeof region !== 'object' || Array.isArray(region)) return `${row} expected a city and a place.`;
    if (Object.keys(region).some((k) => !['id', 'name', 'lat', 'lon', 'x', 'z'].includes(k))) return `${row} only id, name, lat, lon, x and z are allowed.`;
    const { id, name, lat, lon, x, z } = region;
    if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(id) || ids.has(id)) return `${row} each region needs a unique, valid id.`;
    if (typeof name !== 'string' || !name.trim() || name.length > 60 || /[\x00-\x1f]/.test(name)) return `${row} enter a city name of 1 to 60 characters.`;
    const problem = place({ lat, lon });
    if (problem) return `${row} ${problem}`;
    const anchor = PLACES.find(([ax, az]) => ax === x && az === z);
    if (!anchor || used.has(anchor)) return `${row} choose an unused place near HQ.`;
    ids.add(id);
    used.add(anchor);
  }
  return null;
};

registerSettings({
  // Until this weekly close, late data keeps its real week (importing history when the company starts). Empty: never.
  'engine.backfillUntil': { default: '', validate: optionalDate, label: 'Backfill history until (a weekly close)' },
  // The first game day of 1.0 (the duels and MMR): it opens a placement for everyone, and MMR starts from the
  // old model's level. Empty: the first game day after the engine first loaded 1.0, recorded once.
  'engine.launchDay': { default: '', validate: optionalDate, label: '1.0 launch (its first game day; empty: the day after the first start)' },
  // The first weekly close that can grant game rewards. Empty: the first week of the first season.
  'game.launchWeek': { default: '', validate: optionalDate, label: 'First week that grants game rewards' },
  // HQ also supplies the Stage's weather when the viewer shares no location.
  'company.office': { default: null, validate: place, label: 'HQ location (daylight and weather)' },
  'company.regions': { default: [], validate: regions, label: 'Office weather regions' },
});

export async function readPlayers(q, { all = false } = {}) {
  const { rows } = await q.query(
    `SELECT p.id, p.name, p.lane, p.active, p.active_from::text AS active_from, p.active_until::text AS active_until, p.user_id, p.identities, u.email
       FROM players p LEFT JOIN users u ON u.id = p.user_id
      ${all ? '' : 'WHERE p.active'} ORDER BY p.position, p.created_at, p.id`);
  return rows.map((r) => ({ id: r.id, name: r.name, lane: r.lane, active: r.active, activeFrom: r.active_from ?? null, activeUntil: r.active_until ?? null, userId: r.user_id, email: r.email ?? null, identities: r.identities ?? {} }));
}

export async function readSeasons(q) {
  return (await q.query('SELECT id, name, starts_on::text AS start, ends_on::text AS end, theme FROM seasons ORDER BY starts_on')).rows;
}

const ORIGIN_KEY = 'calendar:autoSeasonOrigin';
async function automaticOrigin(db, today, timezone) {
  const read = async () => (await db.query('SELECT value FROM sync_state WHERE key = $1', [ORIGIN_KEY])).rows[0]?.value;
  const saved = await read();
  if (saved) return saved;

  // A legacy excusal pins its quarter to a specific number, even if no points were awarded then.
  // Without one, start with the first scored quarter (or today's quarter on a fresh installation).
  const { rows: [history] } = await db.query(`
    SELECT date_trunc('quarter', least((SELECT min(week) FROM ledger),
             coalesce($1::date, (now() AT TIME ZONE $2)::date))::timestamp)::date::text AS earliest,
           min(origin)::text AS first, max(origin)::text AS last, bool_or(season < 1) AS invalid
    FROM (SELECT season, (date_trunc('quarter', week::timestamp) - (season - 1) * interval '3 months')::date AS origin
          FROM excused_weeks) AS excusals`, [today, timezone]);
  if (history.invalid || history.first !== history.last || (history.first && history.first > history.earliest)) {
    throw new Error('Cannot establish automatic season origin: excused week season numbers conflict with calendar history. Review the ledger and excused_weeks before configuring seasons.');
  }
  // Concurrent first loads must both use the winner, not their own candidate origin.
  await db.query('INSERT INTO sync_state (key, value) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING',
    [ORIGIN_KEY, history.first ?? history.earliest]);
  return read();
}

// The 1.0 launch day when no admin set one: the first game day after the first load, recorded once so that later starts
// keep it.
const LAUNCH_KEY = 'engine:launchDay';
async function recordedLaunch(db, now) {
  await db.query('INSERT INTO sync_state (key, value) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING', [LAUNCH_KEY, addDays(dayOf(now), 1)]);
  return (await db.query('SELECT value FROM sync_state WHERE key = $1', [LAUNCH_KEY])).rows[0].value;
}
let launch = null;
// The first game day of 1.0 (scoring.js scoreRoster's launch), or null before loadEngine.
export const launchDay = () => launch;

// Historical reads need names and positions even after deactivation. PLAYERS remains
// strictly active for identity, selectors and new work attribution.
let roster;
export const scoringRoster = () => roster ?? PLAYERS;

// Applies everything and returns what it applied: { settings, players, seasons }.
// now: the moment of this load, which a first load records the launch day from.
export async function loadEngine(db, { today = null, now = new Date() } = {}) {
  const [settings, allPlayers, seasons] = await Promise.all([readSettings(db), readPlayers(db, { all: true }), readSeasons(db)]);
  const origin = seasons.length ? null : await automaticOrigin(db, today, settings['company.timezone']);
  roster = allPlayers;
  const players = allPlayers.filter((p) => p.active);
  setRules(settings['rules.scoring'], settings['rules.tiers']);
  setPlayers(players);
  setOwnDomains([...settings['access.allowedDomains'], ...settings['company.otherDomains'], ...players.map((p) => p.email?.split('@')[1]).filter(Boolean)]);
  useCalendar({
    timezone: settings['company.timezone'], weekClose: settings['company.weekClose'], seasons,
    backfillUntil: settings['engine.backfillUntil'] || null, today: origin,
  });
  launch = settings['engine.launchDay'] || await recordedLaunch(db, now);
  return { settings, players, seasons };
}

// The signed-in user's player (active), or null.
export async function playerOfUser(q, userId) {
  if (!userId) return null;
  const { rows } = await q.query('SELECT id, name, lane FROM players WHERE user_id = $1 AND active', [userId]);
  return rows[0] ?? null;
}
