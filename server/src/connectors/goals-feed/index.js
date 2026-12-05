// Goals feed: the month's raid goals and the numbers that measure them, read from a company system (a dashboard, a
// planning tool) instead of being typed under Admin > Seasons & goals. Company-level; nothing per player.
//
// GET <url>?month=YYYY-MM with Authorization: Bearer <token> must answer
//   { "goals": [{ "text": "Sign 3 design partners", "status": "open" | "hit" | "missed" }, ...],
//     "numbers": { "revenue": 41250.5, "deliverables": 7, ... } }
// numbers use the goal judge's metric ids (engine/judge.js GOAL_METRICS); any of them may be missing or null.
// With this connector on, the engine's raid pass copies this month's and last month's goals in (they replace the ones
// typed by hand), the judge names the number that measures each new goal, and a goal is beaten when it is marked hit
// in the source or its number reaches the target (engine/raids.js).
import { field } from '../fields.js';
import { GOAL_METRICS } from '../../engine/judge.js';

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const CACHE_MS = 30_000;
const MAX_GOALS = 50;

const httpUrl = (v) => {
  if (!v) return null;
  try { const u = new URL(v); return ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password && !u.search && !u.hash ? null : 'must be an http(s) address without a query'; }
  catch { return 'must be an http(s) address'; }
};
const timeout = (v) => (Number.isInteger(v) && v >= 1000 && v <= 60_000 ? null : 'must be a whole number of milliseconds from 1000 to 60000');

// The answer, checked and trimmed: { goals: [{ text, status }], numbers: { metric: number|null } }.
export function normalizeFeed(body) {
  if (!body || typeof body !== 'object' || !Array.isArray(body.goals)) throw new Error('The feed answered without a goals list');
  const goals = body.goals.slice(0, MAX_GOALS).map((g) => ({
    text: typeof g?.text === 'string' ? g.text.trim().slice(0, 300) : '',
    status: ['open', 'hit', 'missed'].includes(g?.status) ? g.status : 'open',
  })).filter((g) => g.text);
  const raw = body.numbers && typeof body.numbers === 'object' ? body.numbers : {};
  const numbers = Object.fromEntries(Object.keys(GOAL_METRICS).map((k) => [k, typeof raw[k] === 'number' && Number.isFinite(raw[k]) ? raw[k] : null]));
  return { goals, numbers };
}

async function read(ctx, month) {
  if (!MONTH.test(month)) throw new Error('month must be YYYY-MM');
  const { url, timeoutMs } = ctx.settings;
  const token = ctx.secrets.token;
  if (!url || !token) throw new Error('Set the feed URL and token');
  const target = new URL(url);
  target.searchParams.set('month', month);
  const res = await ctx.fetch(target.href, { headers: { Accept: 'application/json', Authorization: `Bearer ${token}` }, redirect: 'error', signal: AbortSignal.timeout(timeoutMs || 10_000) });
  if (res.status === 401 || res.status === 403) throw new Error(`The feed refused the token (HTTP ${res.status})`);
  if (!res.ok) throw new Error(`The feed answered HTTP ${res.status}`);
  return normalizeFeed(await res.json());
}

// The engine's goals provider: one request per month per pass (goals and numbers share it).
export function provider(ctx) {
  const cache = new Map();
  const month = async (m) => {
    const hit = cache.get(m);
    if (hit && +new Date(ctx.now()) - hit.at < CACHE_MS) return hit.value;
    const value = read(ctx, m);
    cache.set(m, { at: +new Date(ctx.now()), value });
    value.catch(() => cache.delete(m));
    return value;
  };
  return {
    goals: async (m) => (await month(m)).goals,
    numbers: async (m) => (await month(m)).numbers,
  };
}

export default {
  id: 'goals-feed',
  label: 'Goals feed',
  description: 'Monthly raid goals and the numbers that measure them, read from a company system instead of typed by hand.',
  docsUrl: 'docs/connectors/goals-feed.md',
  company: {
    settings: {
      url: { ...field.text({ label: 'Feed URL', placeholder: 'https://dashboard.example.com/api/goals/feed', help: 'Answers GET ?month=YYYY-MM with { goals, numbers }. See the setup guide.' }), validate: httpUrl },
      timeoutMs: { ...field.number({ label: 'Request timeout (ms)', default: 10_000, integer: true }), validate: timeout },
    },
    secrets: { token: { label: 'Token', help: 'Sent as Authorization: Bearer <token>.' } },
  },
  user: null,
  emits: [],
  goals(ctx) { return ctx.settings.url && ctx.secrets.token ? provider(ctx) : null; },
  async health(ctx) {
    const m = new Date(ctx.now()).toISOString().slice(0, 7);
    const { goals, numbers } = await read(ctx, m);
    const known = Object.entries(numbers).filter(([, v]) => v !== null).map(([k]) => k);
    return { ok: true, detail: `${goals.length} goal${goals.length === 1 ? '' : 's'} for ${m}; numbers: ${known.join(', ') || 'none'}` };
  },
};
