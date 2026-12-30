// Standup attendance: for each occurrence of the company's standup series, a player who accepted (or did not answer)
// and then joined late or not at all loses LP (RULES.attendance). Evidence is the Calendar RSVP observed before the
// start and Google Meet's conference records, read through the organizer's account.
import { RULES } from '../../engine/rules.js';
import { CALENDAR_SCOPE, MEET_SCOPE } from './client.js';
import { meetingCode } from './meet.js';

const DAY = 86400_000;
const MEET = 'https://meet.googleapis.com/v2';
const iso = (at) => new Date(at).toISOString();
const email = (value) => String(value || '').trim().toLowerCase();
const userId = (value) => typeof value === 'string' && /^(users\/)?[0-9]+$/.test(value) ? 'users/' + value.replace(/^users\//, '') : null;
const expected = new Set(['accepted', 'tentative', 'needsAction']);
const encode = (parts) => parts.map(encodeURIComponent).join(':');

const parseKnownTitles = (raw) => {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed.filter((id) => typeof id === 'string' && id);
  } catch { /* legacy single seriesId string */ }
  return typeof raw === 'string' && raw.trim() ? [raw.trim()] : [];
};

const titleKey = (calendar, title) => 'ranked_attendance:title:' + encode([email(calendar), title.toLowerCase()]);

// Calendar scoring excludes standups even when attendance penalties are off. A renamed occurrence of a
// configured series is still a standup: share the series ids the attendance pass already resolved.
export async function standupMatcher(store, { calendar, title, seriesId } = {}) {
  const ids = title && calendar && store ? parseKnownTitles(await store.getState(titleKey(calendar, title))) : [];
  if (seriesId) ids.push(seriesId);
  const wanted = title?.trim().toLowerCase();
  return (event) => {
    const name = String(event.summary ?? '').trim().toLowerCase();
    return ids.includes(event.recurringEventId) || (wanted && name === wanted)
      || /^(?:team\s+)?stand[\s-]?up$|\bdaily\s+(?:stand[\s-]?up|scrum)\b/.test(name);
  };
}

function json(value, name) {
  try { return JSON.parse(value); } catch { throw new Error(name + ' must be valid JSON'); }
}
// The standup series: [{ calendar: organizer's mailbox, seriesId?: recurring event id, title?: event title }]. A title
// is resolved once to the recurring series whose instances carry it, and remembered.
export function configuration(series) {
  if (!series || (Array.isArray(series) && !series.length)) return [];
  const valid = Array.isArray(series) && series.every((s) => s && typeof s.calendar === 'string' &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.calendar) &&
    ((typeof s.seriesId === 'string' && s.seriesId.trim()) || (typeof s.title === 'string' && s.title.trim())));
  if (!valid) throw new Error('The standup series needs an organizer calendar (email) and a recurring event id or title');
  return [...new Map(series.map((s) => {
    const entry = { calendar: email(s.calendar), ...(s.seriesId?.trim() ? { seriesId: s.seriesId.trim() } : { title: s.title.trim() }) };
    return [encode([entry.calendar, entry.seriesId ?? 'title:' + entry.title.toLowerCase()]), entry];
  })).values()];
}
// Player id -> immutable Google account id (the OpenID subject of their connection, or one an admin entered).
// Never an email or a display name: Meet reports signed-in participants only by account id.
export function identities(userIds = {}) {
  const ids = userIds instanceof Map ? Object.fromEntries(userIds) : userIds;
  if (!ids || typeof ids !== 'object' || Array.isArray(ids)) throw new Error('Google user ids must map player ids to immutable Google account ids');
  const result = new Map(), used = new Set();
  for (const [player, value] of Object.entries(ids)) {
    if (value == null || value === '') continue;
    const id = userId(value);
    if (!id || used.has(id)) throw new Error('Google user ids must be unique numeric Google account ids (optionally prefixed users/)');
    result.set(player, id); used.add(id);
  }
  return result;
}
function schedule(event) {
  return { start: event.start?.dateTime, end: event.end?.dateTime, meetingCode: meetingCode(event) };
}
function snapshot(event, players, at) {
  const responses = {};
  for (const player of players) {
    const address = email(player.email), attendee = event.attendees?.find((a) => email(a.email) === address);
    responses[player.id] = {
      email: address,
      responseStatus: event.attendeesOmitted ? 'unknown' : attendee ? (attendee.responseStatus || 'needsAction') :
        email(event.organizer?.email) === address ? 'accepted' : 'notInvited',
    };
  }
  return { observedAt: iso(at), ...schedule(event), responses };
}

// Explicit opt-in only: null without a configured series. The connector calls sync({ store, now, log }) from the
// 'attendance' source. google.get(subject, scope, url) is the only Google seam. userIds maps player ids to immutable
// Google account ids; no People/Directory scope is needed. State is text JSON per series in sync_state. Keep it
// across restarts: losing it loses the pre-start RSVP evidence. Snapshots are never backfilled.
// sync returns { seen, snapshots, awarded, exempt, pending }. Pending is retryable; store failures throw.
export function createAttendance({ google, series: configured = [], userIds = {}, players = [], rules = () => RULES.attendance, title = 'Daily standup' } = {}) {
  const series = configuration(configured);
  if (!series.length) return null;
  const ids = identities(userIds);
  const linkedIds = new Set(players.map((player) => ids.get(player.id)).filter(Boolean));
  const calendarScope = google?.calendarScope || CALENDAR_SCOPE;
  const penalties = () => rules();

  async function list(subject, scope, path, field, params = {}, observe = () => {}) {
    const result = [], tokens = new Set();
    let pageToken;
    do {
      const query = new URLSearchParams(params);
      if (pageToken) query.set('pageToken', pageToken);
      const page = await google.get(subject, scope, path + '?' + query);
      if (!page || (page[field] != null && !Array.isArray(page[field]))) throw new Error('Invalid Google list response: ' + field);
      await observe(page[field] || []);
      result.push(...(page[field] || []));
      pageToken = page.nextPageToken;
      if (pageToken && (typeof pageToken !== 'string' || tokens.has(pageToken))) throw new Error('Invalid Google pagination token');
      if (pageToken) tokens.add(pageToken);
    } while (pageToken);
    return result;
  }

  async function evidence(calendar, occurrence, at) {
    const start = Date.parse(occurrence.start), end = Date.parse(occurrence.end);
    // Filter by code on the server: ConferenceRecord.space is a resource name,
    // not a meeting code. Check time overlap locally, including active records.
    // Do not filter out null end_time: an additional active record must block.
    const records = await list(calendar, MEET_SCOPE, MEET + '/conferenceRecords', 'conferenceRecords', {
      pageSize: '100', filter: 'space.meeting_code = "' + occurrence.meetingCode + '" AND start_time < "' + iso(end) + '"',
    });
    const conferences = [];
    for (const record of records) {
      const from = Date.parse(record.startTime), to = Date.parse(record.endTime);
      if (!Number.isFinite(from)) throw new Error('Missing conference start');
      if (from >= end || (Number.isFinite(to) && to <= start)) continue;
      if (!/^conferenceRecords\/[^/]+$/.test(record.name) || !Number.isFinite(to) || to <= from || to > at) throw new Error('Conference not ended');
      conferences.push(record);
    }
    if (!conferences.length) throw new Error('Missing overlapping conference evidence');
    const firstJoins = new Map(), sessions = [];
    for (const record of conferences) {
      const participants = await list(calendar, MEET_SCOPE, MEET + '/' + record.name + '/participants', 'participants', { pageSize: '100' });
      if (!participants.length) throw new Error('Missing participant evidence');
      for (const participant of participants) {
        const id = /^users\/[0-9]+$/.test(participant.signedinUser?.user) ? participant.signedinUser.user : null;
        // A malformed signed-in record is unavailable evidence, not a guest.
        if (participant.signedinUser && !id) throw new Error('Unverified participant identity');
        if (!id && !participant.anonymousUser && !participant.phoneUser) throw new Error('Missing participant identity');
        // Attendance requires the player's linked Google account. Anonymous,
        // phone and unlinked guests (including notetakers) neither count as a
        // player nor block the meeting. Never infer identity from a name/email.
        if (!linkedIds.has(id)) continue;
        const participantStart = Date.parse(participant.earliestStartTime), participantEnd = Date.parse(participant.latestEndTime);
        if (!participant.name?.startsWith(record.name + '/participants/') || !Number.isFinite(participantStart) ||
          !Number.isFinite(participantEnd) || participantEnd < participantStart || participantEnd > at) throw new Error('Participant not ended');
        const all = await list(calendar, MEET_SCOPE, MEET + '/' + participant.name + '/participantSessions', 'participantSessions', { pageSize: '100' });
        if (!all.length) throw new Error('Missing participant sessions');
        let earliest = Infinity, latest = -Infinity;
        for (const session of all) {
          const join = Date.parse(session.startTime), leave = Date.parse(session.endTime);
          if (!Number.isFinite(join) || !Number.isFinite(leave) || leave < join || leave > at ||
            join < Date.parse(record.startTime) || leave > Date.parse(record.endTime)) throw new Error('Incomplete participant session');
          earliest = Math.min(earliest, join); latest = Math.max(latest, leave);
          sessions.push({ conference: record.name, participant: participant.name, userId: id, name: session.name ?? null, startTime: session.startTime, endTime: session.endTime });
          if (join < end && leave > start) firstJoins.set(id, Math.min(firstJoins.get(id) ?? Infinity, join));
        }
        if (earliest !== participantStart || latest !== participantEnd) throw new Error('Incomplete participant session history');
      }
    }
    return { firstJoins, conferences: conferences.map(({ name, space, startTime, endTime }) => ({ name, space, startTime, endTime })), sessions };
  }

  async function hasUnresolved(store, calendar, seriesId) {
    const raw = await store.getState('ranked_attendance:v1:' + encode([calendar, seriesId]));
    if (!raw) return false;
    try {
      const st = typeof raw === 'string' ? JSON.parse(raw) : raw;
      return Object.values(st?.occurrences ?? {}).some((entry) => !entry.cancelled && !players.every((p) => entry.done?.[p.id]));
    } catch { return false; }
  }

  // A title names every active recurring series whose instances in the past or coming week carry that exact title,
  // plus any previously tracked series that still has an unresolved occurrence.
  async function resolveTitles(store, { calendar, title: wanted }, at) {
    const key = titleKey(calendar, wanted);
    const previous = parseKnownTitles(await store.getState(key));
    const events = await list(calendar, calendarScope, 'https://www.googleapis.com/calendar/v3/calendars/' + encodeURIComponent(calendar) + '/events', 'items', {
      singleEvents: 'true', maxResults: '250', q: wanted, timeMin: iso(at - 7 * DAY), timeMax: iso(at + 7 * DAY),
    });
    const active = [...new Set(events
      .filter((e) => e.recurringEventId && e.status !== 'cancelled' && String(e.summary ?? '').trim().toLowerCase() === wanted.toLowerCase())
      .map((e) => e.recurringEventId))];
    const carry = [];
    for (const id of previous) if (!active.includes(id) && await hasUnresolved(store, calendar, id)) carry.push(id);
    const resolved = [...active, ...carry];
    if (resolved.length) await store.setState(key, JSON.stringify(resolved));
    return resolved;
  }

  async function sync({ store, now = new Date(), log = () => {} }) {
    const started = performance.now();
    const suppliedAt = new Date(typeof now === 'function' ? now() : now).getTime();
    if (!Number.isFinite(suppliedAt)) throw new Error('Attendance sync requires a valid now');
    // A Date may be the parent's much earlier sync-start time. Never stamp an
    // HTTP observation earlier than the real wall clock (or elapsed sync time).
    // Tests/simulations inject a clock function instead of a historical Date.
    const clock = typeof now === 'function' ? () => new Date(now()).getTime() :
      () => Math.max(Date.now(), suppliedAt + Math.floor(performance.now() - started));
    const at = clock();
    const result = { seen: 0, snapshots: 0, awarded: 0, exempt: 0, pending: 0 };
    const pending = (entry, why, detail = {}) => {
      entry.pending = why; result.pending++;
      log('ranked_attendance_pending', { ...detail, reason: why });
    };
    const targets = [];
    const seenTargets = new Set();
    for (const configuredSeries of series) {
      const { calendar } = configuredSeries;
      let idsToSync;
      if (configuredSeries.seriesId) {
        idsToSync = [configuredSeries.seriesId];
      } else {
        try { idsToSync = await resolveTitles(store, configuredSeries, at); }
        catch (error) { result.pending++; log('ranked_attendance_pending', { calendar, reason: error.message, status: error.status }); continue; }
        if (!idsToSync.length) { result.pending++; log('ranked_attendance_pending', { calendar, reason: 'No recurring event with that title' }); continue; }
      }
      for (const seriesId of idsToSync) {
        const pair = encode([calendar, seriesId]);
        if (seenTargets.has(pair)) continue;
        seenTargets.add(pair);
        targets.push({ calendar, seriesId });
      }
    }
    for (const { calendar, seriesId } of targets) {
      const key = 'ranked_attendance:v1:' + encode([calendar, seriesId]);
      const raw = await store.getState(key);
      const state = raw == null ? { version: 1, enabledAt: iso(at), occurrences: {} } : typeof raw === 'string' ? json(raw, key) : structuredClone(raw);
      if (state?.version !== 1 || !Number.isFinite(Date.parse(state.enabledAt)) || !state.occurrences || typeof state.occurrences !== 'object' || Array.isArray(state.occurrences)) {
        throw new Error('Invalid attendance state: ' + key);
      }
      const save = () => store.setState(key, JSON.stringify(state));
      // Enablement is durable even if the first Google request fails.
      if (raw == null) await save();
      const base = 'https://www.googleapis.com/calendar/v3/calendars/' + encodeURIComponent(calendar) + '/events/';
      const current = new Map();
      const remember = (event, observedAt) => {
        if (!event.id || event.recurringEventId !== seriesId) return;
        const known = state.occurrences[event.id];
        const start = Date.parse(event.start?.dateTime), end = Date.parse(event.end?.dateTime);
        const original = Date.parse(event.originalStartTime?.dateTime);
        // Moving an old occurrence into the future is not a new occurrence.
        if (!known && (!Number.isFinite(start) || !Number.isFinite(end) || end <= start ||
          !Number.isFinite(original) || original <= Date.parse(state.enabledAt) || start <= Date.parse(state.enabledAt))) return;
        const entry = known || { eventId: event.id, originalStart: event.originalStartTime.dateTime, ...schedule(event), done: {} };
        state.occurrences[event.id] = entry;
        current.set(event.id, event);
        result.seen++;
        if (entry.cancelled || players.every((p) => entry.done[p.id])) return;
        if (event.status === 'cancelled') {
          entry.cancelled = true; delete entry.pending; result.exempt++; return;
        }
        if (event.status !== 'confirmed') { pending(entry, 'Calendar occurrence not confirmed'); return; }
        if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) { pending(entry, 'Invalid Calendar occurrence time'); return; }
        if (Number.isFinite(observedAt) && observedAt <= start && observedAt >= Date.parse(state.enabledAt)) {
          Object.assign(entry, schedule(event));
          entry.snapshot = snapshot(event, players, observedAt);
          delete entry.pending; result.snapshots++;
        }
      };
      let persistenceError;
      try {
        await list(calendar, calendarScope, base + encodeURIComponent(seriesId) + '/instances', 'items', {
          showDeleted: 'true', maxResults: '250',
          timeMin: iso(Math.max(Date.parse(state.enabledAt), at - 7 * DAY)), timeMax: iso(at + 7 * DAY),
        }, async (page) => {
          const observedAt = clock();
          for (const event of page) remember(event, observedAt);
          // A later-page failure must not resurrect an older accepted RSVP
          // after we have already observed a valid pre-start decline.
          try { await save(); } catch (error) { persistenceError = error; throw error; }
        });
      } catch (error) {
        if (persistenceError) throw persistenceError;
        pending(state, error.message, { calendar, seriesId, status: error.status });
        await save(); continue; // never finalize from an incomplete Calendar read
      }
      delete state.pending;
      // Pending occurrences survive the look-behind window. Refresh them before
      // finalizing, especially to notice sparse/late cancellations.
      for (const entry of Object.values(state.occurrences)) {
        if (entry.cancelled || players.every((p) => entry.done[p.id]) || current.has(entry.eventId)) continue;
        try {
          const event = await google.get(calendar, calendarScope, base + encodeURIComponent(entry.eventId));
          if (event.id !== entry.eventId || event.recurringEventId !== seriesId) throw new Error('Calendar occurrence no longer verified');
          remember(event, clock());
        } catch (error) { pending(entry, error.message, { calendar, seriesId, occurrence: entry.eventId, status: error.status }); }
      }
      // Pre-start RSVP observations must survive a crash or later Meet failure.
      await save();
      for (const [id, event] of current) {
        const entry = state.occurrences[id], snap = entry.snapshot;
        if (entry.cancelled || players.every((p) => entry.done[p.id]) || at < Date.parse(entry.end)) continue;
        if (!snap || Date.parse(snap.observedAt) > Date.parse(snap.start)) { pending(entry, 'Missing pre-start RSVP snapshot'); continue; }
        const latest = schedule(event);
        if (event.status !== 'confirmed' || latest.start !== snap.start || latest.end !== snap.end ||
          latest.meetingCode !== snap.meetingCode || !snap.meetingCode) { pending(entry, 'Calendar schedule or Meet code changed after snapshot'); continue; }
        const candidates = [];
        for (const player of players) {
          if (entry.done[player.id]) continue;
          const response = snap.responses[player.id]?.responseStatus;
          const liveResponse = snapshot(event, players, at).responses[player.id]?.responseStatus;
          if (liveResponse !== response) {
            pending(entry, 'RSVP changed between observations; transition time is unverified', { player: player.id });
            continue;
          }
          if (response === 'declined' || response === 'notInvited') {
            entry.done[player.id] = { result: response }; result.exempt++; continue;
          }
          if (!expected.has(response)) { pending(entry, 'Missing RSVP evidence', { player: player.id }); continue; }
          if (!ids.has(player.id)) { pending(entry, 'Missing verified Google user id', { player: player.id }); continue; }
          candidates.push(player);
        }
        if (!candidates.length) continue;
        let proof;
        // Meet conference records belong to the event's organizer; if standupCalendar is an attendee and the organizer
        // is a connected player, read Meet through the organizer first so declined/absent standupCalendar days still work.
        const organizer = email(event.organizer?.email);
        const meetSubjects = organizer && organizer !== calendar && players.some((p) => email(p.email) === organizer)
          ? [organizer, calendar] : [calendar];
        let evidenceError;
        for (const subject of meetSubjects) {
          try { proof = await evidence(subject, snap, at); evidenceError = null; break; }
          catch (error) { evidenceError = error; }
        }
        if (evidenceError) { pending(entry, evidenceError.message, { calendar, seriesId, occurrence: id, status: evidenceError.status }); continue; }
        // A late cancellation is an exemption, including one which arrived
        // while we were reading Meet. Recheck immediately before finalization.
        let finalResponses;
        try {
          const fresh = await google.get(calendar, calendarScope, base + encodeURIComponent(entry.eventId));
          if (fresh.id !== entry.eventId || fresh.recurringEventId !== seriesId) throw new Error('Calendar occurrence no longer verified');
          if (fresh.status === 'cancelled') {
            entry.cancelled = true; delete entry.pending; result.exempt++; continue;
          }
          finalResponses = snapshot(fresh, players, at).responses;
          const latest = schedule(fresh);
          if (fresh.status !== 'confirmed' || latest.start !== snap.start || latest.end !== snap.end || latest.meetingCode !== snap.meetingCode) {
            throw new Error('Calendar schedule or Meet code changed during evidence collection');
          }
        } catch (error) { pending(entry, error.message, { calendar, seriesId, occurrence: entry.eventId, status: error.status }); continue; }
        for (const player of candidates) {
          if (finalResponses[player.id]?.responseStatus !== snap.responses[player.id]?.responseStatus) {
            pending(entry, 'RSVP changed during collection; transition time is unverified', { player: player.id });
            continue;
          }
          const id = ids.get(player.id), join = proof.firstJoins.get(id);
          const PENALTIES = penalties();
          const outcome = join == null ? 'absent' : join > Date.parse(snap.start) + PENALTIES.graceMinutes * 60_000 ? 'late' : 'on_time';
          if (outcome !== 'on_time') {
            const note = {
              calendar, seriesId, occurrence: entry.eventId, originalStart: entry.originalStart,
              player: player.id, userId: id, identityPolicy: 'linked_google_account_only', outcome, meetingCode: snap.meetingCode,
              title, url: 'https://meet.google.com/' + snap.meetingCode,
              reason: outcome === 'absent' ? 'No verified join during the standup' : 'Joined ' + ((join - Date.parse(snap.start)) / 60_000).toFixed(1) + ' minutes late',
              snapshot: snap, firstJoin: join == null ? null : iso(join), finalizedAt: iso(at),
              graceMinutes: PENALTIES.graceMinutes, conferences: proof.conferences, sessions: proof.sessions,
            };
            if (await store.award({
              player: player.id, eventAt: new Date(snap.start), points: -PENALTIES[outcome],
              kind: 'attendance', ref: encode([calendar, seriesId, entry.eventId, player.id]), note: JSON.stringify(note),
            })) result.awarded++;
          }
          entry.done[player.id] = { result: outcome, firstJoin: join == null ? null : iso(join), finalizedAt: iso(at) };
        }
        if (players.every((p) => entry.done[p.id])) delete entry.pending;
      }
      await save();
    }
    return result;
  }
  return { sync };
}
