// LinkedIn: each player connects their own LinkedIn account (OAuth); their own posts are screened by the AI judge and
// scored as social events (shared pipeline: ../social/core.js). Reading posts is restricted by LinkedIn; see api.js
// and docs/connectors/linkedin.md for the two modes and what each needs.
import { syncSocialSource, passResult, problem } from '../social/core.js';
import { PERSON, SCOPES, memberOf, pollChangelog, pollPosts } from './api.js';

const MODES = ['posts', 'portability'];
const timeout = (v) => (Number.isInteger(v) && v >= 1000 && v <= 120_000 ? null : 'must be a whole number of milliseconds from 1000 to 120000');
const version = (v) => (v === '' || (typeof v === 'string' && /^\d{4}(0[1-9]|1[0-2])$/.test(v)) ? null : 'must be YYYYMM (e.g. a month LinkedIn still supports) or empty');
const text = (max) => (v) => (typeof v === 'string' && v.length <= max ? null : `must be text of at most ${max} characters`);
const modeOf = (ctx) => (MODES.includes(ctx.settings.mode) ? ctx.settings.mode : 'posts');
const reconnect = () => problem('permission_blocked', 'The LinkedIn token expired or was revoked; the player must reconnect LinkedIn on their dashboard.');

export async function linkedinPass(ctx) {
  const mode = modeOf(ctx);
  const timeoutMs = ctx.settings.timeoutMs ?? 15_000;
  const active = new Set(ctx.players().map((p) => p.id));
  const connections = (await ctx.connections()).filter((c) => c.playerId && active.has(c.playerId));
  const linked = new Set(connections.map((c) => c.playerId));
  const unlinked = [...active].filter((id) => !linked.has(id));
  const accounts = connections.map((c) => {
    const account = typeof c.externalId === 'string' && PERSON.test(c.externalId) ? c.externalId : null;
    if (!account) return { player: c.playerId, account: null, error: problem('configuration_blocked', 'The LinkedIn connection has no member id; the player must reconnect LinkedIn.') };
    return {
      player: c.playerId, account,
      async poll(checkpoint, until, touch) {
        let conn;
        try { conn = await ctx.connection(c.userId); } catch { throw reconnect(); }
        if (!conn?.accessToken) throw reconnect();
        return mode === 'posts'
          ? pollPosts(ctx.fetch, checkpoint, until, touch, { accessToken: conn.accessToken, apiVersion: ctx.settings.apiVersion, timeoutMs })
          : pollChangelog(ctx.fetch, checkpoint, until, touch, { accessToken: conn.accessToken, timeoutMs });
      },
    };
  });
  const result = await syncSocialSource({ source: 'linkedin', accounts, unlinked, store: ctx.store, judge: ctx.judge, now: ctx.now(), log: ctx.log, companyName: ctx.company?.name || 'the company' });
  for (const c of connections) {
    const r = result.players[c.playerId];
    if (r && r.status !== 'busy') await ctx.markConnection(c.userId, r.status === 'blocked' ? { error: r.source.reason } : { syncedAt: ctx.now() });
  }
  return result;
}

export default {
  id: 'linkedin',
  label: 'LinkedIn',
  description: 'Players connect their LinkedIn account; their own posts are screened by the AI judge and scored as social events. LinkedIn restricts reading posts: the Posts API needs LinkedIn to approve your app for r_member_social, and Member Data Portability works only for members in the EEA. See the setup guide.',
  docsUrl: 'docs/connectors/linkedin.md',
  company: {
    settings: {
      mode: {
        default: 'posts', validate: (v) => (MODES.includes(v) ? null : `must be one of ${MODES.join(', ')}`), label: 'API', input: 'select',
        options: [
          { value: 'posts', label: 'Posts API (needs LinkedIn approval for r_member_social)' },
          { value: 'portability', label: 'Member Data Portability (EEA members only, last 28 days from consent)' },
        ],
        help: 'Players reconnect after a change: the two APIs use different scopes.',
      },
      apiVersion: { default: '', validate: version, label: 'Posts API version (YYYYMM)', input: 'text', placeholder: 'YYYYMM', help: 'The Linkedin-Version header for the Posts API. LinkedIn supports each monthly version for about a year.' },
      clientId: { default: '', validate: text(300), label: 'App client ID', input: 'text', help: 'From your LinkedIn developer app (Auth tab). Add the callback URL shown on this page as an authorized redirect URL.' },
      timeoutMs: { default: 15_000, validate: timeout, label: 'Request timeout (ms)', input: 'number' },
    },
    secrets: {
      clientSecret: { label: 'App client secret' },
    },
  },
  user: {
    kind: 'oauth',
    provider: 'LinkedIn',
    authorizeUrl: 'https://www.linkedin.com/oauth/v2/authorization',
    tokenUrl: 'https://www.linkedin.com/oauth/v2/accessToken',
    // The scopes of the selected mode (scopes(ctx)); the array is the default mode for hosts that read a fixed list.
    scopes: [...SCOPES.posts],
    scopesFor: (ctx) => SCOPES[modeOf(ctx)],
    scopeSeparator: ' ',
    // LinkedIn's web authorization-code flow takes the client secret and documents no PKCE (that is its native-app
    // flow); the framework's signed state cookie still guards the callback. Credentials go in the POST body.
    pkce: false,
    tokenAuth: 'body',
    async profile(ctx, tokens) {
      const accessToken = tokens?.access_token ?? tokens?.accessToken;
      return memberOf(ctx.fetch, accessToken, { mode: modeOf(ctx), timeoutMs: ctx.settings.timeoutMs ?? 15_000 });
    },
  },
  emits: ['social'],
  sources(ctx) {
    return { linkedin: async () => passResult(await linkedinPass(ctx), ctx.now()) };
  },
  reconcile() { return [['linkedin:scan', {}]]; },
  async health(ctx) {
    const mode = modeOf(ctx);
    const missing = [!ctx.settings.clientId && 'client ID', !ctx.secrets.clientSecret && 'client secret',
      mode === 'posts' && !ctx.settings.apiVersion && 'Posts API version'].filter(Boolean);
    if (missing.length) return { ok: false, detail: `Set the ${missing.join(', ')}.` };
    const connections = await ctx.connections();
    const failing = connections.filter((c) => c.status === 'error' || c.lastError);
    const detail = `${mode === 'posts' ? 'Posts API (r_member_social, approved apps only)' : 'Member Data Portability (EEA members)'}; `
      + `${connections.length} player(s) connected${failing.length ? `, ${failing.length} with errors: ${failing[0].lastError ?? 'reconnect needed'}` : ''}.`;
    return { ok: !failing.length, detail };
  },
};
