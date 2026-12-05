// Every number a season can argue about. The defaults are below; a company changes them through the versioned settings
// 'rules.scoring' and 'rules.tiers' (registered here, edited in the admin, audited). The engine reads the live values
// through the exported bindings RULES, IMPACT_TIERS and PLAYERS, which loadEngine() (engine/config.js) refreshes from
// Postgres: importers see the new values at once because ES module bindings are live.
import { createHash } from 'node:crypto';
import { registerSettings } from '../core/settings.js';

export const DEFAULT_RULES = Object.freeze({
  // A PR's points by size, when the judge sizes it directly; the impact scorer's tiers (below) carry the same values.
  sizes: Object.freeze({ none: 0, S: 3, M: 8, L: 20 }),
  // Shipped to a customer doubles the PR: the bonus equals the PR's size points.
  attendance: Object.freeze({ graceMinutes: 3, late: 3, absent: 10 }),
  // A relevant social post scores post, a substantial one (a launch, an announcement, an evidenced demo) substantial.
  social: Object.freeze({ dailyCap: 2, post: 2, substantial: 5 }),
  // The points table for pipeline stages: the judge only classifies a stage (valid or not), and a valid one scores these
  // points, read when its award is settled, so an edit never reprices past awards.
  outreach: Object.freeze({ outreach: 1, reply: 3, meeting: 8, qualified: 15, deal: 40 }),
  dealBankMinUsd: 1000,
  // PvP. Every scored piece of work adds its points to the player's game day (from the week-close time to the same time
  // the next day, weekends included), linearly and with no cap. The gap is those points minus the median of the whole
  // roster's points so far that day, counting players on zero. LP follows the curve of the gap:
  //   f(gap) = scale × sign(gap) × ln(1 + |gap| ÷ par)
  // On each of the player's events LP moves by f(gap now) − f(gap at their previous event today); at the close one line
  // moves the day to f(gap final). scale is s, par is p. LP starts each season at 0 and never goes below 0.
  scale: 20,
  par: 15,
  // MMR: a hidden moving average of each player's daily gaps with this half-life (in days), carried across seasons. It
  // scales LP lines by m = exp(mmrWeight × (rank by MMR − rank by LP)) on gains and 1 ÷ m on losses (ranks as a share of
  // the roster below, 0 to 1), so under-ranked players climb and over-ranked players fall back. mmrWeight is c; 0 turns MMR off.
  mmrHalfLife: 14,
  mmrWeight: 1,
  // Per-kind normalisation: when enabled, each day's points of a family (engineering: PRs and commits; pipeline: every
  // outreach stage; social) count × K ÷ the family's typical active day, both medians over the previous windowDays game
  // days across the roster (K over all work), so lanes whose points run bigger or smaller play on equal terms. A family
  // with fewer than minActiveDays active player-days in the window is not rescaled. Attendance and raids never are.
  normalize: Object.freeze({ enabled: false, windowDays: 28, minActiveDays: 5 }),
  // Placement, in game days: the first days of every season, a new player's first days from their first work event, and the
  // first days of 1.0. Play is normal (losses apply) with the MMR multiplier at 1, and MMR keeps updating.
  placement: 14,
  // A raid win adds this to every player's LP on the day it pays.
  raid: 110,
  // A 100-point week, for the raid bosses that count good weeks.
  target: 100,
  // Promotion is immediate; you only drop a rank once you're more than 5 LP below its floor.
  demotionBuffer: 5,
  // Upper bound of each rank but the last, in LP.
  bands: Object.freeze([45, 70, 90, 110, 140, 165, 195]),
  ranks: Object.freeze(['Wood', 'Iron', 'Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Challenger']),
});

// The scale the impact scorer picks from for PRs, direct commits and social posts (pipeline stages score the points
// table instead). The descriptions are given to the impact scorer.
export const DEFAULT_IMPACT_TIERS = Object.freeze([
  { id: 'none', label: 'None', points: 0, description: 'No demonstrated impact.' },
  { id: 'minimal', label: 'Minimal', points: 2, description: 'A relevant personal social post.' },
  { id: 'small', label: 'Small', points: 3, description: 'A small shipped change (S).' },
  { id: 'moderate', label: 'Moderate', points: 5, description: 'A substantial social post: a launch, a backing or customer announcement, or an evidenced demo.' },
  { id: 'significant', label: 'Significant', points: 8, description: 'A medium shipped change (M): a real feature.' },
  { id: 'major', label: 'Major', points: 20, description: 'A large shipped change (L): a big piece of work.' },
].map(Object.freeze));

const deepFreeze = (value) => {
  if (value && typeof value === 'object') { Object.values(value).forEach(deepFreeze); Object.freeze(value); }
  return value;
};

// The live values. Players come from the players table (lane is only a label; scoring ignores it):
//   { id, name, email, lane, userId, identities }
export let RULES = DEFAULT_RULES;
export let IMPACT_TIERS = DEFAULT_IMPACT_TIERS;
export let PLAYERS = Object.freeze([]);

// The previous model's parameters (the slip, the pull toward a hidden level and its form) and the deal cooldown, which
// per-document dedup replaced. A stored setting may still carry them; they mean nothing now, so they are dropped rather
// than shown or validated.
export const RETIRED_RULES = Object.freeze(['margin', 'mmrDailyCap', 'targetScale', 'formSpan', 'formMin', 'formMax', 'dealCooldownDays']);
const withoutRetired = (rules) => Object.fromEntries(Object.entries(rules ?? {}).filter(([k]) => !RETIRED_RULES.includes(k)));

export function setRules(rules = DEFAULT_RULES, tiers = DEFAULT_IMPACT_TIERS) {
  RULES = deepFreeze(structuredClone({ ...DEFAULT_RULES, ...withoutRetired(rules) }));
  IMPACT_TIERS = deepFreeze(structuredClone(tiers));
}
export function setPlayers(list) {
  PLAYERS = deepFreeze(list.map((p) => ({ id: p.id, name: p.name, email: p.email ? String(p.email).toLowerCase() : null, lane: p.lane ?? null, userId: p.userId ?? null, identities: p.identities ?? {} })));
}
// A short hash of the live rules: the board tag records which ruleset scored it.
export const rulesVersion = () => createHash('sha256').update(JSON.stringify({ RULES, IMPACT_TIERS })).digest('hex').slice(0, 12);

// Who outreach with no other owner belongs to: the first player whose lane is outreach, else the first player.
export const outreachOwner = () => (PLAYERS.find((p) => p.lane === 'outreach') ?? PLAYERS[0])?.id ?? null;

// The size bucket a PR card shows for the points its tier carries; the ledger always carries the tier's actual points.
export const impactSize = (points) => points >= RULES.sizes.L ? 'L' : points >= RULES.sizes.M ? 'M' : points > 0 ? 'S' : 'none';

// Validation of the two settings.
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const numbersIn = (obj, keys) => keys.every((k) => isNum(obj?.[k]) && obj[k] >= 0);
export function checkRules(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return 'must be an object';
  const scalars = ['dealBankMinUsd', 'scale', 'par', 'mmrHalfLife', 'mmrWeight', 'placement', 'raid', 'target', 'demotionBuffer'];
  const bad = scalars.find((k) => !isNum(v[k]) || v[k] < 0);
  if (bad) return `${bad} must be a number of at least 0`;
  if (v.par <= 0 || v.mmrHalfLife <= 0) return 'par and mmrHalfLife must be above 0';
  if (!numbersIn(v.sizes, ['none', 'S', 'M', 'L'])) return 'sizes must give points for none, S, M and L';
  if (!numbersIn(v.outreach, ['outreach', 'reply', 'meeting', 'qualified', 'deal'])) return 'outreach must give points for every stage';
  if (!numbersIn(v.attendance, ['graceMinutes', 'late', 'absent'])) return 'attendance must give graceMinutes, late and absent';
  if (!numbersIn(v.social, ['dailyCap', 'post', 'substantial'])) return 'social must give dailyCap, post and substantial';
  const n = v.normalize;
  if (!n || typeof n !== 'object' || Array.isArray(n) || typeof n.enabled !== 'boolean') return 'normalize must give enabled (true or false), windowDays and minActiveDays';
  if (!Number.isInteger(n.windowDays) || n.windowDays < 1 || n.windowDays > 365) return 'normalize windowDays must be a whole number of days from 1 to 365';
  if (!Number.isInteger(n.minActiveDays) || n.minActiveDays < 1) return 'normalize minActiveDays must be a whole number of at least 1';
  if (!Array.isArray(v.bands) || !v.bands.length || !v.bands.every(isNum) || v.bands.some((b, i) => i && b <= v.bands[i - 1])) return 'bands must be increasing numbers';
  if (!Array.isArray(v.ranks) || v.ranks.length !== v.bands.length + 1 || !v.ranks.every((r) => typeof r === 'string' && r.trim() && r.length <= 40)) return 'ranks must name one more rank than there are bands';
  return null;
}
export function checkTiers(v) {
  if (!Array.isArray(v) || !v.length || v.length > 20) return 'must be a list of 1 to 20 tiers';
  const ids = new Set();
  for (const t of v) {
    if (!t || typeof t !== 'object') return 'every tier must be an object';
    if (typeof t.id !== 'string' || !/^[a-z][a-z0-9_]{0,31}$/.test(t.id) || ids.has(t.id)) return 'every tier needs a unique id (a-z, 0-9, _)';
    ids.add(t.id);
    if (typeof t.label !== 'string' || !t.label.trim() || t.label.length > 40) return 'every tier needs a label';
    if (!isNum(t.points) || t.points < 0) return 'every tier needs points of at least 0';
    if (typeof t.description !== 'string' || t.description.length > 1000) return 'every tier needs a description';
  }
  return ids.has('none') ? null : "one tier must have the id 'none'";
}

registerSettings({
  'rules.scoring': { default: DEFAULT_RULES, validate: checkRules, label: 'Scoring and ladder rules' },
  'rules.tiers': { default: DEFAULT_IMPACT_TIERS, validate: checkTiers, label: 'Impact tiers (given to the scorer)' },
});
