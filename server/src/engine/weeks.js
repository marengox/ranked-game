// The calendar: game days, scored weeks and seasons, in the company's time zone. A week closes on the company's week
// close (company.weekClose, e.g. Friday 17:00) in company.timezone, is named by its closing date, and includes
// everything after the previous close, up to and including this one. A game day runs from the close time to the same
// time the next day (weekends included) and is named by the date it closes on.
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
  const fmt = new Intl.DateTimeFormat('en-US', { timeZone: timezone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const configured = [...seasons].map((s) => ({ name: s.name, start: String(s.start).slice(0, 10), end: String(s.end).slice(0, 10), theme: s.theme ?? null }))
    .sort((a, b) => a.start.localeCompare(b.start))
    .map((s, i) => ({ number: i + 1, ...s }));
  const anchor = configured.length ? nextQuarter(quarterStart(configured.at(-1).end)) : quarterStart(today ?? iso(Date.now()));
  // Quarters only after the last configured season ends; a gap before the next quarter belongs to no season.
  cal = { timezone, hour: hour || 0, minute: minute || 0, closeDay: closeDay < 0 ? 5 : closeDay, fmt, configured, anchor, backfillUntil: backfillUntil || null, weekClose };
  return cal;
}
useCalendar();
export const calendar = () => cal;

const parts = (instant) => Object.fromEntries(cal.fmt.formatToParts(instant).map((p) => [p.type, p.value]));

// Wall-clock close time on a date → the instant. The offset is read back from the zone, so DST is handled.
export function closeInstant(date) {
  const [y, m, d] = date.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d, cal.hour, cal.minute);
  const p = parts(new Date(guess));
  const shown = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return new Date(guess + (guess - shown));
}
export const addWeeks = (date, n) => iso(Date.parse(`${date}T00:00:00Z`) + n * 7 * DAY);
export const addDays = (date, n) => iso(Date.parse(`${date}T00:00:00Z`) + n * DAY);
const weekday = (date) => new Date(`${date}T00:00:00Z`).getUTCDay();
const localDate = (instant) => { const p = parts(new Date(instant)); return `${p.year}-${p.month}-${p.day}`; };

// The closing date of the week an instant falls in.
export function weekOf(instant) {
  const at = new Date(instant);
  const today = localDate(at);
  const close = addDays(today, (cal.closeDay - weekday(today) + 7) % 7);
  return at.getTime() <= closeInstant(close).getTime() ? close : addWeeks(close, 1);
}

// Late data never rewrites a closed week: it lands in the week that is open now. The sync and the judge run after the
// work happens, so a week's books stay open for a grace period past the close. During the backfill, everything keeps
// its real week.
export const GRACE_MS = 2 * 3_600_000;
export function ledgerWeek(eventAt, now) {
  const eventWeek = weekOf(eventAt);
  const at = new Date(now).getTime();
  if (cal.backfillUntil && at <= closeInstant(cal.backfillUntil).getTime()) return eventWeek;
  if (at <= closeInstant(eventWeek).getTime() + GRACE_MS) return eventWeek;
  return weekOf(now);
}

// Game days. An event counts toward the game day of its own time (dayOf), however late it was recorded.
export function dayOf(instant) {
  const at = new Date(instant);
  const today = localDate(at);
  return at.getTime() <= closeInstant(today).getTime() ? today : addDays(today, 1);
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
