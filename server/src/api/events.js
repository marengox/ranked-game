// Admin API for scored events and the judge's verdicts (filter, read the reasoning, override a tier, re-score) and for
// disputes; plus the player's side: their own events and disputing one (GET/POST /api/me/events). The logic lives in
// admin/events.js.
import { HttpError } from '../http/util.js';
import { readSettings } from '../core/settings.js';
import { loadEngine, playerOfUser } from '../engine/config.js';
import { Store } from '../engine/store.js';
import { createEvaluator } from '../engine/relevance.js';
import { loadJudges } from '../engine/judge-runner.js';
import { judgeContext } from '../context/index.js';
import { listEvents, eventDetail, addAttendee, applyTier, rescoreEvent, openDispute, listDisputes, resolveDispute } from '../admin/events.js';

const param = (ctx, name) => ctx.url.searchParams.get(name) || null;

// The judge as the engine builds it (engine/service.js): the gate and the impact scorer with the company's settings.
async function evaluatorFor(ctx) {
  const judges = await loadJudges({ db: ctx.db, keys: ctx.keys, fetch: ctx.fetch, log: ctx.log });
  const available = judges ? await judges.runner.available() : null;
  if (!available?.gate || !available?.score) throw new HttpError(409, 'not_configured', 'Add an AI key for the gate and the impact scorer first (Admin, AI providers)');
  const [settings, ai] = await Promise.all([readSettings(ctx.db), judges.runner.settings()]);
  const store = new Store(ctx.db);
  const evaluator = createEvaluator({
    runner: judges.runner, prompts: judges.prompts, company: settings['company.name'] || 'the company', threshold: ai?.gate?.threshold ?? 0.5,
    history: (q) => store.prospectHistory(q), conversations: (q) => store.priorConversations(q), log: ctx.log,
    // The same judge context and memory tools as the engine's judge (engine/service.js).
    ...(({ context, contextText, tools }) => ({ context, contextText, tools }))(judgeContext({ db: ctx.db, keys: ctx.keys, fetch: ctx.fetch, log: ctx.log })),
  });
  return (evidence) => evaluator.evaluate(evidence);
}

// What a player sees of their own event: no gate answers or evidence, just what scored and why.
const mine = (e) => ({
  id: e.id, kind: e.kind, title: e.title, url: e.url, at: e.at, week: e.week, points: e.points, tier: e.tier, tierLabel: e.tierLabel,
  rationale: e.rationale, stage: e.stage, size: e.size, overridden: e.overridden, reverted: e.reverted, dispute: e.dispute,
});

export const eventRoutes = [
  {
    method: 'GET', path: '/api/admin/events', auth: 'admin',
    async handler(ctx) {
      await loadEngine(ctx.db);
      return listEvents(ctx.db, { player: param(ctx, 'player'), kind: param(ctx, 'kind'), week: param(ctx, 'week'), view: param(ctx, 'view') ?? 'scored', offset: param(ctx, 'offset') });
    },
  },
  {
    method: 'GET', path: '/api/admin/events/:id', auth: 'admin',
    async handler(ctx) { await loadEngine(ctx.db); return eventDetail(ctx.db, ctx.params.id); },
  },
  {
    method: 'POST', path: '/api/admin/events/:id/override', auth: 'admin',
    async handler(ctx) {
      await loadEngine(ctx.db);
      const { tier, reason } = await ctx.body();
      const result = await applyTier(ctx.db, ctx.params.id, { tier, reason, source: 'override', actor: ctx.user });
      return { ...result, ...(await eventDetail(ctx.db, ctx.params.id)) };
    },
  },
  {
    method: 'POST', path: '/api/admin/events/:id/attendees', auth: 'admin',
    async handler(ctx) {
      await loadEngine(ctx.db);
      const { player, reason } = await ctx.body();
      const result = await addAttendee(ctx.db, ctx.params.id, { player, reason, actor: ctx.user });
      return { ...result, ...(await eventDetail(ctx.db, ctx.params.id)) };
    },
  },
  {
    method: 'POST', path: '/api/admin/events/:id/rescore', auth: 'admin',
    async handler(ctx) {
      await loadEngine(ctx.db);
      const evaluate = await evaluatorFor(ctx);
      const result = await rescoreEvent(ctx.db, ctx.params.id, { evaluate, actor: ctx.user });
      return { result, ...(await eventDetail(ctx.db, ctx.params.id)) };
    },
  },
  {
    method: 'GET', path: '/api/admin/disputes', auth: 'admin',
    async handler(ctx) { await loadEngine(ctx.db); return { disputes: await listDisputes(ctx.db, { status: param(ctx, 'status') ?? 'open' }) }; },
  },
  {
    method: 'POST', path: '/api/admin/disputes/:id/resolve', auth: 'admin',
    async handler(ctx) {
      await loadEngine(ctx.db);
      await resolveDispute(ctx.db, ctx.params.id, await ctx.body(), ctx.user);
      return { disputes: await listDisputes(ctx.db, { status: 'open' }) };
    },
  },
  {
    method: 'GET', path: '/api/me/events', auth: 'user',
    async handler(ctx) {
      await loadEngine(ctx.db);
      const player = await playerOfUser(ctx.db, ctx.user.id);
      if (!player) return { player: null, events: [], nextOffset: null };
      const page = await listEvents(ctx.db, { player: player.id, offset: param(ctx, 'offset'), limit: 50 });
      return { player: { id: player.id, name: player.name }, events: page.events.map(mine), nextOffset: page.nextOffset };
    },
  },
  {
    method: 'POST', path: '/api/me/events/:id/dispute', auth: 'user',
    async handler(ctx) {
      await loadEngine(ctx.db);
      const player = await playerOfUser(ctx.db, ctx.user.id);
      await openDispute(ctx.db, ctx.params.id, { user: ctx.user, player, note: (await ctx.body()).note });
      return { ok: true };
    },
  },
];
