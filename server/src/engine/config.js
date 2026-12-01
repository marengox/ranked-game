// Loads the engine's company data from Postgres into the live bindings the engine reads: players (rules.js PLAYERS),
// rules and impact tiers (rules.js RULES / IMPACT_TIERS), and the calendar (weeks.js: time zone, week close, seasons).
// Call loadEngine(db) at boot and before serving engine reads; it is three small queries.
import { readSettings, registerSettings } from '../core/settings.js';
import { PLAYERS, setPlayers, setRules } from './rules.js';
import { useCalendar } from './weeks.js';
import { setOwnDomains } from './counterparty-intake.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const optionalDate = (v) => (v === '' || (typeof v === 'string' && DATE.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`))) ? null : 'must be a date (YYYY-MM-DD) or empty');
const place = (v) => {
  if (v === null) return null;
  if (!v || typeof v !== 'object' || Array.isArray(v)) return 'must be { lat, lon } or null';
  if (!Number.isFinite(v.lat) || !Number.isFinite(v.lon) || Math.abs(v.lat) > 90 || Math.abs(v.lon) > 180) return 'lat must be within -90..90 and lon within -180..180';
  return Object.keys(v).every((k) => k === 'lat' || k === 'lon') ? null : 'only lat and lon are allowed';
};

registerSettings({
  // Until this weekly close, late data keeps its real week (importing history when the company starts). Empty: never.
  'engine.backfillUntil': { default: '', validate: optionalDate, label: 'Backfill history until (a weekly close)' },
  // The first weekly close that can grant game rewards. Empty: the first week of the first season.
  'game.launchWeek': { default: '', validate: optionalDate, label: 'First week that grants game rewards' },
  // The default place for the game's weather when a viewer shares no location.
  'company.office': { default: null, validate: place, label: 'Office location (weather)' },
});

const iso = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));

export async function readPlayers(q, { all = false } = {}) {
  const { rows } = await q.query(
    `SELECT p.id, p.name, p.lane, p.active, p.user_id, p.identities, u.email
       FROM players p LEFT JOIN users u ON u.id = p.user_id
      ${all ? '' : 'WHERE p.active'} ORDER BY p.position, p.created_at, p.id`);
  return rows.map((r) => ({ id: r.id, name: r.name, lane: r.lane, active: r.active, userId: r.user_id, email: r.email ?? null, identities: r.identities ?? {} }));
}

export async function readSeasons(q) {
  const { rows } = await q.query('SELECT id, name, starts_on, ends_on, theme FROM seasons ORDER BY starts_on');
  return rows.map((r) => ({ id: r.id, name: r.name, start: iso(r.starts_on), end: iso(r.ends_on), theme: r.theme }));
}

// Historical reads need names and positions even after deactivation. PLAYERS remains
// strictly active for identity, selectors and new work attribution.
let roster;
export const scoringRoster = () => roster ?? PLAYERS;

// Applies everything and returns what it applied: { settings, players, seasons }.
export async function loadEngine(db, { today = null } = {}) {
  const [settings, allPlayers, seasons] = await Promise.all([readSettings(db), readPlayers(db, { all: true }), readSeasons(db)]);
  roster = allPlayers;
  const players = allPlayers.filter((p) => p.active);
  setRules(settings['rules.scoring'], settings['rules.tiers']);
  setPlayers(players);
  setOwnDomains([...settings['access.allowedDomains'], ...players.map((p) => p.email?.split('@')[1]).filter(Boolean)]);
  useCalendar({
    timezone: settings['company.timezone'], weekClose: settings['company.weekClose'], seasons,
    backfillUntil: settings['engine.backfillUntil'] || null, today,
  });
  return { settings, players, seasons };
}

// The signed-in user's player (active), or null.
export async function playerOfUser(q, userId) {
  if (!userId) return null;
  const { rows } = await q.query('SELECT id, name, lane FROM players WHERE user_id = $1 AND active', [userId]);
  return rows[0] ?? null;
}
