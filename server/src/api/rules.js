// Admin API for the rules: rules.scoring (points, ladder) and rules.tiers (the impact tiers given to the scorer), both
// versioned settings (core/settings.js validates, versions and audits every change); reset to the defaults; and the rule
// book generated from the active rules, previewed here and served to the game at GET /play/api/rules.
import { SECURITY_HEADERS } from '../http/util.js';
import { readSettings, updateSettings, ValidationError, SETTINGS } from '../core/settings.js';
import { DEFAULT_RULES, DEFAULT_IMPACT_TIERS, checkRules, checkTiers, withoutRetired } from '../engine/rules.js';
import { readSeasons } from '../engine/config.js';
import { renderRuleBook } from '../admin/rulebook.js';

const KEYS = { scoring: 'rules.scoring', tiers: 'rules.tiers' };

async function bookInputs(db, draft = {}) {
  const [settings, seasons] = await Promise.all([readSettings(db), readSeasons(db)]);
  return {
    scoring: draft.scoring ?? settings['rules.scoring'], tiers: draft.tiers ?? settings['rules.tiers'],
    product: settings['branding.productName'] ?? 'Ranked', weekClose: settings['company.weekClose'], seasons,
  };
}
export async function ruleBook(db, draft) {
  return renderRuleBook(await bookInputs(db, draft));
}

async function history(db) {
  const { rows } = await db.query(
    `SELECT h.key, h.version, h.changed_at, u.email AS changed_by FROM settings_history h LEFT JOIN users u ON u.id = h.changed_by
      WHERE h.key = ANY($1) ORDER BY h.id DESC LIMIT 30`, [Object.values(KEYS)]);
  return rows.map((r) => ({ part: r.key === KEYS.scoring ? 'scoring' : 'tiers', version: r.version, at: r.changed_at, by: r.changed_by }));
}

export async function rulesState(db) {
  const settings = await readSettings(db);
  const versions = Object.fromEntries((await db.query('SELECT key, version FROM settings WHERE key = ANY($1)', [Object.values(KEYS)])).rows.map((r) => [r.key, r.version]));
  return {
    // A parameter added after the rules were saved shows its default; a retired one (rules.js RETIRED_RULES) is dropped.
    scoring: { ...DEFAULT_RULES, ...withoutRetired(settings[KEYS.scoring]) }, tiers: settings[KEYS.tiers],
    defaults: { scoring: DEFAULT_RULES, tiers: DEFAULT_IMPACT_TIERS },
    versions: { scoring: versions[KEYS.scoring] ?? 0, tiers: versions[KEYS.tiers] ?? 0 },
    labels: { scoring: SETTINGS[KEYS.scoring].label, tiers: SETTINGS[KEYS.tiers].label },
    history: await history(db),
  };
}

// { scoring?, tiers? } -> the settings patch, validated.
function patchOf(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new ValidationError({ rules: 'must be an object' });
  const foreign = Object.keys(body).filter((k) => !(k in KEYS));
  if (foreign.length) throw new ValidationError(Object.fromEntries(foreign.map((k) => [k, 'is not part of the rules'])));
  if (!Object.keys(body).length) throw new ValidationError({ rules: 'nothing to change' });
  return Object.fromEntries(Object.entries(body).map(([k, v]) => [KEYS[k], v]));
}
function checkDraft(draft) {
  const errors = {};
  if (draft.scoring !== undefined) { const p = checkRules(draft.scoring); if (p) errors.scoring = p; }
  if (draft.tiers !== undefined) { const p = checkTiers(draft.tiers); if (p) errors.tiers = p; }
  if (Object.keys(errors).length) throw new ValidationError(errors);
}

export const ruleRoutes = [
  { method: 'GET', path: '/api/admin/rules', auth: 'admin', handler: (ctx) => rulesState(ctx.db) },
  {
    method: 'PUT', path: '/api/admin/rules', auth: 'admin',
    async handler(ctx) {
      const changed = await updateSettings(ctx.db, patchOf(await ctx.body()), ctx.user);
      return { changed, ...(await rulesState(ctx.db)) };
    },
  },
  {
    // Back to the defaults: ?part=scoring, ?part=tiers, or both when omitted. The old values stay in the history.
    method: 'DELETE', path: '/api/admin/rules', auth: 'admin',
    async handler(ctx) {
      const part = ctx.url.searchParams.get('part');
      if (part !== null && !(part in KEYS)) throw new ValidationError({ part: 'must be scoring or tiers' });
      const patch = {};
      if (!part || part === 'scoring') patch[KEYS.scoring] = structuredClone(DEFAULT_RULES);
      if (!part || part === 'tiers') patch[KEYS.tiers] = structuredClone(DEFAULT_IMPACT_TIERS);
      const changed = await updateSettings(ctx.db, patch, ctx.user);
      return { changed, ...(await rulesState(ctx.db)) };
    },
  },
  {
    // The rule book for the saved rules, or for a draft ({ scoring?, tiers? }) before saving it.
    method: 'POST', path: '/api/admin/rules/preview', auth: 'admin',
    async handler(ctx) {
      const draft = await ctx.body();
      checkDraft(draft ?? {});
      return { markdown: await ruleBook(ctx.db, { scoring: draft?.scoring, tiers: draft?.tiers }) };
    },
  },
  {
    // The game's rule book (game/src/hud/rules/source.js): text/markdown. Signed-in users only, like the rest of /play/api.
    method: 'GET', path: '/play/api/rules', auth: 'user',
    async handler(ctx) {
      const markdown = await ruleBook(ctx.db);
      ctx.res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': 'text/markdown; charset=utf-8', 'Cache-Control': 'no-cache' });
      ctx.res.end(ctx.req.method === 'HEAD' ? undefined : markdown);
    },
  },
];
