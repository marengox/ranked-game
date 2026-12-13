// Admin overview, settings, secrets, members, invites and audit.
import { googleWarnings } from '../connectors/connections.js';
import { HttpError } from '../http/util.js';
import { readSettings, updateSettings, settingsSchema, ValidationError } from '../core/settings.js';
import { listSecrets, putSecret, deleteSecret } from '../core/secrets.js';
import { listMembers, inviteMember, revokeInvite, updateMember } from '../core/users.js';
import { readAudit } from '../core/audit.js';
import { signInOptions } from '../auth/providers.js';
import { PROVIDERS, callbackUrl } from '../auth/oauth.js';

import { loadEngine } from '../engine/config.js';
import { listEvents } from '../admin/events.js';
import { enabledKey, loadConnectors } from '../connectors/registry.js';
import { readStatus } from '../connectors/status.js';
import { AI_SECRETS } from '../judges/settings.js';
import { monthlyUsage } from '../judges/usage.js';

async function overview({ db }) {
  const registry = await loadConnectors(); // Registers connector settings before reading them.
  const [{ settings, players, seasons }, secrets, counts, usage] = await Promise.all([
    loadEngine(db), listSecrets(db),
    db.query('SELECT (SELECT count(*)::int FROM users) AS members, (SELECT count(*)::int FROM invites) AS invites'),
    monthlyUsage(db),
  ]);
  const enabled = registry.filter(({ id }) => settings[enabledKey(id)]);
  const [status, { events }, warnings] = await Promise.all([
    readStatus(db, enabled.map((c) => c.id), { errors: 0 }), listEvents(db, { limit: 10 }), googleWarnings(db),
  ]);
  return {
    setup: {
      companyName: settings['company.name'], authProviders: settings['auth.providers'],
      companyDescription: settings['company.description'], allowedDomains: settings['access.allowedDomains'],
      ...counts.rows[0], aiKeyConfigured: secrets.some((s) => s.set && Object.hasOwn(AI_SECRETS, s.name)),
      activePlayers: players.length, seasons: seasons.length, enabledConnectors: enabled.length,
    },
    googleWarnings: warnings,
    connectors: enabled.map(({ id, label }) => ({
      id, label, enabled: true, health: status[id].health, lastSyncAt: status[id].lastSyncAt, lastError: status[id].lastError,
    })),
    // Providers report token usage; neither invoices nor model prices are collected.
    aiUsage: { month: usage.month, ...usage.totals, costUsd: null },
    recentEvents: events.map(({ id, player, playerName, title, kind, points, tier, at }) => ({ id, player, playerName, title, kind, points, tier, at })),
  };
}

// Admin routes require an active admin (setup complete). The token-based setup/recovery
// wizard is separate. Serialize final checks across settings and secret transactions
// so two writes cannot both commit based on the other provider still being usable.
function guardSignIn(ctx) {
  if (ctx.config.devLogin) return;
  return async (t) => {
    await t.query("SELECT pg_advisory_xact_lock(hashtext('ranked:sign-in-options'))");
    if (!(await signInOptions(t, ctx.keys)).length) {
      throw new ValidationError({ 'auth.providers': 'Enable a replacement provider with a client ID and secret before removing the last sign-in option' });
    }
  };
}

export const adminRoutes = [
  { method: 'GET', path: '/api/admin/overview', auth: 'admin', handler: overview },
  {
    method: 'GET', path: '/api/admin/settings', auth: 'admin',
    async handler(ctx) {
      return {
        values: await readSettings(ctx.db),
        schema: settingsSchema(),
        secrets: await listSecrets(ctx.db),
        callbackUrls: Object.fromEntries(Object.keys(PROVIDERS).map((id) => [id, callbackUrl(ctx.config.appUrl, id)])),
      };
    },
  },
  {
    method: 'PATCH', path: '/api/admin/settings', auth: 'admin',
    async handler(ctx) {
      const { values } = await ctx.body();
      const authEdit = Object.keys(values ?? {}).some((key) => key.startsWith('auth.'));
      const changed = await updateSettings(ctx.db, values, ctx.user, authEdit ? guardSignIn(ctx) : undefined);
      return { changed, values: await readSettings(ctx.db) };
    },
  },
  {
    method: 'PUT', path: '/api/admin/secrets/:name', auth: 'admin',
    async handler(ctx) {
      const { value } = await ctx.body();
      await putSecret(ctx.db, ctx.keys, ctx.params.name, value, ctx.user);
      return { secrets: await listSecrets(ctx.db) };
    },
  },
  {
    method: 'DELETE', path: '/api/admin/secrets/:name', auth: 'admin',
    async handler(ctx) {
      await deleteSecret(ctx.db, ctx.params.name, ctx.user, ctx.params.name.startsWith('auth.') ? guardSignIn(ctx) : undefined);
      return { secrets: await listSecrets(ctx.db) };
    },
  },
  { method: 'GET', path: '/api/admin/members', auth: 'admin', handler: (ctx) => listMembers(ctx.db) },
  {
    method: 'POST', path: '/api/admin/invites', auth: 'admin',
    async handler(ctx) {
      await inviteMember(ctx.db, await ctx.body(), ctx.user);
      return listMembers(ctx.db);
    },
  },
  {
    method: 'DELETE', path: '/api/admin/invites/:email', auth: 'admin',
    async handler(ctx) {
      await revokeInvite(ctx.db, ctx.params.email, ctx.user);
      return listMembers(ctx.db);
    },
  },
  {
    method: 'PATCH', path: '/api/admin/users/:id', auth: 'admin',
    async handler(ctx) {
      const body = await ctx.body();
      const updated = await updateMember(ctx.db, ctx.params.id, { role: body.role, status: body.status }, ctx.user);
      if (!updated) throw new HttpError(404, 'not_found', 'No such member');
      return listMembers(ctx.db);
    },
  },
  {
    method: 'GET', path: '/api/admin/audit', auth: 'admin',
    handler: (ctx) => readAudit(ctx.db, { before: ctx.url.searchParams.get('before'), limit: ctx.url.searchParams.get('limit') }),
  },
];
