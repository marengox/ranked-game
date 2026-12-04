// PTO from Calendar out-of-office events: with the admin's option on, each connected player's out-of-office events mark
// the game days they cover as PTO (engine/store.js syncCalendarPto), from the open game day to HORIZON days ahead. A
// day an event no longer covers clears; a day the player set or unmarked themselves is theirs (the store keeps it).
import { CALENDAR_SCOPE } from './client.js';
import { addDays, closeInstant, dayOf, daysBetween, workDay } from '../../engine/weeks.js';

export const HORIZON = 28;
// A timed event makes a day PTO when it covers at least half a working day of it (the company's local date).
export const MIN_MINUTES = 4 * 60;
const DAY = 86_400_000, STEP = 15 * 60_000;

// Pure: the days in [from, to] an out-of-office event covers. An all-day event covers its dates (the end is exclusive);
// a timed one each local date it covers for at least MIN_MINUTES. A cancelled event, or any other kind, covers none.
export function outOfOfficeDays(event, { from, to }) {
  if (!event || event.status === 'cancelled' || event.eventType !== 'outOfOffice') return [];
  const inWindow = (day) => day >= from && day <= to;
  if (event.start?.date && event.end?.date) {
    return event.end.date > event.start.date ? daysBetween(event.start.date, addDays(event.end.date, -1)).filter(inWindow) : [];
  }
  const lo = Math.max(Date.parse(event.start?.dateTime), Date.parse(from + 'T00:00:00Z') - 2 * DAY);
  const hi = Math.min(Date.parse(event.end?.dateTime), Date.parse(to + 'T00:00:00Z') + 3 * DAY);
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi <= lo) return [];
  const minutes = new Map();
  for (let at = lo; at < hi; at += STEP) {
    const day = workDay(at).day;
    minutes.set(day, (minutes.get(day) ?? 0) + Math.min(STEP, hi - at) / 60_000);
  }
  return [...minutes].filter(([day, n]) => n >= MIN_MINUTES && inWindow(day)).map(([day]) => day).sort();
}

// players: [{ id, email }], the connected calendars. google.get(subject, scope, url) is the only Google seam.
// sync({ store, now, log }) returns { players, marked, cleared, pending }: players read, days marked and cleared, and
// calendars that could not be read (retried on the next pass; their days stay as they were). Store failures throw.
export function createPto({ google, players = [], horizon = HORIZON }) {
  const scope = google?.calendarScope || CALENDAR_SCOPE;
  async function events(email, from, to) {
    const params = { eventTypes: 'outOfOffice', singleEvents: 'true', maxResults: '250',
      timeMin: new Date(closeInstant(addDays(from, -1)).getTime() - DAY).toISOString(), timeMax: new Date(closeInstant(to).getTime() + DAY).toISOString() };
    const all = [], seen = new Set();
    let pageToken;
    do {
      const query = new URLSearchParams(params);
      if (pageToken) query.set('pageToken', pageToken);
      const page = await google.get(email, scope, 'https://www.googleapis.com/calendar/v3/calendars/primary/events?' + query);
      if (!page || (page.items != null && !Array.isArray(page.items))) throw new Error('Invalid Google list response: items');
      all.push(...(page.items ?? []));
      pageToken = page.nextPageToken;
      if (pageToken && (typeof pageToken !== 'string' || seen.has(pageToken))) throw new Error('Invalid Google pagination token');
      if (pageToken) seen.add(pageToken);
    } while (pageToken);
    return all;
  }
  async function sync({ store, now = new Date(), log = () => {} }) {
    const from = dayOf(now), to = addDays(from, horizon - 1);
    const result = { players: 0, marked: 0, cleared: 0, pending: 0 };
    for (const player of players) {
      let days;
      try {
        days = [...new Set((await events(player.email, from, to)).flatMap((event) => outOfOfficeDays(event, { from, to })))];
      } catch (error) {
        result.pending++;
        log('ranked_pto_pending', { player: player.id, reason: error.message, status: error.status });
        continue;
      }
      const { marked, cleared } = await store.syncCalendarPto({ player: player.id, from, to, days });
      result.players++; result.marked += marked; result.cleared += cleared;
    }
    return result;
  }
  return { sync };
}
