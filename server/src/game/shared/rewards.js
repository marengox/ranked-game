// Rewards from the board: which catalog items each player has earned. Pure and deterministic, so the
// browser and the server run the very same file (docs/ranked-game-backend.md).
//
// Input is the GET /ranked/api/board payload (see src/ranked/view.js readBoard). What it reads:
//   board.players[].days       days of the CURRENT season, the open one last: { day, season, lp, band, gain, slip, ... }. LP
//                              starts each season at 0 (F + MMR: events pay LP at once times a hidden form, the slip runs through the day;
//                              docs/ranked.md); band + lp rebuild the rank day by day (rank items).
//   board.players[].weeks      closed weeks of the current season: { week, season, label, score, gain, delta, lp, band }.
//                              The most LP at the week's close (lp) picks the weekly 1st place.
//   board.seasons[]            { number, name, start, end, live, players: [{ id, rank, rating }] }. A finished season's
//                              rating is the LP at its last close: the highest wins the season legendary.
//                              Finished seasons also carry players[].days / weeks and bosses (same shapes), so rewards of a
//                              finished season, its last week included, stay visible after the rollover.
//   board.bosses[]             { month, state, goals } for the months of the current season (src/ranked/raids.js). The
//                              month's boss (src/game/world.js) is beaten when all its goals are (src/game/raid.js).
//   board.rules                { ranks, bands }
//   board.season, board.openWeek / lastClosed, board.demo
// The server runs this same file (internal/app/src/ranked/game/) and stores what it grants.
import { ITEMS, DEFAULT_ITEMS } from './catalog.js';
import { themeOfDate, bossOfMonth } from './world.js';
import { bossHealth, bossWinWeek } from './raid.js';

// The first weekly close that can grant a reward ('YYYY-MM-DD'). Earlier weeks never grant anything. The server passes
// the company's launch week (setting game.launchWeek, else the first week of the first season); this fallback grants
// from the start of the data.
export const GAME_LAUNCH_WEEK = '1970-01-02';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const FALLBACK_RANKS = ['Wood', 'Iron', 'Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Challenger'];
const FALLBACK_BANDS = [45, 70, 90, 110, 140, 165, 195];
const EPSILON = 1e-9;
const DAY_MS = 86_400_000;
const catalogIndex = new Map(ITEMS.map((item, i) => [item.id, i]));

const monthName = (month) => MONTHS[Number(String(month).slice(5, 7)) - 1] ?? String(month);
const byKey = (key) => (a, b) => String(a[key]).localeCompare(String(b[key]));
const weeksOf = (player) => [...(player.weeks ?? [])].sort(byKey('week'));
const daysOf = (player) => [...(player.days ?? [])].sort(byKey('day'));

// The Friday close of a day's week ('YYYY-MM-DD').
export function weekOfDay(day) {
  const ms = Date.parse(`${day}T00:00:00Z`);
  return new Date(ms + ((5 - new Date(ms).getUTCDay() + 7) % 7) * DAY_MS).toISOString().slice(0, 10);
}

// The launch week to use for a board. Preview and demo boards show rewards from the start of their data;
// a real board counts from GAME_LAUNCH_WEEK.
export function launchWeekOf(board, { preview = false } = {}) {
  if (!preview && !board?.demo) return GAME_LAUNCH_WEEK;
  const weeks = (board?.players ?? []).flatMap((p) => [...(p.weeks ?? []).map((w) => w.week), ...(p.days ?? []).map((d) => weekOfDay(d.day))]).sort();
  return weeks[0] ?? board?.season?.start ?? GAME_LAUNCH_WEEK;
}

const bandIndex = (lp, bands) => {
  const index = bands.findIndex((upper) => lp < upper);
  return index >= 0 ? index : bands.length;
};
// Same as src/ranked/scoring.js rankIndex: the top band is Challenger only for the player in 1st place.
const rankIndex = (band, isFirst, bands) => (band >= bands.length && !isFirst ? bands.length - 1 : Math.min(band, bands.length));

// The board with every season's days, weeks and bosses folded into players[].days / weeks and bosses[], each day and
// week tagged with its season number.
function withHistory(board) {
  const seasons = board.seasons ?? [];
  const current = board.season?.number ?? seasons.find((s) => s.live)?.number ?? 1;
  const players = (board.players ?? []).map((p) => {
    const days = new Map(), weeks = new Map();
    for (const s of seasons) {
      if (s.live) continue;
      for (const x of s.players ?? []) {
        if (x.id !== p.id) continue;
        for (const d of x.days ?? []) days.set(d.day, { ...d, season: d.season ?? s.number });
        for (const w of x.weeks ?? []) weeks.set(w.week, { ...w, season: w.season ?? s.number });
      }
    }
    for (const d of p.days ?? []) days.set(d.day, { ...d, season: d.season ?? current });
    for (const w of p.weeks ?? []) weeks.set(w.week, { ...w, season: w.season ?? current });
    return { ...p, days: [...days.values()], weeks: [...weeks.values()] };
  });
  const byMonth = new Map();
  for (const s of seasons) for (const b of s.bosses ?? []) byMonth.set(b.month, b);
  for (const b of board.bosses ?? []) byMonth.set(b.month, b);
  if (board.raid?.month && !byMonth.has(board.raid.month)) byMonth.set(board.raid.month, board.raid);
  return { ...board, players, bosses: [...byMonth.values()].sort(byKey('month')) };
}

// The rank (0 Wood .. 7 Challenger) every player held at the end of each day (now, for the open one), rebuilt the way src/ranked/scoring.js
// standings does it: place by LP, then the season's best week so far (by points), then name; the top band is Challenger only for 1st.
// LP starts each season at 0, so each season starts in Wood.
// Returns { [playerId]: [{ day, week, season, rank, prev }] }: prev is the rank the day before (Wood on a season's first
// day). Exported for tests and docs.
export function rankHistory(input) {
  const board = withHistory(input ?? {});
  const bands = board.rules?.bands ?? FALLBACK_BANDS;
  const players = board.players ?? [];
  const days = Object.fromEntries(players.map((p) => [p.id, new Map(daysOf(p).map((d) => [d.day, d]))]));
  const weeks = Object.fromEntries(players.map((p) => [p.id, weeksOf(p)]));
  const allDays = [...new Set(players.flatMap((p) => [...days[p.id].keys()]))].sort();
  const state = Object.fromEntries(players.map((p) => [p.id, { season: null, lp: 0, band: 0 }]));
  const out = Object.fromEntries(players.map((p) => [p.id, []]));
  const last = Object.fromEntries(players.map((p) => [p.id, { season: null, rank: 0 }]));
  for (const day of allDays) {
    const season = players.map((p) => days[p.id].get(day)?.season).find((s) => s != null) ?? null;
    for (const p of players) {
      const row = days[p.id].get(day), s = state[p.id];
      if (s.season !== season) Object.assign(s, { season, lp: 0, band: 0 });
      if (row) { s.lp = Number(row.lp ?? s.lp); s.band = row.band ?? bandIndex(s.lp, bands); }
    }
    const best = (p) => Math.max(0, ...weeks[p.id].filter((w) => w.season === season && w.week <= day).map((w) => Number(w.score ?? 0)));
    const order = [...players].sort((a, b) => state[b.id].lp - state[a.id].lp || best(b) - best(a) || String(a.name ?? a.id).localeCompare(String(b.name ?? b.id)));
    order.forEach((p, i) => {
      if (!days[p.id].has(day)) return;
      const rank = rankIndex(state[p.id].band, i === 0, bands);
      const prev = last[p.id].season === season ? last[p.id].rank : 0;
      out[p.id].push({ day, week: weekOfDay(day), season, rank, prev });
      last[p.id] = { season, rank };
    });
  }
  return out;
}

// The last weekly close (a Friday) on or before a date.
function lastFridayOnOrBefore(iso) {
  const ms = Date.parse(`${iso}T00:00:00Z`);
  const back = (new Date(ms).getUTCDay() + 2) % 7;
  return new Date(ms - back * DAY_MS).toISOString().slice(0, 10);
}

const bossItem = (bossId) => ITEMS.find((i) => i.source.kind === 'boss' && i.source.boss === bossId) ?? null;
const seasonItem = (theme) => ITEMS.find((i) => i.source.kind === 'season' && i.source.theme === theme) ?? null;
const weeklyItem = (theme, order) => ITEMS.find((i) => i.source.kind === 'weekly' && i.source.theme === theme && i.source.order === order) ?? null;
const rankItem = (rankName) => ITEMS.find((i) => i.source.kind === 'rank' && i.source.rank === rankName) ?? null;

// computeInventory(board, { launchWeek }) -> { [playerId]: [{ item, week, reason }] }
// Default items first (week null), then grants in week order. Each item once per player; the earliest grant wins.
export function computeInventory(input, { launchWeek = GAME_LAUNCH_WEEK } = {}) {
  const board = withHistory(input ?? {});
  const players = board?.players ?? [];
  const ranks = board?.rules?.ranks ?? FALLBACK_RANKS;
  const grants = Object.fromEntries(players.map((p) => [p.id, []]));
  const grant = (player, item, week, reason) => { if (item && grants[player]) grants[player].push({ item: item.id, week, reason }); };
  const seasonName = (number) => (board.seasons ?? []).find((s) => s.number === number)?.name ?? `Season ${number}`;

  // Rank items, linked by name: every rank a player has reached, from the first promotion into it. One from before the
  // launch week is granted at the launch week, so the ranks people had already reached when the game launched are theirs
  // too (the other rewards only count from launch). A promotion that skips ranks grants the skipped ones. Wood is where
  // everyone starts and has no item.
  const history = rankHistory(input);
  for (const p of players) {
    for (const { week, rank, prev } of history[p.id] ?? []) {
      if (rank <= prev) continue;
      const at = week < launchWeek ? launchWeek : week;
      for (let r = prev + 1; r <= rank; r++) {
        grant(p.id, rankItem(ranks[r]), at, r === rank ? `Promoted to ${ranks[r]}` : `Promoted to ${ranks[r]}, on the way to ${ranks[rank]}`);
      }
    }
  }

  // Weekly set pieces: the most LP at a closed week's close, the standings' own measure (ties all win; nobody at 0 LP
  // wins). The n-th win of a season (counted from launch) is piece n.
  const weeks = [...new Set(players.flatMap((p) => weeksOf(p).map((r) => r.week)))].sort();
  const wins = new Map(); // "player|season" -> wins so far
  for (const week of weeks) {
    if (week < launchWeek) continue;
    const entries = players.map((p) => ({ p, row: weeksOf(p).find((r) => r.week === week) })).filter(({ row }) => row && Number(row.lp) > 0);
    if (!entries.length) continue;
    const top = Math.max(...entries.map(({ row }) => Number(row.lp)));
    const winners = entries.filter(({ row }) => top - Number(row.lp) <= EPSILON);
    for (const { p, row } of winners) {
      const season = row.season ?? board.season?.number ?? 1;
      const key = `${p.id}|${season}`;
      const n = (wins.get(key) ?? 0) + 1;
      wins.set(key, n);
      const label = row.label ?? weeksOf(p).filter((r) => (r.season ?? season) === season).findIndex((r) => r.week === week) + 1;
      grant(p.id, weeklyItem(themeOfDate(week), n), week, `1st place${winners.length > 1 ? ' (tied)' : ''}, ${seasonName(season)} week ${label}`);
    }
  }

  // Boss drops: every player, when all of the month's goals are beaten and the win landed on or after launch.
  for (const entry of board.bosses ?? []) {
    const health = bossHealth(entry.goals, { over: entry.state === 'done' });
    const boss = bossOfMonth(Number(String(entry.month).slice(5, 7)));
    if (!health.beaten || !boss) continue;
    const week = bossWinWeek(entry, board);
    if (!week || week < launchWeek) continue;
    for (const p of players) grant(p.id, bossItem(boss.id), week, `Beat ${boss.name} (${monthName(entry.month)})`);
  }

  // Season legendary: the highest LP at the last close of a finished season that ended on or after launch (ties all
  // win; a season where nobody got above 0 LP has no winner).
  for (const s of board.seasons ?? []) {
    if (s.live || s.end < launchWeek) continue;
    const scored = (s.players ?? []).filter((x) => Number.isFinite(x.rating));
    if (!scored.length) continue;
    const top = Math.max(...scored.map((x) => x.rating));
    if (top <= 0) continue;
    const item = seasonItem(themeOfDate(s.start));
    for (const x of scored) if (top - x.rating <= EPSILON) grant(x.id, item, lastFridayOnOrBefore(s.end), `${s.name ?? seasonName(s.number)} winner`);
  }

  return Object.fromEntries(players.map((p) => {
    const defaults = DEFAULT_ITEMS.map((i) => ({ item: i.id, week: null, reason: 'default' }));
    const earned = grants[p.id].sort((a, b) => a.week.localeCompare(b.week) || catalogIndex.get(a.item) - catalogIndex.get(b.item));
    const seen = new Set();
    return [p.id, [...defaults, ...earned].filter((g) => !seen.has(g.item) && seen.add(g.item))];
  }));
}
