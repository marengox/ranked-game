// LinkedIn messages through Unipile: the admin stores one company Unipile API key, and each player links their
// LinkedIn account through Unipile's hosted login (a `hosted` connection). Unipile holds the LinkedIn session; Ranked
// keeps only the Unipile account id. Account status webhooks keep each player's connection status current; message
// webhooks hint that a player's LinkedIn chats changed, and the 'unipile' source re-reads them through the shared
// ingestion module and offers them to the outreach pipeline (messages.js; see docs/connectors/unipile.md).
import { timingSafeEqual } from 'node:crypto';
import { field } from '../fields.js';
import { unipile, apiUrlOf, configured, UnipileError } from './api.js';
import { messageHint, publicIdentifierOf, requestFullRead, unipileSource } from './messages.js';

const LINKEDIN = 'LINKEDIN';
const ACCOUNT_WEBHOOK = 'accounts';
const MESSAGE_WEBHOOK = 'messages';

// Account status messages (Unipile's account status webhook) -> the player's connection: null clears an error,
// a string is the error the player sees, undefined leaves the connection alone (transient or informational).
const STATUS = {
  OK: null,
  SYNC_SUCCESS: null,
  CREATION_SUCCESS: null,
  RECONNECTED: null,
  CREDENTIALS: 'LinkedIn signed this session out of Unipile: reconnect LinkedIn.',
  ERROR: 'Unipile stopped reading your LinkedIn account after an error: reconnect LinkedIn.',
  STOPPED: 'Unipile stopped reading your LinkedIn account: reconnect LinkedIn.',
  PERMISSIONS: 'Unipile lacks permissions on your LinkedIn account: reconnect LinkedIn.',
  DELETED: 'Your LinkedIn account was removed from Unipile: connect LinkedIn again.',
};
// Statuses after which Unipile may have imported LinkedIn history dated before the account's checkpoint: the account is
// read in full again (messages.js, requestFullRead).
const HISTORY_ARRIVED = new Set(['SYNC_SUCCESS', 'CREATION_SUCCESS', 'RECONNECTED']);

const sameSecret = (given, expected) => {
  const a = Buffer.from(String(given ?? ''));
  const b = Buffer.from(String(expected));
  return a.length === b.length && timingSafeEqual(a, b);
};

const refuse = (status, message) => Object.assign(new Error(message), { status });

// Every Unipile webhook is authenticated by the Unipile-Auth header the admin configured (the actions below set it).
function verified(ctx, req, body) {
  if (!ctx.secrets.webhookSecret) throw refuse(503, 'Set the webhook secret first');
  if (!sameSecret(req.headers['unipile-auth'], ctx.secrets.webhookSecret)) throw refuse(401, 'Bad Unipile-Auth header');
  try { return JSON.parse(body.toString('utf8')); } catch { throw refuse(400, 'Body is not JSON'); }
}

// Unipile account status webhook: { AccountStatus: { account_id, account_type, message } }.
async function accountStatus(ctx, req, body) {
  const event = verified(ctx, req, body)?.AccountStatus;
  const accountId = event?.account_id;
  const error = STATUS[event?.message];
  if (!accountId || error === undefined) return { status: 200, body: { ok: true, ignored: true } };
  const connection = (await ctx.connections()).find((c) => c.externalId === String(accountId));
  if (!connection) return { status: 200, body: { ok: true, ignored: true } };
  await ctx.markConnection(connection.userId, error ? { error } : { syncedAt: ctx.now() });
  if (HISTORY_ARRIVED.has(event.message)) await requestFullRead(ctx, connection);
  return { status: 200, body: { ok: true } };
}

const hookUrl = (ctx, sub) => `${ctx.hookUrl}/${sub}`;

// Creates a Unipile webhook pointing here, once: an existing one with the same URL is kept.
async function register(ctx, sub, settings) {
  if (!ctx.secrets.webhookSecret) return { ok: false, detail: 'Set the webhook secret first.' };
  const url = hookUrl(ctx, sub);
  const existing = await unipile(ctx, 'GET', '/api/v1/webhooks');
  if ((existing?.items ?? []).some((w) => w.request_url === url)) return { detail: `Already registered: ${url}` };
  await unipile(ctx, 'POST', '/api/v1/webhooks', {
    request_url: url,
    ...settings,
    headers: [{ key: 'Content-Type', value: 'application/json' }, { key: 'Unipile-Auth', value: ctx.secrets.webhookSecret }],
  });
  return { detail: `Registered: ${url}` };
}

export default {
  id: 'unipile',
  label: 'LinkedIn messages',
  description: 'Players link their LinkedIn account through Unipile\'s hosted login, so their LinkedIn direct messages can be scored like email. Unipile is a paid third-party service that holds each player\'s LinkedIn session. See the setup guide.',
  docsUrl: 'docs/connectors/unipile.md',
  company: {
    settings: {
      apiUrl: field.text({
        label: 'Unipile API URL', placeholder: 'https://api8.unipile.com:13851',
        pattern: /^https:\/\/[a-z0-9.-]+(:\d{1,5})?\/?$/i, patternHelp: 'must be your Unipile API URL, like https://api8.unipile.com:13851',
        help: 'Your DSN from the Unipile dashboard, with https:// in front.',
      }),
    },
    secrets: {
      apiKey: { label: 'Unipile API key', help: 'An access token from the Unipile dashboard (Access Tokens).' },
      webhookSecret: { label: 'Webhook secret', help: 'Any long random text. Unipile sends it in the Unipile-Auth header so Ranked knows a webhook is genuine.' },
    },
  },
  user: {
    kind: 'hosted',
    provider: 'Unipile',
    label: 'LinkedIn',
    privacy: 'Unipile, a third-party service your company uses, keeps your LinkedIn session to read your direct messages. Disconnecting removes your account from Unipile.',
    ready: configured,
    // Unipile's hosted auth wizard, LinkedIn only. An existing connection (usually one in error) is reconnected, which
    // keeps its Unipile account id. `name` is only a label in Unipile: the signed notify URL says who connected.
    async link(ctx, { userId, connection, expiresAt, notifyUrl, successUrl, failureUrl }) {
      const reconnect = connection?.externalId ?? null;
      const answer = await unipile(ctx, 'POST', '/api/v1/hosted/accounts/link', {
        type: reconnect ? 'reconnect' : 'create',
        ...(reconnect ? { reconnect_account: reconnect } : {}),
        providers: [LINKEDIN],
        api_url: apiUrlOf(ctx),
        expiresOn: expiresAt.toISOString(),
        notify_url: notifyUrl,
        success_redirect_url: successUrl,
        failure_redirect_url: failureUrl,
        name: `ranked-user-${userId}`,
      });
      return { url: answer?.url ?? null };
    },
    // notify_url payload: { status: 'CREATION_SUCCESS' | 'RECONNECTED', account_id, name }. The account is read back
    // with the company key, so a made-up account id cannot be linked.
    async complete(ctx, payload) {
      if (!['CREATION_SUCCESS', 'RECONNECTED'].includes(payload?.status) || !payload.account_id) return null;
      const account = await unipile(ctx, 'GET', `/api/v1/accounts/${encodeURIComponent(payload.account_id)}`);
      if (account?.type !== LINKEDIN) throw new UnipileError(400, 'Only LinkedIn accounts can be linked here', { transient: false });
      const im = account.connection_params?.im ?? {};
      return {
        externalId: String(account.id),
        label: account.name || im.username || im.publicIdentifier || String(account.id),
        // The player's own LinkedIn member id tells their messages from the party's.
        extra: { linkedinId: im.id ?? null, publicIdentifier: im.publicIdentifier ?? null },
      };
    },
    async disconnect(ctx, connection) {
      try {
        await unipile(ctx, 'DELETE', `/api/v1/accounts/${encodeURIComponent(connection.externalId)}`);
      } catch (error) {
        if (error.status !== 404) throw error;
      }
    },
  },
  // A player's LinkedIn profile, set by an admin under Players: tells the player apart from outside people in a teammate's
  // chats even if they never connect LinkedIn (messages.js teamOf). Stored as the public identifier (linkedin.com/in/<it>).
  playerField: {
    field: 'linkedin',
    label: 'LinkedIn profile',
    placeholder: 'linkedin.com/in/ada-l',
    hint: 'So messages with them never count as outreach. Empty: only known once they connect LinkedIn',
    normalize: publicIdentifierOf,
    validate: (value) => (/^[A-Za-z0-9_%-]{3,100}$/.test(value) ? null : 'must be a LinkedIn profile URL or its handle (linkedin.com/in/<handle>)'),
  },
  emits: ['outreach'],
  // 'unipile:<player>' reads one player's LinkedIn chats; 'unipile:scan' (the reconcile pass) requests every player's.
  sources(ctx) { return configured(ctx) ? { unipile: unipileSource(ctx) } : {}; },
  reconcile(ctx) { return configured(ctx) ? [['unipile:scan', {}]] : []; },
  webhook: {
    async handle(ctx, req, body, { path }) {
      if (path === ACCOUNT_WEBHOOK) return accountStatus(ctx, req, body);
      if (path === MESSAGE_WEBHOOK) return messageHint(ctx, verified(ctx, req, body));
      return null;
    },
  },
  actions: {
    registerWebhook: {
      label: 'Register the account status webhook',
      run: (ctx) => register(ctx, ACCOUNT_WEBHOOK, { source: 'account_status' }),
    },
    registerMessageWebhook: {
      label: 'Register the new messages webhook',
      // New LinkedIn messages, received or sent, in every connected account.
      run: (ctx) => register(ctx, MESSAGE_WEBHOOK, { source: 'messaging', name: 'Ranked LinkedIn messages', format: 'json', events: ['message_received'] }),
    },
  },
  async health(ctx) {
    const missing = [!apiUrlOf(ctx) && 'API URL', !ctx.secrets.apiKey && 'API key'].filter(Boolean);
    if (missing.length) return { ok: false, detail: `Set the Unipile ${missing.join(' and ')}.` };
    let list;
    try {
      list = await unipile(ctx, 'GET', '/api/v1/accounts?limit=250');
    } catch (error) {
      return { ok: false, detail: error.status === 401 || error.status === 403 ? 'Unipile refused the API key.' : error.message };
    }
    const linkedin = (list?.items ?? []).filter((a) => a.type === LINKEDIN).length;
    const connections = await ctx.connections();
    const failing = connections.filter((c) => c.status === 'error');
    const detail = `Unipile answered: ${linkedin} LinkedIn account(s); ${connections.length} player(s) connected`
      + `${failing.length ? `, ${failing.length} needing a reconnect` : ''}.${ctx.secrets.webhookSecret ? '' : ' Set the webhook secret to receive account status updates and new messages.'}`;
    return { ok: true, detail };
  },
};
