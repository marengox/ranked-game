// Every connected player's outreach evidence (mail conversations, meetings, signed documents), read from
// Google: each player's own OAuth grant (gmail.readonly, calendar.readonly), or a service account impersonating them.
// A mailbox is { id: player id, email, connectionId?, primary? }; a non-primary grant can read Gmail only.
import { CALENDAR_SCOPE, GMAIL_SCOPE } from './client.js';
import { MailboxCache } from './mailbox.js';
import { prospectOf, isOwnAddress } from '../../engine/counterparty-intake.js';
import { isAutomatedAddress, isGoogleCalendarAddress, conversationOf, extractThreadEvidence } from './gmail.js';
import { standupMatcher } from './attendance.js';
import { filterAttendedMeetings, isNotetakerBot, meetingCode } from './meet.js';

export { GMAIL_SCOPE };
const GMAIL = 'https://gmail.googleapis.com/gmail/v1/users';

// Mixed meetings still need an outside party. With only colleagues on the invitation, require evidence for
// the owner and a second person. A company account need not belong to a player. Don't send internal agendas,
// addresses or descriptions to the outreach judge or store them as prospect evidence.
export function meetingsFromEvents(events, owner, now, { players = [], isStandup = () => false, internalSince } = {}) {
  const accounts = new Map(players.map((p) => [p.email.toLowerCase(), p.id]));
  const found = [];
  for (const event of events) {
    if (event.status === 'cancelled' || isStandup(event)) continue;
    const end = event.end?.dateTime ?? (event.end?.date ? `${event.end.date}T00:00:00Z` : null);
    if (!end || new Date(end) > new Date(now)) continue;
    const attendees = (event.attendees ?? []).map((a) => {
      const address = a.email?.toLowerCase();
      return address && (isAutomatedAddress(address) || isNotetakerBot(a.displayName)) ? { ...a, automated: true } : a;
    });
    const me = attendees.find((a) => a.email?.toLowerCase() === owner);
    if (!me) continue;
    const meet = meetingCode(event);
    const parties = [], colleagues = [];
    for (const a of attendees) {
      const identity = a.email?.toLowerCase();
      if (!identity?.includes('@') || a.resource || identity === owner) continue;
      if (accounts.has(owner) && accounts.get(identity) === accounts.get(owner)) continue;
      if (isOwnAddress(identity) || accounts.has(identity)) {
        // A colleague who declined can still join a Meet call. RSVP alone never earns Meet credit.
        if (!a.automated && (meet || a.responseStatus !== 'declined')) colleagues.push(a);
      } else if (a.responseStatus !== 'declined' && !isGoogleCalendarAddress(identity)) {
        parties.push({ role: 'party', identity, ...(a.displayName ? { name: a.displayName } : {}), ...(a.automated ? { automated: true } : {}) });
      }
    }
    if (!colleagues.length && !parties.length) continue;
    const item = {
      channel: 'calendar', ref: event.id, stage: 'meeting', at: new Date(end).toISOString(), title: event.summary ?? '',
      ...(!meet && me.responseStatus === 'accepted' ? { attendance: 'accepted' } : {}),
    };
    if (colleagues.length && !parties.some((p) => !p.automated)) {
      if (!event.end?.dateTime || event.attendeesOmitted || (internalSince && item.at < internalSince)) continue;
      if (!meet && (!item.attendance || !colleagues.some((a) => a.responseStatus === 'accepted'))) continue;
      found.push({ ...item, internal: true });
    } else {
      if (me.responseStatus === 'declined') continue;
      // Preserve machine markers for external evidence. The pipeline ignores a list made up only of bots.
      found.push({ ...item, participants: [{ role: 'player', identity: owner }, ...parties],
        description: event.description ?? '', organizer: event.organizer ?? null, attendees });
    }
  }
  return found;
}

// One player's mailbox for one pass. Gmail is read through the durable MailboxCache, which keeps each exchange's
// conversation and the signed-document notices; Calendar is read live.
export class MailboxPass {
  constructor({ google, player, owner, primary = true, siblings = [], store = null, since, now = null, log = () => {}, active = true, ...options }) {
    if (!owner) throw new Error('A mailbox needs an owner');
    Object.assign(this, { google, player, owner, primary, siblings, store, since, now, log, active, options });
    this.refreshing = null;
  }
  cache() {
    return new MailboxCache({
      ...this.options,
      ...(typeof this.now === 'function' ? { now: this.now } : {}),
      log: this.log,
      store: this.store,
      owner: this.owner,
      since: this.since,
      get: (url) => this.google.get(this.owner, GMAIL_SCOPE, url),
      extract: (thread) => extractThreadEvidence(thread, this.owner, this.player, this.siblings),
    });
  }
  // { conversations, signed, error }: what the cache holds in each window after a refresh (an inactive pass only reads).
  async refreshAll(windows = { conversations: this.since, signed: this.since }) {
    const cache = this.cache();
    let error = null;
    if (this.active !== false) {
      if (!this.refreshing) this.refreshing = cache.refresh();
      try { await this.refreshing; }
      catch (err) {
        if (!err.pending) this.refreshing = null;
        error = err;
      }
    }
    const { conversations, signed } = await cache.evidence(windows);
    return { conversations: conversations ?? [], signed: signed ?? [], error };
  }
  async get(url) { return this.store ? this.cache().access(url) : this.google.get(this.owner, GMAIL_SCOPE, url); }
  async messageIds(query, limit = 2000) {
    const ids = []; let pageToken;
    do {
      const params = new URLSearchParams({ q: query, maxResults: '500' });
      if (pageToken) params.set('pageToken', pageToken);
      const page = await this.get(`${GMAIL}/me/messages?${params}`);
      ids.push(...(page.messages ?? []));
      pageToken = page.nextPageToken;
    } while (pageToken && ids.length < limit);
    return ids;
  }
  async meetings(since, now, { verifyMeet = false, players = [], ownerGoogleId = null, standup, onRetry = null } = {}) {
    if (!this.primary) return []; // Claims still read this account's Gmail evidence.
    const events = []; let pageToken;
    do {
      const page = await this.google.listEvents(this.owner, { pageToken, timeMin: new Date(since).toISOString(), timeMax: new Date(now).toISOString() });
      events.push(...(page.items ?? []));
      pageToken = page.nextPageToken;
    } while (pageToken);
    const [isStandup, rules] = await Promise.all([standupMatcher(this.store, standup), this.store?.scoringSince?.()]);
    const items = meetingsFromEvents(events, this.owner, now, { players, isStandup, internalSince: rules?.internal_meetings });
    if (!verifyMeet || !items.length) return items;
    const byId = new Map(events.map((e) => [e.id, e]));
    const candidates = items.map((item) => byId.get(item.ref)).filter(Boolean);
    const { kept, verified, retry } = await filterAttendedMeetings({
      google: this.google, events: candidates, owner: this.owner, ownerGoogleId, players, store: this.store, now, log: this.log,
      internalIds: new Set(items.filter((item) => item.internal).map((item) => item.ref)),
    });
    if (retry) onRetry?.();
    const allowed = new Set(kept.map((e) => e.id)), seen = new Set(verified);
    return items.filter((item) => allowed.has(item.ref)).map((item) => (seen.has(item.ref) ? { ...item, attendance: 'verified' } : item));
  }
  // A claim's evidence: the conversations with the prospect in the last 120 days, and the meetings with them.
  async evidence(prospect, now) {
    const quoted = prospect.includes('@') ? prospect : `*@${prospect}`;
    const since = new Date(new Date(now).getTime() - 120 * 86_400_000);
    const ids = await this.messageIds(`(from:${quoted} OR to:${quoted}) after:${Math.floor(since.getTime() / 1000)}`, 100);
    const conversations = [];
    for (const id of [...new Set(ids.map((m) => m.threadId))].slice(0, 10)) {
      conversations.push(conversationOf(await this.get(`${GMAIL}/me/threads/${id}?format=full`), this.owner));
    }
    const meetings = (await this.meetings(since, now))
      .filter((m) => m.participants?.some((p) => p.role === 'party' && prospectOf(p.identity) === prospect))
      .map((m) => `${m.at.slice(0, 10)}: ${m.title}`);
    return { conversations, meetings };
  }
}

// Everyone's Gmail and Calendar: fresh per-pass MailboxPass objects, so concurrent or scoped passes never share state.
export class OutreachSource {
  constructor({ google, players = [], standup }) {
    this.standup = standup;
    this.google = google;
    this.players = players;
    this.calendars = players.filter((p) => p.primary !== false);
  }
  pass(p, options = {}) {
    const siblings = this.players.filter((box) => box.id === p.id && box !== p).map((box) => box.email.toLowerCase());
    return new MailboxPass({ google: this.google, player: p.id, owner: p.email.toLowerCase(), primary: p.primary, siblings, ...options });
  }
  // Keep every mailbox's cached evidence, but refresh only the requested account. A player id alone means primary.
  ingestPass({ store = null, since, now, log = () => {}, mailboxes = null, connectionId = null } = {}) {
    const scope = mailboxes && new Set(mailboxes);
    const selected = (p) => {
      if (connectionId != null) return p.connectionId === connectionId && (!scope || scope.has(p.id));
      return !scope || (p.primary !== false && scope.has(p.id)) || scope.has(p.email.toLowerCase());
    };
    const passes = this.players.map((p) => ({
      player: p.id, connectionId: p.connectionId,
      pass: this.pass(p, { store, since, now, log, active: selected(p) }),
    }));
    const tag = (player, rows) => rows.map((row) => ({ ...row, player }));
    const unread = { pending: true, bootstrapPending: true, nextPage: false, retryAt: null, consumed: null };
    const status = async ({ activeOnly = false } = {}) => Promise.all(passes.filter(({ pass }) => !activeOnly || pass.active)
      .map(async ({ player, connectionId, pass }) => ({ player, connectionId, ...(pass.store ? await pass.cache().status() : unread) })));
    return { passes, tag, status };
  }
  // One player's ended meetings in a window, as calendar items. Events with a Google Meet link are verified
  // against Meet conference records so no-shows do not score.
  async meetings(player, since, now, { store = null, log = () => {}, verifyMeet = true, onRetry = null } = {}) {
    const p = this.calendars.find((x) => x.id === player);
    if (!p) return [];
    return this.pass(p, { store, since, log }).meetings(since, now, {
      verifyMeet, players: this.players, standup: this.standup, ownerGoogleId: p.googleId ?? null, onRetry,
    });
  }
  // A claim's evidence across every mailbox. With a store, mailbox reads share the ingestion lease and cooldown.
  async evidence(prospect, now, { store = null } = {}) {
    const parts = await Promise.all(this.players.map((p) => this.pass(p, { store, since: now }).evidence(prospect, now)));
    return { conversations: parts.flatMap((p) => p.conversations), meetings: [...new Set(parts.flatMap((p) => p.meetings))] };
  }
}
export { CALENDAR_SCOPE };
