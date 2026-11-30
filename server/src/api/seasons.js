// Admin API: seasons and the monthly goals (raid bosses). Validation follows the engine's calendar (engine/weeks.js):
// seasons never overlap, each holds at least one weekly close, and a season that has started keeps its start date;
// goals belong to a month inside a season.
import { HttpError } from '../http/util.js';
import { ValidationError } from '../core/settings.js';
import { audit } from '../core/audit.js';
import { loadEngine } from '../engine/config.js';
import { Store } from '../engine/store.js';
import { GOAL_METRICS } from '../engine/judge.js';
import { calendar, closeInstant, ledgerWeek, monthOf, seasonOf, seasonWeeks, weekOf } from '../engine/weeks.js';

export const THEMES = ['haunted', 'glacier', 'meadow', 'volcano'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-\d{2}$/;
const METRIC = /^[a-z][a-z0-9_]{0,39}$/;
const MAX_GOALS = 12;
const validDate = (v) => typeof v === 'string' && DATE.test(v) && new Date(`${v}T00:00:00Z`).toISOString?.().startsWith(v);
const isDate = (v) => { try { return validDate(v); } catch { return false; } };
const daysApart = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
const lastDay = (month) => { const [y, m] = month.split('-').map(Number); return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`; };

// The company's local date now.
export function today(now = new Date()) {
  const p = Object.fromEntries(calendar().fmt.formatToParts(now).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

async function readSeasonRows(q) {
  return (await q.query('SELECT id, name, starts_on::text AS start, ends_on::text AS end, theme FROM seasons ORDER BY starts_on')).rows;
}

export async function seasonsState(db, now = new Date()) {
  await loadEngine(db);
  const date = today(now);
  const openWeek = weekOf(now);
  const rows = await readSeasonRows(db);
  const seasons = rows.map((s, i) => {
    const weeks = seasonWeeks(s);
    return {
      id: s.id, number: i + 1, name: s.name, start: s.start, end: s.end, theme: s.theme,
      weeks: weeks.length, firstClose: weeks[0] ?? null, lastClose: weeks.at(-1) ?? null,
      state: s.end < date ? 'past' : s.start <= date ? 'current' : 'upcoming',
    };
  });
  const goals = (await new Store(db).listRaidGoals()).map((g) => ({
    month: g.month.slice(0, 7), title: g.goal, position: g.position, present: g.present, status: g.status, metric: g.metric,
    target: g.target, direction: g.direction, value: g.value, reason: g.reason, hitWeek: g.hit_week,
  }));
  const current = seasonOf(openWeek);
  const cal = calendar();
  return {
    seasons, goals, themes: THEMES, metrics: GOAL_METRICS,
    calendar: {
      timezone: cal.timezone, weekClose: cal.weekClose, today: date, openWeek, month: monthOf(now).month.slice(0, 7),
      closesAt: closeInstant(openWeek).toISOString(),
      currentSeason: current ? { number: current.number, name: current.name, start: current.start, end: current.end, automatic: current.number > rows.length } : null,
    },
  };
}

function checkSeason(input, { partial = false } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ValidationError({ season: 'must be an object' });
  const errors = {}, out = {};
  const has = (k) => input[k] !== undefined;
  if (!partial || has('name')) {
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    if (!name || name.length > 80) errors.name = 'must be 1 to 80 characters'; else out.name = name;
  }
  for (const k of ['start', 'end']) {
    if (!partial || has(k)) { if (!isDate(input[k])) errors[k] = 'must be a date (YYYY-MM-DD)'; else out[k] = input[k]; }
  }
  if (has('theme')) {
    if (input.theme !== null && input.theme !== '' && !THEMES.includes(input.theme)) errors.theme = `must be one of ${THEMES.join(', ')} or empty`;
    else out.theme = input.theme || null;
  }
  if (Object.keys(errors).length) throw new ValidationError(errors);
  return out;
}

// The calendar rules for a season's dates, against the others.
function checkDates(next, others) {
  if (next.end < next.start) throw new ValidationError({ end: 'must not be before the start' });
  if (daysApart(next.start, next.end) > 400) throw new ValidationError({ end: 'a season lasts at most about a year' });
  if (!seasonWeeks(next).length) throw new ValidationError({ end: `the season must include at least one weekly close (${calendar().weekClose.day} ${calendar().weekClose.time})` });
  const clash = others.find((o) => next.start <= o.end && o.start <= next.end);
  if (clash) throw new ValidationError({ start: `overlaps ${clash.name} (${clash.start} to ${clash.end})` });
}

export async function addSeason(db, input, actor, now = new Date()) {
  const fields = checkSeason(input);
  await loadEngine(db);
  return db.tx(async (t) => {
    checkDates(fields, await readSeasonRows(t));
    const { rows } = await t.query('INSERT INTO seasons (name, starts_on, ends_on, theme) VALUES ($1, $2, $3, $4) RETURNING id', [fields.name, fields.start, fields.end, fields.theme ?? null]);
    await audit(t, actor, 'season.create', fields.name, { start: fields.start, end: fields.end, theme: fields.theme ?? null, startedAlready: fields.start <= today(now) });
    return rows[0].id;
  });
}

export async function updateSeason(db, id, input, actor, now = new Date()) {
  const fields = checkSeason(input, { partial: true });
  await loadEngine(db);
  const date = today(now);
  await db.tx(async (t) => {
    const all = await readSeasonRows(t);
    const before = all.find((s) => s.id === Number(id));
    if (!before) throw new HttpError(404, 'not_found', 'No such season');
    const next = { ...before, ...fields };
    if (before.end < date && (next.start !== before.start || next.end !== before.end)) throw new ValidationError({ end: 'a season that is over keeps its dates' });
    if (before.start <= date && next.start !== before.start) throw new ValidationError({ start: 'a season that has started keeps its start date' });
    if (before.start <= date && next.end < date) throw new ValidationError({ end: 'a running season cannot end in the past' });
    checkDates(next, all.filter((s) => s.id !== before.id));
    await t.query('UPDATE seasons SET name = $2, starts_on = $3, ends_on = $4, theme = $5 WHERE id = $1', [before.id, next.name, next.start, next.end, next.theme ?? null]);
    const changed = Object.fromEntries(['name', 'start', 'end', 'theme'].filter((k) => (before[k] ?? null) !== (next[k] ?? null)).map((k) => [k, { from: before[k] ?? null, to: next[k] ?? null }]));
    if (Object.keys(changed).length) await audit(t, actor, 'season.update', next.name, changed);
  });
}

export async function removeSeason(db, id, actor, now = new Date()) {
  await loadEngine(db);
  await db.tx(async (t) => {
    const before = (await readSeasonRows(t)).find((s) => s.id === Number(id));
    if (!before) throw new HttpError(404, 'not_found', 'No such season');
    if (before.start <= today(now)) throw new ValidationError({ season: 'a season that has started cannot be deleted; its standings are history' });
    await t.query('DELETE FROM seasons WHERE id = $1', [before.id]);
    await audit(t, actor, 'season.delete', before.name, { start: before.start, end: before.end });
  });
}

// Goals.
function checkMonth(month) {
  if (typeof month !== 'string' || !MONTH.test(month) || Number(month.slice(5)) < 1 || Number(month.slice(5)) > 12) throw new ValidationError({ month: 'must be a month (YYYY-MM)' });
  if (!seasonOf(`${month}-01`) && !seasonOf(lastDay(month))) throw new ValidationError({ month: 'is not in any season; add a season that covers it first' });
  return `${month}-01`;
}
function checkGoal(input, { partial = false } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ValidationError({ goal: 'must be an object' });
  const errors = {}, out = {};
  const has = (k) => input[k] !== undefined;
  if (!partial || has('title')) {
    const title = typeof input.title === 'string' ? input.title.trim() : '';
    if (!title || title.length > 300) errors.title = 'must be 1 to 300 characters'; else out.title = title;
  }
  if (has('metric')) {
    if (input.metric === null || input.metric === '') out.metric = null;
    else if (typeof input.metric !== 'string' || !METRIC.test(input.metric)) errors.metric = 'must be a short id (a-z, 0-9, _) or empty';
    else out.metric = input.metric;
  }
  for (const k of ['target', 'value']) {
    if (!has(k)) continue;
    if (input[k] === null || input[k] === '') out[k] = null;
    else if (typeof input[k] !== 'number' || !Number.isFinite(input[k])) errors[k] = 'must be a number or empty';
    else out[k] = input[k];
  }
  if (has('direction')) {
    if (input.direction === null || input.direction === '') out.direction = null;
    else if (!['at_least', 'at_most'].includes(input.direction)) errors.direction = 'must be at_least or at_most';
    else out.direction = input.direction;
  }
  if (Object.keys(errors).length) throw new ValidationError(errors);
  return out;
}
// A measured goal needs a target; a target needs a metric.
function checkMeasure(g) {
  if (g.metric && (g.target === null || g.target === undefined)) throw new ValidationError({ target: 'a goal with a metric needs a target' });
  if (!g.metric && g.target !== null && g.target !== undefined) throw new ValidationError({ metric: 'name the metric the target is for' });
}
const goalRow = async (t, month, title) => (await t.query(
  'SELECT month::text AS month, title, present, status, metric, target::float8 AS target, direction, value::float8 AS value, hit_week::text AS hit_week FROM goals WHERE month = $1 AND title = $2 FOR UPDATE', [month, title])).rows[0];

export async function addGoal(db, input, actor) {
  const fields = checkGoal(input);
  await loadEngine(db);
  const month = checkMonth(input?.month);
  const goal = { metric: null, target: null, direction: null, value: null, ...fields };
  checkMeasure(goal);
  if (goal.metric && !goal.direction) goal.direction = 'at_least';
  await db.tx(async (t) => {
    const existing = await goalRow(t, month, goal.title);
    if (existing?.present) throw new ValidationError({ title: 'that month already has this goal' });
    const count = Number((await t.query('SELECT count(*) AS n FROM goals WHERE month = $1 AND present', [month])).rows[0].n);
    if (count >= MAX_GOALS) throw new ValidationError({ month: `a month has at most ${MAX_GOALS} goals` });
    const position = Number((await t.query('SELECT COALESCE(max(position) + 1, 0) AS next FROM goals WHERE month = $1', [month])).rows[0].next);
    await t.query(`INSERT INTO goals (month, title, position, present, status, metric, target, direction, value, reason, judged_at)
      VALUES ($1, $2, $3, true, 'open', $4, $5, $6, $7, $8, $9)
      ON CONFLICT (month, title) DO UPDATE SET present = true, position = EXCLUDED.position, metric = EXCLUDED.metric, target = EXCLUDED.target,
        direction = EXCLUDED.direction, value = EXCLUDED.value, reason = EXCLUDED.reason, judged_at = EXCLUDED.judged_at`,
    [month, goal.title, position, goal.metric, goal.target, goal.direction, goal.value, goal.metric ? 'Set by an admin' : null, goal.metric ? new Date().toISOString() : null]);
    await audit(t, actor, 'goal.create', `${month.slice(0, 7)} ${goal.title}`, { metric: goal.metric, target: goal.target, direction: goal.direction });
  });
}

export async function updateGoal(db, monthParam, title, input, actor) {
  const fields = checkGoal(input, { partial: true });
  await loadEngine(db);
  const month = checkMonth(monthParam);
  await db.tx(async (t) => {
    const before = await goalRow(t, month, title);
    if (!before || !before.present) throw new HttpError(404, 'not_found', 'No such goal');
    const next = { ...before, ...fields };
    checkMeasure(next);
    if (next.metric && !next.direction) next.direction = 'at_least';
    if (next.title !== before.title) {
      if (before.hit_week) throw new ValidationError({ title: 'a goal that already paid keeps its title' });
      if (await goalRow(t, month, next.title)) throw new ValidationError({ title: 'that month already has this goal' });
    }
    const measureChanged = ['metric', 'target', 'direction'].some((k) => (before[k] ?? null) !== (next[k] ?? null));
    await t.query(`UPDATE goals SET title = $3, metric = $4, target = $5, direction = $6, value = $7
        ${measureChanged ? ", reason = 'Set by an admin', judged_at = now(), judge_error = NULL" : ''}
      WHERE month = $1 AND title = $2`, [month, title, next.title, next.metric ?? null, next.target ?? null, next.direction ?? null, next.value ?? null]);
    const changed = Object.fromEntries(['title', 'metric', 'target', 'direction', 'value'].filter((k) => (before[k] ?? null) !== (next[k] ?? null)).map((k) => [k, { from: before[k] ?? null, to: next[k] ?? null }]));
    if (Object.keys(changed).length) await audit(t, actor, 'goal.update', `${month.slice(0, 7)} ${title}`, changed);
  });
}

// Marks a goal hit: it pays every player in the open week, once. Unmarking is only possible while that week is open.
export async function setGoalHit(db, monthParam, title, hit, actor, now = new Date()) {
  if (typeof hit !== 'boolean') throw new ValidationError({ hit: 'must be true or false' });
  await loadEngine(db);
  const month = checkMonth(monthParam);
  if (hit && month > monthOf(now).month) throw new ValidationError({ month: 'a goal of a month that has not begun cannot be hit yet' });
  await db.tx(async (t) => {
    const before = await goalRow(t, month, title);
    if (!before || !before.present) throw new HttpError(404, 'not_found', 'No such goal');
    if (hit) {
      if (before.hit_week) throw new HttpError(409, 'conflict', 'This goal is already beaten');
      const store = new Store(t, { now: () => now, inTx: true });
      await t.query("UPDATE goals SET status = 'hit' WHERE month = $1 AND title = $2", [month, title]);
      await store.markGoalHit(month, title, ledgerWeek(now, now));
      await audit(t, actor, 'goal.hit', `${month.slice(0, 7)} ${title}`, { week: ledgerWeek(now, now) });
    } else {
      if (before.hit_week && before.hit_week < weekOf(now)) throw new HttpError(409, 'conflict', 'The week this goal paid in has closed; the win stays');
      await t.query("UPDATE goals SET status = 'open', hit_week = NULL, hit_at = NULL WHERE month = $1 AND title = $2", [month, title]);
      await audit(t, actor, 'goal.unhit', `${month.slice(0, 7)} ${title}`, { week: before.hit_week });
    }
  });
}

// A goal that already paid stays (not present) so its win is kept; any other goal is deleted.
export async function removeGoal(db, monthParam, title, actor) {
  await loadEngine(db);
  const month = checkMonth(monthParam);
  await db.tx(async (t) => {
    const before = await goalRow(t, month, title);
    if (!before || !before.present) throw new HttpError(404, 'not_found', 'No such goal');
    if (before.hit_week) await t.query('UPDATE goals SET present = false WHERE month = $1 AND title = $2', [month, title]);
    else await t.query('DELETE FROM goals WHERE month = $1 AND title = $2', [month, title]);
    await audit(t, actor, 'goal.delete', `${month.slice(0, 7)} ${title}`, { kept: Boolean(before.hit_week) });
  });
}

const state = (ctx) => seasonsState(ctx.db);
export const seasonRoutes = [
  { method: 'GET', path: '/api/admin/seasons', auth: 'admin', handler: state },
  { method: 'POST', path: '/api/admin/seasons', auth: 'admin', async handler(ctx) { await addSeason(ctx.db, await ctx.body(), ctx.user); return state(ctx); } },
  { method: 'PATCH', path: '/api/admin/seasons/:id', auth: 'admin', async handler(ctx) { await updateSeason(ctx.db, ctx.params.id, await ctx.body(), ctx.user); return state(ctx); } },
  { method: 'DELETE', path: '/api/admin/seasons/:id', auth: 'admin', async handler(ctx) { await removeSeason(ctx.db, ctx.params.id, ctx.user); return state(ctx); } },
  { method: 'POST', path: '/api/admin/goals', auth: 'admin', async handler(ctx) { await addGoal(ctx.db, await ctx.body(), ctx.user); return state(ctx); } },
  { method: 'PATCH', path: '/api/admin/goals/:month/:title', auth: 'admin', async handler(ctx) { await updateGoal(ctx.db, ctx.params.month, ctx.params.title, await ctx.body(), ctx.user); return state(ctx); } },
  { method: 'DELETE', path: '/api/admin/goals/:month/:title', auth: 'admin', async handler(ctx) { await removeGoal(ctx.db, ctx.params.month, ctx.params.title, ctx.user); return state(ctx); } },
  {
    method: 'POST', path: '/api/admin/goals/:month/:title/hit', auth: 'admin',
    async handler(ctx) { await setGoalHit(ctx.db, ctx.params.month, ctx.params.title, (await ctx.body()).hit, ctx.user); return state(ctx); },
  },
];
