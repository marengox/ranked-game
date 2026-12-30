// Google Meet attendance verification for Calendar outreach meetings.
// Shared helpers (meetingCode, googleUserId) are also used by standup attendance (attendance.js).
//
// When a Calendar event carries a Google Meet link, we verify that the player and another human
// overlapped in one conference. On a mixed call the second person must be an outsider. Automated
// notetakers never count. Without a Meet link (in-person, Zoom, Teams, phone), Calendar decides.
import { MEET_SCOPE } from './client.js';

const MEET = 'https://meet.googleapis.com/v2';
const MINUTE = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;
// Meet conferences can start a bit early or run past the scheduled slot.
const WINDOW_BUFFER_MS = 15 * MINUTE;
// Google Meet REST API v2 retains conferenceRecords for 30 days; skip older backfill events.
const MEET_RETENTION_MS = 28 * DAY;
// Re-check recent no-shows for 2 hours after scheduled end (late starts, overtime, API lag);
// after that, cache negative results so 5-minute calendar polls stop hitting Meet API.
const FINALIZE_GRACE_MS = 2 * HOUR;
const CACHE_TTL_MS = 7 * DAY;
const CACHE_LIMIT = 500;
const UNAVAILABLE_REASONS = new Set(['insufficientPermissions', 'accessNotConfigured']);

const email = (value) => String(value ?? '').trim().toLowerCase();
const iso = (ms) => new Date(ms).toISOString();

// Normalize a Google OpenID subject / account id into Meet's "users/<numeric>" format.
export function googleUserId(value) {
  return typeof value === 'string' && /^(users\/)?[0-9]+$/.test(value)
    ? `users/${value.replace(/^users\//, '')}`
    : null;
}

// Extract the Google Meet code (xxx-xxxx-xxx) from a Calendar event, or null if not a Meet event.
export function meetingCode(event) {
  const links = [
    event?.hangoutLink,
    ...(event?.conferenceData?.entryPoints || []).filter((p) => p.entryPointType === 'video').map((p) => p.uri),
  ];
  for (const link of links) {
    try {
      const url = new URL(link), code = url.pathname.slice(1).toLowerCase();
      if (url.hostname === 'meet.google.com' && /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/.test(code)) return code;
    } catch { /* Not a Meet URL. */ }
  }
  const code = event?.conferenceData?.conferenceId;
  if (event?.conferenceData?.conferenceSolution?.key?.type === 'hangoutsMeet' && /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/.test(code)) return code;
  // Manually pasted links aren't represented in conferenceData.
  return event?.location?.match(/(?:^|\s)https?:\/\/meet\.google\.com\/([a-z]{3}-[a-z]{4}-[a-z]{3})(?=[/?#\s]|$)/i)?.[1].toLowerCase() ?? null;
}

// Automated meeting bots and notetakers that join Meet calls as anonymous or service accounts.
// Only unambiguous bot terms/product domains are matched so human names (e.g. "Jamie") are never rejected.
const NOTETAKER_NAME = /\b(notetaker|note[- ]?taker|transcriber|meeting\s+(recorder|assistant|bot|notes)|ai\s+(assistant|notetaker|notes|recorder)|fireflies\.ai|otter\.ai|read\.ai|read\s+assistant|fathom(\s+notetaker)?|tl;?dv|avoma|meetgeek|sembly|supernormal|tactiq|circleback|recall\.ai|notta|airgram|sybill|spiky|claap)\b/i;

export function isNotetakerBot(displayName) {
  const name = String(displayName ?? '').trim();
  return Boolean(name && NOTETAKER_NAME.test(name));
}

function participantName(p) {
  return p?.signedinUser?.displayName ?? p?.anonymousUser?.displayName ?? p?.phoneUser?.displayName ?? '';
}

function participantInterval(p, record, nowMs) {
  const start = Date.parse(p?.earliestStartTime ?? '');
  if (!Number.isFinite(start)) return null;
  const end = Date.parse(p?.latestEndTime ?? '') || Date.parse(record?.endTime ?? '') || nowMs;
  if (!Number.isFinite(end) || end <= start) return null;
  return { start, end };
}

const overlaps = (a, b) => Math.min(a.end, b.end) > Math.max(a.start, b.start);

// Pure attendance check over overlapping Meet conferences for one Calendar event:
// - When ownerGoogleId is known: the player AND at least one non-teammate non-bot participant
//   must have overlapping intervals in the same conference.
// - When ownerGoogleId is unknown (e.g. service account without googleUserId): at least two
//   distinct non-bot participants must overlap, with at least one outside any known teamGoogleIds.
export function bothSidesAttended(conferences, { ownerGoogleId = null, teamGoogleIds = [], now = Date.now() } = {}) {
  const nowMs = +new Date(now);
  const ownerId = googleUserId(ownerGoogleId);
  const team = new Set([...teamGoogleIds].map(googleUserId).filter(Boolean));
  if (ownerId) team.add(ownerId);

  for (const { record, participants = [] } of conferences) {
    const ownerIntervals = [];
    const outsideIntervals = [];
    const fallbackAll = [];

    for (const p of participants) {
      const hasIdentity = Boolean(p?.signedinUser || p?.anonymousUser || p?.phoneUser);
      if (!hasIdentity) continue;
      const interval = participantInterval(p, record, nowMs);
      if (!interval) continue;
      const name = participantName(p).trim().toLowerCase();
      const signedIn = googleUserId(p?.signedinUser?.user);
      if (ownerId && signedIn === ownerId) {
        ownerIntervals.push(interval);
        continue;
      }
      if (signedIn && team.has(signedIn)) {
        fallbackAll.push({ key: signedIn, name, outside: false, ...interval });
        continue;
      }
      if (isNotetakerBot(name)) continue;
      outsideIntervals.push(interval);
      fallbackAll.push({ key: signedIn ?? `guest:${fallbackAll.length}`, name, outside: true, ...interval });
    }

    if (ownerId) {
      if (ownerIntervals.some((a) => outsideIntervals.some((b) => overlaps(a, b)))) return true;
    } else {
      for (let i = 0; i < fallbackAll.length; i++) {
        for (let j = i + 1; j < fallbackAll.length; j++) {
          const a = fallbackAll[i], b = fallbackAll[j];
          const sameName = a.name && b.name && a.name === b.name;
          if (a.key !== b.key && !sameName && (a.outside || b.outside) && overlaps(a, b)) return true;
        }
      }
    }
  }
  return false;
}

async function listMeet(google, subject, path, field, params = {}) {
  const result = [], tokens = new Set();
  let pageToken;
  do {
    const query = new URLSearchParams(params);
    if (pageToken) query.set('pageToken', pageToken);
    const page = await google.get(subject, MEET_SCOPE, `${path}?${query}`);
    if (!page || (page[field] != null && !Array.isArray(page[field]))) throw new Error(`Invalid Meet list response: ${field}`);
    result.push(...(page[field] || []));
    pageToken = page.nextPageToken;
    if (pageToken && (typeof pageToken !== 'string' || tokens.has(pageToken))) throw new Error('Invalid Meet pagination token');
    if (pageToken) tokens.add(pageToken);
  } while (pageToken);
  return result;
}

// A participant's first join and last departure can span a disconnected interval. For internal
// credit, compare individual sessions. Stop at the first human who was present with the player.
async function internalOverlap(google, subject, record, participants, ownerId, ownIds, nowMs) {
  const player = participants.find((p) => googleUserId(p.signedinUser?.user) === ownerId);
  if (!player) return false;
  async function sessions(p) {
    if (!p.name?.startsWith(record.name + '/participants/')) throw new Error('Missing Meet participant name');
    const rows = await listMeet(google, subject, `${MEET}/${p.name}/participantSessions`, 'participantSessions', { pageSize: '100' });
    if (!rows.length) throw new Error('Missing Meet participant sessions');
    return rows.map((s) => {
      const start = Date.parse(s.startTime), end = !s.endTime && !record.endTime ? nowMs : Date.parse(s.endTime);
      if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) throw new Error('Invalid Meet participant session');
      return { start, end };
    });
  }
  let mine;
  for (const p of participants) {
    if (p === player || ownIds.has(googleUserId(p.signedinUser?.user)) || isNotetakerBot(participantName(p))) continue;
    if (!p.signedinUser?.user && !p.anonymousUser && !p.phoneUser) continue;
    mine ??= await sessions(player);
    const theirs = await sessions(p);
    if (mine.some((a) => theirs.some((b) => overlaps(a, b)))) return true;
  }
  return false;
}

async function readCache(store, key, nowMs) {
  if (!store?.getState) return {};
  try {
    const raw = await store.getState(key);
    const parsed = raw ? JSON.parse(raw) : {};
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const pruned = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (v && Number.isFinite(v.at) && nowMs - v.at <= CACHE_TTL_MS) pruned[k] = v;
    }
    return pruned;
  } catch { return {}; }
}

async function writeCache(store, key, cache) {
  if (!store?.setState) return;
  const entries = Object.entries(cache).sort((a, b) => b[1].at - a[1].at).slice(0, CACHE_LIMIT);
  await store.setState(key, JSON.stringify(Object.fromEntries(entries)));
}

function eventBounds(event) {
  const endRaw = event.end?.dateTime ?? (event.end?.date ? `${event.end.date}T00:00:00Z` : null);
  const startRaw = event.start?.dateTime ?? (event.start?.date ? `${event.start.date}T00:00:00Z` : endRaw);
  return { start: Date.parse(startRaw ?? ''), end: Date.parse(endRaw ?? '') };
}

// Verify Google Meet attendance on one player's calendar. For an internal Meet call we need positive
// evidence for that player. Outside meetings retain their Calendar fallback when Meet is unavailable,
// out of retention or can't identify the player (kept, but not verified). Retry transient errors.
export async function filterAttendedMeetings({ google, events, owner, ownerGoogleId = null, players = [], internalIds = new Set(), store = null, now = new Date(), log = () => {} }) {
  const nowMs = +new Date(now);
  const ownerEmail = email(owner);
  const teamGoogleIds = players.map((p) => p.googleId).filter(Boolean);
  // For an internal call, another player counts, but the owner's other accounts still don't.
  const ownerPlayer = players.find((p) => email(p.email) === ownerEmail);
  const ownerId = googleUserId(ownerGoogleId);
  const ownIds = new Set(players.filter((p) => p.id === ownerPlayer?.id).map((p) => googleUserId(p.googleId)).filter(Boolean));
  if (ownerId) ownIds.add(ownerId);
  // All known subjects are teammates, but only a primary can query Meet as organizer.
  const connectedEmails = new Set(players.filter((p) => p.primary !== false).map((p) => email(p.email)).filter(Boolean));
  const cacheKey = `meet_attendance:${ownerEmail}`;
  const cache = await readCache(store, cacheKey, nowMs);
  let cacheDirty = false;
  let retry = false;
  const kept = [], verified = [];

  for (const event of events) {
    const code = meetingCode(event);
    if (!code) { kept.push(event); continue; }
    const internal = internalIds.has(event.id);
    if (internal && !ownerId) continue;
    const { start, end } = eventBounds(event);
    if (!Number.isFinite(end) || nowMs - end > MEET_RETENTION_MS) {
      if (!internal) kept.push(event);
      continue;
    }
    const winStart = (Number.isFinite(start) ? start : end) - WINDOW_BUFFER_MS;
    const winEnd = end + WINDOW_BUFFER_MS;
    // A guest added to the invitation must not inherit a teammate-only verification (or vice versa).
    const prefix = internal ? `internal:${ownerGoogleId}:` : '';
    const entryKey = `${prefix}${event.id}:${Number.isFinite(start) ? start : ''}:${end}:${code}`;
    const cached = cache[entryKey];
    if (cached?.attended === true) {
      kept.push(event);
      if (cached.verified) verified.push(event.id);
      continue;
    }
    if (cached?.attended === false && nowMs - end > FINALIZE_GRACE_MS) continue;

    const organizer = email(event.organizer?.email);
    const subjects = organizer && organizer !== ownerEmail && connectedEmails.has(organizer)
      ? [ownerEmail, organizer] : [ownerEmail];

    let attended = false;
    let unavailable = false;
    let failed = false;
    let sawSuccess = false;

    for (const subject of subjects) {
      try {
        const records = await listMeet(google, subject, `${MEET}/conferenceRecords`, 'conferenceRecords', {
          pageSize: '100',
          filter: `space.meeting_code = "${code}" AND start_time < "${iso(winEnd)}"`,
        });
        const overlapping = records.filter((r) => {
          const from = Date.parse(r.startTime ?? '');
          const to = Date.parse(r.endTime ?? '');
          return Number.isFinite(from) && from < winEnd && (!Number.isFinite(to) || to > winStart);
        });
        const conferences = [];
        for (const record of overlapping) {
          if (!/^conferenceRecords\/[^/]+$/.test(record.name ?? '')) continue;
          const participants = await listMeet(google, subject, `${MEET}/${record.name}/participants`, 'participants', { pageSize: '100' });
          conferences.push({ record, participants });
          if (internal && await internalOverlap(google, subject, record, participants, ownerId, ownIds, nowMs)) {
            attended = true;
            break;
          }
        }
        sawSuccess = true;
        if (!internal) attended = bothSidesAttended(conferences, { ownerGoogleId, teamGoogleIds, now: nowMs });
        if (attended) break;
        // If this subject saw overlapping conferences and confirmed a no-show, no need to query another subject.
        if (conferences.length) break;
      } catch (error) {
        if (error.status === 403 && UNAVAILABLE_REASONS.has(error.reason)) {
          unavailable = true;
          log('ranked_meet_verification_unavailable', { owner: ownerEmail, event: event.id, reason: error.reason });
          continue;
        }
        failed = true;
        log('ranked_meet_verification_failed', { owner: ownerEmail, event: event.id, status: error.status, reason: error.reason, error: error.message });
      }
    }

    if (attended) {
      const known = Boolean(googleUserId(ownerGoogleId));
      cache[entryKey] = { attended: true, ...(known ? { verified: true } : {}), at: nowMs };
      cacheDirty = true;
      kept.push(event);
      if (known) verified.push(event.id);
    } else if (sawSuccess) {
      if (nowMs - end > FINALIZE_GRACE_MS) {
        cache[entryKey] = { attended: false, at: nowMs };
        cacheDirty = true;
      }
      log('ranked_meeting_no_show', { owner: ownerEmail, event: event.id, code });
    } else if (unavailable && !failed) {
      // Keep the existing Calendar fallback only for outside meetings.
      if (!internal) kept.push(event);
    } else {
      // Transient Meet error: do not score an unverified meeting; retry on the next pass.
      retry = true;
    }
  }

  if (cacheDirty) await writeCache(store, cacheKey, cache);
  return { kept, verified, retry };
}
