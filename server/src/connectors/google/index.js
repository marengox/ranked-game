// Google: Gmail outreach (outbound mail, outside replies, signed-document notices), Calendar meetings and standup
// attendance (with Google Meet), and new customers in a Drive folder. Each player connects their own Google account
// (per-user OAuth with the company's own OAuth client, read-only scopes) or, as an advanced option, a service account
// with domain-wide delegation reads every player's mailbox. Push (Gmail via Pub/Sub, Calendar channels) is used only
// when APP_URL is public and the admin configured a topic; otherwise every pass polls on the sync interval.
// Setup guide: docs/connectors/google.md.
import { field } from '../fields.js';
import { readSettings } from '../../core/settings.js';
import { revealSecret } from '../../core/secrets.js';
import { GoogleClient, parseServiceAccount, GMAIL_SCOPE, CALENDAR_SCOPE, MEET_SCOPE, DRIVE_SCOPE } from './client.js';
import { customerFeedJob } from './customer-feed.js';
import { OutreachSource } from './outreach.js';
import { createGoogleHandlers } from './sync.js';
import { createAttendance } from './attendance.js';
import { createPto } from './pto.js';
import { createWatches } from './watches.js';
import { createPush, createOidcVerifier } from './push.js';
import { createExa, createEnricher } from './enrich.js';
import { DEFAULT_IGNORE } from './deals.js';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const AUTHORIZE_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
export const TOKEN_URL = 'https://oauth2.googleapis.com/token';
export const USERINFO_URL = 'https://openidconnect.googleapis.com/v1/userinfo';
const lower = (v) => String(v ?? '').trim().toLowerCase();
// Calendar event ids are lowercase base32hex (recurring series ids are 26 characters); anything else is a title.
export const isEventId = (v) => /^[a-v0-9]{20,1024}$/.test(String(v ?? ''));

// What each player grants: always Gmail and Calendar read-only; Meet when Calendar meetings or standup attendance are
// on (verifies Meet attendance and standup joins); Drive metadata only when a customers folder is set.
export function scopesFor(settings = {}) {
  return ['openid', 'email', 'profile', GMAIL_SCOPE, CALENDAR_SCOPE,
    ...(settings.calendar || settings.standupSeries ? [MEET_SCOPE] : []), ...(settings.customersFolder ? [DRIVE_SCOPE] : [])];
}

// A public origin: https and not loopback. Google cannot reach anything else, so push stays off.
export const publicUrl = (appUrl) => {
  try { const u = new URL(appUrl); return u.protocol === 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(u.hostname); } catch { return false; }
};

// The mailboxes this pass reads, [{ id, email, userId, googleId }]:
// - OAuth: every active player with a Google connection (the connection's email, its OpenID subject);
// - service account: every active player with an email (identities.google overrides it; identities.googleUserId is
//   the account id for attendance).
export async function mailboxesOf(ctx) {
  const players = ctx.players();
  if (ctx.settings.auth === 'serviceAccount') {
    return players.map((p) => ({ id: p.id, email: lower(p.identities?.google || p.email), userId: p.userId ?? null, googleId: p.identities?.googleUserId ?? null }))
      .filter((m) => EMAIL.test(m.email));
  }
  const byId = new Map(players.map((p) => [p.id, p]));
  const rows = await ctx.connections();
  // A connection whose last pass failed stays in: its next pass retries (a refresh that cannot work throws there).
  return rows.filter((c) => byId.has(c.playerId))
    .map((c) => ({ id: c.playerId, email: lower(c.email || byId.get(c.playerId).email), userId: c.userId, googleId: c.externalId ?? null }))
    .filter((m) => EMAIL.test(m.email));
}

// Everything a pass needs, built fresh (connections and settings change between passes).
export async function runtime(ctx) {
  const settings = ctx.settings;
  const mailboxes = await mailboxesOf(ctx);
  let google;
  if (settings.auth === 'serviceAccount') {
    if (!ctx.secrets.serviceAccountKey) throw new Error('The service account key is not set');
    google = new GoogleClient({ fetch: ctx.fetch, now: ctx.now, account: parseServiceAccount(ctx.secrets.serviceAccountKey) });
  } else {
    const byEmail = new Map(mailboxes.map((m) => [m.email, m]));
    google = new GoogleClient({
      fetch: ctx.fetch, now: ctx.now,
      tokenFor: async (subject) => {
        const box = byEmail.get(lower(subject));
        if (!box) throw Object.assign(new Error('No Google connection for this mailbox'), { status: 403, reason: 'authError' });
        const connection = await ctx.connection(box.userId);
        if (!connection?.accessToken) throw Object.assign(new Error('The Google connection has no access token: connect again'), { status: 401, reason: 'authError' });
        return connection.accessToken;
      },
      onUnauthorized: async (subject) => {
        const box = byEmail.get(lower(subject));
        if (box) await ctx.markConnection(box.userId, { error: 'Google refused the access token: connect again' }).catch(() => {});
      },
    });
  }
  const resolveSubject = (value) => {
    if (!value) return null;
    if (EMAIL.test(value)) return lower(value);
    return mailboxes.find((m) => m.id === value)?.email ?? null;
  };
  const customers = settings.customersFolder ? {
    folderId: settings.customersFolder, layout: settings.customersLayout || 'folders',
    ignore: settings.customersIgnore?.length ? settings.customersIgnore : DEFAULT_IGNORE,
    dealOwner: settings.dealOwner || null,
  } : null;
  // Drive is read as one account: the configured reader, else the deal owner's, else the first mailbox.
  const driveSubject = customers ? resolveSubject(settings.driveReader) ?? resolveSubject(settings.dealOwner) ?? mailboxes[0]?.email ?? null : null;
  const drive = customers && driveSubject ? { get: (url) => google.get(driveSubject, DRIVE_SCOPE, url) } : null;
  const attendance = settings.standupSeries && settings.standupCalendar ? createAttendance({
    google,
    series: [{ calendar: settings.standupCalendar, ...(isEventId(settings.standupSeries) ? { seriesId: settings.standupSeries } : { title: settings.standupSeries }) }],
    userIds: Object.fromEntries(mailboxes.filter((m) => m.googleId).map((m) => [m.id, m.googleId])),
    players: mailboxes.map((m) => ({ id: m.id, email: m.email })),
    title: settings.standupSeries,
  }) : null;
  return { google, mailboxes, customers, drive, attendance, createSource: () => new OutreachSource({ google, players: mailboxes, feedContext: ctx }) };
}

// 'Contoso = contoso.example, Contoso Ltd' per line -> the engine's 'Contoso=contoso.example|Contoso Ltd;...'.
export const aliasesOf = (text) => String(text ?? '').split(/\r?\n|;/).map((line) => line.trim()).filter((line) => line.includes('='))
  .map((line) => { const [name, rest] = line.split('='); return `${name.trim()}=${rest.split(/[,|]/).map((s) => s.trim()).filter(Boolean).join('|')}`; }).join(';');

// Push configuration: Gmail needs a public APP_URL, a topic and the push subscription's service account; Calendar
// needs a public APP_URL and push turned on.
export async function pushConfig(ctx) {
  const on = publicUrl(ctx.appUrl) && ctx.settings.push;
  return {
    gmailEnabled: Boolean(on && ctx.settings.gmail && ctx.settings.pushTopic && ctx.settings.pushServiceAccount),
    calendarEnabled: Boolean(on && ctx.settings.calendar),
    gmailTopic: ctx.settings.pushTopic, audience: `${ctx.hookUrl}/gmail`, serviceAccount: ctx.settings.pushServiceAccount,
    calendarAddress: `${ctx.hookUrl}/calendar`, calendarToken: on ? await channelToken(ctx) : '',
  };
}
// The Calendar channel token: random, made once, kept in the connector's state.
async function channelToken(ctx) {
  let token = await ctx.state.get('calendarChannelToken');
  if (!token) {
    const { randomBytes } = await import('node:crypto');
    token = randomBytes(24).toString('base64url');
    await ctx.state.set('calendarChannelToken', token);
  }
  return token;
}

const verifiers = new WeakMap();
const verifierFor = (ctx) => { if (!verifiers.has(ctx)) verifiers.set(ctx, createOidcVerifier({ fetch: ctx.fetch, now: () => +ctx.now() })); return verifiers.get(ctx); };

// One watches object per context and set of mailboxes, so meeting timers are replaced rather than duplicated.
const watchCache = new WeakMap();
async function watchesFor(ctx, rt) {
  const config = await pushConfig(ctx);
  const tag = JSON.stringify([config, rt.mailboxes.map((m) => m.email)]);
  const cached = watchCache.get(ctx);
  if (cached?.tag === tag) return cached.watches;
  cached?.watches.close();
  const watches = createWatches({ store: ctx.store, google: rt.google, config, players: rt.mailboxes, log: ctx.log, now: () => +ctx.now(),
    kick: (key, payload) => ctx.request(key, payload).catch((error) => ctx.log('kick_failed', { key, error: error.message })) });
  watchCache.set(ctx, { tag, watches });
  return watches;
}

// Drives the source handlers of sync.js with a fresh runtime per run. 'gmail:scan' and 'calendar:scan' (the reconcile
// pass) fan out to one durable job per connected mailbox.
function sources(ctx) {
  const run = (prefix) => async (payload = {}, info) => {
    const rt = await runtime(ctx);
    if ((prefix === 'gmail' || prefix === 'calendar') && !payload.player) {
      for (const box of rt.mailboxes) await ctx.request(`${prefix}:${box.id}`, { player: box.id });
      return {};
    }
    // A job for a player who has since disconnected (or never connected) reads nothing.
    if (payload.player && !rt.mailboxes.some((m) => m.id === payload.player)) return {};
    const handlers = createGoogleHandlers({
      store: ctx.store, judge: ctx.judge, createSource: rt.mailboxes.length ? rt.createSource : null, attendance: rt.attendance,
      configuredMailboxes: rt.mailboxes, drive: rt.drive, customers: rt.customers, aliases: aliasesOf(ctx.settings.customerAliases), now: ctx.now, log: ctx.log, wake: ctx.wake,
    });
    if (!handlers[prefix]) return {};
    const started = ctx.now();
    try {
      const result = await handlers[prefix](payload, info);
      const box = payload.player && rt.mailboxes.find((m) => m.id === payload.player);
      // Gmail and Calendar return a retry on auth failure. Don't erase the connection error recorded during the read.
      if (!result.retryAt && box?.userId && ctx.settings.auth !== 'serviceAccount') {
        await ctx.markConnection(box.userId, { syncedAt: started }).catch(() => {});
      }
      return result;
    } catch (error) {
      const box = payload.player && rt.mailboxes.find((m) => m.id === payload.player);
      if (box?.userId && ctx.settings.auth !== 'serviceAccount') await ctx.markConnection(box.userId, { error: error.message }).catch(() => {});
      throw error;
    }
  };
  const out = {};
  if (ctx.settings.gmail) out.gmail = run('gmail');
  if (ctx.settings.calendar) out.calendar = run('calendar');
  if (ctx.settings.gmail || ctx.settings.calendar) out.claims = run('claims');
  if (ctx.settings.customersFolder) out.drive = run('drive');
  if (ctx.settings.gmail || ctx.settings.calendar || ctx.settings.customersFolder) out.outreach = run('outreach');
  if (ctx.settings.standupSeries && ctx.settings.standupCalendar) out.attendance = run('attendance');
  if (ctx.settings.ptoFromCalendar) out.pto = async () => {
    const rt = await runtime(ctx);
    return createPto({ google: rt.google, players: rt.mailboxes }).sync({ store: ctx.store, now: ctx.now(), log: ctx.log });
  };
  return out;
}

function reconcile(ctx) {
  const keys = [];
  if (ctx.settings.gmail) keys.push(['gmail:scan', {}]);
  if (ctx.settings.calendar) keys.push(['calendar:scan', {}]);
  if (ctx.settings.gmail || ctx.settings.calendar) keys.push(['claims:pending', {}]);
  if (ctx.settings.customersFolder) keys.push(['drive:scan', {}]);
  // What the outreach pipeline still has waiting (a judge that was busy, a candidate held behind an earlier one).
  if (ctx.settings.gmail || ctx.settings.calendar || ctx.settings.customersFolder) keys.push(['outreach:retry', {}]);
  if (ctx.settings.standupSeries && ctx.settings.standupCalendar) keys.push(['attendance:scan', {}]);
  if (ctx.settings.ptoFromCalendar) keys.push(['pto:scan', {}]);
  return keys;
}

export default {
  id: 'google',
  label: 'Google',
  description: 'Gmail outreach and replies, Calendar meetings, standup attendance (Meet), and new customers in a Drive folder.',
  docsUrl: 'docs/connectors/google.md',

  company: {
    settings: {
      customerFeedAccounts: field.list({ label: 'Customer feed mailboxes', help: 'One Gmail address per line. Empty: no handoff.' }),
      auth: field.select({ label: 'How Ranked reads Google', default: 'oauth', options: [
        { value: 'oauth', label: 'Each player connects their Google account (OAuth)' },
        { value: 'serviceAccount', label: 'Service account with domain-wide delegation (advanced)' },
      ] }),
      clientId: field.text({ label: 'OAuth client ID', placeholder: '1234-abc.apps.googleusercontent.com', help: 'Your own Google Cloud OAuth client (Web application). Empty: the Google sign-in client.' }),
      gmail: field.boolean({ label: 'Gmail: outreach, replies and signed documents', default: true }),
      calendar: field.boolean({ label: 'Calendar: meetings with outside people', default: true }),
      push: field.boolean({ label: 'Push notifications (needs a public https APP_URL)', default: false, help: 'Off: every mailbox and calendar is polled on the sync interval.' }),
      pushTopic: field.text({ label: 'Gmail Pub/Sub topic', placeholder: 'projects/northwind-ranked/topics/gmail', pattern: /^projects\/[a-z][a-z0-9-]{4,28}[a-z0-9]\/topics\/[A-Za-z][\w.~+%-]{2,254}$/, patternHelp: 'must be projects/<project>/topics/<topic>' }),
      pushServiceAccount: field.text({ label: 'Pub/Sub push service account', placeholder: 'ranked-push@northwind-ranked.iam.gserviceaccount.com', pattern: EMAIL, patternHelp: 'must be an email' }),
      standupCalendar: field.text({ label: 'Standup organizer (calendar email)', placeholder: 'ada@northwind.example', pattern: EMAIL, patternHelp: 'must be an email' }),
      standupSeries: field.text({ label: 'Standup series: recurring event id or exact title', placeholder: 'Daily standup', help: 'Empty: no attendance penalties.' }),
      ptoFromCalendar: field.boolean({ label: 'PTO from Calendar out-of-office events', default: false, help: 'On: a connected player\'s out-of-office event marks the days it covers as PTO (no match, no LP change). Players can still unmark a day.' }),
      customersFolder: field.text({ label: 'Customers folder (Drive folder id)', placeholder: '1AbCdEfGhIjKlMnOp', help: 'Empty: Drive is not read.' }),
      customersLayout: field.select({ label: 'Customers folder layout', default: 'folders', options: [
        { value: 'folders', label: 'One subfolder per customer: a new subfolder is a new customer' },
        { value: 'files', label: 'One file per customer: a new file (a signed order form) is a new customer' },
      ] }),
      customersIgnore: field.list({ label: 'Names to ignore in the customers folder', default: DEFAULT_IGNORE, help: 'One per line; * matches anything.' }),
      dealOwner: field.text({ label: 'Player credited for a deal or new customer no mailbox explains', placeholder: 'ada', help: 'Empty: the first player in the outreach lane.' }),
      driveReader: field.text({ label: 'Whose account reads the customers folder (player id or email)', help: 'Empty: the deal owner, else the first connected player.' }),
      customerAliases: field.textarea({ label: 'Customer aliases', placeholder: 'Contoso = contoso.example, Contoso Ltd', help: 'One per line: the canonical name = the other names it appears as, comma separated.' }),
    },
    secrets: {
      clientSecret: { label: 'OAuth client secret' },
      serviceAccountKey: { label: 'Service account JSON key (advanced)', multiline: true },
      exaApiKey: { label: 'Exa API key (optional: company profiles for the judge)' },
    },
  },

  user: {
    kind: 'oauth',
    provider: 'Google',
    authorizeUrl: AUTHORIZE_URL,
    tokenUrl: TOKEN_URL,
    scopes: (ctx) => (ctx.settings.auth === 'serviceAccount' ? ['openid', 'email', 'profile'] : scopesFor(ctx.settings)),
    extraParams: { access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true' },
    // The connector's own client, else the Google sign-in client (its redirect URIs must include this callback).
    async client(ctx) {
      if (ctx.settings.clientId && ctx.secrets.clientSecret) return { clientId: ctx.settings.clientId, clientSecret: ctx.secrets.clientSecret };
      const all = await readSettings(ctx.db);
      let secret = null;
      try { secret = await revealSecret(ctx.db, ctx.keys, 'auth.google.clientSecret'); } catch { secret = null; }
      return all['auth.google.clientId'] && secret ? { clientId: all['auth.google.clientId'], clientSecret: secret } : { clientId: ctx.settings.clientId, clientSecret: ctx.secrets.clientSecret };
    },
    // externalId is the OpenID subject: the immutable account id Meet reports for signed-in participants.
    async profile(ctx, tokens) {
      const response = await ctx.fetch(USERINFO_URL, { headers: { Authorization: `Bearer ${tokens.access_token}` }, signal: AbortSignal.timeout(20_000) });
      if (!response.ok) throw new Error(`Google userinfo failed (HTTP ${response.status})`);
      const info = await response.json();
      if (!info.sub || !info.email || info.email_verified === false) throw new Error('Google did not return a verified email');
      return { externalId: String(info.sub), label: info.email, email: lower(info.email), name: info.name ?? null };
    },
  },

  emits: ['outreach', 'attendance'],
  sources,
  reconcile,

  jobs: [
    // Renews Gmail watches and Calendar channels (7-day lifetimes) and the meeting-end timers.
    { name: 'push', everyMinutes: 360, async run(ctx) {
      const config = await pushConfig(ctx);
      if (!config.gmailEnabled && !config.calendarEnabled) return { skipped: 'push is off' };
      const rt = await runtime(ctx);
      const watches = await watchesFor(ctx, rt);
      await watches.renew();
      await watches.refreshTimers();
      return { ok: true };
    } },
    // Last, so existing jobs keep their positions.
    customerFeedJob('gmail'),
  ],

  webhook: {
    async handle(ctx, req, body, { path }) {
      const config = await pushConfig(ctx);
      const rt = await runtime(ctx);
      const watches = await watchesFor(ctx, rt);
      const push = createPush({ config, store: ctx.store, enqueue: (key, payload, options) => ctx.request(key, payload, options), watches,
        attendance: Boolean(rt.attendance), verifyOidc: verifierFor(ctx), players: rt.mailboxes, log: ctx.log });
      return push(req, body, path);
    },
  },

  enrich(ctx) {
    if (!ctx.secrets.exaApiKey || !ctx.store) return null;
    return createEnricher({ store: ctx.store, lookup: createExa({ apiKey: ctx.secrets.exaApiKey, fetch: ctx.fetch }), log: ctx.log });
  },

  async health(ctx) {
    let rt;
    try { rt = await runtime(ctx); } catch (error) { return { ok: false, detail: error.message }; }
    if (!rt.mailboxes.length) return { ok: false, detail: ctx.settings.auth === 'serviceAccount' ? 'No player has an email address' : 'No player has connected Google yet' };
    const problems = [];
    for (const box of rt.mailboxes) {
      try {
        if (ctx.settings.gmail) await rt.google.get(box.email, GMAIL_SCOPE, 'https://gmail.googleapis.com/gmail/v1/users/me/profile');
        if (ctx.settings.calendar) await rt.google.listEvents(box.email, { timeMin: new Date(+ctx.now() - 60_000).toISOString(), timeMax: new Date(+ctx.now()).toISOString() });
      } catch (error) { problems.push(`${box.id}: ${error.message}`); }
    }
    if (rt.drive) {
      try { await rt.drive.get(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(rt.customers.folderId)}?supportsAllDrives=true&fields=id,name`); }
      catch (error) { problems.push(`customers folder: ${error.message}`); }
    }
    const detail = `${rt.mailboxes.length} mailbox${rt.mailboxes.length === 1 ? '' : 'es'} (${ctx.settings.auth === 'serviceAccount' ? 'service account' : 'OAuth'})`
      + (rt.attendance ? ', standup attendance on' : '') + (rt.drive ? ', customers folder readable' : '');
    return problems.length ? { ok: false, detail: `${detail}; ${problems.join('; ')}` } : { ok: true, detail };
  },
};
