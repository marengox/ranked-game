// The GitHub connector: merged pull requests and direct commits (default branches and tracked integration branches)
// of one organization, attributed to players by their GitHub login (or commit email), judged by the engine.
// Company setup: a GitHub App (preferred; guided creation through a manifest) or a fine-grained token, and an org
// webhook. Each player links their GitHub login. Setup guide: docs/connectors/github.md.
import { field } from '../fields.js';
import { GitHub, API, loginOfUserId } from './client.js';
import { createAppTokens } from './app-auth.js';
import { createGitHubIntake, parseIntegrationPrs } from './intake.js';
import { parseGitHubHook } from './webhook.js';
import { applyReverts, judgeWork, retryResult } from '../../engine/judge-work.js';

const LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const REPO = /^[\w.-]+\/[\w.-]+$/;
const INTEGRATION_PR = /^[\w.-]+\/[\w.-]+#\d+$/;

// Per-context state: the API client, the intake and its login map. A new context (after an admin change) starts fresh.
const runtimes = new WeakMap();

export function githubClient(ctx) {
  const { settings: s, secrets } = ctx;
  const apiUrl = (s.apiUrl || API).replace(/\/$/, '');
  if (s.auth === 'app') {
    if (!s.appId || !secrets.appPrivateKey) return null;
    const token = createAppTokens({ appId: s.appId, privateKey: secrets.appPrivateKey, installationId: s.installationId, org: s.org, apiUrl, fetch: ctx.fetch, now: ctx.now });
    return new GitHub({ token, fetch: ctx.fetch, apiUrl });
  }
  return secrets.token ? new GitHub({ token: secrets.token, fetch: ctx.fetch, apiUrl }) : null;
}

function runtime(ctx) {
  if (runtimes.has(ctx)) return runtimes.get(ctx);
  const github = githubClient(ctx);
  const logins = new Map();
  const rt = { github, logins, intake: null };
  if (github && ctx.settings.org) {
    rt.intake = createGitHubIntake({
      store: ctx.store, github, org: ctx.settings.org, logins, repos: ctx.settings.repos,
      integrationPrs: parseIntegrationPrs(ctx.settings.integrationPrs), now: ctx.now, log: ctx.log,
    });
    // Webhook pushes to tracked branches need the branches known; resolve them from stored state in the background.
    if (ctx.store) void rt.intake.primeBranches({ refresh: false }).catch((error) => ctx.log('integration_prime_failed', { error: error.message }));
  }
  runtimes.set(ctx, rt);
  return rt;
}

// Refreshes the login map (admins' player identities and players' linked logins) before each pass.
async function ready(ctx) {
  const rt = runtime(ctx);
  const fresh = await ctx.identities('github');
  rt.logins.clear();
  for (const [login, player] of fresh) rt.logins.set(login, player);
  return rt;
}

// The 'github' (merged PRs: one by webhook payload, or a full scan) and 'direct' (direct commits) source handlers.
// judge: () => the engine's judge or null (events then wait unjudged). before: runs ahead of each pass.
export function createGitHubSources({ store, github, intake, judge = () => null, before = async () => {}, now = () => new Date(), log = () => {} }) {
  const wrap = (results) => retryResult(results, [], now);
  return {
    async github(payload = {}) {
      await before();
      const j = judge();
      if (payload.repo && payload.number) {
        const ingested = await intake.ingestMergedPr(payload);
        if (ingested.skipped) return { skipped: ingested.skipped };
        if (j && ingested.counted && !ingested.isRevert && !ingested.isIntegration) {
          const result = await judgeWork({ store, github, judge: j, log, target: payload });
          if (result.waitingCount || result.failed) return wrap([result]);
        }
        if (ingested.revert) await applyReverts({ store, reverts: [ingested.revert] });
        return {};
      }
      const scanned = await intake.reconcilePrs();
      const result = j ? await judgeWork({ store, github, judge: j, log }) : null;
      await applyReverts({ store, reverts: scanned.reverts });
      return wrap([result]);
    },
    async direct(payload = {}) {
      await before();
      const j = judge();
      const scanned = await intake.reconcileDirect({ repo: payload.repo ?? null, branch: payload.branch ?? null });
      const result = j ? await judgeWork({ store, github, judge: j, log, directOnly: true, repo: payload.repo ?? null, branch: payload.branch ?? null }) : null;
      await applyReverts({ store, reverts: scanned.reverts });
      return wrap([result]);
    },
  };
}

export default {
  id: 'github',
  label: 'GitHub',
  description: 'Merged pull requests and direct commits to default and integration branches, scored by the judge.',
  docsUrl: 'docs/connectors/github.md',
  company: {
    settings: {
      auth: field.select({
        label: 'How Ranked signs in to GitHub',
        options: [{ value: 'app', label: 'GitHub App (recommended)' }, { value: 'token', label: 'Fine-grained personal access token' }],
        default: 'app',
      }),
      org: field.text({ label: 'Organization', placeholder: 'northwind-labs', max: 39, pattern: OWNER, patternHelp: 'must be a GitHub organization or user name', help: 'The organization (or user account) whose repositories count.' }),
      repos: field.list({ label: 'Only these repositories', placeholder: 'northwind-labs/app', max: 500, item: (v) => (REPO.test(v) ? null : 'must be owner/name'), help: 'One per line. Empty: every active, non-fork repository of the organization.' }),
      integrationPrs: field.list({
        label: 'Integration branches (their pull requests)', placeholder: 'northwind-labs/app#42', max: 50,
        item: (v) => (INTEGRATION_PR.test(v) ? null : 'must be owner/repo#number'),
        help: 'Long-lived branches with their own pull request: sub-PRs and fold-ins into them score on their own, and the integration PR itself scores nothing when it merges.',
      }),
      appId: field.text({ label: 'GitHub App ID', max: 20, pattern: /^\d+$/, patternHelp: 'must be a number', help: 'Filled in by "Create a GitHub App", or from the App settings page.' }),
      installationId: field.text({ label: 'Installation ID (optional)', max: 20, pattern: /^\d+$/, patternHelp: 'must be a number', help: 'Empty: found from the organization.' }),
      apiUrl: field.text({ label: 'API URL', default: API, max: 200, pattern: /^https:\/\/[^\s]+$/, patternHelp: 'must be an https URL', help: 'Change only for GitHub Enterprise Server (https://<host>/api/v3).' }),
    },
    secrets: {
      appPrivateKey: { label: 'GitHub App private key (PEM)', multiline: true },
      token: { label: 'Fine-grained token', help: 'Read-only: Contents, Pull requests, Metadata on the watched repositories.' },
      webhookSecret: { label: 'Webhook secret', help: 'The secret of the organization or App webhook; deliveries are refused without it.' },
    },
  },
  user: {
    kind: 'identity',
    field: 'github',
    label: 'GitHub login',
    placeholder: 'ada-l',
    privacy: 'Ranked reads the pull requests and commits you author in the company organization. Nothing outside it.',
    validate: (value) => (LOGIN.test(value) ? null : 'must be a GitHub login'),
    fromSignIn: 'github',
    async resolve(ctx, { subject }) {
      return loginOfUserId(githubClient(ctx) ?? new GitHub({ token: null, fetch: ctx.fetch, apiUrl: ctx.settings.apiUrl || API }), subject);
    },
  },
  emits: ['pr', 'direct'],

  sources(ctx) {
    const { github, intake } = runtime(ctx);
    if (!github || !intake) return {};
    return createGitHubSources({ store: ctx.store, github, intake, judge: () => ctx.judge, before: () => ready(ctx), now: ctx.now, log: ctx.log });
  },
  reconcile(ctx) {
    const { intake } = runtime(ctx);
    return intake ? [['github:scan', {}], ['direct:scan', {}]] : [];
  },

  webhook: {
    async handle(ctx, req, body) {
      const { intake } = runtime(ctx);
      const parsed = parseGitHubHook(body, req.headers, ctx.secrets.webhookSecret, { isTrackedBranch: intake ? (repo, branch) => intake.isTrackedBranch(repo, branch) : null });
      if (!parsed) return { status: 200, body: { ok: true, ignored: true } };
      if (!intake) return { status: 200, body: { ok: true, ignored: true, reason: 'not configured' } };
      if (!(parsed.repo && String(parsed.repo).split('/')[0].toLowerCase() === String(ctx.settings.org).toLowerCase())) return { status: 200, body: { ok: true, ignored: true, reason: 'outside the organization' } };
      await ctx.request(parsed.key, parsed.payload, { receipt: parsed.delivery ? `github:${parsed.delivery}` : null });
      return { status: 202, body: { ok: true, queued: parsed.key } };
    },
  },

  setupFlow: {
    label: 'Create a GitHub App',
    async start(ctx, { state, redirectUrl, query = {} }) {
      const org = query.org || ctx.settings.org;
      const manifest = {
        name: `${(ctx.company.name || 'Ranked').slice(0, 20)} Ranked ${state.slice(0, 4)}`,
        url: ctx.appUrl,
        hook_attributes: { url: ctx.hookUrl, active: true },
        redirect_url: redirectUrl,
        public: false,
        default_permissions: { contents: 'read', pull_requests: 'read', issues: 'read', metadata: 'read' },
        default_events: ['pull_request', 'push'],
      };
      const url = org ? `https://github.com/organizations/${encodeURIComponent(org)}/settings/apps/new?state=${state}` : `https://github.com/settings/apps/new?state=${state}`;
      return { url, method: 'POST', fields: { manifest: JSON.stringify(manifest) } };
    },
    async complete(ctx, query) {
      if (!query.code || !/^[\w-]+$/.test(query.code)) throw new Error('GitHub sent no code');
      const apiUrl = (ctx.settings.apiUrl || API).replace(/\/$/, '');
      const response = await ctx.fetch(`${apiUrl}/app-manifests/${query.code}/conversions`, {
        method: 'POST', headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'ranked-game' }, signal: AbortSignal.timeout(30_000),
      });
      const app = await response.json().catch(() => null);
      if (!response.ok || !app?.id || !app.pem) throw new Error(`GitHub refused the App manifest (HTTP ${response.status})`);
      if (app.html_url) await ctx.state.set('appUrl', app.html_url);
      return {
        settings: { auth: 'app', appId: String(app.id) },
        secrets: { appPrivateKey: app.pem, ...(app.webhook_secret ? { webhookSecret: app.webhook_secret } : {}) },
        detail: `Created ${app.slug ?? app.id}`,
      };
    },
  },

  async health(ctx) {
    const { settings: s, secrets } = ctx;
    if (!s.org) return { ok: false, detail: 'Set the organization.' };
    const github = githubClient(ctx);
    if (!github) return { ok: false, detail: s.auth === 'app' ? 'Set the App ID and private key (or use "Create a GitHub App").' : 'Set the token.' };
    try {
      const repos = (await github.activeRepos(s.org)).filter((r) => !s.repos?.length || s.repos.map((x) => x.toLowerCase()).includes(r.repo.toLowerCase()));
      const hook = secrets.webhookSecret ? 'webhook secret set' : 'no webhook secret: changes arrive with the periodic sync only';
      return { ok: true, detail: `Reading ${repos.length} ${repos.length === 1 ? 'repository' : 'repositories'} of ${s.org}; ${hook}.` };
    } catch (error) {
      const install = s.auth === 'app' ? await ctx.state.get('appUrl') : null;
      return { ok: false, detail: install && /not installed/.test(error.message) ? `${error.message}. Install it: ${install}/installations/new` : error.message };
    }
  },
};
