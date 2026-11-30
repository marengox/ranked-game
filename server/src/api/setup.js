// The setup wizard's API. Every call needs a valid setup link token; the link works while setting up and for recovery.
import { HttpError } from '../http/util.js';
import { checkSetupToken, isSetupComplete } from '../core/setup.js';
import { readSettings, updateSettings, ValidationError, LOGIN_PROVIDERS } from '../core/settings.js';
import { listSecrets, putSecret } from '../core/secrets.js';
import { PROVIDERS, callbackUrl } from '../auth/oauth.js';

const SETUP_ACTOR = { id: null, email: 'setup link' };

async function requireToken(ctx) {
  const body = await ctx.body();
  if (!(await checkSetupToken(ctx.db, body.token))) throw new HttpError(403, 'setup_link_invalid', 'This setup link is invalid, used or expired. Run "npm run setup-link" on the server for a new one.');
  return body;
}

export const setupRoutes = [
  {
    method: 'GET', path: '/api/setup/status', auth: 'none',
    async handler(ctx) {
      return {
        complete: await isSetupComplete(ctx.db),
        devLogin: ctx.config.devLogin,
        providers: LOGIN_PROVIDERS.map((id) => ({ id, label: PROVIDERS[id].label, callbackUrl: callbackUrl(ctx.config.appUrl, id), consoleUrl: PROVIDERS[id].consoleUrl })),
      };
    },
  },
  {
    method: 'POST', path: '/api/setup/check', auth: 'none',
    async handler(ctx) {
      await requireToken(ctx);
      const s = await readSettings(ctx.db);
      const secrets = Object.fromEntries((await listSecrets(ctx.db)).map((x) => [x.name, x.set]));
      return {
        ok: true,
        complete: await isSetupComplete(ctx.db),
        company: { name: s['company.name'], description: s['company.description'], timezone: s['company.timezone'], weekClose: s['company.weekClose'] },
        login: Object.fromEntries(LOGIN_PROVIDERS.map((id) => [id, { enabled: s['auth.providers'].includes(id), clientId: s[`auth.${id}.clientId`], secretSet: Boolean(secrets[`auth.${id}.clientSecret`]) }])),
      };
    },
  },
  {
    method: 'POST', path: '/api/setup/company', auth: 'none',
    async handler(ctx) {
      const body = await requireToken(ctx);
      const patch = { 'company.name': body.name, 'company.timezone': body.timezone, 'company.description': body.description ?? '' };
      if (body.weekClose !== undefined) patch['company.weekClose'] = body.weekClose;
      await updateSettings(ctx.db, patch, SETUP_ACTOR);
      return { ok: true };
    },
  },
  {
    method: 'POST', path: '/api/setup/login', auth: 'none',
    async handler(ctx) {
      const body = await requireToken(ctx);
      const { provider, clientId, clientSecret } = body;
      if (!LOGIN_PROVIDERS.includes(provider)) throw new ValidationError({ provider: `must be one of ${LOGIN_PROVIDERS.join(', ')}` });
      if (typeof clientId !== 'string' || !clientId.trim()) throw new ValidationError({ clientId: 'is required' });
      const newSecret = typeof clientSecret === 'string' && clientSecret.trim() ? clientSecret : null;
      if (!newSecret && !(await listSecrets(ctx.db)).find((s) => s.name === `auth.${provider}.clientSecret`)?.set) throw new ValidationError({ clientSecret: 'is required' });
      const settings = await readSettings(ctx.db);
      const providers = settings['auth.providers'].includes(provider) ? settings['auth.providers'] : [...settings['auth.providers'], provider];
      await updateSettings(ctx.db, { [`auth.${provider}.clientId`]: clientId.trim(), 'auth.providers': providers }, SETUP_ACTOR);
      if (newSecret) await putSecret(ctx.db, ctx.keys, `auth.${provider}.clientSecret`, newSecret, SETUP_ACTOR);
      return { ok: true, signInUrl: `/auth/login/${provider}?setup=${encodeURIComponent(body.token)}` };
    },
  },
];
