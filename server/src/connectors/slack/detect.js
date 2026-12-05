// Pure: the board (GET /play/api/board, engine/view.js readBoard) plus the game's stored grants → everything the feed
// could say right now, as items with a stable key each. Nothing here knows what was already posted (feed.js filters on the
// keys) and nothing here reads the scorer: only documented board fields.
//
//   detect(board, { grants, now }) -> item[]           in posting order
//   contextOf(board, { now })      -> { theme, boss, standings, raidLp }
//   fold(items)                    -> item[]           reward items folded into the message they belong to
//
// Keys: event:<player>:<ref>, promo:<season>:<player>:<day>:<rank>, goal:<month>:<hash>, boss:<month>, grant:<player>:<item>,
//       daily:<day>, season-end:<n>, season-start:<n>, month:<YYYY-MM>
import { createHash } from 'node:crypto';
import { addDays, closeInstant, monthOf, season as seasonByNumber, weekOfDay } from '../../engine/weeks.js';
import { addMonths } from '../../engine/raids.js';
import { THEMES, bossOfMonth, themeBosses, themeOfDate } from '../../game/shared/world.js';
import { itemById, rarityOf, SLOTS } from '../../game/shared/catalog.js';
import { bossHealth } from '../../game/shared/raid.js';

const hash = (text) => createHash('sha1').update(String(text)).digest('hex').slice(0, 10);
const slotName = (id) => SLOTS.find((s) => s.id === id)?.name.toLowerCase() ?? id;
const nameOf = (p) => ({ id: p.id, name: p.name });
const round2 = (x) => Math.round(x * 100) / 100;

// A season's art theme: the one set on the season (admin), else the theme of the quarter it starts in.
export const seasonTheme = (season) => (season.theme && THEMES[season.theme] ? season.theme : themeOfDate(season.start));
// The boss of the month, unless the season's theme has moved on before the month did (a season flips at a Friday close,
// the month on the 1st): then the first boss of the season's theme, so words and boss never come from two themes.
export function bossFor(month, theme) {
  const boss = bossOfMonth(Number(month.slice(5, 7)));
  return boss.theme === theme ? boss : themeBosses(theme)[0];
}

// The item as the formatter wants it: names for the player, not catalog internals.
export function itemView(id) {
  const item = itemById(id);
  if (!item) return null;
  return { id: item.id, name: item.name, slot: slotName(item.slot), rarity: rarityOf(item.rarity)?.name.toLowerCase() ?? item.rarity, kind: item.source.kind, source: item.source, flavor: item.flavor };
}

export function contextOf(board, { now = new Date() } = {}) {
  const theme = seasonTheme(board.season);
  const standings = [...board.players].sort((a, b) => a.place - b.place).map((p) => ({ id: p.id, name: p.name, rankName: p.rankName, rating: p.rating, place: p.place }));
  const boss = bossFor(monthOf(now).month, theme);
  const close = board.weekClose?.time ? { time: board.weekClose.time, zone: board.zone ?? null } : null;
  return { theme, boss: { id: boss.id, name: boss.name }, standings, raidLp: board.rules?.raid ?? 0, close };
}

// The rank a day's band shows. The top band is Challenger only for 1st place, which a past day cannot say: it reads Diamond.
const rankOfBand = (board, band) => board.rules.ranks[Math.min(band, board.rules.ranks.length - 2)];

function eventItems(board) {
  // a teammates' progress line is not an event of its own: it shows in the daily recap's totals
  return board.players.flatMap((p) => (p.events ?? []).filter((e) => e.kind !== 'teammates').map((e) => ({
    type: 'event', key: `event:${p.id}:${e.ref}`, at: e.at, player: nameOf(p),
    event: { kind: e.kind, ref: e.ref, title: e.title ?? null, size: e.size ?? null, stage: e.stage ?? null, lp: e.lp },
  })));
}

function promotionItems(board, now) {
  const out = [];
  for (const p of board.players) {
    const days = p.days ?? [];
    for (let i = 0; i < days.length; i++) {
      const before = i && days[i - 1].season === days[i].season ? days[i - 1].band : 0;
      const d = days[i];
      if (d.band <= before || rankOfBand(board, d.band) === rankOfBand(board, before)) continue;
      const rank = rankOfBand(board, d.band);
      out.push({
        type: 'promotion', key: `promo:${d.season}:${p.id}:${d.day}:${rank}`, at: d.open ? new Date(now).toISOString() : closeInstant(d.day).toISOString(),
        player: nameOf(p), from: rankOfBand(board, before), rank, lp: d.lp, week:weekOfDay(d.day), unlocks: [],
      });
    }
  }
  return out;
}

const goalKey = (month, goal) => `goal:${month.slice(0, 7)}:${hash(goal)}`;
function raidItems(board, now) {
  const out = [];
  for (const entry of board.bosses ?? []) {
    if (!['live', 'done'].includes(entry.state) || !entry.total) continue;
    const boss = bossOfMonth(Number(entry.month.slice(5, 7)));
    const theme = boss.theme;
    const beatenGoals = entry.goals.filter((g) => g.state === 'beaten');
    const view = { id: boss.id, name: boss.name };
    const complete = entry.beaten === entry.total;
    if (complete) {
      const keys = beatenGoals.map((g) => goalKey(entry.month, g.goal));
      out.push({ type: 'boss', key: `boss:${entry.month.slice(0, 7)}`, absorbs: keys, at: new Date(now).toISOString(), month: entry.month, theme, boss: view, goals: beatenGoals.map((g) => g.goal), drops: [] });
    }
    for (const g of beatenGoals) {
      out.push({ type: 'goal', key: goalKey(entry.month, g.goal), at: new Date(now).toISOString(), month: entry.month, theme, boss: view, goal: g.goal, beaten: entry.beaten, total: entry.total });
    }
  }
  return out;
}

function grantItems(grants, board, now) {
  const players = new Map(board.players.map((p) => [p.id, p]));
  return (grants ?? []).flatMap((g) => {
    const view = itemView(g.item);
    const player = players.get(g.player);
    if (!view || !player) return [];
    return [{ type: 'item', key: `grant:${g.player}:${g.item}`, at: new Date(now).toISOString(), players: [nameOf(player)], item: view, reason: g.reason ?? null, week: g.week ?? null }];
  });
}

function bossStatus(board) {
  const raid = board.raid;
  if (!raid) return null;
  const boss = bossOfMonth(Number(raid.month.slice(5, 7)));
  const health = bossHealth(raid.goals, { over: false });
  return { name: boss.name, hp: health.hp, done: health.done, total: health.total, daysLeft: raid.daysLeft ?? null };
}

// The game day that just closed, if anything happened in it. Skipped when nobody gained, nobody was raided and nobody changed rank.
function dailyItem(board, now) {
  const day = addDays(board.openDay, -1);
  const rows = board.players.map((p) => {
    const i = (p.days ?? []).findIndex((d) => d.day === day);
    return i < 0 ? null : { p, d: p.days[i], before: i ? p.days[i - 1] : null };
  });
  if (rows.some((r) => !r) || rows.some((r) => r.d.season !== board.season.number || r.d.open)) return null;
  const players = rows.map(({ p, d, before }) => {
    const top = board.rules.ranks.length - 1;
    // The top band reads Challenger for 1st place only (the rule the board's rank follows).
    const rankName = d.band >= top && p.place !== 1 ? board.rules.ranks[top - 1] : board.rules.ranks[Math.min(d.band, top)];
    const was = rankOfBand(board, before ? before.band : 0);
    const changed = rankOfBand(board, d.band) !== was;
    return {
      id: p.id, name: p.name, place: p.place, lp: d.lp, gain: round2(d.gain), drift: round2(d.drift ?? 0), close: round2(d.close ?? 0), penalty: round2(d.penalty ?? 0), delta: round2(d.delta), raid: d.raid ?? 0,
      rankName, from: changed ? was : null, rankUp: d.band > (before ? before.band : 0),
    };
  }).sort((a, b) => a.place - b.place);
  // A close line alone is not news: it only squares a day in which someone else did something.
  const moved = players.some((p) => p.gain !== 0 || p.drift !== 0 || p.penalty < 0 || p.raid > 0 || p.from);
  if (!moved) return null;
  const best = Math.max(...players.map((p) => p.gain));
  return {
    type: 'daily', key: `daily:${day}`, at: closeInstant(day).toISOString(), day,
    players, mvp: best > 0 ? players.filter((p) => p.gain === best).map((p) => ({ name: p.name, gain: p.gain })) : [],
    boss: bossStatus(board),
  };
}

function monthItem(board, now) {
  const month = monthOf(now).month;
  const theme = seasonTheme(board.season);
  const boss = bossFor(month, theme);
  const here = (board.bosses ?? []).find((b) => b.month === month);
  const prevMonth = addMonths(month, -1);
  const prev = [...(board.bosses ?? []), ...(board.seasons ?? []).flatMap((s) => s.bosses ?? [])].find((b) => b.month === prevMonth && b.total);
  const prevBoss = prev ? bossOfMonth(Number(prevMonth.slice(5, 7))) : null;
  return {
    type: 'month', key: `month:${month.slice(0, 7)}`, at: new Date(now).toISOString(), month, theme: boss.theme,
    boss: { id: boss.id, name: boss.name }, total: here?.total ?? 0,
    prev: prev ? { boss: { id: prevBoss.id, name: prevBoss.name }, beaten: prev.beaten, total: prev.total } : null,
  };
}

function seasonItems(board, now) {
  const out = [];
  for (const s of board.seasons ?? []) {
    if (s.live || s.number > board.season.number || !s.players?.length) continue;
    const theme = seasonTheme({ ...s, theme: s.theme ?? seasonByNumber(s.number)?.theme });
    const standings = [...s.players].sort((a, b) => a.place - b.place).map((p) => ({ id: p.id, name: board.players.find((x) => x.id === p.id)?.name ?? p.id, rankName: p.rankName, rating: p.rating }));
    const top = Math.max(...standings.map((p) => p.rating));
    const winners = top > 0 ? standings.filter((p) => p.rating === top) : [];
    out.push({
      type: 'season-end', key: `season-end:${s.number}`, at: new Date(now).toISOString(), theme, season: { number: s.number, name: s.name, start: s.start, end: s.end },
      standings, winners: winners.map((w) => ({ id: w.id, name: w.name, rating: w.rating })), legendary: [],
      dinner: winners.length && standings.length > 1 && !winners.some((w) => w.id === standings.at(-1).id) ? standings.at(-1).name : null,
    });
  }
  const current = board.season;
  const theme = seasonTheme(current);
  out.push({
    type: 'season-start', key: `season-start:${current.number}`, at: new Date(now).toISOString(), theme, season: { number: current.number, name: current.name, start: current.start, end: current.end },
    bosses: themeBosses(theme).map((b) => ({ id: b.id, name: b.name })), firstBoss: (() => { const b = bossFor(monthOf(now).month, theme); return { id: b.id, name: b.name }; })(),
  });
  return out;
}

export function detect(board, { grants = [], now = new Date() } = {}) {
  const loose = [...eventItems(board), ...promotionItems(board, now), ...raidItems(board, now), ...grantItems(grants, board, now)]
    .sort((a, b) => a.at.localeCompare(b.at) || a.key.localeCompare(b.key));
  const daily = dailyItem(board, now);
  const seasons = seasonItems(board, now);
  return [...loose, ...(daily ? [daily] : []), ...seasons.filter((s) => s.type === 'season-end'), ...seasons.filter((s) => s.type === 'season-start'), monthItem(board, now)];
}

// Items that only make sense inside another message: a rank's item in the promotion that earned it, a boss's drop in the
// victory message, the winner's legendary in the season's end. Whatever has no such message stays its own item (a team
// drop of 3 grants becomes one item for the whole team). items: the new ones only. Returns the messages to post, in order.
export function fold(items) {
  const out = items.map((i) => ({ ...i, keys: [i.key, ...(i.absorbs ?? [])] }));
  const take = (item, into) => { into.keys.push(...item.keys); item.folded = true; };
  for (const item of out) {
    if (item.type !== 'item') continue;
    const { kind } = item.item;
    if (kind === 'rank') {
      const promo = out.filter((o) => o.type === 'promotion' && o.player.id === item.players[0].id && (!item.week || !o.week || o.week === item.week)).at(-1);
      if (promo) { promo.unlocks.push(item.item); take(item, promo); }
    } else if (kind === 'boss') {
      const boss = out.find((o) => o.type === 'boss' && o.boss.id === item.item.source.boss);
      if (boss) {
        const drop = boss.drops.find((d) => d.item.id === item.item.id);
        if (drop) drop.players.push(...item.players); else boss.drops.push({ item: item.item, players: [...item.players] });
        take(item, boss);
      }
    } else if (kind === 'season') {
      const end = out.find((o) => o.type === 'season-end' && o.theme === item.item.source.theme && o.winners.some((w) => w.id === item.players[0].id));
      if (end) { if (!end.legendary.some((l) => l.id === item.item.id)) end.legendary.push(item.item); take(item, end); }
    }
  }
  const kept = out.filter((o) => !o.folded);
  // A goal that the boss message already says is not posted twice.
  const absorbed = new Set(kept.filter((o) => o.type === 'boss').flatMap((o) => o.absorbs));
  const rest = kept.filter((o) => !(o.type === 'goal' && absorbed.has(o.key)));
  // The same item granted to several players at once (a boss drop nobody folded): one message.
  const merged = [];
  for (const o of rest) {
    const twin = o.type === 'item' && o.item.kind === 'boss' ? merged.find((m) => m.type === 'item' && m.item.id === o.item.id) : null;
    if (twin) { twin.players.push(...o.players); twin.keys.push(...o.keys); } else merged.push(o);
  }
  return merged;
}

export const THEME_IDS = Object.keys(THEMES);
