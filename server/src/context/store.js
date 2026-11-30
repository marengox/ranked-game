// Judge context storage: sources (brief, customer list, documents, URLs, MCP servers), their chunks, and the customer
// list. Every admin write is audited; MCP tokens are encrypted and never leave the server.
import { audit } from '../core/audit.js';
import { ValidationError } from '../core/settings.js';
import { chunkText, normalizeText, clip } from './text.js';
import { fetchPage } from './urls.js';
import { createMcpClient } from './mcp.js';
import { checkUrl } from './ssrf.js';
import { describeError } from './errors.js';

export const KINDS = ['brief', 'customers', 'document', 'url', 'mcp'];
export const ADDABLE = ['document', 'url', 'mcp'];
export const RELATIONS = ['customer', 'prospect', 'partner', 'investor'];
export const LIMITS = { name: 120, brief: 20_000, document: 500_000, customers: 2000, notes: 500, mcpTools: 10, args: 2000, refreshHours: [1, 168] };
const KIND_ORDER = "CASE kind WHEN 'brief' THEN 0 WHEN 'customers' THEN 1 WHEN 'document' THEN 2 WHEN 'url' THEN 3 ELSE 4 END";
const DOMAIN = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export const credentialAad = (id) => `context_source:${id}`;

const isObject = (v) => v && typeof v === 'object' && !Array.isArray(v);
const sourceStatus = (r) => (!r.enabled ? 'off' : r.last_error ? 'error' : (r.kind === 'url' || r.kind === 'mcp') && !r.last_refreshed_at ? 'pending' : 'ok');

// What the admin API returns: never the credentials, never the stored text (see sourceDetail).
export function publicSource(r) {
  const config = { ...(r.config ?? {}) };
  return {
    id: r.id, kind: r.kind, name: r.name, enabled: r.enabled, config,
    hasToken: Boolean(r.has_token), chars: Number(r.chars ?? 0), chunks: Number(r.chunks ?? 0),
    lastRefreshedAt: r.last_refreshed_at, lastError: r.last_error, updatedAt: r.updated_at, status: sourceStatus(r),
  };
}

const SELECT = `SELECT s.id, s.kind, s.name, s.enabled, s.config, s.credentials IS NOT NULL AS has_token, length(s.content) AS chars,
  (SELECT count(*) FROM context_chunks c WHERE c.source_id = s.id) AS chunks, s.last_refreshed_at, s.last_error, s.updated_at FROM context_sources s`;

export async function listSources(q) {
  return (await q.query(`${SELECT} ORDER BY ${KIND_ORDER}, s.id`)).rows.map(publicSource);
}

export async function getSource(q, id) {
  const { rows } = await q.query(`${SELECT} WHERE s.id = $1`, [Number(id) || 0]);
  return rows[0] ? publicSource(rows[0]) : null;
}

// The source with a preview of its text (first 5000 characters).
export async function sourceDetail(q, id) {
  const source = await getSource(q, id);
  if (!source) return null;
  const { rows } = await q.query('SELECT left(content, 5000) AS preview FROM context_sources WHERE id = $1', [source.id]);
  return { ...source, preview: rows[0].preview };
}

const rawSource = async (q, id) => (await q.query('SELECT * FROM context_sources WHERE id = $1', [Number(id) || 0])).rows[0] ?? null;
export const singletonId = async (q, kind) => (await q.query('SELECT id FROM context_sources WHERE kind = $1', [kind])).rows[0]?.id;

export function revealToken(keys, row) {
  return row?.credentials ? keys.decrypt(row.credentials, credentialAad(row.id)) : null;
}

// ---- validation ----

const checkName = (name, errors) => {
  if (typeof name !== 'string' || !name.trim()) errors.name = 'is required';
  else if (name.length > LIMITS.name) errors.name = `must be at most ${LIMITS.name} characters`;
};
const checkHttpUrl = (value) => {
  if (typeof value !== 'string' || value.length > 2000) return 'must be an http(s) address';
  try {
    const u = new URL(value);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return 'must start with http:// or https://';
    if (u.username || u.password) return 'must not contain credentials; use the token field';
    return null;
  } catch { return 'must be an http(s) address'; }
};
const checkText = (text, max, errors, key = 'text') => {
  if (typeof text !== 'string') errors[key] = 'must be text';
  else if (text.length > max) errors[key] = `must be at most ${max} characters`;
};

// Allowed MCP tools: [{ name, args? }]. args is a JSON object whose string values may use {{query}}, {{party}},
// {{domain}}, {{title}} and {{kind}}.
function checkTools(tools, catalog, errors) {
  if (!Array.isArray(tools)) { errors.tools = 'must be a list'; return null; }
  if (tools.length > LIMITS.mcpTools) { errors.tools = `allow at most ${LIMITS.mcpTools} tools`; return null; }
  const known = Array.isArray(catalog) && catalog.length ? new Map(catalog.map((t) => [t.name, t])) : null;
  const out = [];
  for (const t of tools) {
    if (!isObject(t) || typeof t.name !== 'string' || !t.name.trim()) { errors.tools = 'each tool needs a name'; return null; }
    if (known && !known.has(t.name)) { errors.tools = `${t.name} is not offered by this server (refresh its tools)`; return null; }
    if (known?.get(t.name)?.destructive) { errors.tools = `${t.name} is marked destructive; only read-only tools may be allowed`; return null; }
    if (t.args !== undefined && t.args !== null) {
      if (!isObject(t.args) || JSON.stringify(t.args).length > LIMITS.args) { errors.tools = `${t.name}: arguments must be a JSON object up to ${LIMITS.args} characters`; return null; }
    }
    if (out.some((x) => x.name === t.name)) { errors.tools = `${t.name} is listed twice`; return null; }
    out.push({ name: t.name, ...(isObject(t.args) && Object.keys(t.args).length ? { args: t.args } : {}) });
  }
  return out;
}

const refreshHours = (v, errors) => {
  if (v === undefined) return 24;
  if (!Number.isInteger(v) || v < LIMITS.refreshHours[0] || v > LIMITS.refreshHours[1]) { errors.refreshHours = 'must be 1 to 168 hours'; return 24; }
  return v;
};

// ---- writes ----

async function storeChunks(t, id, text) {
  await t.query('DELETE FROM context_chunks WHERE source_id = $1', [id]);
  const chunks = chunkText(text);
  for (let i = 0; i < chunks.length; i += 100) {
    const batch = chunks.slice(i, i + 100);
    const values = batch.map((_, j) => `($1, $${j * 2 + 2}, $${j * 2 + 3})`).join(', ');
    await t.query(`INSERT INTO context_chunks (source_id, seq, text) VALUES ${values}`, [id, ...batch.flatMap((c, j) => [i + j, c])]);
  }
  return chunks.length;
}

const auditTarget = (row) => `${row.kind}:${row.id}`;
const hostOf = (url) => { try { return new URL(url).host; } catch { return null; } };

// input: { kind: 'document', name, text, filename? } | { kind: 'url', name, url, refreshHours? } |
//        { kind: 'mcp', name, url, token?, allowPrivate?, tools? }. URL and MCP sources are fetched right away.
export async function createSource(db, keys, actor, input, deps = {}) {
  if (!isObject(input)) throw new ValidationError({ source: 'must be an object' });
  const errors = {};
  if (!ADDABLE.includes(input.kind)) throw new ValidationError({ kind: `must be one of ${ADDABLE.join(', ')}` });
  checkName(input.name, errors);
  let config = {};
  let content = '';
  if (input.kind === 'document') {
    checkText(input.text, LIMITS.document, errors);
    if (!errors.text) {
      content = normalizeText(input.text);
      if (!content) errors.text = 'is empty';
    }
    if (input.filename !== undefined && (typeof input.filename !== 'string' || input.filename.length > 200)) errors.filename = 'must be a file name';
    config = { filename: input.filename ?? null };
  } else if (input.kind === 'url') {
    const bad = checkHttpUrl(input.url);
    if (bad) errors.url = bad;
    config = { url: input.url, refreshHours: refreshHours(input.refreshHours, errors) };
  } else {
    const bad = checkHttpUrl(input.url);
    if (bad) errors.url = bad;
    if (input.token !== undefined && input.token !== null && (typeof input.token !== 'string' || input.token.length > 8000)) errors.token = 'must be text up to 8000 characters';
    const tools = checkTools(input.tools ?? [], null, errors);
    config = { url: input.url, allowPrivate: input.allowPrivate === true, tools: tools ?? [], catalog: [] };
  }
  if (Object.keys(errors).length) throw new ValidationError(errors);

  const id = await db.tx(async (t) => {
    const { rows } = await t.query(
      'INSERT INTO context_sources (kind, name, config, content, updated_by, last_refreshed_at) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
      [input.kind, input.name.trim(), JSON.stringify(config), content, actor?.id ?? null, input.kind === 'document' ? new Date() : null],
    );
    const newId = rows[0].id;
    if (input.kind === 'mcp' && typeof input.token === 'string' && input.token.trim()) {
      await t.query('UPDATE context_sources SET credentials = $1 WHERE id = $2', [keys.encrypt(input.token.trim(), credentialAad(newId)), newId]);
    }
    if (input.kind === 'document') await storeChunks(t, newId, content);
    await audit(t, actor, 'context.source.create', `${input.kind}:${newId}`, {
      name: input.name.trim(), ...(config.url ? { host: hostOf(config.url) } : {}), ...(content ? { chars: content.length } : {}),
      ...(input.kind === 'mcp' ? { token: Boolean(input.token), allowPrivate: config.allowPrivate } : {}),
    });
    return newId;
  });
  if (input.kind !== 'document') await refreshSource(db, keys, id, deps);
  return getSource(db, id);
}

// patch: { name?, enabled?, text? (brief, document), url?, refreshHours?, allowPrivate?, tools?, token? (string sets, null clears) }
export async function updateSource(db, keys, actor, id, patch, deps = {}) {
  if (!isObject(patch)) throw new ValidationError({ source: 'must be an object' });
  const row = await rawSource(db, id);
  if (!row) return null;
  const errors = {};
  const allowed = {
    brief: ['name', 'enabled', 'text'], customers: ['name', 'enabled'], document: ['name', 'enabled', 'text', 'filename'],
    url: ['name', 'enabled', 'url', 'refreshHours'], mcp: ['name', 'enabled', 'url', 'allowPrivate', 'tools', 'token'],
  }[row.kind];
  for (const k of Object.keys(patch)) if (!allowed.includes(k)) errors[k] = `cannot be changed on a ${row.kind} source`;
  if ('name' in patch) checkName(patch.name, errors);
  if ('enabled' in patch && typeof patch.enabled !== 'boolean') errors.enabled = 'must be true or false';
  if ('text' in patch) checkText(patch.text, row.kind === 'brief' ? LIMITS.brief : LIMITS.document, errors);
  if (row.kind === 'document' && 'text' in patch && !errors.text && !normalizeText(patch.text)) errors.text = 'is empty';
  if ('url' in patch) { const bad = checkHttpUrl(patch.url); if (bad) errors.url = bad; }
  if ('filename' in patch && (typeof patch.filename !== 'string' || patch.filename.length > 200)) errors.filename = 'must be a file name';
  if ('allowPrivate' in patch && typeof patch.allowPrivate !== 'boolean') errors.allowPrivate = 'must be true or false';
  if ('token' in patch && patch.token !== null && (typeof patch.token !== 'string' || !patch.token.trim() || patch.token.length > 8000)) errors.token = 'must be text up to 8000 characters, or null to remove it';
  const config = { ...row.config };
  if ('refreshHours' in patch) config.refreshHours = refreshHours(patch.refreshHours, errors);
  if ('tools' in patch) {
    const urlChanged = 'url' in patch && patch.url !== row.config.url;
    const tools = checkTools(patch.tools, urlChanged ? null : row.config.catalog, errors);
    if (tools) config.tools = tools;
  }
  if ('url' in patch) config.url = patch.url;
  if ('allowPrivate' in patch) config.allowPrivate = patch.allowPrivate;
  if ('filename' in patch) config.filename = patch.filename;
  if (Object.keys(errors).length) throw new ValidationError(errors);

  const refetch = (row.kind === 'url' || row.kind === 'mcp') && (('url' in patch && patch.url !== row.config.url) || 'token' in patch || ('allowPrivate' in patch && patch.allowPrivate !== row.config.allowPrivate));
  await db.tx(async (t) => {
    const content = 'text' in patch ? normalizeText(patch.text) : row.content;
    await t.query(
      `UPDATE context_sources SET name = $2, enabled = $3, config = $4, content = $5, updated_at = now(), updated_by = $6,
         last_error = CASE WHEN $7 THEN NULL ELSE last_error END, last_refreshed_at = CASE WHEN $7 THEN now() ELSE last_refreshed_at END
       WHERE id = $1`,
      [row.id, 'name' in patch ? patch.name.trim() : row.name, 'enabled' in patch ? patch.enabled : row.enabled, JSON.stringify(config), content, actor?.id ?? null, 'text' in patch],
    );
    if ('text' in patch) await storeChunks(t, row.id, content);
    if ('token' in patch) {
      await t.query('UPDATE context_sources SET credentials = $2 WHERE id = $1', [row.id, patch.token === null ? null : keys.encrypt(patch.token.trim(), credentialAad(row.id))]);
    }
    const details = Object.fromEntries(Object.entries(patch).map(([k, v]) => {
      if (k === 'token') return [k, v === null ? 'removed' : 'set'];
      if (k === 'text') return ['chars', normalizeText(v).length];
      if (k === 'url') return ['host', hostOf(v)];
      if (k === 'tools') return [k, (config.tools ?? []).map((x) => x.name)];
      return [k, v];
    }));
    await audit(t, actor, 'context.source.update', auditTarget(row), details);
  });
  if (refetch) await refreshSource(db, keys, row.id, deps);
  return getSource(db, row.id);
}

export async function deleteSource(db, actor, id) {
  const row = await rawSource(db, id);
  if (!row) return false;
  if (row.kind === 'brief' || row.kind === 'customers') throw new ValidationError({ source: `the ${row.kind} source cannot be deleted; switch it off instead` });
  await db.tx(async (t) => {
    await t.query('DELETE FROM context_sources WHERE id = $1', [row.id]);
    await audit(t, actor, 'context.source.delete', auditTarget(row), { name: row.name });
  });
  return true;
}

// Re-reads a source: fetches a URL, lists an MCP server's tools, re-chunks a document or the brief. Failures are
// recorded in last_error (the old content stays) and returned, never thrown. deps: { fetch, lookup, timeoutMs, actor }.
export async function refreshSource(db, keys, id, { fetch = globalThis.fetch, lookup, timeoutMs = 8000, actor = null } = {}) {
  const row = await rawSource(db, id);
  if (!row) return null;
  let error = null;
  let detail = {};
  try {
    if (row.kind === 'url') {
      const page = await fetchPage(row.config.url, { fetch, lookup });
      const text = page.title && !page.text.startsWith(page.title) ? `${page.title}\n\n${page.text}` : page.text;
      await db.tx(async (t) => {
        await t.query("UPDATE context_sources SET content = $2, config = config || $3::jsonb, last_refreshed_at = now(), last_error = NULL, updated_at = now() WHERE id = $1",
          [row.id, text, JSON.stringify({ title: clip(page.title, 200), truncated: page.truncated })]);
        await storeChunks(t, row.id, text);
      });
      detail = { chars: text.length, truncated: page.truncated };
    } else if (row.kind === 'mcp') {
      const client = createMcpClient({ url: row.config.url, token: revealToken(keys, row), fetch, lookup, allowPrivate: row.config.allowPrivate === true, timeoutMs });
      const info = await client.initialize();
      const catalog = (await client.listTools()).slice(0, 200).map((t) => ({ ...t, inputSchema: JSON.stringify(t.inputSchema).length > 4000 ? { type: 'object' } : t.inputSchema }));
      const names = new Set(catalog.map((t) => t.name));
      const tools = (row.config.tools ?? []).filter((t) => names.has(t.name) && !catalog.find((c) => c.name === t.name)?.destructive);
      const server = info.serverInfo ? { name: clip(String(info.serverInfo.name ?? ''), 120), version: clip(String(info.serverInfo.version ?? ''), 40) } : null;
      await db.query("UPDATE context_sources SET config = config || $2::jsonb, last_refreshed_at = now(), last_error = NULL, updated_at = now() WHERE id = $1",
        [row.id, JSON.stringify({ catalog, tools, server })]);
      detail = { tools: catalog.length };
    } else {
      await db.tx(async (t) => {
        await storeChunks(t, row.id, row.content);
        await t.query('UPDATE context_sources SET last_refreshed_at = now(), last_error = NULL, updated_at = now() WHERE id = $1', [row.id]);
      });
    }
  } catch (e) {
    error = describeError(e);
    await db.query('UPDATE context_sources SET last_error = $2, last_refreshed_at = now(), updated_at = now() WHERE id = $1', [row.id, error]);
  }
  if (actor) await audit(db, actor, 'context.source.refresh', auditTarget(row), { ok: !error, ...(error ? { error: error.split(':')[0] } : detail) });
  return { ok: !error, error, ...detail };
}

// URL sources whose refresh interval has passed (or that never loaded). Run by the scheduler.
export async function dueUrlSources(q) {
  const { rows } = await q.query(
    `SELECT id FROM context_sources WHERE kind = 'url' AND enabled
       AND (last_refreshed_at IS NULL OR last_refreshed_at < now() - make_interval(hours => coalesce((config->>'refreshHours')::int, 24)))
     ORDER BY last_refreshed_at NULLS FIRST LIMIT 20`,
  );
  return rows.map((r) => r.id);
}

// ---- the brief ----

export async function readBrief(q) {
  const { rows } = await q.query("SELECT id, enabled, content, updated_at FROM context_sources WHERE kind = 'brief'");
  return rows[0] ? { id: rows[0].id, enabled: rows[0].enabled, text: rows[0].content, updatedAt: rows[0].updated_at } : null;
}

// ---- customers ----

export function normalizeDomain(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string') return undefined;
  let d = value.trim().toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/^www\./, '').split(/[/?#]/)[0].replace(/^.*@/, '').replace(/\.$/, '');
  if (!d) return null;
  return DOMAIN.test(d) ? d : undefined;
}

function checkCustomer(input, errors, partial = false) {
  const out = {};
  if (!partial || 'name' in input) {
    if (typeof input.name !== 'string' || !input.name.trim()) errors.name = 'is required';
    else if (input.name.length > LIMITS.name) errors.name = `must be at most ${LIMITS.name} characters`;
    else out.name = input.name.trim();
  }
  if (!partial || 'domain' in input) {
    const d = normalizeDomain(input.domain);
    if (d === undefined) errors.domain = 'must be a domain like globex.example';
    else out.domain = d;
  }
  if (!partial || 'relation' in input) {
    const r = input.relation ?? 'customer';
    if (!RELATIONS.includes(r)) errors.relation = `must be one of ${RELATIONS.join(', ')}`;
    else out.relation = r;
  }
  if (!partial || 'notes' in input) {
    const n = input.notes ?? '';
    if (typeof n !== 'string' || n.length > LIMITS.notes) errors.notes = `must be text up to ${LIMITS.notes} characters`;
    else out.notes = n.trim();
  }
  return out;
}

const touchCustomers = (t) => t.query("UPDATE context_sources SET updated_at = now() WHERE kind = 'customers'");
const customerRow = (r) => ({ id: r.id, name: r.name, domain: r.domain, relation: r.relation, notes: r.notes, updatedAt: r.updated_at });
const duplicateDomain = (e) => /context_customers_domain|duplicate key/.test(String(e?.message));

export async function listCustomers(q) {
  return (await q.query('SELECT * FROM context_customers ORDER BY lower(name), id')).rows.map(customerRow);
}

export async function createCustomer(db, actor, input) {
  if (!isObject(input)) throw new ValidationError({ customer: 'must be an object' });
  const errors = {};
  const c = checkCustomer(input, errors);
  if (Object.keys(errors).length) throw new ValidationError(errors);
  try {
    return await db.tx(async (t) => {
      const { rows: [{ n }] } = await t.query('SELECT count(*)::int AS n FROM context_customers');
      if (n >= LIMITS.customers) throw new ValidationError({ customer: `the list holds at most ${LIMITS.customers} entries` });
      const { rows } = await t.query('INSERT INTO context_customers (name, domain, relation, notes) VALUES ($1, $2, $3, $4) RETURNING *', [c.name, c.domain, c.relation, c.notes]);
      await touchCustomers(t);
      await audit(t, actor, 'context.customer.create', `customer:${rows[0].id}`, { name: c.name, domain: c.domain, relation: c.relation });
      return customerRow(rows[0]);
    });
  } catch (e) {
    if (duplicateDomain(e)) throw new ValidationError({ domain: 'is already on the list' });
    throw e;
  }
}

export async function updateCustomer(db, actor, id, patch) {
  if (!isObject(patch)) throw new ValidationError({ customer: 'must be an object' });
  const errors = {};
  for (const k of Object.keys(patch)) if (!['name', 'domain', 'relation', 'notes'].includes(k)) errors[k] = 'is not a customer field';
  const c = checkCustomer(patch, errors, true);
  if (Object.keys(errors).length) throw new ValidationError(errors);
  try {
    return await db.tx(async (t) => {
      const { rows: [cur] } = await t.query('SELECT * FROM context_customers WHERE id = $1', [Number(id) || 0]);
      if (!cur) return null;
      const next = { ...cur, ...c };
      const { rows } = await t.query('UPDATE context_customers SET name = $2, domain = $3, relation = $4, notes = $5, updated_at = now() WHERE id = $1 RETURNING *',
        [cur.id, next.name, next.domain, next.relation, next.notes]);
      await touchCustomers(t);
      await audit(t, actor, 'context.customer.update', `customer:${cur.id}`, { fields: Object.keys(c) });
      return customerRow(rows[0]);
    });
  } catch (e) {
    if (duplicateDomain(e)) throw new ValidationError({ domain: 'is already on the list' });
    throw e;
  }
}

export async function deleteCustomer(db, actor, id) {
  return db.tx(async (t) => {
    const { rows } = await t.query('DELETE FROM context_customers WHERE id = $1 RETURNING id, name', [Number(id) || 0]);
    if (!rows.length) return false;
    await touchCustomers(t);
    await audit(t, actor, 'context.customer.delete', `customer:${rows[0].id}`, { name: rows[0].name });
    return true;
  });
}

// Pasted lines "Name, domain, relation, notes" (domain, relation and notes optional; tabs work too). Existing entries
// with the same domain (or the same name, when there is no domain) are updated; replace: true clears the list first.
export function parseCustomerLines(text) {
  const errors = [];
  const rows = [];
  String(text ?? '').split(/\r?\n/).forEach((line, i) => {
    if (!line.trim() || line.trim().startsWith('#')) return;
    const [name, domain = '', relation = '', ...notes] = line.split(line.includes('\t') ? '\t' : ',').map((s) => s.trim());
    const e = {};
    const c = checkCustomer({ name, domain, relation: relation ? relation.toLowerCase() : 'customer', notes: notes.join(', ') }, e);
    if (Object.keys(e).length) errors.push(`line ${i + 1}: ${Object.entries(e).map(([k, v]) => `${k} ${v}`).join('; ')}`);
    else rows.push(c);
  });
  return { rows, errors };
}

export async function importCustomers(db, actor, { text, replace = false } = {}) {
  if (typeof text !== 'string' || text.length > 400_000) throw new ValidationError({ text: 'must be text' });
  const { rows, errors } = parseCustomerLines(text);
  if (errors.length) throw new ValidationError({ text: errors.slice(0, 5).join(' | ') });
  if (rows.length > LIMITS.customers) throw new ValidationError({ text: `at most ${LIMITS.customers} entries` });
  return db.tx(async (t) => {
    if (replace) await t.query('DELETE FROM context_customers');
    let added = 0;
    let updated = 0;
    for (const c of rows) {
      const { rows: found } = c.domain
        ? await t.query('SELECT id FROM context_customers WHERE lower(domain) = $1', [c.domain])
        : await t.query('SELECT id FROM context_customers WHERE domain IS NULL AND lower(name) = lower($1)', [c.name]);
      if (found.length) {
        await t.query('UPDATE context_customers SET name = $2, relation = $3, notes = $4, updated_at = now() WHERE id = $1', [found[0].id, c.name, c.relation, c.notes]);
        updated++;
      } else {
        await t.query('INSERT INTO context_customers (name, domain, relation, notes) VALUES ($1, $2, $3, $4)', [c.name, c.domain, c.relation, c.notes]);
        added++;
      }
    }
    const { rows: [{ n }] } = await t.query('SELECT count(*)::int AS n FROM context_customers');
    if (n > LIMITS.customers) throw new ValidationError({ text: `the list would hold more than ${LIMITS.customers} entries` });
    await touchCustomers(t);
    await audit(t, actor, 'context.customer.import', null, { added, updated, replace });
    return { added, updated, total: n };
  });
}

export { checkUrl };
