// Read-only API tokens for integrations, and the read API they open (/api/v1/*). This generalises the original app's
// single agent read token (one env var, two endpoints) into named tokens with scopes that admins create and revoke.
// Only a token's SHA-256 is stored; the token itself is shown once, when it is created.
//   Authorization: Bearer rk_...
//   GET /api/v1/standings          scope standings  the last closed week's standings, highlights and raid (for posts, bots)
//   GET /api/v1/prs?pr=|search=|player=&week=|post=   scope prs   pull requests with the judge's ruling
//   GET /api/v1/board              scope board      the whole board, as the game reads it
//   GET /api/v1/events?player=&kind=&week=&offset=    scope events  scored events with their tier and reason
//   POST /api/v1/meeting-context   scope meeting-context   private one-to-one message excerpts
import { HttpError } from '../http/util.js';
import { ValidationError } from '../core/settings.js';
import { audit } from '../core/audit.js';
import { randomToken, sha256 } from '../core/crypto.js';
import { engineFor } from '../engine/service.js';
import { PLAYERS } from '../engine/rules.js';
import { readAgentPrs, readAgentSummary, prRef } from '../engine/view.js';
import { listEvents } from '../admin/events.js';
import { meetingContext } from './meeting-context.js';

export const SCOPES = Object.freeze({
  standings: 'Weekly standings, highlights and the raid (GET /api/v1/standings)',
  prs: 'Pull requests with the judge\'s ruling and reason (GET /api/v1/prs)',
  board: 'The whole board as the game reads it (GET /api/v1/board)',
  events: 'Scored events with their tier and reason (GET /api/v1/events)',
  'meeting-context': 'Private Gmail and LinkedIn message excerpts for any active player (POST /api/v1/meeting-context)',
});
const PREFIX = 'rk_';
const TOKEN = /^rk_[A-Za-z0-9_-]{43}$/;
const TOUCH_MS = 60_000;

const shape = (r) => ({ id: r.id, name: r.name, prefix: r.prefix, scopes: r.scopes, createdAt: r.created_at, createdBy: r.created_by_email ?? null, lastUsedAt: r.last_used_at, revokedAt: r.revoked_at });
export async function listTokens(db) {
  const { rows } = await db.query('SELECT t.*, u.email AS created_by_email FROM api_tokens t LEFT JOIN users u ON u.id = t.created_by ORDER BY t.revoked_at IS NOT NULL, t.id DESC');
  return { tokens: rows.map(shape), scopes: SCOPES };
}

export async function createToken(db, { name, scopes } = {}, actor) {
  const errors = {};
  const label = typeof name === 'string' ? name.trim() : '';
  if (!label || label.length > 80) errors.name = 'must be 1 to 80 characters';
  if (!Array.isArray(scopes) || !scopes.length || !scopes.every((s) => s in SCOPES) || new Set(scopes).size !== scopes.length) errors.scopes = `pick one or more of ${Object.keys(SCOPES).join(', ')}`;
  if (Object.keys(errors).length) throw new ValidationError(errors);
  const token = PREFIX + randomToken(32);
  const { rows } = await db.tx(async (t) => {
    const result = await t.query('INSERT INTO api_tokens (name, token_hash, prefix, scopes, created_by) VALUES ($1, $2, $3, $4, $5) RETURNING id',
      [label, sha256(token), token.slice(0, 10), scopes, actor?.id ?? null]);
    await audit(t, actor, 'token.create', label, { id: result.rows[0].id, scopes });
    return result;
  });
  return { id: rows[0].id, token };
}

export async function revokeToken(db, id, actor) {
  await db.tx(async (t) => {
    const { rows } = await t.query('UPDATE api_tokens SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL RETURNING name', [Number(id)]);
    if (!rows.length) throw new HttpError(404, 'not_found', 'No such active token');
    await audit(t, actor, 'token.revoke', rows[0].name, { id: Number(id) });
  });
}

// The token on a request, checked: one well-formed Bearer token, known, not revoked, carrying the scope.
export async function authenticateToken(db, req, scope, now = new Date()) {
  let count = 0;
  for (let i = 0; i < (req.rawHeaders?.length ?? 0); i += 2) if (req.rawHeaders[i].toLowerCase() === 'authorization') count += 1;
  const header = req.headers.authorization;
  const match = typeof header === 'string' && count === 1 ? /^Bearer ([^\s,]+)$/.exec(header) : null;
  if (!match || !TOKEN.test(match[1])) throw new HttpError(401, 'token_required', 'Send an API token: Authorization: Bearer rk_...');
  const row = (await db.query('SELECT id, scopes, last_used_at FROM api_tokens WHERE token_hash = $1 AND revoked_at IS NULL', [sha256(match[1])])).rows[0];
  if (!row) throw new HttpError(401, 'token_invalid', 'This API token is unknown or revoked');
  if (!row.scopes.includes(scope)) throw new HttpError(403, 'scope_missing', `This token lacks the ${scope} scope`);
  if (!row.last_used_at || now - new Date(row.last_used_at) > TOUCH_MS) await db.query('UPDATE api_tokens SET last_used_at = $2 WHERE id = $1', [row.id, now.toISOString()]);
  return row;
}

// The PR question: exactly one of post (a feed message's Slack ts), pr (owner/repo#n or a link), search (title words) or
// player (with an optional week, any date in it).
export function prQuery(params) {
  const given = ['post', 'pr', 'search', 'player'].filter((k) => params.get(k));
  if (given.length !== 1) return { error: 'Give exactly one of post, pr, search or player' };
  const [mode] = given, value = params.get(mode).trim();
  if (mode === 'post') return /^\d{9,11}\.\d{6}$/.test(value) ? { post: value } : { error: 'post must be a Slack message ts' };
  if (mode === 'pr') { const pr = prRef(value); return pr ? { pr } : { error: 'pr must be owner/repo#number or a GitHub PR link' }; }
  if (mode === 'search') return value.length >= 2 && value.length <= 200 ? { search: value } : { error: 'search must be 2 to 200 characters' };
  if (!PLAYERS.some((p) => p.id === value)) return { error: 'No such player' };
  const week = params.get('week');
  if (week && !(/^\d{4}-\d{2}-\d{2}$/.test(week) && Number.isFinite(Date.parse(`${week}T12:00:00Z`)))) return { error: 'week must be a date' };
  return { player: value, ...(week ? { week } : {}) };
}

// A GET route under /api/v1 that needs a token with `scope`. Session cookies are not accepted here.
const v1 = (path, scope, work) => ({
  method: 'GET', path, auth: 'none',
  async handler(ctx) {
    await authenticateToken(ctx.db, ctx.req, scope);
    const engine = ctx.engine ?? engineFor(ctx);
    await engine.refresh();
    return work({ ...ctx, engine, store: engine.store, now: engine.now() });
  },
});

export const tokenRoutes = [
  { method: 'GET', path: '/api/admin/tokens', auth: 'admin', handler: (ctx) => listTokens(ctx.db) },
  {
    method: 'POST', path: '/api/admin/tokens', auth: 'admin',
    async handler(ctx) {
      const created = await createToken(ctx.db, await ctx.body(), ctx.user);
      return { created, ...(await listTokens(ctx.db)) };
    },
  },
  {
    method: 'DELETE', path: '/api/admin/tokens/:id', auth: 'admin',
    async handler(ctx) {
      await revokeToken(ctx.db, ctx.params.id, ctx.user);
      return listTokens(ctx.db);
    },
  },
  {
    method: 'POST', path: '/api/v1/meeting-context', auth: 'none',
    async handler(ctx) {
      await authenticateToken(ctx.db, ctx.req, 'meeting-context');
      return meetingContext(ctx.db, await ctx.body());
    },
  },
  v1('/api/v1/standings', 'standings', ({ store, now, config }) => readAgentSummary(store, now, { url: new URL('/play/', config.appUrl).href })),
  v1('/api/v1/prs', 'prs', async ({ store, now, url }) => {
    const query = prQuery(url.searchParams);
    if (query.error) throw new ValidationError({ query: query.error });
    return readAgentPrs(store, query, now);
  }),
  v1('/api/v1/board', 'board', async ({ engine }) => (await engine.boardSnapshot()).board),
  v1('/api/v1/events', 'events', async ({ db, url }) => {
    const page = await listEvents(db, { player: url.searchParams.get('player') || null, kind: url.searchParams.get('kind') || null, week: url.searchParams.get('week') || null, offset: url.searchParams.get('offset') });
    return {
      events: page.events.map((e) => ({ kind: e.kind, ref: e.ref, player: e.player, title: e.title, url: e.url, at: e.at, week: e.week, points: e.points, tier: e.tier, rationale: e.rationale })),
      nextOffset: page.nextOffset,
    };
  }),
];
