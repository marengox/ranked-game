// Model F's player-facing pieces, from the board's per-player `events` (newest first: { at, kind, ref, title?, lp }) and day rows
// ({ day, lp, band, change, gain, penalty, slip, placing }). Pure: no DOM, runs in node. Points never appear here, only LP.
//   gameDayOf(at)         the game day (16:00 PT to 16:00 PT, named by the day it closes) an instant belongs to
//   dayFraction(at)       how far through its game day an instant is, 0..1 (slip is pro rata over the day)
//   kindLabel(event)      "L PR", "Meeting", "Deal" ...
//   eventCards(...)       the events to flash after a refresh: new to this device, of the open game day
//   lpPath(rows, events)  a player's LP as a line: the slip as a slope, each positive or negative event as a step
//   matchDays(player)     the match history: per day the event LP, the slip, the net and the events, newest first
// Boards from before Model F carry no events or gain/slip: everything below then degrades to the plain day-by-day line.

export const f1 = (x) => (Math.round(Number(x) * 10) / 10).toString();
// A signed LP figure with one decimal, always: +6.7, −1.0, ±0.0 (under 0.05 is nothing).
export const signed = (x) => { const n = Math.round(Math.abs(Number(x)) * 10) / 10; return `${n === 0 ? '±' : x > 0 ? '+' : '−'}${n.toFixed(1)}`; };

// In the company's zone (src/data/zone.js; the name PT below is historical: it is whatever zone the board set).
import { gameZone } from './zone.js';
const formatters = new Map();
const zoned = () => { const z = gameZone(); if (!formatters.has(z)) formatters.set(z, new Intl.DateTimeFormat('en-CA', { timeZone: z, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })); return formatters.get(z); };
function ptParts(iso) {
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return null;
  const p = Object.fromEntries(zoned().formatToParts(t).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), minute: Number(p.minute), second: Number(p.second) };
}
export const addDay = (day, n = 1) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

// The game day runs 16:00 PT to 16:00 PT and is named by the date it closes on; 16:00 sharp already belongs to the next one.
export function gameDayOf(at) {
  const p = ptParts(at);
  if (!p) return null;
  return p.hour >= 16 ? addDay(p.date) : p.date;
}
// Hours since 16:00 PT over 24 (a 23 or 25 hour day at a clock change is close enough for a picture).
export function dayFraction(at) {
  const p = ptParts(at);
  if (!p) return 0;
  return (((p.hour - 16 + 24) % 24) + p.minute / 60 + p.second / 3600) / 24;
}

// ---- what an event was ----
const STAGES = { outreach: 'Outreach', reply: 'Reply', meeting: 'Meeting', qualified: 'Qualified', deal: 'Deal' };
const SIZES = { s: 'S', m: 'M', l: 'L' };
// A PR's size may arrive as a field (size / type) or inside the kind ("pr_L", "pr:L", "L"); outreach's stage as a field or the ref's suffix.
export function kindLabel(e) {
  const kind = String(e?.kind ?? '').toLowerCase();
  if (kind === 'raid') return 'Raid';
  if (kind === 'ship') return 'Ship';
  if (kind === 'social') return 'Social post';
  if (kind === 'attendance') {
    const type = String(e?.type ?? '').toLowerCase();
    return type === 'late' ? 'Late' : type === 'absent' ? 'Absent' : 'Attendance';
  }
  if (kind !== 'outreach' && STAGES[kind]) return STAGES[kind];
  const stage = String(e?.stage ?? (kind === 'outreach' ? String(e?.ref ?? '').split(':').at(-1) : '')).toLowerCase();
  if (kind === 'outreach' || STAGES[stage]) return STAGES[stage] ?? 'Outreach';
  const size = SIZES[String(e?.size ?? e?.type ?? '').toLowerCase()] ?? SIZES[(/^(?:pr)?[_:\- ]?([lms])$/.exec(kind) ?? [])[1]] ?? null;
  if (kind.startsWith('pr') || size) return size ? `${size} PR` : 'PR';
  return kind ? kind[0].toUpperCase() + kind.slice(1) : 'Task';
}
export function eventTitle(e) {
  if (e?.title) return String(e.title);
  const ref = String(e?.ref ?? '');
  return /^[^:\s]+:(outreach|reply|meeting|qualified|deal)$/.test(ref) ? ref.split(':')[0].split('#')[0] : ref;
}
export const eventKey = (player, e) => `${player}|${e.at}|${e.kind}|${e.ref}`;
export const isRaid = (e) => String(e?.kind ?? '').toLowerCase() === 'raid';

// ---- event cards ----
// The events worth a card after a refresh: not seen on this device yet and landed in the open game day (older ones are only marked
// seen, so a new device does not replay the season). The viewer's own come first. Each card: { key, player, name, mine, kind, label,
// title, lp, at }. `all` is every event's key: the caller stores them as seen. force: show the seen ones again too (?cards=1).
export function eventCards(board, seen = new Set(), { me = null, force = false, limit = 4 } = {}) {
  const today = board.openDay ?? null, cards = [], all = [];
  for (const p of board.players ?? []) {
    for (const e of p.events ?? []) {
      if (!Number.isFinite(Number(e.lp))) continue;
      const key = eventKey(p.id, e);
      all.push(key);
      if ((!force && seen.has(key)) || (today && gameDayOf(e.at) !== today)) continue;
      cards.push({ key, player: p.id, name: p.name, mine: me === p.id, kind: e.kind, label: kindLabel(e), title: eventTitle(e), lp: Number(e.lp), at: e.at });
    }
  }
  // a long stack keeps the newest (the viewer's first), shown oldest to newest, the viewer's own on top
  const picked = cards.sort((a, b) => Number(b.mine) - Number(a.mine) || String(b.at).localeCompare(String(a.at))).slice(0, limit)
    .sort((a, b) => Number(b.mine) - Number(a.mine) || String(a.at).localeCompare(String(b.at)));
  return { cards: picked, more: Math.max(0, cards.length - limit), all };
}

// ---- the line ----
// rows: the player's day rows in order; offset: the day index of rows[0] on the chart's axis; events: the player's events.
// -> [[x, lp], ...] with x in chart days: day j's close is at x = offset + j, and the day before it ran from x - 1. Within a day the
// line slopes down at the day's slip and steps up at each event, ending on the day's own LP (a raid win steps up at the close). A day whose
// events do not cover its gain and penalties (the list only holds the latest) is drawn straight from the day before. The open day (row.open) ends
// at "now": `until` (an ISO instant) when the board has one, else how far the slip got against the day before's.
export function lpPath(rows, events = [], { offset = 0, until = null } = {}) {
  const byDay = new Map();
  for (const e of events) { const d = gameDayOf(e.at); if (d) (byDay.get(d) ?? byDay.set(d, []).get(d)).push(e); }
  const path = [];
  const put = (x, lp) => { const last = path.at(-1); if (!last || last[0] !== x || last[1] !== lp) path.push([x, lp]); };
  const sum = (list, part) => list.reduce((s, e) => s + part(Number(e.lp)), 0);
  rows.forEach((row, j) => {
    const x1 = offset + j;
    if (!Number.isFinite(row.lp)) return;
    if (j === 0) { put(x1, row.lp); return; }
    const prevRow = rows[j - 1], prev = prevRow.lp, x0 = x1 - 1;
    const own = (byDay.get(row.day) ?? []).slice().sort((a, b) => String(a.at).localeCompare(String(b.at)));
    const raid = Number(row.raid) > 0 ? Number(row.raid) : 0;
    const isOpen = row.open === true || (j === rows.length - 1 && until && gameDayOf(until) === row.day);
    // how far through the day the row's LP is as of, and the slip over the whole day
    let end = 1, rate = Number.isFinite(row.slip) ? row.slip : 0;
    if (isOpen) {
      if (until && gameDayOf(until) === row.day) end = dayFraction(until);
      else if (prevRow.slip < 0 && row.slip <= 0) end = Math.min(1, Math.max(0.02, row.slip / prevRow.slip));
      else if (own.length) end = Math.max(...own.map((e) => dayFraction(e.at)));
      if (prevRow.slip < 0) rate = prevRow.slip;
    }
    const slack = 0.06 + 0.05 * own.length; // each event's LP is rounded on its own
    const covered = Number.isFinite(row.gain) && own.length
      && Math.abs(sum(own, (lp) => Math.max(0, lp)) - row.gain) < slack
      && Math.abs(sum(own, (lp) => Math.min(0, lp)) - (row.penalty ?? 0)) < slack;
    put(x0, prev);
    if (covered) {
      let banked = 0;
      for (const e of own) {
        const f = Math.min(end, dayFraction(e.at)), before = Math.max(0, prev + banked + rate * f);
        banked += Number(e.lp);
        put(x0 + f, before); put(x0 + f, Math.max(0, prev + banked + rate * f));
      }
    }
    if (raid) put(x0 + end, row.lp - raid);
    put(x0 + end, row.lp);
  });
  return path;
}

// ---- the match history ----
// Newest first: { day, gain, penalty, slip, net, raid, lp, band, placing, events: [{ at, kind, label, title, lp }], listed, today } per day.
// gain / slip are null on a board without Model F's fields; `listed` is false when the day's events are not (all) on the board;
// net is the day's change with a raid win (delta + raid).
export function matchDays(player, board = null) {
  const byDay = new Map();
  for (const e of player.events ?? []) { const d = gameDayOf(e.at); if (d) (byDay.get(d) ?? byDay.set(d, []).get(d)).push(e); }
  const rows = player.days ?? [];
  return rows.map((row, j) => {
    const own = (byDay.get(row.day) ?? []).slice().sort((a, b) => String(b.at).localeCompare(String(a.at)));
    const gain = Number.isFinite(row.gain) ? row.gain : null, slip = Number.isFinite(row.slip) ? row.slip : null;
    const penalty = Number.isFinite(row.penalty) ? row.penalty : 0;
    const raid = Number(row.raid) > 0 ? Number(row.raid) : 0;
    const net = Number.isFinite(row.change) ? row.change : Number.isFinite(row.delta) ? row.delta + raid : j > 0 ? row.lp - rows[j - 1].lp : null;
    const listed = gain === null ? own.length > 0 : own.some((e) => Number(e.lp) > 0) || Math.abs(gain) < 0.05;
    return {
      day: row.day, gain, penalty, slip, net, raid, lp: row.lp, band: row.band, placing: Boolean(row.placing),
      events: own.map((e) => ({ at: e.at, kind: e.kind, label: kindLabel(e), title: eventTitle(e), lp: Number(e.lp), url: e.url, source: e.source, reason: e.reason })), listed,
      today: board ? row.day === board.openDay : row.open === true,
    };
  }).reverse();
}
