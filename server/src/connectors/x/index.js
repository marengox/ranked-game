// X: each player links their X handle; the company's X app (bearer token) reads their own posts, which the AI judge
// screens and scores as social events (shared pipeline: ../social/core.js). X's read API is paid.
import { syncSocialSource, passResult, problem } from '../social/core.js';
import { HANDLE, normalizeHandle, pollX, resolveHandle } from './api.js';

const HANDLE_TTL_MS = 7 * 24 * 3_600_000;
const timeout = (v) => (Number.isInteger(v) && v >= 1000 && v <= 120_000 ? null : 'must be a whole number of milliseconds from 1000 to 120000');

// The players with a handle: [{ player, handle, userId }]; and the active players without one.
async function links(ctx) {
  const byPlayer = new Map();
  for (const [handle, player] of await ctx.identities('x')) {
    const h = normalizeHandle(handle);
    if (h && !byPlayer.has(player)) byPlayer.set(player, h);
  }
  const users = new Map((await ctx.connections()).map((c) => [c.playerId, c.userId]));
  const linked = [...byPlayer].map(([player, handle]) => ({ player, handle, userId: users.get(player) ?? null }));
  const unlinked = ctx.players().map((p) => p.id).filter((id) => !byPlayer.has(id));
  return { linked, unlinked };
}

// handle -> numeric id, cached for a week in the connector's state (lookups cost API credits).
async function resolver(ctx, token, timeoutMs) {
  let cache = {};
  try { cache = JSON.parse((await ctx.state.get('handles')) ?? '{}'); } catch { cache = {}; }
  let dirty = false;
  const now = +new Date(ctx.now());
  return {
    cached: (handle) => cache[handle]?.id ?? null,
    async resolve(handle) {
      const hit = cache[handle];
      if (hit && now - hit.at < HANDLE_TTL_MS) return hit.id;
      const id = await resolveHandle(ctx.fetch, handle, { token, timeoutMs });
      cache[handle] = { id, at: now };
      dirty = true;
      return id;
    },
    async save() { if (dirty) await ctx.state.set('handles', JSON.stringify(cache)); },
  };
}

export async function xPass(ctx) {
  const token = ctx.secrets.bearerToken?.trim() || null;
  const timeoutMs = ctx.settings.timeoutMs ?? 15_000;
  const { linked, unlinked } = await links(ctx);
  const ids = await resolver(ctx, token, timeoutMs);
  const accounts = [];
  for (const { player, handle } of linked) {
    if (!token) {
      accounts.push({ player, account: ids.cached(handle), extra: { handle },
        error: problem('configuration_blocked', 'Set the X bearer token on Admin > Connectors > X; X\'s read API is paid.') });
      continue;
    }
    try {
      const account = await ids.resolve(handle);
      accounts.push({ player, account, extra: { handle }, poll: (checkpoint, until, touch) => pollX(ctx.fetch, checkpoint, until, touch, { token, timeoutMs }) });
    } catch (error) {
      if (!error.socialStatus) throw error;
      accounts.push({ player, account: ids.cached(handle), extra: { handle }, error });
    }
  }
  await ids.save();
  const result = await syncSocialSource({ source: 'x', accounts, unlinked, store: ctx.store, judge: ctx.judge, now: ctx.now(), log: ctx.log, companyName: ctx.company?.name || 'the company' });
  for (const { player, userId } of linked) {
    const r = result.players[player];
    if (userId && r && r.status !== 'busy') {
      await ctx.markConnection(userId, r.status === 'blocked' ? { error: r.source.reason } : { syncedAt: ctx.now() });
    }
  }
  return result;
}

export default {
  id: 'x',
  label: 'X',
  description: 'Players link their X handle; their own original posts are screened by the AI judge and scored as social events. X\'s read API is paid: you need an X developer app with paid read access (pay-per-use credits or a paid plan).',
  docsUrl: 'docs/connectors/x.md',
  company: {
    settings: {
      timeoutMs: { default: 15_000, validate: timeout, label: 'Request timeout (ms)', input: 'number', help: 'How long one X API request may take.' },
    },
    secrets: {
      bearerToken: { label: 'App bearer token', help: 'From your X developer app (Keys and tokens). Reading user timelines is a paid X API feature.' },
    },
  },
  user: {
    kind: 'identity',
    field: 'x',
    label: 'X handle',
    placeholder: '@ada',
    validate: (value) => (HANDLE.test(String(value ?? '').trim()) ? null : 'must be an X handle (letters, digits and _, at most 15)'),
  },
  emits: ['social'],
  sources(ctx) {
    return { x: async () => passResult(await xPass(ctx), ctx.now()) };
  },
  reconcile() { return [['x:scan', {}]]; },
  async health(ctx) {
    const token = ctx.secrets.bearerToken?.trim();
    if (!token) return { ok: false, detail: 'Set the app bearer token. X\'s read API is paid.' };
    const { linked } = await links(ctx);
    const handle = linked[0]?.handle ?? 'xdevelopers';
    try {
      await resolveHandle(ctx.fetch, handle, { token, timeoutMs: ctx.settings.timeoutMs ?? 15_000 });
      return { ok: true, detail: `The token can read X (looked up @${handle}). ${linked.length} player(s) linked.` };
    } catch (error) {
      if (!error.socialStatus) throw error;
      return { ok: false, detail: error.message };
    }
  },
};
