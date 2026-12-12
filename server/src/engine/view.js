// Turns the ledger into what the pages and the agent read. LP is a pure recompute from the append-only ledger (PvP: each
// game day every player duels each teammate, with a line on each of a player's events and one at the close; scoring.js),
// so the board shows LP as of the request and nothing is stored. Points, the median and the MMR are internal to scoring:
// nothing here passes them on.
import { RULES, IMPACT_TIERS } from './rules.js';
import { launchDay, scoringRoster } from './config.js';
import { addDays, addWeeks, calendar, closeInstant, dayOf, daysBetween, firstScoredClose, ledgerInstant, monthOf, season, seasonOf, seasonWeeks, weekOf, weekOfDay } from './weeks.js';
import { scoreRoster, standings, weekRows, TEAMMATES, TEAMMATES_TITLE } from './scoring.js';
import { seasonRaids } from './raids.js';

const seasonNumber = (week) => seasonOf(week)?.number ?? null;
const daySeason = (day) => seasonNumber(weekOfDay(day));
// How many recent events of the season each player carries on the board.
export const RECENT_EVENTS = 50;

// Pure: ledger rows → { player: [{ id, at, eventAt, points, kind, ref }] }, oldest first. at is when the row counts for LP:
// its event time while that game day was open, else the moment its verdict was recorded (weeks.js ledgerInstant), so a
// late verdict lands on the day it is decided; history read after the fact (row.history) keeps its event time. eventAt is
// the event's own time.
export function ledgerEvents(ledger) {
  const out = {};
  for (const row of ledger) {
    const at = ledgerInstant(row.event_at ?? row.created_at, row.created_at, row.history === true);
    (out[row.player] ??= []).push({ id: row.id, at, eventAt: row.event_at ?? null, points: Number(row.points), kind: row.kind, ref: row.ref, note: row.note });
  }
  for (const list of Object.values(out)) list.sort((a, b) => new Date(a.at) - new Date(b.at) || (a.id ?? 0) - (b.id ?? 0));
  return out;
}

// Pure: every player's days, events and closed weeks, from the very first one, across seasons.
// events: ledgerEvents(). scores: [{ player, week, score }] (the weekly points). raidWeeks: the weeks a raid paid in; it pays
// on that week's Friday, at the close. throughWeek: the last closed week. now: the moment LP is as of. launch: the first
// game day of 1.0 (default: the engine's, config.js launchDay). pto: [{ player, day }] the PTO days (store.ptoDays()): no
// match on them.
export function careerRows({ events, scores, raidWeeks, throughWeek, now = new Date(), rules = RULES, launch = launchDay(), pto = [] }) {
  const openWeek = weekOf(now);
  const firstClose = firstScoredClose();
  const firstDay = addDays(firstClose, -6);
  const weeks = [];
  for (let week = firstClose; throughWeek && week <= throughWeek; week = addWeeks(week, 1)) weeks.push(week);
  const byPlayer = new Map();
  for (const { player, week, score } of scores) {
    if (!byPlayer.has(player)) byPlayer.set(player, new Map());
    byPlayer.get(player).set(week, score);
  }
  const roster = scoringRoster();
  const firsts = roster.map((p) => events[p.id]?.[0]).filter(Boolean).map((e) => dayOf(e.at)).sort();
  const from = firsts[0] && firsts[0] < firstDay ? firsts[0] : firstDay;
  const away = new Set(pto.map((p) => p.player + ' ' + p.day));
  // The whole roster plays each day together: a player's LP depends on their duels with every teammate.
  const matches = scoreRoster(roster.map((p) => ({ id: p.id, events: events[p.id] ?? [], active: p.active !== false, from: p.activeFrom ?? null, until: p.activeUntil ?? null })),
    { seasonOf: daySeason, raidDays: raidWeeks, from, now, rules, launch: launch ?? undefined, away: (player, day) => away.has(player + ' ' + day) });
  return roster.map((player) => {
    const scored = matches[player.id];
    const weekly = byPlayer.get(player.id) ?? new Map();
    const rows = weekRows(weeks.map((week) => ({ week, score: weekly.get(week) ?? 0 })), scored.days, { seasonOf: seasonNumber, weekOfDay, rules });
    // A late award can count in a different ledger week than its event day.
    const playedSeasons = new Set(scored.events.map((e) => e.season));
    for (const week of weekly.keys()) if (week <= openWeek) playedSeasons.add(seasonNumber(week));
    return { ...player, playedSeasons, days: scored.days, events: scored.events, rows };
  });
}

// Every day of a season, in order.
export const seasonDays = (info) => { const weeks = seasonWeeks(info); return weeks.length ? daysBetween(addDays(weeks[0], -6), weeks.at(-1)) : []; };

// Pure: one season's standings. LP starts the season at 0.
export function buildSeason({ career, seasonInfo }) {
  const labels = new Map(seasonWeeks(seasonInfo).map((week, i) => [week, i + 1]));
  // Scoreless days and weeks are synthesized for everyone. Only actual participation
  // places a former player on a season board. Filter before assigning places.
  const participants = career.filter((p) => p.active !== false || p.playedSeasons.has(seasonInfo.number));
  const byPlayer = participants.map(({ days, events, rows, ...player }) => ({
    ...player,
    days: days.filter((d) => d.season === seasonInfo.number),
    events: events.filter((e) => e.season === seasonInfo.number),
    rows: rows.filter((r) => r.season === seasonInfo.number).map((r) => ({ ...r, label: labels.get(r.week) })),
  }));
  return standings(byPlayer);
}

const round1 = (x) => (x === null || x === undefined ? x : Math.round(x * 10) / 10);
const round2 = (x) => (x === null || x === undefined ? x : Math.round(x * 100) / 100);
// A day as players see it: LP and what moved it (gain: own event lines, drift: teammates' progress lines, close, penalty). The day's points are never shown. away: a PTO day (only when it is one).
export const publicDay = (d) => (d ? {
  day: d.day, season: d.season, lp: round1(d.lp), band: d.band, gain: round2(d.gain), drift: round2(d.drift ?? 0), close: round2(d.close ?? 0), penalty: round2(d.penalty ?? 0), raid: d.raid, delta: round2(d.delta),
  placing: d.placing, open: d.open, ...(d.away ? { away: true } : {}),
} : null);
// A week as players see it: its points (the week's score), what LP did over it, and the LP it closed on.
const publicWeek = (w) => ({ ...w, gain: round2(w.gain), drift: round2(w.drift ?? 0), close: round2(w.close ?? 0), delta: round2(w.delta), lp: round1(w.lp) });

// Pure: scored events → the board's recent list, newest first: { at, kind, ref, title?, size?, stage?, lp }. at is when it counted
// for LP; lp is what its line moved, up or down. A 0-point row has no line and is not listed. A teammates' progress line
// (kind 'teammates', title "Teammates' progress") is listed right before the event it precedes (after it, with after: true,
// at the 0 floor). labels: store.eventLabels().
export function recentEvents(events, labels = { prs: new Map(), outreach: new Map() }, limit = RECENT_EVENTS) {
  const out = [];
  for (let i = events.length - 1; i >= 0 && out.length < limit; i--) {
    const e = events[i];
    if (e.kind !== 'attendance' && !Number(e.points) && !e.gain) continue;
    const key = e.kind === 'outreach' ? String(e.ref).replace(/:(outreach|reply|meeting|qualified|deal)(?:@.*)?$/, ':$1') : String(e.ref).split('@')[0];
    const tier = labels.tiers?.get(`${e.kind}:${key}`);
    if (e.kind === TEAMMATES) { out.push({ at: e.at, kind: e.kind, ref: e.ref, title: TEAMMATES_TITLE, lp: round2(e.gain), ...(e.after ? { after: true } : {}) }); continue; }
    const item = { at: e.at, kind: e.kind, ref: e.ref, ...(tier ? tierFields(tier) : {}) };
    if (e.kind === 'attendance-refund') {
      item.kind = 'attendance';
      item.ref = 'refund:' + e.ref;
      item.title = 'Attendance refund';
    } else if (e.kind === 'social' || e.kind === 'attendance') {
      const evidence = eventEvidence(e.note);
      item.title = evidence.title ?? (e.kind === 'attendance' ? 'Daily standup' : 'Social post');
      item.url = evidence.url;
    } else if (e.kind === 'outreach') {
      const title = labels.outreach.get(key);
      if (title) item.title = title;
      item.stage = key.slice(key.lastIndexOf(':') + 1);
    } else {
      const pr = labels.prs.get(key);
      if (pr?.title) item.title = pr.title;
      if (pr?.size) item.size = pr.size;
    }
    out.push({ ...item, lp: round2(e.gain) });
  }
  return out;
}

export const publicPlayer = (p) => ({
  id: p.id, name: p.name, lane: p.lane, rank: p.rank, rankName: p.rankName, place: p.place,
  rating: p.rating, atRisk: p.atRisk, placing: p.placing, next: p.next, best: p.best,
  last: p.last ? publicWeek(p.last) : null, today: publicDay(p.today), weeks: p.rows.map(publicWeek), events: p.recent ?? [],
  days: p.days.map(publicDay),
});

const tierFields = (tier) => ({ tier: tier ?? null, tierLabel: IMPACT_TIERS.find((t) => t.id === tier)?.label ?? null });
// Automatic event notes are structured evidence; legacy notes remain plain text.
function eventEvidence(note) {
  try { const value = JSON.parse(note); return value && typeof value === 'object' && !Array.isArray(value) ? value : {}; }
  catch { return {}; }
}
const automaticEvent = (row) => ['attendance', 'attendance-refund', 'social'].includes(row.kind);
function workItem(row) {
  if (row.kind === 'attendance-refund') {
    return { kind: 'attendance', ref: 'refund:' + row.ref, player: row.player, title: 'Attendance refund',
      type: 'Refund', reason: 'Dispute accepted', points: 0, at: row.event_at };
  }
  if (row.kind === 'social' || row.kind === 'attendance') {
    const evidence = eventEvidence(row.note), attendance = row.kind === 'attendance';
    return {
      ...tierFields(row.tier), kind: row.kind, ref: row.ref, player: row.player,
      title: evidence.title ?? (attendance ? 'Daily standup' : 'Social post'),
      url: evidence.url, reason: evidence.reason, source: evidence.source,
      type: attendance ? (evidence.outcome === 'late' ? 'Late' : 'Absent') : 'Post',
      points: attendance ? 0 : row.points, ...(attendance ? { penalty: row.points } : {}),
      at: row.event_at ?? null,
    };
  }
  if (row.repo) {
    const verb = { pr: row.size, ship: 'Shipped', revert: 'Reverted', override: 'Corrected' }[row.kind] ?? row.kind;
    return {
      ...tierFields(row.tier), kind: row.kind, ref: `${row.repo}#${row.number}`, repo: row.repo, number: row.number, player: row.player,
      title: row.title, url: row.url, type: verb, points: row.points, summary: row.summary, reason: row.reason, note: row.note,
      judgeSize: row.judge_size, overrideBy: row.override_by, overrideReason: row.override_reason,
      shipClaimed: Boolean(row.ship_claimed_at), shipConfirmed: Boolean(row.ship_confirmed_at), reverted: Boolean(row.reverted_at), at: row.event_at ?? null,
    };
  }
  if (row.prospect) {
    return {
      ...tierFields(row.tier), kind: row.kind, ref: row.ref, prospect: row.prospect, stage: row.stage, player: row.player, title: row.outreach_label ?? row.prospect,
      type: { outreach: 'Outreach', reply: 'Reply', meeting: 'Meeting', qualified: 'Qualified', deal: 'Deal' }[row.stage] ?? row.stage,
      source: row.source, points: row.points, reason: row.outreach_reason, note: row.note, status: row.status, at: row.occurred_at ?? row.event_at ?? null,
    };
  }
  return { ...tierFields(row.tier), kind: row.kind, ref: row.ref, player: row.player, title: row.note ?? row.ref, type: row.kind, points: row.points, at: row.event_at ?? null };
}

// Pure: { week: { stage: { n, points } } } for the outreach heatmap on a player's page.
export function stagesByWeek(rows) {
  const out = {};
  for (const r of rows) (out[r.week] ??= {})[r.stage] = { n: Math.max(0, r.n), points: r.points };
  return out;
}

// Pure: the rules the pages print.
export const publicRules = () => ({
  ranks: RULES.ranks, bands: RULES.bands, raid: RULES.raid, sizes: RULES.sizes, outreach: RULES.outreach, target: RULES.target,
  demotionBuffer: RULES.demotionBuffer,
});

// Everything the scoring needs from the store, through a moment.
async function career(store, now, { rules = RULES } = {}) {
  const openWeek = weekOf(now);
  const lastClosed = addWeeks(openWeek, -1);
  const [ledger, scores, raidWeeks, pto] = await Promise.all([store.ledgerRows(), store.weeklyScores(), store.hitWeeks(), store.ptoDays?.() ?? []]);
  const players = careerRows({ events: ledgerEvents(ledger), scores, raidWeeks, throughWeek: lastClosed, now, rules, pto });
  return { openWeek, lastClosed, scores, raidWeeks, players };
}
export { career as readCareer };

export async function readBoard(store, now = new Date()) {
  if (store.boardSnapshot) return (await store.boardSnapshot(now)).board;
  return (await readBoardView(store, now)).board;
}

export async function readBoardView(store, now) {
  const [history, labels, goals, sync, stageRows] = await Promise.all([
    () => career(store, now), () => store.eventLabels(), () => store.listRaidGoals(), () => store.getState('last_sync'),
    () => typeof store.allStageCounts === 'function' ? store.allStageCounts() : null,
  ].map((read) => Promise.resolve().then(read)));
  const stagesByPlayer = new Map();
  for (const row of stageRows ?? []) {
    if (!stagesByPlayer.has(row.player)) stagesByPlayer.set(row.player, []);
    stagesByPlayer.get(row.player).push(row);
  }
  const { openWeek, lastClosed, scores, players: all } = history;
  const seasonInfo = seasonOf(openWeek) ?? season(1);
  const players = buildSeason({ career: all, seasonInfo });
  const weeks = seasonWeeks(seasonInfo);
  const closed = weeks.filter((week) => week <= lastClosed);
  const openItems = (await store.weekItems(openWeek)).map(workItem);
  const openScores = new Map(scores.filter((s) => s.week === openWeek).map((s) => [s.player, s.score]));
  const { month, daysLeft } = monthOf(now);
  const bosses = seasonRaids({ seasonInfo, rows: goals, current: month, daysLeft });
  const openDay = dayOf(now);
  const board = {
    demo: false,
    // The company's time zone and week close: the game's days, weeks and dates follow them.
    zone: calendar().timezone, weekClose: calendar().weekClose,
    season: { ...seasonInfo, weekNumber: Math.min(closed.length + 1, weeks.length), totalWeeks: weeks.length, closedWeeks: closed.length, weeksLeft: weeks.length - closed.length, days: seasonDays(seasonInfo) },
    openWeek, lastClosed: closed.at(-1) ?? null, closesAt: closeInstant(openWeek).toISOString(),
    openDay, dayClosesAt: closeInstant(openDay).toISOString(),
    rules: publicRules(),
    players: await Promise.all(players.map(async (p) => {
      // Any player can earn outreach points, so every player who has any carries their stages.
      const stages = stagesByWeek(stageRows ? stagesByPlayer.get(p.id) ?? [] : await store.stageCounts(p.id));
      return { ...publicPlayer({ ...p, recent: recentEvents(p.events, labels) }), openScore: openScores.get(p.id) ?? 0, ...(Object.keys(stages).length ? { stages } : {}) };
    })),
    openItems,
    bosses,
    raid: bosses.find((b) => b.month === month) ?? null,
    seasons: readSeasons(all, seasonInfo, { goals, current: month }),
    lastSync: sync ? JSON.parse(sync) : null,
  };
  return { board, career: history, labels };
}

// A finished season is won on LP at its last close, and whoever finished last buys dinner. A finished
// season also carries its days and weeks (players[].days / weeks, the publicPlayer shapes) and its raid
// months, so the game's rewards (game/shared/rewards.js) still see them after the board has
// moved on to the next season.
export function readSeasons(all, currentSeason, { goals = [], current = null } = {}) {
  const list = [];
  for (let n = 1; n <= currentSeason.number + 1; n++) {
    const info = season(n);
    const live = n === currentSeason.number;
    const future = n > currentSeason.number;
    const players = future ? [] : buildSeason({ career: all, seasonInfo: info }).filter((p) => p.days.length);
    const finished = !live && !future;
    list.push({
      number: n, name: info.name, start: info.start, end: info.end, live,
      players: players.map((p) => {
        const row = { id: p.id, rank: p.rank, rankName: p.rankName, rating: p.rating, place: p.place };
        if (!finished) return row;
        const { days, weeks } = publicPlayer(p);
        return { ...row, days, weeks };
      }),
      winner: finished && players.length ? players[0].name : null,
      shame: finished && players.length ? players.at(-1).name : null,
      ...(finished && current ? { bosses: seasonRaids({ seasonInfo: info, rows: goals, current, daysLeft: null }) } : {}),
    });
  }
  return list;
}

export async function readPlayerWeek(store, playerId, week, now = new Date()) {
  const rows = (await store.weekItems(week, { player: playerId })).filter((r) => r.player === playerId);
  const automatic = rows.some(automaticEvent);
  const history = automatic ? (store.boardSnapshot ? (await store.boardSnapshot(now)).career : await career(store, now)) : null;
  const scored = history?.players.find((p) => p.id === playerId)?.events ?? [];
  const lpByRef = new Map(scored.map((e) => [e.kind + ":" + e.ref, round2(e.gain)]));
  return { week, items: rows.map((row) => ({
    ...workItem(row), ...(automaticEvent(row) ? { lp: lpByRef.get(row.kind + ":" + row.ref) ?? 0 } : {}),
  })), waiting: await store.waiting(playerId) };
}

// An agent's view of the judge: why a PR is worth what it is. PRs only; outreach, social and attendance reasons
// are written from mail and calendar evidence and stay in the game's WORK panel.
// A PR as people write it: 'acme/app#12', 'app#12' (defaultOwner assumed, when given) or its GitHub link → 'owner/repo#n'.
export function prRef(text, defaultOwner = null) {
  const s = String(text ?? '').trim();
  const link = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)(?:[/?#].*)?$/.exec(s);
  if (link) return `${link[1]}#${link[2]}`;
  const ref = /^([\w.-]+(?:\/[\w.-]+)?)#(\d+)$/.exec(s);
  if (!ref || (!ref[1].includes('/') && !defaultOwner)) return null;
  return `${ref[1].includes('/') ? ref[1] : `${defaultOwner}/${ref[1]}`}#${ref[2]}`;
}
const PR_KEY = /^[\w.-]+\/[\w.-]+#\d+$/;
function prStatus(r) {
  if (r.reverted_at) return 'reverted';
  if (r.size == null) return r.judge_error ? 'judge-failed' : 'waiting-for-judge';
  return r.score_pending ? 'waiting-for-score' : 'judged';
}
const agentPr = (r) => ({
  ref: `${r.repo}#${r.number}`, title: r.title, url: r.url, player: scoringRoster().find((p) => p.id === r.player)?.name ?? r.player,
  mergedAt: r.merged_at, status: prStatus(r), size: r.size, ...tierFields(r.tier), points: r.points ?? null, rationale: r.reason ?? null,
  ...(r.override_by ? { judgeSize: r.judge_size, overrideReason: r.override_reason } : {}),
  shipped: Boolean(r.ship_confirmed_at), isRevert: Boolean(r.is_revert),
});
// query: exactly one of { post: Slack ts } | { pr } | { search } | { player, week? } (week: any date in it; default this week).
export async function readAgentPrs(store, query, now = new Date()) {
  if (query.post) {
    const keys = await store.postKeys(query.post);
    // A feed key for work is event:<player>:<ref>; a PR's ref may carry '@…' (a correction).
    const refOf = (key) => key.split(':').slice(2).join(':').split('@')[0];
    const prKeys = keys.filter((k) => k.startsWith('event:') && PR_KEY.test(refOf(k)));
    const refs = [...new Set(prKeys.map(refOf))];
    const prs = refs.length ? (await store.agentPrs({ refs })).map(agentPr) : [];
    return { prs, post: { found: keys.length > 0, otherItems: keys.length - prKeys.length } };
  }
  if (query.pr) return { prs: (await store.agentPrs({ refs: [query.pr] })).map(agentPr) };
  if (query.search) return { prs: (await store.agentPrs({ search: query.search, limit: 10 })).map(agentPr) };
  const week = weekOf(query.week ? `${query.week}T12:00:00Z` : now);
  const prs = await store.agentPrs({ player: query.player, from: closeInstant(addWeeks(week, -1)), to: closeInstant(week), limit: 50 });
  return { week, prs: prs.map(agentPr) };
}

// A closed week's PTO for one player (board player days, publicDay shapes): awayDays counts its game days on PTO, and
// excused is true when the player was away on every weekday (Monday to Friday, by the date a game day is named after)
// of the week, so a week off reads as excused rather than as a week without points.
export function weekAway(days, week) {
  const own = week ? days.filter((d) => weekOfDay(d.day) === week) : [];
  const weekdays = own.filter((d) => { const n = new Date(`${d.day}T12:00:00Z`).getUTCDay(); return n >= 1 && n <= 5; });
  return { awayDays: own.filter((d) => d.away).length, excused: weekdays.length > 0 && weekdays.every((d) => d.away) };
}

// What an agent (or the Slack feed) reads to post the week's standings, for the last week that closed. url: the game's address.
// It keeps the shape of the original app's agent summary (GET /ranked/api/agent/standings); placing and awayDays are added.
export async function readAgentSummary(store, now = new Date(), { url = null } = {}) {
  const board = await readBoard(store, now);
  const week = board.lastClosed;
  const items = week ? (await store.weekItems(week)).map(workItem) : [];
  const biggest = items.filter((i) => i.kind === 'pr' && i.points > 0).sort((a, b) => b.points - a.points)[0] ?? null;
  const deals = items.filter((i) => i.stage === 'deal' && i.points > 0).map((i) => i.prospect);
  const byPoints = board.players.filter((p) => p.last).sort((a, b) => b.last.score - a.last.score);
  return {
    season: board.season.name, week, weekNumber: board.season.closedWeeks, totalWeeks: board.season.totalWeeks, weeksLeft: board.season.weeksLeft,
    standings: board.players.map((p) => ({
      name: p.name, place: p.place, rank: p.rankName, lp: Math.round(p.rating),
      weekChange: p.last ? Math.round(p.last.delta) : null, weekPoints: p.last ? Math.round(p.last.score) : null,
      ...weekAway(p.days, week), placing: Boolean(p.placing),
    })),
    bestWeek: byPoints[0] ? { name: byPoints[0].name, points: Math.round(byPoints[0].last.score) } : null,
    highlights: { biggestPr: biggest ? { player: scoringRoster().find((p) => p.id === biggest.player)?.name, title: biggest.title, size: biggest.type, url: biggest.url, summary: biggest.summary } : null, deals },
    raid: board.raid?.goals.length ? { beaten: board.raid.beaten, total: board.raid.total, reward: board.rules.raid, goals: board.raid.goals.map((g) => ({ goal: g.goal, state: g.state, value: g.value, target: g.target })) } : null,
    url,
  };
}
