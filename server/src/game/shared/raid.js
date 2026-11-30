// The raid boss's health, from the month's Dashboard goals. One pure function, used by derive (the HUD and the scene),
// the rewards (the boss drop, browser and server alike) and the boss panel, so the mechanic lives in one place and is
// easy to replace (docs/ranked-game.md "Raid boss mechanics: later").
//
// Each calendar month has one themed boss (src/game/world.js). That month's Dashboard goals are what it fights:
//   - a goal is beaten when the server says so (state 'beaten': its number got there, an "at most" goal held once the
//     month is over, or someone marked it hit), or, client-side, when its status is 'hit' or it carries a hitWeek;
//   - a measured "at least" goal's progress is value / target, clamped to 0..1;
//   - a measured "at most" goal is only decided when the month is over: until then it is AT_MOST_HOLDING while the number
//     is within the target, and target / value once it is over it;
//   - an unmeasured goal is 0 until it is beaten, then 1.
// HP = 1 - the mean progress over the month's goals. The boss is defeated when every goal is beaten. A month with no
// goals has no fight: the boss is idle (hp null).
//
// The voxel bosses have four states, by hearts left (src/scene): 3 full strength, 2 hurt, 1 nearly down, 0 defeated.
// They map from HP: above 2/3 is 3, above 1/3 is 2, anything above 0 that is not defeated is 1, defeated is 0. An idle
// boss stands at full strength.

export const AT_MOST_HOLDING = 0.9;
export const STATE_THRESHOLDS = Object.freeze([2 / 3, 1 / 3]); // hp above [0] = 3 hearts, above [1] = 2, else 1
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const num = (x) => (x === null || x === undefined || x === '' ? null : Number.isFinite(Number(x)) ? Number(x) : null);

// One goal: { progress 0..1, beaten, measured }.
export function goalProgress(goal, { over = false } = {}) {
  const value = num(goal.value), target = num(goal.target);
  const measured = Boolean(goal.metric) && target !== null;
  const met = measured && value !== null && (goal.direction === 'at_most' ? over && value <= target : value >= target);
  const beaten = goal.state === 'beaten' || Boolean(goal.hitWeek) || goal.status === 'hit' || met;
  if (beaten) return { progress: 1, beaten: true, measured };
  if (!measured || value === null) return { progress: 0, beaten: false, measured };
  if (goal.direction === 'at_most') return { progress: value <= target ? (over ? 1 : AT_MOST_HOLDING) : value > 0 ? clamp01(target / value) : 0, beaten: false, measured };
  return { progress: target > 0 ? clamp01(value / target) : 0, beaten: false, measured };
}

// Hearts left (the voxel state) for an HP.
export const heartsLeft = (hp, { beaten = false, idle = false } = {}) => (beaten ? 0 : idle || hp === null ? 3 : hp > STATE_THRESHOLDS[0] ? 3 : hp > STATE_THRESHOLDS[1] ? 2 : 1);

// bossHealth(goals, { over }) -> { idle, hp, progress, beaten, done, total, remaining, goals: [{ ...goal, progress, beaten, measured }] }
//   goals: a month's goals as the board sends them (src/ranked/raids.js monthGoals). over: the month has ended.
export function bossHealth(goals = [], { over = false } = {}) {
  const list = (goals ?? []).map((g) => ({ ...g, ...goalProgress(g, { over }) }));
  const total = list.length;
  if (!total) return { idle: true, hp: null, progress: 0, beaten: false, done: 0, total: 0, remaining: heartsLeft(null, { idle: true }), goals: [] };
  const progress = list.reduce((sum, g) => sum + g.progress, 0) / total;
  const done = list.filter((g) => g.beaten).length;
  const beaten = done === total;
  const hp = beaten ? 0 : Math.max(0, 1 - progress);
  return { idle: false, hp, progress: beaten ? 1 : progress, beaten, done, total, remaining: heartsLeft(hp, { beaten }), goals: list };
}

// The week the boss fell: the latest week any of its goals paid in. Without one (a goal marked hit that the sync has not
// paid yet, or a demo board), the month's last close once the month is over and closed, else the open week.
export function bossWinWeek(entry, board) {
  const weeks = (entry.goals ?? []).map((g) => g.hitWeek).filter(Boolean).sort();
  if (weeks.length === (entry.goals ?? []).length && weeks.length) return weeks.at(-1);
  const monthEnd = lastFridayOfMonth(entry.month);
  if (monthEnd && board.lastClosed && monthEnd <= board.lastClosed) return weeks.at(-1) && weeks.at(-1) > monthEnd ? weeks.at(-1) : monthEnd;
  return board.openWeek ?? board.lastClosed ?? weeks.at(-1) ?? null;
}

function lastFridayOfMonth(month) {
  if (!month) return null;
  const [y, m] = String(month).split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0));
  const back = (last.getUTCDay() + 2) % 7;
  return new Date(last.getTime() - back * 86_400_000).toISOString().slice(0, 10);
}
