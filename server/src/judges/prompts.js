// Prompt templates: defaults in server/prompts/*.md, admin overrides in the prompts table (with history).
//
// Syntax: {{company.name}} inserts a variable (lists are joined with ", ", objects as JSON, missing values as empty);
// {{> company-context}} includes another template. Company facts come from settings; the caller passes the rest.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { readSettings, ValidationError } from '../core/settings.js';
import { audit } from '../core/audit.js';

const DIR = new URL('../../prompts/', import.meta.url);

export const PROMPTS = {
  'relevance-gate': 'Gate for email, meetings, signed documents and deals: is this a real relationship with a customer, investor, partner or candidate? The only call for a pipeline stage: valid ones score the points table. Includes company-context.',
  'relevance-gate-work': 'Gate for pull requests and commits: is this real work?',
  'relevance-gate-social': 'Gate for personal LinkedIn and X posts: is this about the company or its field?',
  'impact-scorer': 'Scorer: picks one impact tier for a pull request, commit or social post that passed the gate.',
  'company-context': 'Who the company is and who counts as a counterparty. Included by relevance-gate.',
  'pr-judge': 'Sizes a merged pull request (none, S, M, L).',
  'direct-judge': 'Groups and sizes one day of direct commits to the main branch. Appended to pr-judge.',
  'outreach-judge': 'Checks a player\'s claim that a prospect reached the qualified or deal stage.',
  'signal-judge': 'Sorts signed-document notices and bank inflows into deal, qualified or none, on the gate\'s fast model.',
  'goal-judge': 'Reads a monthly goal and decides whether a tracked number measures it.',
};

export const VARIABLES = {
  'company.name': 'Company name (Admin > Company)',
  'company.description': 'What the company does (Admin > Company)',
  'company.domains': 'The company\'s own email domains (Admin > Sign-in & access, allowed domains)',
  players: 'The players\' names',
  tiers: 'The impact scale: tier ids, labels, points and descriptions (Rules)',
  context: 'Judge context: company brief, documents, URLs (may be empty)',
  customers: 'The customer list',
  metrics: 'Goal metrics the app can check, one per line',
  currency: 'Currency for money targets',
};

// Placeholder values for previews; real calls pass their own.
export const SAMPLE_VARS = {
  players: ['Ada', 'Ben', 'Cleo', 'Dev'],
  tiers: [
    { id: 'none', label: 'None', points: 0, description: 'No demonstrated impact.' },
    { id: 'minimal', label: 'Minimal', points: 1, description: 'A small shipped change, outbound outreach, or an outside reply.' },
    { id: 'small', label: 'Small', points: 3, description: 'A medium shipped change or relevant personal social post.' },
    { id: 'moderate', label: 'Moderate', points: 5, description: 'An attended outside meeting, or substantial launch post.' },
    { id: 'significant', label: 'Significant', points: 8, description: 'A large shipped change or major evidenced launch or demo.' },
    { id: 'major', label: 'Major', points: 15, description: 'A qualified opportunity or signed NDA.' },
    { id: 'exceptional', label: 'Exceptional', points: 50, description: 'A signed deal.' },
  ],
  context: '',
  customers: [],
  metrics: '- revenue: customer payments received\n- deliverables: deliverables delivered to customers (a count)',
};

const TAG = /{{\s*(>\s*)?([a-z][a-z0-9._-]*)\s*}}/gi;
const MAX_BODY = 50_000;

export const defaultTemplate = (name) => {
  if (!PROMPTS[name]) throw new ValidationError({ prompt: `${name} is not a prompt` });
  return readFileSync(new URL(`${name}.md`, DIR), 'utf8');
};

const override = async (q, name) => (await q.query('SELECT body, version, updated_at FROM prompts WHERE name = $1', [name])).rows[0] ?? null;

// Expands {{> partial}} includes (overrides apply to included templates too). bodies: name -> body to use.
async function expand(q, name, body, seen = [name]) {
  let out = '';
  let last = 0;
  for (const m of body.matchAll(TAG)) {
    if (!m[1]) continue;
    const child = m[2];
    out += body.slice(last, m.index);
    last = m.index + m[0].length;
    if (seen.includes(child) || seen.length > 4 || !PROMPTS[child]) continue;
    out += await expand(q, child, (await override(q, child))?.body ?? defaultTemplate(child), [...seen, child]);
  }
  return out + body.slice(last);
}

const show = (v) => {
  if (v === null || v === undefined) return '';
  if (Array.isArray(v)) return v.every((x) => typeof x !== 'object' || x === null) ? v.join(', ') : JSON.stringify(v);
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
};
const lookup = (vars, path) => (path in vars ? vars[path] : path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), vars));

// Fills variables. Tidies the blank lines an empty variable leaves behind.
export const fill = (template, vars) =>
  template.replace(TAG, (_, partial, path) => (partial ? '' : show(lookup(vars, path)))).replace(/\n{3,}/g, '\n\n');

async function companyVars(q) {
  const s = await readSettings(q);
  return {
    company: {
      name: s['company.name'] || 'the company',
      description: s['company.description'] || '',
      domains: s['access.allowedDomains'].length ? s['access.allowedDomains'].join(', ') : 'its own email domains',
    },
    currency: 'US dollars',
  };
}

const version = (text) => createHash('sha256').update(text).digest('hex').slice(0, 12);

// { text, version, source }. version hashes the expanded template, so it changes when any included template does.
export async function preparePrompt(db, name, vars = {}) {
  const own = await override(db, name);
  const template = await expand(db, name, own?.body ?? defaultTemplate(name));
  const base = await companyVars(db);
  const merged = { ...base, ...vars, company: { ...base.company, ...(vars.company ?? {}) } };
  return { text: fill(template, merged).trim(), version: version(template), source: own ? 'override' : 'default' };
}

export async function renderPrompt(db, name, vars = {}) {
  return (await preparePrompt(db, name, vars)).text;
}

export function checkTemplate(name, body) {
  if (typeof body !== 'string' || !body.trim()) return 'must be non-empty text';
  if (body.length > MAX_BODY) return `must be at most ${MAX_BODY} characters`;
  for (const m of body.matchAll(TAG)) {
    if (m[1]) {
      if (!PROMPTS[m[2]]) return `includes an unknown template: ${m[2]}`;
      if (m[2] === name) return 'cannot include itself';
    } else if (!(m[2] in VARIABLES)) return `uses an unknown variable: ${m[2]}`;
  }
  return null;
}

export async function listPrompts(db) {
  const { rows } = await db.query('SELECT name, version, updated_at FROM prompts');
  const own = new Map(rows.map((r) => [r.name, r]));
  return Object.entries(PROMPTS).map(([name, description]) => ({
    name, description, overridden: own.has(name), version: own.get(name)?.version ?? null, updatedAt: own.get(name)?.updated_at ?? null,
  }));
}

export async function getPrompt(db, name) {
  const def = defaultTemplate(name);
  const own = await override(db, name);
  const { rows } = await db.query(
    `SELECT h.id, h.version, h.body, h.changed_at, u.email AS changed_by
       FROM prompt_history h LEFT JOIN users u ON u.id = h.changed_by WHERE h.name = $1 ORDER BY h.id DESC LIMIT 50`,
    [name],
  );
  return {
    name, description: PROMPTS[name], default: def,
    override: own ? { body: own.body, version: own.version, updatedAt: own.updated_at } : null,
    history: rows.map((r) => ({ id: r.id, version: r.version, body: r.body, reset: r.body === null, changedAt: r.changed_at, changedBy: r.changed_by })),
    variables: VARIABLES,
  };
}

export async function saveOverride(db, name, body, actor) {
  defaultTemplate(name);
  const problem = checkTemplate(name, body);
  if (problem) throw new ValidationError({ body: problem });
  await db.tx(async (t) => {
    const { rows: last } = await t.query('SELECT coalesce(max(version), 0) AS v FROM prompt_history WHERE name = $1', [name]);
    const next = Number(last[0].v) + 1;
    await t.query(
      `INSERT INTO prompts (name, body, version, updated_by) VALUES ($1, $2, $3, $4)
       ON CONFLICT (name) DO UPDATE SET body = EXCLUDED.body, version = EXCLUDED.version, updated_at = now(), updated_by = EXCLUDED.updated_by`,
      [name, body, next, actor?.id ?? null],
    );
    await t.query('INSERT INTO prompt_history (name, body, version, changed_by) VALUES ($1, $2, $3, $4)', [name, body, next, actor?.id ?? null]);
    await audit(t, actor, 'prompt.update', name, { version: next, chars: body.length });
  });
}

export async function resetOverride(db, name, actor) {
  defaultTemplate(name);
  await db.tx(async (t) => {
    const { rows } = await t.query('DELETE FROM prompts WHERE name = $1 RETURNING version', [name]);
    if (!rows.length) return;
    const next = rows[0].version + 1;
    await t.query('INSERT INTO prompt_history (name, body, version, changed_by) VALUES ($1, NULL, $2, $3)', [name, next, actor?.id ?? null]);
    await audit(t, actor, 'prompt.reset', name, { version: next });
  });
}

// Renders a template (the saved one, or a draft body) with current settings and sample values.
export async function previewPrompt(db, name, body = null) {
  if (body !== null) {
    const problem = checkTemplate(name, body);
    if (problem) throw new ValidationError({ body: problem });
    const template = await expand(db, name, body);
    const base = await companyVars(db);
    return { text: fill(template, { ...base, ...SAMPLE_VARS }).trim(), version: version(template), source: 'draft' };
  }
  return preparePrompt(db, name, SAMPLE_VARS);
}
