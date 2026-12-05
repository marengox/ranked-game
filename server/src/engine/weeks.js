// The calendar: game days, scored weeks and seasons, in the company's time zone. A week closes on the company's week
// close (company.weekClose, e.g. Friday 17:00) in company.timezone, is named by its closing date, and includes
// everything after the previous close, up to and including this one. A game day runs from the close time to the same
// time the next day (weekends included) and is named by the date it closes on. A 24:00 close is the end of the named
// date (its next midnight), so days run midnight to midnight and keep their calendar date.
//
// The calendar is configured from Postgres by loadEngine() (engine/config.js) through useCalendar(); every function
// below reads the live calendar, so callers never pass it around. Seasons come from the seasons table (name, start, end,
// theme); after the last configured season (or when there is none) seasons continue as calendar quarters.
const DAY = 86_400_000;
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
const quarterStart = (date) => { const [y, m] = date.split('-').map(Number); return `${y}-${String(Math.floor((m - 1) / 3) * 3 + 1).padStart(2, '0')}-01`; };
const nextQuarter = (start) => { const [y, m] = start.split('-').map(Number); return m === 10 ? `${y + 1}-01-01` : `${y}-${String(m + 3).padStart(2, '0')}-01`; };

let cal = null;

// options: { timezone, weekClose: { day, time }, seasons: [{ name, start, end, theme? }] (any order), backfillUntil, today }
//   backfillUntil: a closing date; until it closes, late data keeps its real week (the first import of history).
//   today: the date the automatic quarterly seasons are numbered from when no season is configured (default: now).
export function useCalendar({ timezone = 'UTC', weekClose = { day: 'friday', time: '17:00' }, seasons = [], backfillUntil = null, today = null } = {}) {
  const [hour, minute] = String(weekClose.time ?? '17:00').split(':').map(Number);
  const closeDay = DAYS.indexOf(weekClose.day ?? 'friday');
  const sameClose = cal?.timezone === timezone && cal.hour === hour && cal.minute === minute;
  const closes = sameClose ? cal.closes : new Map();
  const fmt = cal?.timezone === timezone ? cal.fmt : new Intl.DateTimeFormat('en-US', { timeZone: timezone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const configured = [...seasons].map((s) => ({ name: s.name, start: String(s.start).slice(0, 10), end: String(s.end).slice(0, 10), theme: s.theme ?? null }))
    .sort((a, b) => a.start.localeCompare(b.start))
    .map((s, i) => ({ number: i + 1, ...s }));
  const anchor = configured.length ? nextQuarter(quarterStart(configured.at(-1).end)) : quarterStart(today ?? iso(Date.now()));
  // Quarters only after the last configured season ends; a gap before the next quarter belongs to no season.
  cal = { closes, timezone, hour: hour || 0, minute: minute || 0, closeDay: closeDay < 0 ? 5 : closeDay, fmt, configured, anchor, backfillUntil: backfillUntil || null, weekClose };
  return cal;
}
useCalendar();
export const calendar = () => cal;

const parts = (instant) => Object.fromEntries(cal.fmt.formatToParts(instant).map((p) => [p.type, p.value]));

// Resolve a local close once per date, including transitions at the configured time.
// In a fold use the earlier occurrence; in a gap move forward by the gap (compatible disambiguation).
function closeMs(day) {
  if (cal.closes.has(day)) return cal.closes.get(day);
  const wall = day * DAY + (cal.hour * 60 + cal.minute) * 60_000;
  const offset = (at) => {
    const p = parts(at);
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - at;
  };
  const before = offset(wall - DAY), after = offset(wall + DAY);
  let at = wall - before;
  if (before !== after && offset(at) !== before && offset(wall - after) === after) at = wall - after;
  cal.closes.set(day, at);
  return at;
}
export const closeInstant = (date) => new Date(closeMs(Date.parse(`${date}T00:00:00Z`) / DAY));
export const addWeeks = (date, n) => iso(Date.parse(`${date}T00:00:00Z`) + n * 7 * DAY);
export const addDays = (date, n) => iso(Date.parse(`${date}T00:00:00Z`) + n * DAY);
const weekday = (date) => new Date(`${date}T00:00:00Z`).getUTCDay();
const localDate = (instant) => { const p = parts(new Date(instant)); return `${p.year}-${p.month}-${p.day}`; };

// The closing date of the week an instant falls in.
export function weekOf(instant) {
  return weekOfDay(dayOf(instant));
}

// Late data never rewrites a closed week: it lands in the week that is open now. The sync and the judge run after the
// work happens, so a week's books stay open for a grace period past the close. During the backfill, and for history
// (readAsHistory), everything keeps its real week.
export const GRACE_MS = 2 * 3_600_000;
export function ledgerWeek(eventAt, now, history = false) {
  const eventWeek = weekOf(eventAt);
  const at = new Date(now).getTime();
  if (history) return eventWeek;
  if (cal.backfillUntil && at <= closeInstant(cal.backfillUntil).getTime()) return eventWeek;
  if (at <= closeInstant(eventWeek).getTime() + GRACE_MS) return eventWeek;
  return weekOf(now);
}

// The instant a ledger row counts at for LP. A verdict decided while its event's game day is still open counts at the
// event's own time; one decided after that day closed counts at the moment it was recorded, on the day then open, so a
// closed day never changes. During the backfill, and for a history row (readAsHistory), everything keeps its own time.
export function ledgerInstant(eventAt, recordedAt, history = false) {
  const event = new Date(eventAt ?? recordedAt), recorded = new Date(recordedAt ?? eventAt);
  if (history || !Number.isFinite(recorded.getTime())) return event;
  if (cal.backfillUntil && recorded.getTime() <= closeInstant(cal.backfillUntil).getTime()) return event;
  return recorded.getTime() > closeInstant(dayOf(event)).getTime() ? recorded : event;
}

// History read after the fact: an event a full read (a mailbox's or LinkedIn account's first read, or a full read again)
// found from before that read started (fullReadAt, engine/ingestion.js). Nobody could have scored it live, so it counts
// on the day it happened. Anything else, including what a full read finds from after it started, is live.
export function readAsHistory(eventAt, fullReadAt) {
  const event = Date.parse(eventAt ?? ''), read = Date.parse(fullReadAt ?? '');
  return Number.isFinite(event) && Number.isFinite(read) && event < read;
}

// Game days. An instant belongs to the game day that closes next (a close itself ends its day).
export function dayOf(instant) {
  const at = +new Date(instant);
  let day = Math.floor(at / DAY);
  while (at > closeMs(day)) day++;
  while (at <= closeMs(day - 1)) day--;
  return iso(day * DAY);
}
// The closing date of a day's week.
export const weekOfDay = (day) => addDays(day, (cal.closeDay - weekday(day) + 7) % 7);
// Every day from one date to another, both included.
export function daysBetween(from, to) {
  const list = [];
  for (let d = from; d <= to; d = addDays(d, 1)) list.push(d);
  return list;
}

// Seasons. A week belongs to the season its closing date falls in.
export function season(number) {
  if (!Number.isInteger(number) || number < 1) return null;
  if (number <= cal.configured.length) return { ...cal.configured[number - 1] };
  let start = cal.anchor;
  for (let n = cal.configured.length + 1; n < number; n++) start = nextQuarter(start);
  return { number, name: `Season ${number}`, start, end: addDays(nextQuarter(start), -1), theme: null };
}
export function seasonOf(date) {
  const day = String(date).slice(0, 10);
  const found = cal.configured.find((s) => day >= s.start && day <= s.end);
  if (found) return { ...found };
  if (day < cal.anchor) return null;
  let n = cal.configured.length + 1;
  for (let s = season(n); s && day > s.end; s = season(++n)) { /* walk forward by quarters */ }
  return season(n);
}
// Configured seasons can leave gaps; from the automatic anchor onwards coverage is continuous.
export function overlapsSeason(start, end) {
  return end >= cal.anchor || cal.configured.some((s) => start <= s.end && s.start <= end);
}
// The first weekly close of the first season: nothing before it is scored. Null before any season exists.
export function firstScoredClose() {
  const first = season(1);
  if (!first) return null;
  let date = weekOf(closeInstant(first.start));
  if (date < first.start) date = addWeeks(date, 1);
  return date;
}
// Nothing before the week ending at the first scored close is read (the start of season 1).
export function historyStart() {
  const first = firstScoredClose();
  return first ? new Date(closeInstant(addWeeks(first, -1))).toISOString() : new Date(0).toISOString();
}
// Every closing date in a season, in order.
export function seasonWeeks(s) {
  const weeks = [];
  let date = weekOf(closeInstant(s.start));
  if (date < s.start) date = addWeeks(date, 1);
  for (; date <= s.end; date = addWeeks(date, 1)) weeks.push(date);
  return weeks;
}
// Direct commits are grouped per local day, and split at the week close so one group never spans two weeks. A group is
// complete once its day is over or its week has closed.
export function workDay(instant) {
  return { day: localDate(instant), week: weekOf(instant) };
}
export function workDayComplete({ day, week }, now) {
  return localDate(now) > day || new Date(now).getTime() > closeInstant(week).getTime();
}

// The first day of the local month an instant falls in, and the days left in it.
export function monthOf(instant) {
  const p = parts(new Date(instant));
  const last = new Date(Date.UTC(+p.year, +p.month, 0)).getUTCDate();
  return { month: `${p.year}-${p.month}-01`, daysLeft: last - +p.day };
}
