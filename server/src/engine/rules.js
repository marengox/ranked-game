// Every number a season can argue about. The defaults are below; a company changes them through the versioned settings
// 'rules.scoring' and 'rules.tiers' (registered here, edited in the admin, audited). The engine reads the live values
// through the exported bindings RULES, IMPACT_TIERS and PLAYERS, which loadEngine() (engine/config.js) refreshes from
// Postgres: importers see the new values at once because ES module bindings are live.
import { createHash } from 'node:crypto';
import { registerSettings } from '../core/settings.js';

export const DEFAULT_RULES = Object.freeze({
  sizes: Object.freeze({ none: 0, S: 1, M: 3, L: 8 }),
  // Shipped to a customer doubles the PR: the bonus equals the PR's size points.
  attendance: Object.freeze({ graceMinutes: 3, late: 3, absent: 10 }),
  social: Object.freeze({ dailyCap: 2, post: 3, launch: 5, substantial: 8 }),
  // The points table for pipeline stages: the judge only classifies a stage (valid or not), and a valid one scores these
  // points, read when its award is settled, so an edit never reprices past awards.
  outreach: Object.freeze({ outreach: 1, reply: 3, meeting: 8, qualified: 15, deal: 40 }),
  dealCooldownDays: 30,
  dealBankMinUsd: 1000,
  // F + MMR. Every scored work event adds LP at once, never negative, with diminishing returns inside a game day (from
  // the week-close time to the same time the next day, weekends included):
  //   gain = form × scale × [ln(1 + todayAfter ÷ par) − ln(1 + todayBefore ÷ par)]
  // par is the points a normal day is worth: one number for everyone, any kind of work.
  // Each player has a hidden MMR: the mean of their first `placement` days, then an exponential moving average of the
  // daily points with a half-life of `mmrHalfLife` days (quiet days are 0; single-day spikes are capped at `mmrDailyCap`
  // when feeding MMR), carried across seasons and never reset.
  //   rank target = targetScale × ln(1 + MMR ÷ par)
  //   form = clamp(1 + (target − LP) ÷ formSpan, formMin, formMax)
  // LP also slips continuously through each day at the rate
  //   slip per day = scale × ln(1 + margin × MMR ÷ par)
  // (none during placement). LP starts each season at 0 and never goes below 0; MMR, target and form are never shown.
  scale: 20,
  margin: 0.85,
  par: 15,
  mmrHalfLife: 14,
  mmrDailyCap: 30,
  targetScale: 160,
  formSpan: 80,
  formMin: 0.5,
  formMax: 2,
  // A player's first days ever: they set the starting MMR, and LP does not slip.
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
  { id: 'minimal', label: 'Minimal', points: 1, description: 'A small shipped change (S), outbound outreach, or an outside reply.' },
  { id: 'small', label: 'Small', points: 3, description: 'A medium shipped change (M) or relevant personal social post.' },
  { id: 'moderate', label: 'Moderate', points: 5, description: 'An attended or completed outside meeting, or substantial launch post.' },
  { id: 'significant', label: 'Significant', points: 8, description: 'A large shipped change (L) or major evidenced launch/demo.' },
  { id: 'major', label: 'Major', points: 15, description: 'A qualified opportunity or signed NDA.' },
  { id: 'exceptional', label: 'Exceptional', points: 50, description: 'A signed deal.' },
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

export function setRules(rules = DEFAULT_RULES, tiers = DEFAULT_IMPACT_TIERS) {
  RULES = deepFreeze(structuredClone({ ...DEFAULT_RULES, ...rules }));
  IMPACT_TIERS = deepFreeze(structuredClone(tiers));
}
export function setPlayers(list) {
  PLAYERS = deepFreeze(list.map((p) => ({ id: p.id, name: p.name, email: p.email ? String(p.email).toLowerCase() : null, lane: p.lane ?? null, userId: p.userId ?? null, identities: p.identities ?? {} })));
}
// A short hash of the live rules: the board tag records which ruleset scored it.
export const rulesVersion = () => createHash('sha256').update(JSON.stringify({ RULES, IMPACT_TIERS })).digest('hex').slice(0, 12);

// Who outreach with no other owner belongs to: the first player whose lane is outreach, else the first player.
export const outreachOwner = () => (PLAYERS.find((p) => p.lane === 'outreach') ?? PLAYERS[0])?.id ?? null;

// Legacy display buckets only; the ledger always carries the tier's actual points.
export const impactSize = (points) => points >= 8 ? 'L' : points >= 2 ? 'M' : points >= 1 ? 'S' : 'none';

// Validation of the two settings.
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const numbersIn = (obj, keys) => keys.every((k) => isNum(obj?.[k]) && obj[k] >= 0);
export function checkRules(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return 'must be an object';
  const scalars = ['dealCooldownDays', 'dealBankMinUsd', 'scale', 'margin', 'par', 'mmrHalfLife', 'mmrDailyCap', 'targetScale', 'formSpan', 'formMin', 'formMax', 'placement', 'raid', 'target', 'demotionBuffer'];
  const bad = scalars.find((k) => !isNum(v[k]) || v[k] < 0);
  if (bad) return `${bad} must be a number of at least 0`;
  if (v.par <= 0 || v.mmrHalfLife <= 0 || v.formSpan <= 0) return 'par, mmrHalfLife and formSpan must be above 0';
  if (v.formMin > v.formMax) return 'formMin must not exceed formMax';
  if (!numbersIn(v.sizes, ['none', 'S', 'M', 'L'])) return 'sizes must give points for none, S, M and L';
  if (!numbersIn(v.outreach, ['outreach', 'reply', 'meeting', 'qualified', 'deal'])) return 'outreach must give points for every stage';
  if (!numbersIn(v.attendance, ['graceMinutes', 'late', 'absent'])) return 'attendance must give graceMinutes, late and absent';
  if (!numbersIn(v.social, ['dailyCap', 'post', 'launch', 'substantial'])) return 'social must give dailyCap, post, launch and substantial';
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
