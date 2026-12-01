// Everything the HUD and the scene need, derived from the GET /play/api/board payload.
// Pure: no DOM, runs in node.
import { THEMES, themeOfDate, bossById, bossOfMonth } from '../game/world.js';
import { bossHealth } from '../game/raid.js';
import { lpPath } from './lp-events.js';
import { weekOfDay } from '../game/week.js';

export const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
export const SEASON_OF_THEME = Object.freeze({ haunted: 1, glacier: 2, meadow: 3, volcano: 4 });
const monthKey = (iso) => String(iso).slice(0, 7);
const dayMonth = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

// A day row's net LP change: Model F's `change`; a board from before it still has the day's `delta` and `raid`.
const netOf = (d) => (Number.isFinite(d?.change) ? d.change : (d?.delta ?? 0) + (d?.raid ?? 0));

// Preview goals for ?boss=fight|fresh on a month that has none.
const PREVIEW_GOALS = [
  { goal: 'Preview: a measured goal', metric: 'revenue', target: 100, direction: 'at_least', value: 50, status: 'open', state: 'live', hitWeek: null },
  { goal: 'Preview: an unmeasured goal', metric: null, target: null, direction: null, value: null, status: 'open', state: 'live', hitWeek: null },
];

// The month's raid boss: one of the twelve themed bosses (src/game/world.js), one per calendar month, fighting that month's
// goals. Its HP comes from progress on them (src/game/raid.js bossHealth). A month with no goals shows the boss idle.
// opts.scenario ('fight' | 'fresh') and opts.raid (a boss id) are preview-only overrides (?boss=, ?raid=).
function currentBoss(board, { scenario = 'as-is', raid = null } = {}) {
  const today = board.openDay ?? board.openWeek;
  const month = monthKey(today);
  const entry = board.bosses?.find((o) => monthKey(o.month) === month) ?? (board.raid && monthKey(board.raid.month) === month ? board.raid : null);
  let monthIso = entry?.month ?? `${month}-01`;
  let theBoss = bossOfMonth(Number(month.slice(5, 7)));
  const pick = raid ? bossById(raid) : null;
  if (pick && pick.id !== theBoss?.id) { theBoss = pick; monthIso = `${pick.month >= 10 ? 2026 : 2027}-${String(pick.month).padStart(2, '0')}-01`; }
  if (!theBoss) return null;
  let goals = structuredClone(entry?.goals ?? []);
  let over = entry?.state === 'done';
  if (scenario === 'fight' || scenario === 'fresh') {
    over = false;
    if (!goals.length) goals = structuredClone(PREVIEW_GOALS);
    goals = goals.map((g, i) => (scenario === 'fresh'
      ? { ...g, state: 'live', status: 'open', hitWeek: null, value: g.metric ? 0 : null }
      : { ...g, state: i === 0 ? 'live' : g.state, value: g.metric && i === 0 && Number(g.target) > 0 ? Number(g.target) / 2 : g.value }));
  }
  const health = bossHealth(goals, { over });
  const upcoming = entry?.state === 'upcoming';
  const status = health.beaten ? 'beaten' : health.idle ? 'idle' : over ? 'lost' : upcoming ? 'upcoming' : 'live';
  return {
    month: monthIso, state: entry?.state ?? 'none', daysLeft: entry?.daysLeft ?? null,
    boss: { id: theBoss.id, name: theBoss.name, index: theBoss.month, theme: theBoss.theme },
    ...health, status, lost: status === 'lost',
    short: theBoss.name.replace(/^The /, ''),
  };
}

// derive(board, opts) -> the one object the HUD and the scene render from.
//   opts.theme  force a season theme (preview); the season is relabelled to match
//   opts.raid / opts.scenario  preview another boss / boss state
export function derive(board, opts = {}) {
  const { ranks, bands } = board.rules;
  const floorOf = (r) => (r === 0 ? 0 : bands[r - 1]);
  const natural = themeOfDate(board.openWeek);
  const theme = THEMES[opts.theme] ? opts.theme : natural;
  const lpOf = new Map(board.players.flatMap((p) => (p.events ?? []).map((e) => [`${p.id}|${e.ref}`, e.lp]))); // an item's LP is its event's
  const items = board.openItems.map((i) => ({ ...i, dmg: i.points * (i.shipConfirmed ? 2 : 1), crit: Boolean(i.shipConfirmed), lp: lpOf.get(`${i.player}|${i.ref}`) ?? null }));
  const now = board.now ?? board.asOf ?? board.generatedAt ?? null; // the instant today's LP is as of
  const weekByDay = new Map();
  const weekOf = (day) => {
    if (!weekByDay.has(day)) weekByDay.set(day, weekOfDay(day, board));
    return weekByDay.get(day);
  };
  const players = board.players.map((p) => {
    const days = p.days ?? [];
    const floor = floorOf(p.rank), ceil = p.next ? p.next.floor : floor + 30;
    const today = days.at(-1) ?? null, before = days.at(-2) ?? null;
    const change = today ? netOf(today) : null;
    const week = days.filter((d) => weekOf(d.day) === board.openWeek);
    const modelF = days.some((d) => Number.isFinite(d.gain));
    return {
      ...p,
      events: p.events ?? [],
      placing: Boolean(p.placing ?? today?.placing ?? p.calibrating ?? false), // a new player's very first 14 days ever (never again in a later season): no slip yet, LP only climbs
      weekGain: modelF ? week.reduce((s, d) => s + (d.gain ?? 0), 0) : null, // LP from events this week, what the MVP and the weekly set piece go by
      weekNet: week.reduce((s, d) => s + netOf(d), 0),
      xp: clamp((p.rating - floor) / Math.max(1, ceil - floor)), // 0..1 through the current rank band
      prevRating: before ? before.lp : p.rating,
      promoted: Boolean(today && before && today.band > before.band), // rank went up at the last daily close
      spark: days.map((d) => d.lp), // LP per closed day of the season
      lastDay: today ? { day: today.day, change, gain: today.gain ?? null, slip: today.slip ?? null, up: (change ?? 0) >= 0 } : null,
      path: lpPath(days, p.events ?? [], { until: now }), // the LP line: slope for the slip, a step per event
      toNext: p.next ? { gap: p.next.gap, rankName: p.next.rankName } : null,
    };
  });
  const ordered = [...players].sort((x, y) => x.place - y.place || y.rating - x.rating);
  ordered.forEach((p, i) => { p.pos = i; p.rankPlace = i + 1;
    p.above = i ? ordered[i - 1].id : null; p.gapUp = i ? ordered[i - 1].rating - p.rating : 0; });
  const leader = ordered[0];
  leader.vs = ordered.slice(1).map((p) => ({ id: p.id, name: p.name, gap: leader.rating - p.rating }));
  const boss = currentBoss(board, opts);
  const mvpScore = (p) => p.weekGain ?? p.openScore ?? 0; // LP from events this week (points on a board from before Model F)
  const mvp = [...players].sort((x, y) => mvpScore(y) - mvpScore(x))[0];
  // The celebration queue: what happened since the last visit. The shell plays each through scene.play, once per key.
  // A boss hit plays each time progress on the month's goals reaches a new 10% step (or another goal falls).
  const events = [];
  if (boss?.beaten) events.push({ kind: 'boss', key: `boss:${boss.boss.id}:${monthKey(boss.month)}`, boss });
  else if (boss && !boss.idle && boss.status === 'live' && boss.progress > 0) {
    events.push({ kind: 'hit', key: `hit:${boss.boss.id}:${monthKey(boss.month)}:${boss.done}:${Math.floor(boss.progress * 10)}`, boss });
  }
  for (const p of players) if (p.promoted) events.push({ kind: 'promo', key: `promo:${p.id}:${p.rank}:${p.lastDay.day}`, player: p });
  if (mvp && mvpScore(mvp) > 0) events.push({ kind: 'mvp', key: `mvp:${mvp.id}:${board.openWeek}`, player: mvp });
  // The LP chart: one point per day of the season, all eight ranks' floors as bands.
  const seasonDays = board.season.days?.length ? board.season.days : [...new Set(players.flatMap((p) => (p.days ?? []).map((d) => d.day)))].sort();
  const dayIndex = new Map(seasonDays.map((day, i) => [day, i]));
  let closed = 0, hi = bands[1];
  const series = ordered.map((p) => {
    const days = p.days ?? [], offset = dayIndex.get(days[0]?.day) ?? 0;
    if (days.length) closed = Math.max(closed, offset + days.length);
    hi = Math.max(hi, p.next?.floor ?? 0);
    for (const lp of p.spark) hi = Math.max(hi, lp);
    return { id: p.id, name: p.name, values: p.spark, net: days.map(netOf), placing: days.map((d) => Boolean(d.placing)), offset, path: offset ? p.path.map(([x, lp]) => [x + offset, lp]) : p.path };
  });
  const chart = {
    total: Math.max(seasonDays.length, closed, 1), closed,
    lo: -4, hi: hi + 8,
    dates: seasonDays,
    // a label at each week's close, as W1..Wn
    xlabels: seasonDays.map((d, i) => ({ i, d })).filter(({ d }) => weekOf(d) === d).map(({ i, d }, n) => ({ i, text: `W${n + 1}`, date: dayMonth(d) })),
    bands: bands.map((v, i) => ({ value: v, rank: i + 1, name: ranks[i + 1] })),
    // values: LP at each day's close; net: each day's change; path: [[x, lp]] through the days, the slip as a slope and each event as a step
    series,
  };
  const season = theme === natural ? board.season : { ...board.season, number: SEASON_OF_THEME[theme], name: `Season ${SEASON_OF_THEME[theme]}`, quarter: THEMES[theme].quarter };
  return { board, theme, season, ranks, bands, players, ordered, leader, items, sorted: [...items].sort((x, y) => y.dmg - x.dmg), moves: [...items].sort((x, y) => (y.lp ?? -1) - (x.lp ?? -1) || y.dmg - x.dmg), boss, mvp, events, chart, raid: board.rules.raid };
}

export const playerById = (s, id) => s.players.find((p) => p.id === id) ?? null;
