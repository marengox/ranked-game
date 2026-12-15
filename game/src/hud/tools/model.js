// What the in-game tools show. Pure (no DOM), runs in node. Everything is read from the server's own payloads
// (GET api/board, api/players/<id>/week). The tools are read only. Points never show: only LP (an item's LP is its scored event's).
import { gameZone } from '../../data/zone.js';
import { matchDays, f1 as lpF1, signed as lpSigned } from '../../data/lp-events.js';
export { matchDays };
export const STAGES = Object.freeze([['outreach', 'Outreach'], ['reply', 'Replies'], ['meeting', 'Meetings'], ['qualified', 'Qualified'], ['deal', 'Deals']]);
export const SOURCES = Object.freeze({ gmail: 'Email', calendar: 'Calendar', claim: 'Claim', signed: 'Signed doc', drive: 'Customers drive', linkedin: 'LinkedIn', x: 'X', twitter: 'X', meet: 'Google Meet' });
export const SIZE_NAMES = Object.freeze({ S: 'Small', M: 'Medium', L: 'Large' });
export const TABS = Object.freeze([['weeks', 'DAILY LP'], ['history', 'MATCH HISTORY'], ['work', 'WORK']]);

export const rn = Math.round;
export const f1 = lpF1;
export const safeUrl = (url) => (/^https?:\/\//.test(url ?? '') ? url : null);
export const playerOf = (board, id) => board?.players?.find((p) => p.id === id) ?? null;

// ---- weeks ----
// Newest first: the open week, then every closed week of the season.
export const weekOptions = (player, board) => [board.openWeek, ...player.weeks.map((w) => w.week).reverse()];
export const weekRow = (player, week) => player.weeks.find((w) => w.week === week) ?? null;
export const weekLabel = (player, board, week) => (week === board.openWeek ? 'This week' : `Week ${weekRow(player, week)?.label ?? '?'}`);
export const dayMonth = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
export function stepWeek(player, board, week, direction) {
  const options = weekOptions(player, board), i = options.indexOf(week);
  return options[Math.max(0, Math.min(options.length - 1, (i < 0 ? 0 : i) + direction))];
}
export const bandName = (board, w) => board.rules.ranks[Math.min(w.band ?? 0, board.rules.ranks.length - 1)];
export const signed = lpSigned;
// An LP figure for a list cell: +6.7, or a dash when there is none.
export const lpCell = (x) => (x === null || x === undefined || !Number.isFinite(Number(x)) ? '–' : signed(x));
// The LP an item of the WORK list earned: its own `lp` when the server sends one, else the player's event with the same ref (the board's recent events), else null.
export function lpOfItem(player, item) {
  if (Number.isFinite(item.lp)) return item.lp;
  const ref = item.ref ?? (item.kind === 'pr' ? `${item.repo}#${item.number}` : isOutreachItem(item) ? `${item.prospect}:${item.stage}` : null);
  if (ref === null) return null;
  const e = (player.events ?? []).find((x) => x.ref === ref && (!x.kind || x.kind === item.kind));
  return e && Number.isFinite(Number(e.lp)) ? Number(e.lp) : null;
}
export const sumLp = (list) => { const known = list.filter((x) => x !== null); return known.length ? known.reduce((a, b) => a + b, 0) : null; };
import { weekOfDay } from '../../game/week.js';
export { weekOfDay };

// What LP did over a week: the LP from task lines, the teammates' progress lines, attendance penalties, the close lines and the net, from the player's day rows (null parts on a board without lines).
export function weekLp(player, board, week) {
  const days = (player.days ?? []).filter((d) => weekOfDay(d.day, board) === week);
  const part = (key) => (days.some((d) => Number.isFinite(d[key])) ? days.reduce((s, d) => s + (d[key] ?? 0), 0) : null);
  const net = days.length ? days.reduce((s, d) => s + (Number.isFinite(d.change) ? d.change : (d.delta ?? 0) + (d.raid ?? 0)), 0) : null; // delta + raid
  return { gain: part('gain'), drift: part('drift') ?? 0, penalty: part('penalty') ?? 0, close: part('close'), raid: part('raid') ?? 0, net };
}

// What a week was: what LP did over it (tasks, the close lines, net) and the LP it closed on.
export function weekSummary(player, board, week) {
  const row = weekRow(player, week), w = weekLp(player, board, week);
  const parts = w.gain === null ? [] : [`${signed(w.gain)} from tasks`, ...(Math.abs(w.drift) >= 0.05 ? [`${signed(w.drift)} from teammates' progress`] : []), ...(Math.abs(w.close ?? 0) >= 0.005 ? [`${signed(w.close)} at the close`] : []), ...(w.penalty < 0 ? [`${signed(w.penalty)} penalties`] : []), ...(w.raid > 0 ? [`raid +${f1(w.raid)}`] : [])];
  const text = w.net === null ? (week === board.openWeek ? 'LP moves all day, as you work.' : '') : `${parts.length ? `${parts.join(' · ')} · ` : ''}net ${signed(w.net)}${week === board.openWeek ? ' so far' : ''}`;
  return { text, value: `${rn(row ? row.lp : player.rating)} LP` };
}

// ---- a week's work: any player can do every kind ----
// Keep new/unknown event kinds out of the PR table. Legacy PR adjustments and outreach reversals stay with their work.
export const isOutreachItem = (i) => i?.prospect != null || i?.kind === 'outreach' || i?.kind === 'outreach-reversal';
export const WORK_KINDS = Object.freeze([['pr', 'PULL REQUESTS'], ['outreach', 'OUTREACH'], ['social', 'SOCIAL'], ['attendance', 'ATTENDANCE']]);
const itemKind = (i) => {
  if (i.kind === 'social' || i.kind === 'attendance') return i.kind;
  if (isOutreachItem(i)) return 'outreach';
  return ['pr', 'ship', 'revert', 'override', 'correction'].includes(i.kind) ? 'pr' : null;
};
// A week's payload split by kind; `kinds` lists only populated kinds, in button order. Waiting rows are PRs.
export function splitWork(data) {
  const items = data?.items ?? [];
  const split = Object.fromEntries(WORK_KINDS.map(([id]) => [id, { items: items.filter((i) => itemKind(i) === id) }]));
  split.pr.waiting = data?.waiting ?? [];
  return { ...split, kinds: WORK_KINDS.map(([id]) => id).filter((id) => split[id].items.length || (id === 'pr' && split.pr.waiting.length)) };
}
// Honour an explicit kind even when empty; default to a kind with work, or PRs for an empty week.
export const workKind = (split, wanted) => (WORK_KINDS.some(([id]) => id === wanted) ? wanted : split.kinds[0] ?? 'pr');

// The company's own GitHub owner: the one most of the listed repos belong to (ties go to the first listed). Repos of that
// owner show their short name; other owners keep the full name, so labels are never ambiguous.
export function homeOrg(repos) {
  const counts = new Map();
  for (const repo of repos) { const owner = String(repo ?? '').split('/')[0]; if (owner && String(repo).includes('/')) counts.set(owner, (counts.get(owner) ?? 0) + 1); }
  let best = null;
  for (const [owner, n] of counts) if (!best || n > counts.get(best)) best = owner;
  return best;
}
export const repoLabel = (repo, home = null) => home && repo.startsWith(`${home}/`) ? repo.slice(home.length + 1) : repo;

// ---- a week's PRs, by repo ----
// { repo, items, waiting, points, sizes: { L, M, S }, prs, direct } sorted by points; items keep the server's order.
export function repoGroups(data) {
  const groups = new Map();
  const group = (repo) => groups.get(repo) ?? groups.set(repo, { repo, items: [], waiting: [], points: 0, sizes: { L: 0, M: 0, S: 0 }, prs: 0, direct: 0 }).get(repo);
  for (const i of data.items ?? []) {
    const g = group(i.repo ?? 'Other');
    g.items.push(i); g.points += i.points;
    if (i.kind === 'pr') { g.prs += 1; if (i.number < 0) g.direct += 1; if (g.sizes[i.type] !== undefined) g.sizes[i.type] += i.points; }
  }
  for (const p of data.waiting ?? []) group(p.repo).waiting.push(p);
  return [...groups.values()].sort((a, b) => b.points - a.points || a.repo.localeCompare(b.repo));
}
// What the week was made of, for the summary under the repo list: items and points per size, shipped, reverted, items with the judge.
export function weekBreakdown(data) {
  const sizes = { L: { n: 0, points: 0 }, M: { n: 0, points: 0 }, S: { n: 0, points: 0 } };
  let shipped = 0, reverted = 0;
  for (const i of data.items ?? []) {
    if (i.kind !== 'pr') continue; // a ship bonus is not another piece of work
    if (sizes[i.type]) { sizes[i.type].n += 1; sizes[i.type].points += i.points; }
    if (i.reverted) reverted += 1; else if (i.shipConfirmed) shipped += 1;
  }
  return { sizes, shipped, reverted, waiting: (data.waiting ?? []).length };
}
export const repoWhat = (g) => [g.prs - g.direct ? `${g.prs - g.direct} PR${g.prs - g.direct === 1 ? '' : 's'}` : '', g.direct ? `${g.direct} from direct commits` : '', g.waiting.length ? `${g.waiting.length} with the judge` : ''].filter(Boolean).join(' · ');

// The original and its reversal stay in the work list, but neither counts as a win.
export const countedOutreach = (item) => item.points >= 0 && item.status !== 'rejected';
export function weekStages(items) {
  const out = Object.fromEntries(STAGES.map(([stage]) => [stage, { n: 0, points: 0 }]));
  for (const i of items ?? []) if (out[i.stage]) { if (countedOutreach(i)) out[i.stage].n += 1; out[i.stage].points += i.points; }
  return out;
}

// ---- a player's outreach season ----
export function stageTotals(player) {
  const totals = Object.fromEntries(STAGES.map(([stage]) => [stage, { n: 0, points: 0 }]));
  for (const week of Object.values(player.stages ?? {})) for (const [stage, v] of Object.entries(week)) if (totals[stage]) { totals[stage].n += v.n; totals[stage].points += v.points; }
  return totals;
}
// One column per week of the season: played weeks, then the open one, then the weeks still to come.
export function heatColumns(player, board) {
  const played = [...player.weeks.map((w) => ({ week: w.week, label: w.label, lp: String(rn(w.lp)) })), { week: board.openWeek, label: player.weeks.length + 1, lp: String(rn(player.rating)), open: true }];
  return Array.from({ length: board.season.totalWeeks }, (_, i) => played[i] ?? { label: i + 1, future: true });
}
export const stageCount = (player, week, stage) => player.stages?.[week]?.[stage]?.n ?? 0;
export function heatLevel(n, max) { return n ? 0.18 + 0.82 * (n / Math.max(1, max)) : 0; }

// ---- names and dates ----
export const personOf = (email) => String(email ?? '').split('@')[0].replace(/^./, (c) => c.toUpperCase());
// The date in the company's zone (src/data/zone.js).
export const whenPT = (iso) => (iso ? new Date(iso).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: gameZone() }) : '');
