// Admin API for the judges: AI settings, provider tests, usage, and prompt templates.
// API keys go through the generic /api/admin/secrets/:name routes (ai.openai.apiKey, ai.anthropic.apiKey) and are
// never returned.
import { HttpError } from '../http/util.js';
import { readSettings, updateSettings, ValidationError } from '../core/settings.js';
import { listSecrets } from '../core/secrets.js';
import { audit } from '../core/audit.js';
import { AI_SETTINGS, AI_SECRETS, ROLES, ROLE_INFO, PROVIDER_IDS, PROVIDER_INFO, EFFORTS } from '../judges/settings.js';
import { createRunner } from '../judges/runner.js';
import { monthlyUsage } from '../judges/usage.js';
import { listPrompts, getPrompt, saveOverride, resetOverride, previewPrompt, PROMPTS } from '../judges/prompts.js';

const aiValues = (values) => Object.fromEntries(Object.keys(AI_SETTINGS).map((k) => [k, values[k]]));
const aiSecrets = async (db) => (await listSecrets(db)).filter((s) => s.name in AI_SECRETS);
const knownPrompt = (name) => {
  if (!PROMPTS[name]) throw new HttpError(404, 'not_found', 'No such prompt');
};

async function aiState(db) {
  return {
    values: aiValues(await readSettings(db)),
    secrets: await aiSecrets(db),
    roles: ROLES.map((id) => ({ id, ...ROLE_INFO[id] })),
    providers: PROVIDER_IDS.map((id) => ({ id, ...PROVIDER_INFO[id] })),
    efforts: EFFORTS,
    usage: await monthlyUsage(db),
  };
}

export const aiRoutes = [
  { method: 'GET', path: '/api/admin/ai', auth: 'admin', handler: (ctx) => aiState(ctx.db) },
  {
    method: 'PATCH', path: '/api/admin/ai', auth: 'admin',
    async handler(ctx) {
      const { values } = await ctx.body();
      if (!values || typeof values !== 'object' || Array.isArray(values)) throw new ValidationError({ values: 'must be an object' });
      const foreign = Object.keys(values).filter((k) => !(k in AI_SETTINGS));
      if (foreign.length) throw new ValidationError(Object.fromEntries(foreign.map((k) => [k, 'is not an AI setting'])));
      const changed = await updateSettings(ctx.db, values, ctx.user);
      return { changed, ...(await aiState(ctx.db)) };
    },
  },
  {
    method: 'POST', path: '/api/admin/ai/test/:provider', auth: 'admin',
    async handler(ctx) {
      if (!PROVIDER_IDS.includes(ctx.params.provider)) throw new HttpError(404, 'not_found', 'No such provider');
      const { model = null } = await ctx.body();
      if (model !== null && (typeof model !== 'string' || model.length > 120)) throw new ValidationError({ model: 'must be a model name' });
      const result = await createRunner({ db: ctx.db, keys: ctx.keys, fetch: ctx.fetch, log: ctx.log, retries: 0, timeoutMs: 30_000 }).test(ctx.params.provider, model || null);
      await audit(ctx.db, ctx.user, 'ai.test', ctx.params.provider, { model: result.model, ok: result.ok, ...(result.error ? { error: result.error.code } : {}) });
      return result;
    },
  },
  {
    method: 'GET', path: '/api/admin/ai/usage', auth: 'admin',
    async handler(ctx) {
      const usage = await monthlyUsage(ctx.db, ctx.url.searchParams.get('month'));
      if (!usage) throw new ValidationError({ month: 'must be YYYY-MM' });
      return usage;
    },
  },
  { method: 'GET', path: '/api/admin/prompts', auth: 'admin', handler: async (ctx) => ({ prompts: await listPrompts(ctx.db) }) },
  {
    method: 'GET', path: '/api/admin/prompts/:name', auth: 'admin',
    async handler(ctx) {
      knownPrompt(ctx.params.name);
      return getPrompt(ctx.db, ctx.params.name);
    },
  },
  {
    method: 'PUT', path: '/api/admin/prompts/:name', auth: 'admin',
    async handler(ctx) {
      knownPrompt(ctx.params.name);
      const { body } = await ctx.body();
      await saveOverride(ctx.db, ctx.params.name, body, ctx.user);
      return getPrompt(ctx.db, ctx.params.name);
    },
  },
  {
    method: 'DELETE', path: '/api/admin/prompts/:name', auth: 'admin',
    async handler(ctx) {
      knownPrompt(ctx.params.name);
      await resetOverride(ctx.db, ctx.params.name, ctx.user);
      return getPrompt(ctx.db, ctx.params.name);
    },
  },
  {
    method: 'POST', path: '/api/admin/prompts/:name/preview', auth: 'admin',
    async handler(ctx) {
      knownPrompt(ctx.params.name);
      const { body = null } = await ctx.body();
      return previewPrompt(ctx.db, ctx.params.name, body);
    },
  },
];
