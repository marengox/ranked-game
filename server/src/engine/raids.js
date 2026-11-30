// The raid bosses: every monthly goal (the goals table) is one, and the whole team fights it.
// Goals are written by an admin or by a goals provider (a connector: { goals(month), numbers(month) }). With a provider,
// the judge reads a goal once and names the month number that measures it, if any. A measured goal is beaten when the
// number gets there (an "at most" goal only once the month is over); any goal is beaten when it is marked hit. Each win
// pays every player once.
import { ledgerWeek, monthOf } from './weeks.js';
import { defaultModelCall as modelCall, parallel, withClaim } from './judge-work.js';

const monthNumber = (month) => { const [y, m] = month.split('-').map(Number); return y * 12 + (m - 1); };
const fromNumber = (n) => `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}-01`;
export const addMonths = (month, n) => fromNumber(monthNumber(month) + n);

// row: a raid_goals row. over: the month has ended.
export function goalMet(row, { over = false } = {}) {
  if (!row.metric || row.value === null || row.value === undefined || row.target === null) return false;
  return row.direction === 'at_most' ? over && row.value <= row.target : row.value >= row.target;
}
export const goalBeaten = (row, opts) => Boolean(row.hit_week) || row.status === 'hit' || goalMet(row, opts);

// The goals a month shows: the present ones, plus any that already paid and were removed.
export function monthGoals(rows, month, { over = false } = {}) {
  return rows.filter((r) => r.month === month && (r.present || r.hit_week)).map((r) => {
    const beaten = goalBeaten(r, { over });
    return {
      goal: r.goal, status: r.status, metric: r.metric, target: r.target, direction: r.direction, value: r.value,
      reason: r.reason, judged: Boolean(r.judged_at), hitWeek: r.hit_week, state: beaten ? 'beaten' : over ? 'escaped' : 'live',
    };
  });
}

// Every month of a season with its raid bosses. current: the month now, as YYYY-MM-01.
export function seasonRaids({ seasonInfo, rows, current, daysLeft }) {
  const list = [];
  for (let month = `${seasonInfo.start.slice(0, 7)}-01`; month <= seasonInfo.end; month = addMonths(month, 1)) {
    const upcoming = month > current;
    const goals = upcoming ? [] : monthGoals(rows, month, { over: month < current });
    const beaten = goals.filter((g) => g.state === 'beaten').length;
    const state = upcoming ? 'upcoming' : !goals.length ? 'none' : month === current ? 'live' : 'done';
    list.push({ month, state, goals, beaten, total: goals.length, daysLeft: month === current ? daysLeft : null });
  }
  return list;
}

// Each pass: with a provider, copy this month's and last month's goals in, let the judge read any new goal and store
// each measured goal's number; then pay any goal beaten since the last pass in the open week.
export async function runRaid({ store, now, company = null, judge = null, log = () => {} }) {
  const at = new Date(now);
  const { month } = monthOf(at);
  const months = [addMonths(month, -1), month];
  if (company) for (const m of months) {
    const seen = new Set();
    const goals = (await company.goals(m.slice(0, 7))).map((g) => ({ text: String(g.text ?? '').trim(), status: g.status }))
      .filter((g) => g.text && !seen.has(g.text) && seen.add(g.text));
    await store.syncRaidGoals(m, goals);
  }
  let judged = 0, waiting, waitingCount = 0;
  if (judge && company) {
    await parallel(await store.unjudgedGoals(null), async (g) => {
      try {
        await modelCall(() => withClaim(store, 'goal', `${g.month}:${g.goal}`, async () => {
          await store.ruleGoal(g.month, g.goal, await judge.readGoal({ goal: g.goal, month: g.month.slice(0, 7) }));
          judged += 1;
        }));
      } catch (error) {
        if (error.transient) { waiting = error.message; waitingCount += 1; return; }
        log('ranked_goal_judge_failed', { error: error.message });
        await store.recordGoalFailure(g.month, g.goal, error.message.slice(0, 500));
      }
    });
  }
  const rows = await store.listRaidGoals();
  const hits = [];
  for (const m of months) {
    const live = rows.filter((r) => r.month === m && r.present);
    if (!live.length) continue;
    const numbers = company && live.some((r) => r.metric) ? (await company.numbers(m.slice(0, 7))) ?? {} : null;
    for (const row of live) {
      // Without a provider the stored value (set by an admin) is the number.
      const value = !numbers ? row.value : row.metric ? numbers[row.metric] ?? null : null;
      if (row.metric && value !== row.value) await store.setGoalValue(m, row.goal, value);
      if (row.hit_week || !goalBeaten({ ...row, value }, { over: m < month })) continue;
      await store.markGoalHit(m, row.goal, ledgerWeek(at, at));
      hits.push(row.goal);
    }
  }
  return { judged, hits, ...(waitingCount ? { waiting, waitingCount } : {}) };
}
