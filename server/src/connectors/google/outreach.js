// Every connected player's outreach funnel (outbound outreach, replies, meetings, signed documents), read live from
// Google: each player's own OAuth grant (gmail.readonly, calendar.readonly), or a service account impersonating them.
// A mailbox is { id: player id, email: the mailbox address }; the address decides which messages are the player's own.
import { CALENDAR_SCOPE, GMAIL_SCOPE } from './client.js';
import { MailboxCache } from './mailbox.js';
import {
  SIGN_SENDERS,
  isSignedNotice,
  addressOf,
  addressesOf,
  prospectOf,
  isOwnAddress,
  isExternalAddress,
  plainText,
  outreachInThread,
  replyInThread,
  extractThreadEvidence,
} from '../../engine/counterparty-intake.js';

export { GMAIL_SCOPE };
const GMAIL = 'https://gmail.googleapis.com/gmail/v1/users';

export { SIGN_SENDERS, isSignedNotice, addressOf, addressesOf, prospectOf, isExternalAddress, outreachInThread, replyInThread };

// Quoted history repeats earlier messages, so only each message's own new text goes to the judge.
const ownText = (text) => text.split(/\r?\n(?:On .+wrote:|-{2,} ?Original Message|From: .+@)/)[0].split(/\r?\n/).filter((line) => !line.startsWith('>')).join('\n').trim();
const header = (message, name) => message.payload?.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? '';

// A meeting counts once it has ended, was not cancelled, and the calendar owner and an outside person both
// attended or at least didn't decline. The primary outside organization gets this one event.
export function meetingsFromEvents(events, owner, now) {
  const found = [];
  for (const event of events) {
    if (event.status === 'cancelled') continue;
    const end = event.end?.dateTime ?? (event.end?.date ? `${event.end.date}T00:00:00Z` : null);
    if (!end || new Date(end) > new Date(now)) continue;
    const attendees = event.attendees ?? [];
    const me = attendees.find((a) => a.email?.toLowerCase() === owner);
    if (!me || me.responseStatus === 'declined') continue;
    const prospects = attendees
      .filter((a) => !a.resource && a.responseStatus !== 'declined')
      .map((a) => a.email?.toLowerCase() ?? '')
      .filter((email) => email.includes('@') && !isOwnAddress(email) && !email.endsWith('calendar.google.com'))
      .map(prospectOf);
    const counts = new Map();
    for (const prospect of prospects) counts.set(prospect, (counts.get(prospect) ?? 0) + 1);
    const primary = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (primary) found.push({ prospect: primary, at: new Date(end).toISOString(), ref: event.id, title: event.summary ?? '', description: event.description ?? '', organizer: event.organizer ?? null, attendees });
  }
  return found;
}

// Immutable per-pass Gmail reader for one player's mailbox. Replaces shared pass-token mutation.
export class MailboxPass {
  constructor({ google, player, owner, store = null, since, now = null, log = () => {}, active = true, ...options }) {
    if (!owner) throw new Error('A mailbox needs an owner');
    Object.assign(this, { google, player, owner, store, since, now, log, active, options });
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
      extract: (thread) => extractThreadEvidence(thread, this.owner),
    });
  }
  async refreshAll() {
    if (!this.store) {
      const [outreach, replies, signed] = await Promise.all([
        this.uncachedOutreach(this.since),
        this.uncachedReplies(this.since),
        this.uncachedSignedDocs(this.since),
      ]);
      return { outreach, replies, signed, error: null };
    }
    const cache = this.cache();
    let error = null;
    if (this.active !== false) {
      if (!this.refreshing) this.refreshing = cache.refresh();
      try { await this.refreshing; }
      catch (err) {
        if (err.message !== 'Gmail checkpoint pending') this.refreshing = null;
        error = err;
      }
    }
    const state = await cache.read();
    const cutoff = new Date(this.since).toISOString();
    const filterRows = (map) => Object.values(map ?? {}).filter((row) => row.at >= cutoff);
    const outreach = filterRows(state.outreach);
    const replies = filterRows(state.replies);
    const signed = filterRows(state.signed);
    if (error) {
      error.outreach = outreach;
      error.replies = replies;
      error.signed = signed;
    }
    return { outreach, replies, signed, error };
  }
  async cached(kind) {
    const res = await this.refreshAll();
    if (res.error) {
      res.error.rows = res[kind];
      throw res.error;
    }
    return res[kind];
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
  async uncachedOutreach(since) {
    const after = Math.floor(new Date(since).getTime() / 1000);
    const messages = await this.messageIds(`after:${after} from:me`);
    const threads = [...new Set(messages.map((m) => m.threadId))];
    const params = new URLSearchParams({ format: 'full' });
    for (const name of ['From', 'To', 'Cc', 'Subject', 'Auto-Submitted', 'Precedence', 'List-Id']) params.append('metadataHeaders', name);
    const found = [];
    for (const id of threads) {
      const sent = outreachInThread(await this.get(`${GMAIL}/me/threads/${id}?${params}`), this.owner);
      if (sent && sent.at >= new Date(since).toISOString()) found.push(sent);
    }
    return found;
  }
  async uncachedReplies(since) {
    const after = Math.floor(new Date(since).getTime() / 1000);
    const messages = await this.messageIds(`after:${after}`);
    const threads = [...new Set(messages.map((m) => m.threadId))];
    const params = new URLSearchParams({ format: 'full' });
    for (const name of ['From', 'To', 'Cc', 'Subject', 'Auto-Submitted', 'Precedence', 'List-Id']) params.append('metadataHeaders', name);
    const found = [];
    for (const id of threads) {
      const reply = replyInThread(await this.get(`${GMAIL}/me/threads/${id}?${params}`), this.owner);
      if (reply && reply.at >= new Date(since).toISOString()) found.push(reply);
    }
    return found;
  }
  async uncachedSignedDocs(since) {
    const after = Math.floor(new Date(since).getTime() / 1000);
    const ids = await this.messageIds(`after:${after} (${SIGN_SENDERS.map((d) => `from:${d}`).join(' OR ')})`, 500);
    const params = new URLSearchParams({ format: 'full' });
    for (const name of ['From', 'Subject']) params.append('metadataHeaders', name);
    const found = [];
    for (const { id } of ids) {
      const message = await this.get(`${GMAIL}/me/messages/${id}?${params}`);
      const subject = header(message, 'Subject');
      if (!isSignedNotice(subject)) continue;
      found.push({
        ref: `gmail:${id}`, source: 'signed', at: new Date(Number(message.internalDate)).toISOString(),
        sender: addressOf(header(message, 'From')), subject, snippet: message.snippet ?? '',
        body: plainText(message.payload) || message.snippet || '',
      });
    }
    return found;
  }
  async outreach(since) { return this.store ? this.cached('outreach') : this.uncachedOutreach(since); }
  async replies(since) { return this.store ? this.cached('replies') : this.uncachedReplies(since); }
  async signedDocs(since) { return this.store ? this.cached('signed') : this.uncachedSignedDocs(since); }
  async meetings(since, now) {
    const events = []; let pageToken;
    do {
      const page = await this.google.listEvents(this.owner, { pageToken, timeMin: new Date(since).toISOString(), timeMax: new Date(now).toISOString() });
      events.push(...(page.items ?? []));
      pageToken = page.nextPageToken;
    } while (pageToken);
    return meetingsFromEvents(events, this.owner, now);
  }
  async evidence(prospect, now) {
    const quoted = prospect.includes('@') ? prospect : `*@${prospect}`;
    const since = new Date(new Date(now).getTime() - 120 * 86_400_000);
    const ids = await this.messageIds(`(from:${quoted} OR to:${quoted}) after:${Math.floor(since.getTime() / 1000)}`, 100);
    const threads = [];
    for (const id of [...new Set(ids.map((m) => m.threadId))].slice(0, 10)) {
      const thread = await this.get(`${GMAIL}/me/threads/${id}?format=full`);
      const lines = (thread.messages ?? []).map((message) => `From ${addressOf(header(message, 'From'))}, ${header(message, 'Date')}\nSubject: ${header(message, 'Subject')}\n${ownText(plainText(message.payload))}`);
      threads.push(lines.join('\n\n'));
    }
    const meetings = (await this.meetings(since, now)).filter((m) => m.prospect === prospect).map((m) => `${m.at.slice(0, 10)}: ${m.title}`);
    return { threads, meetings };
  }
}

export class Mailbox extends MailboxPass {
  constructor({ google, owner, store = null, since, ...options }) {
    super({ google, owner, store, since, ...options });
  }
  configure({ store, since, now, log, active = true }) {
    this.store = store; this.since = since; this.log = log ?? this.log; this.active = active;
    if (this.pass !== now) { this.pass = now; this.refreshing = null; }
  }
}

// Everyone's funnel: creates immutable per-pass MailboxPass objects for Gmail/Calendar reads.
export class OutreachSource {
  constructor({ google, players = [] }) {
    this.google = google;
    this.players = players;
    this.boxes = players.map((p) => ({ player: p.id, box: new Mailbox({ google, player: p.id, owner: p.email.toLowerCase() }) }));
  }
  // Immutable pass interface: creates fresh per-pass sessions so concurrent or scoped passes never share state.
  ingestPass({ store = null, since, now, log = () => {}, mailboxes = null } = {}) {
    const scope = mailboxes && new Set(mailboxes);
    const passes = this.players.map((p) => ({
      player: p.id,
      pass: new MailboxPass({
        google: this.google,
        player: p.id,
        owner: p.email.toLowerCase(),
        store,
        since,
        now,
        log,
        active: !scope || scope.has(p.id) || scope.has(p.email.toLowerCase()),
      }),
    }));
    const tag = (player, rows) => rows.map((row) => ({ ...row, player }));
    const status = async () => Promise.all(passes.map(async ({ player, pass }) => {
      const state = pass.store ? await pass.cache().read() : {};
      const unbootstrapped = !state.consumed || state.v !== 2;
      return {
        player, pending: Boolean(state.work) || unbootstrapped,
        bootstrapPending: state.work?.mode === 'bootstrap' || unbootstrapped,
        nextPage: Boolean(state.work?.pageToken || state.work?.pending.length),
        retryAt: state.retryAt ?? null, consumed: state.consumed ?? null,
        ...(state.lastError ? { error: state.lastError } : {}),
      };
    }));
    return { passes, tag, status };
  }
  prepare(options) {
    this.pass = options.now;
    const scope = options.mailboxes && new Set(options.mailboxes);
    for (const { player, box } of this.boxes) box.configure({ ...options, active: !scope || scope.has(player) || scope.has(box.owner) });
  }
  async status() {
    return Promise.all(this.boxes.map(async ({ player, box }) => {
      const state = box.store ? await box.cache().read() : {};
      const unbootstrapped = !state.consumed || state.v !== 2;
      return {
        player, pending: Boolean(state.work) || unbootstrapped,
        bootstrapPending: state.work?.mode === 'bootstrap' || unbootstrapped,
        nextPage: Boolean(state.work?.pageToken || state.work?.pending.length),
        retryAt: state.retryAt ?? null, consumed: state.consumed ?? null,
        ...(state.lastError ? { error: state.lastError } : {}),
      };
    }));
  }
  async each(work) {
    const out = [];
    for (const { player, box } of this.boxes) {
      try { for (const row of await work(box)) out.push({ ...row, player }); }
      catch (error) { error.message = `${player}: ${error.message}`; throw error; }
    }
    return out;
  }
  outreach(since) { return this.each((box) => box.outreach(since)); }
  replies(since) { return this.each((box) => box.replies(since)); }
  meetings(since, now) { return this.each((box) => box.meetings(since, now)); }
  signedDocs(since) { return this.each((box) => box.signedDocs(since)); }
  mailboxes() {
    const tag = (player, rows) => rows.map((row) => ({ ...row, player }));
    return this.boxes.map(({ player, box }) => ({
      player,
      outreach: async (since) => tag(player, await box.outreach(since)),
      replies: async (since) => tag(player, await box.replies(since)),
      meetings: async (since, now) => tag(player, await box.meetings(since, now)),
      signedDocs: async (since) => tag(player, await box.signedDocs(since)),
    }));
  }
  async evidence(prospect, now) {
    const parts = await Promise.all(this.boxes.map(({ box }) => box.evidence(prospect, now)));
    return { threads: parts.flatMap((p) => p.threads), meetings: [...new Set(parts.flatMap((p) => p.meetings))] };
  }
}
export { CALENDAR_SCOPE };
