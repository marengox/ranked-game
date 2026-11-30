// Admin API for the judge context: sources (brief, customer list, documents, URLs, MCP servers), the customer list,
// context settings, source tests and the judge preview. Every write is audited; MCP tokens are never returned.
import { HttpError, readBody } from '../http/util.js';
import { readSettings, updateSettings, ValidationError } from '../core/settings.js';
import { audit } from '../core/audit.js';
import { CONTEXT_SETTINGS } from '../context/settings.js';
import {
  listSources, sourceDetail, createSource, updateSource, deleteSource, refreshSource, readBrief, singletonId, LIMITS, RELATIONS,
  listCustomers, createCustomer, updateCustomer, deleteCustomer, importCustomers, revealToken,
} from '../context/store.js';
import { createContextProvider } from '../context/provider.js';
import { fetchPage } from '../context/urls.js';
import { createMcpClient } from '../context/mcp.js';
import { describeError } from '../context/errors.js';
import { SAMPLE_EVENTS, eventFromText, previewJudge } from '../context/preview.js';

// Documents travel as JSON text; allow more than the default 256 KB body.
const DOCUMENT_BODY = 2 * 1024 * 1024;
async function largeJson(ctx) {
  if (!String(ctx.req.headers['content-type'] ?? '').startsWith('application/json')) throw new HttpError(415, 'json_required', 'Send application/json');
  const raw = await readBody(ctx.req, DOCUMENT_BODY);
  if (!raw.length) return {};
  try { return JSON.parse(raw.toString('utf8')); } catch { throw new HttpError(400, 'bad_json', 'Body is not valid JSON'); }
}

const notFound = () => new HttpError(404, 'not_found', 'No such source');
const deps = async (ctx) => ({ fetch: ctx.fetch, timeoutMs: (await readSettings(ctx.db))['context.mcpTimeoutMs'], actor: ctx.user });
const hostOf = (url) => { try { return new URL(url).host; } catch { return null; } };

// One provider per database, so MCP sessions and results are reused between previews.
const providers = new WeakMap();
const providerFor = (ctx) => {
  if (!providers.has(ctx.db)) providers.set(ctx.db, createContextProvider({ db: ctx.db, keys: ctx.keys, fetch: ctx.fetch, log: ctx.log }));
  return providers.get(ctx.db);
};

async function contextState(db) {
  const settings = await readSettings(db);
  return {
    sources: await listSources(db),
    customers: await listCustomers(db),
    brief: await readBrief(db),
    description: settings['company.description'],
    settings: Object.fromEntries(Object.keys(CONTEXT_SETTINGS).map((k) => [k, settings[k]])),
    limits: { document: LIMITS.document, brief: LIMITS.brief, customers: LIMITS.customers, uploadBytes: DOCUMENT_BODY },
    relations: RELATIONS,
    samples: Object.keys(SAMPLE_EVENTS),
  };
}

export const contextRoutes = [
  { method: 'GET', path: '/api/admin/context', auth: 'admin', handler: (ctx) => contextState(ctx.db) },
  {
    method: 'PATCH', path: '/api/admin/context/settings', auth: 'admin',
    async handler(ctx) {
      const { values } = await ctx.body();
      if (!values || typeof values !== 'object' || Array.isArray(values)) throw new ValidationError({ values: 'must be an object' });
      const foreign = Object.keys(values).filter((k) => !(k in CONTEXT_SETTINGS));
      if (foreign.length) throw new ValidationError(Object.fromEntries(foreign.map((k) => [k, 'is not a context setting'])));
      await updateSettings(ctx.db, values, ctx.user);
      return contextState(ctx.db);
    },
  },
  {
    // The brief: the company description (a setting, also used by every prompt) and the longer brief text.
    method: 'PUT', path: '/api/admin/context/brief', auth: 'admin',
    async handler(ctx) {
      const body = await ctx.body();
      const foreign = Object.keys(body).filter((k) => !['description', 'text', 'enabled'].includes(k));
      if (foreign.length) throw new ValidationError(Object.fromEntries(foreign.map((k) => [k, 'is not a brief field'])));
      if ('description' in body) await updateSettings(ctx.db, { 'company.description': body.description }, ctx.user);
      const patch = Object.fromEntries(['text', 'enabled'].filter((k) => k in body).map((k) => [k, body[k]]));
      if (Object.keys(patch).length) await updateSource(ctx.db, ctx.keys, ctx.user, await singletonId(ctx.db, 'brief'), patch);
      return contextState(ctx.db);
    },
  },
  {
    method: 'POST', path: '/api/admin/context/sources', auth: 'admin',
    async handler(ctx) {
      const source = await createSource(ctx.db, ctx.keys, ctx.user, await largeJson(ctx), await deps(ctx));
      return { source, ...(await contextState(ctx.db)) };
    },
  },
  {
    method: 'GET', path: '/api/admin/context/sources/:id', auth: 'admin',
    async handler(ctx) {
      const source = await sourceDetail(ctx.db, ctx.params.id);
      if (!source) throw notFound();
      return source;
    },
  },
  {
    method: 'PATCH', path: '/api/admin/context/sources/:id', auth: 'admin',
    async handler(ctx) {
      const source = await updateSource(ctx.db, ctx.keys, ctx.user, ctx.params.id, await largeJson(ctx), await deps(ctx));
      if (!source) throw notFound();
      return { source, ...(await contextState(ctx.db)) };
    },
  },
  {
    method: 'DELETE', path: '/api/admin/context/sources/:id', auth: 'admin',
    async handler(ctx) {
      if (!(await deleteSource(ctx.db, ctx.user, ctx.params.id))) throw notFound();
      return contextState(ctx.db);
    },
  },
  {
    method: 'POST', path: '/api/admin/context/sources/:id/refresh', auth: 'admin',
    async handler(ctx) {
      const result = await refreshSource(ctx.db, ctx.keys, ctx.params.id, await deps(ctx));
      if (!result) throw notFound();
      return { result, ...(await contextState(ctx.db)) };
    },
  },
  {
    // Tries a URL or an MCP server without saving it. For a saved MCP server, sourceId reuses its address and token.
    method: 'POST', path: '/api/admin/context/test', auth: 'admin',
    async handler(ctx) {
      const body = await ctx.body();
      const { kind } = body;
      if (kind !== 'url' && kind !== 'mcp') throw new ValidationError({ kind: 'must be url or mcp' });
      let { url, token = null, allowPrivate = false } = body;
      if (kind === 'mcp' && body.sourceId !== undefined) {
        const { rows } = await ctx.db.query("SELECT * FROM context_sources WHERE id = $1 AND kind = 'mcp'", [Number(body.sourceId) || 0]);
        if (!rows[0]) throw notFound();
        url ??= rows[0].config.url;
        if (token === null) token = revealToken(ctx.keys, rows[0]);
        if (body.allowPrivate === undefined) allowPrivate = rows[0].config.allowPrivate === true;
      }
      if (typeof url !== 'string' || !url) throw new ValidationError({ url: 'is required' });
      if (token !== null && typeof token !== 'string') throw new ValidationError({ token: 'must be text' });
      let result;
      try {
        if (kind === 'url') {
          const page = await fetchPage(url, { fetch: ctx.fetch });
          result = { ok: true, url: page.url, title: page.title, chars: page.text.length, truncated: page.truncated, sample: page.text.slice(0, 1500) };
        } else {
          const { timeoutMs } = await deps(ctx);
          const client = createMcpClient({ url, token: token || null, fetch: ctx.fetch, timeoutMs, allowPrivate: allowPrivate === true });
          const info = await client.initialize();
          const list = await client.listTools();
          result = { ok: true, server: info.serverInfo ?? null, protocolVersion: info.protocolVersion, tools: list.map(({ name, description, readOnly, destructive }) => ({ name, description, readOnly, destructive })) };
        }
      } catch (error) {
        result = { ok: false, error: describeError(error) };
      }
      await audit(ctx.db, ctx.user, 'context.test', kind, { host: hostOf(url), ok: result.ok, ...(result.ok ? {} : { error: result.error.split(':')[0] }) });
      return result;
    },
  },
  {
    method: 'POST', path: '/api/admin/context/customers', auth: 'admin',
    async handler(ctx) {
      const customer = await createCustomer(ctx.db, ctx.user, await ctx.body());
      return { customer, ...(await contextState(ctx.db)) };
    },
  },
  {
    method: 'POST', path: '/api/admin/context/customers/import', auth: 'admin',
    async handler(ctx) {
      const result = await importCustomers(ctx.db, ctx.user, await largeJson(ctx));
      return { result, ...(await contextState(ctx.db)) };
    },
  },
  {
    method: 'PATCH', path: '/api/admin/context/customers/:id', auth: 'admin',
    async handler(ctx) {
      const customer = await updateCustomer(ctx.db, ctx.user, ctx.params.id, await ctx.body());
      if (!customer) throw new HttpError(404, 'not_found', 'No such customer');
      return { customer, ...(await contextState(ctx.db)) };
    },
  },
  {
    method: 'DELETE', path: '/api/admin/context/customers/:id', auth: 'admin',
    async handler(ctx) {
      if (!(await deleteCustomer(ctx.db, ctx.user, ctx.params.id))) throw new HttpError(404, 'not_found', 'No such customer');
      return contextState(ctx.db);
    },
  },
  { method: 'GET', path: '/api/admin/context/samples', auth: 'admin', handler: () => ({ samples: SAMPLE_EVENTS }) },
  {
    // { sample } | { event } | { text, kind }, optional budgetChars -> { event, context, prompts }
    method: 'POST', path: '/api/admin/context/preview', auth: 'admin',
    async handler(ctx) {
      const body = await ctx.body();
      let event;
      if (body.sample !== undefined) {
        event = SAMPLE_EVENTS[body.sample];
        if (!event) throw new ValidationError({ sample: `must be one of ${Object.keys(SAMPLE_EVENTS).join(', ')}` });
      } else if (body.event !== undefined) {
        if (!body.event || typeof body.event !== 'object' || Array.isArray(body.event)) throw new ValidationError({ event: 'must be an object' });
        event = body.event;
      } else if (typeof body.text === 'string' && body.text.trim()) {
        event = eventFromText(body.text, ['pr', 'outreach', 'social'].includes(body.kind) ? body.kind : 'outreach');
      } else throw new ValidationError({ event: 'pick a sample, or paste an event' });
      if (JSON.stringify(event).length > 100_000) throw new ValidationError({ event: 'is too large (100 KB at most)' });
      const budget = body.budgetChars;
      if (budget !== undefined && (!Number.isInteger(budget) || budget < 0 || budget > 40_000)) throw new ValidationError({ budgetChars: 'must be 0 to 40000' });
      return previewJudge(ctx.db, providerFor(ctx), event, { budgetChars: budget });
    },
  },
];
