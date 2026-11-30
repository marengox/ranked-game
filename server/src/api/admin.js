// Admin API: settings, secrets, members and invites, audit. Later phases add players, seasons, rules, AI, connectors.
import { HttpError } from '../http/util.js';
import { readSettings, updateSettings, settingsSchema, ValidationError } from '../core/settings.js';
import { listSecrets, putSecret, deleteSecret } from '../core/secrets.js';
import { listMembers, inviteMember, revokeInvite, updateMember } from '../core/users.js';
import { readAudit } from '../core/audit.js';
import { PROVIDERS, callbackUrl } from '../auth/oauth.js';

export const adminRoutes = [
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
      if (values && Array.isArray(values['auth.providers']) && values['auth.providers'].length === 0 && !ctx.config.devLogin) {
        throw new ValidationError({ 'auth.providers': 'keep at least one sign-in provider, or nobody can sign in' });
      }
      const changed = await updateSettings(ctx.db, values, ctx.user);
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
      await deleteSecret(ctx.db, ctx.params.name, ctx.user);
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
