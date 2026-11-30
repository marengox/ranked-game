// Push for Gmail and Calendar, only when the app is publicly reachable and the admin configured it:
// - Gmail: users.watch on each mailbox publishes to the admin's Pub/Sub topic; the push subscription calls
//   /hooks/google/gmail with an OIDC token (push.js verifies it). Watches expire after 7 days and are renewed.
// - Calendar: a web_hook channel per calendar calls /hooks/google/calendar with the channel token.
// - Meeting timers: a meeting that ends within the next day requests its calendar's pass a minute after it ends.
// players: the mailboxes [{ id, email }]. config: { gmailEnabled, calendarEnabled, gmailTopic, calendarAddress, calendarToken }.
import { randomUUID } from 'node:crypto';
import { CALENDAR_SCOPE, GMAIL_SCOPE } from './client.js';

const DAY = 86400_000;
export const renewSoon = (state, now = Date.now()) => !state || !Number.isFinite(Number(state.expiration)) || Number(state.expiration) < now + 2 * DAY;

export function meetingTimers(events, now = Date.now(), cap = 1000) {
  const unique = new Map();
  for (const event of events) {
    const end = Date.parse(event.end?.dateTime);
    if (event.status === 'cancelled' || !Number.isFinite(end) || end <= now - 60_000 || end > now + DAY) continue;
    const key = event.mailbox + ':' + event.id;
    unique.set(key, { key, at: Math.max(now, end + 60_000) });
  }
  return [...unique.values()].sort((a, b) => a.at - b.at || a.key.localeCompare(b.key)).slice(0, cap);
}

export function createWatches({ store, google, config, kick, players = [], log = () => {}, now = Date.now,
  setTimeout: later = setTimeout, clearTimeout: cancel = clearTimeout, uuid = randomUUID, timerCap = 1000 }) {
  const timers = new Map();
  let closed = false, refreshing = null, refreshAgain = false;
  const calendarScope = google?.calendarScope || CALENDAR_SCOPE;
  // sync_state.value is text: what we keep there is JSON. A value that is not JSON (or an older plain string) reads as missing,
  // so the watch or channel is simply made again.
  const readState = async (key) => { const raw = await store.getState(key); if (raw == null || typeof raw === 'object') return raw; try { return JSON.parse(raw); } catch { return null; } };
  const writeState = (key, value) => store.setState(key, JSON.stringify(value));
  async function post(email, scope, url, body) {
    const response = await google.fetch(url, {
      method: 'POST', headers: { Authorization: 'Bearer ' + await google.token(email, scope), 'Content-Type': 'application/json' },
      body: JSON.stringify(body), signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) {
      // Google's error for a watch or channel call names a configuration problem (a topic in the wrong project, a
      // missing permission), never message content, so it is safe to log and it says what to fix.
      const detail = await response.json().then((b) => b?.error, () => null);
      const why = detail ? ': ' + [detail.status, detail.message].filter(Boolean).join(' ').slice(0, 300) : '';
      throw new Error('Google watch request failed (HTTP ' + response.status + ')' + why);
    }
    return response.status === 204 ? null : response.json();
  }
  async function renew() {
    if (closed) return;
    for (const player of players) {
      const email = player.email;
      if (config.gmailEnabled) {
        try {
          const key = 'gmail_watch:' + email;
          const previous = await readState(key);
          if (renewSoon(previous, now())) {
            const watch = await post(email, GMAIL_SCOPE, 'https://gmail.googleapis.com/gmail/v1/users/me/watch',
              { topicName: config.gmailTopic, labelIds: ['INBOX'], labelFilterBehavior: 'include' });
            if (!Number.isFinite(Number(watch.expiration)) || Number(watch.expiration) <= now()) throw new Error('Invalid Gmail watch expiration');
            await writeState(key, { expiration: String(watch.expiration), historyId: String(watch.historyId) });
          }
        } catch (error) { log('ranked_gmail_watch_failed', { email, error: error.message }); }
      }
      if (config.calendarEnabled) {
        try {
          const key = 'calendar_channel:' + email;
          const previous = await readState(key);
          // A failed stop is retained for retry; only the current channel reaches the hook.
          if (previous?.retired) {
            await stopChannel(email, previous.retired);
            delete previous.retired;
            await writeState(key, previous);
          }
          if (renewSoon(previous, now())) {
            const channel = await post(email, calendarScope, 'https://www.googleapis.com/calendar/v3/calendars/primary/events/watch',
              { id: uuid(), type: 'web_hook', address: config.calendarAddress,
                token: config.calendarToken, expiration: String(now() + 7 * DAY) });
            if (!channel.id || !channel.resourceId || !Number.isFinite(Number(channel.expiration)) || Number(channel.expiration) <= now()) throw new Error('Invalid Calendar channel');
            const next = { id: channel.id, resourceId: channel.resourceId, expiration: String(channel.expiration) };
            if (previous?.id) next.retired = { id: previous.id, resourceId: previous.resourceId };
            await writeState(key, next);
            if (next.retired) {
              await stopChannel(email, next.retired);
              delete next.retired; await writeState(key, next);
            }
          }
        } catch (error) { log('ranked_calendar_channel_failed', { email, error: error.message }); }
      }
    }
  }
  async function stopChannel(email, channel) {
    try { await post(email, calendarScope, 'https://www.googleapis.com/calendar/v3/channels/stop', channel); }
    catch (error) { if (!/HTTP (404|410)/.test(error.message)) throw error; }
  }
  async function hasChannel(id) {
    for (const player of players) if ((await readState('calendar_channel:' + player.email))?.id === id) return true;
    return false;
  }
  async function refresh() {
    const events = [];
    for (const player of players) {
      let pageToken;
      try {
        do {
          const page = await google.listEvents(player.email, { timeMin: new Date(now() - 60_000).toISOString(), timeMax: new Date(now() + DAY).toISOString(), pageToken });
          events.push(...(page.items || []).map((event) => ({ ...event, mailbox: player.email })));
          pageToken = page.nextPageToken;
        } while (pageToken && !closed);
      } catch (error) {
        // Keep reminders on a transient outage rather than replace them with an incomplete snapshot.
        log('ranked_calendar_timers_failed', { email: player.email, error: error.message }); return;
      }
    }
    if (closed) return;
    const plan = meetingTimers(events, now(), timerCap);
    for (const timer of timers.values()) cancel(timer);
    timers.clear();
    for (const item of plan) {
      const mailbox = item.key.slice(0, item.key.lastIndexOf(':'));
      const player = players.find((p) => p.email === mailbox)?.id ?? mailbox;
      const timer = later(() => { timers.delete(item.key); if (!closed) kick('calendar:' + player, { player }); }, Math.max(0, item.at - now()));
      timer.unref?.(); timers.set(item.key, timer);
    }
  }
  return {
    renew, hasChannel,
    async playerOfChannel(id) {
      for (const player of players) if ((await readState('calendar_channel:' + player.email))?.id === id) return player.id;
      return null;
    },
    refreshTimers() {
      if (closed || !config.calendarEnabled) return Promise.resolve();
      if (refreshing) { refreshAgain = true; return refreshing; }
      refreshing = (async () => {
        do { refreshAgain = false; await refresh(); } while (refreshAgain && !closed);
      })().finally(() => { refreshing = null; });
      return refreshing;
    },
    close() { closed = true; for (const timer of timers.values()) cancel(timer); timers.clear(); },
  };
}
