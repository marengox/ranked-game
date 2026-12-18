// Multiplayer tabletop games HTTP API (/play/api/tables, /play/api/tables/action).
// Matches presence.js auth, demo guard, and { ok: false, code, error } refusal shape.
// Strictly zero LP and zero persistent currency — never mutates scoring or game durable state.
import { playerOfUser } from '../engine/config.js';
import { engineFor } from '../engine/service.js';
import { HttpError, SECURITY_HEADERS } from '../http/util.js';

function sendError(ctx, error) {
  ctx.res.writeHead(error.status, {
    ...SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  ctx.res.end(JSON.stringify({
    ok: false,
    code: error.code || 'invalid',
    error: error.message,
  }));
}

async function resolvePlayer(ctx) {
  if (ctx.demoOnly || ctx.url.searchParams.get('demo') === '1') {
    throw new HttpError(403, 'demo', 'Table games are unavailable in demo mode');
  }
  const me = await playerOfUser(ctx.db, ctx.user.id);
  if (!me) throw new HttpError(403, 'not_player', 'Ranked is only open to its players');
  return me;
}

export const tableRoutes = [
  {
    method: 'GET',
    path: '/play/api/tables',
    auth: 'user',
    async handler(ctx) {
      const me = await resolvePlayer(ctx);
      const place = ctx.url.searchParams.get('place') ?? '';
      const engine = ctx.engine ?? engineFor(ctx);
      try {
        return engine.tables.listTables(place, me.id);
      } catch (error) {
        if (!(error.status >= 400 && error.status < 500)) throw error;
        sendError(ctx, error);
      }
    },
  },
  {
    method: 'POST',
    path: '/play/api/tables/action',
    auth: 'user',
    async handler(ctx) {
      const me = await resolvePlayer(ctx);
      const body = await ctx.body();
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        sendError(ctx, { status: 400, code: 'invalid_body', message: 'Request body must be a JSON object' });
        return;
      }
      const { place, tableId, action, payload, ...rest } = body;
      const mergedPayload = payload && typeof payload === 'object' && !Array.isArray(payload)
        ? { ...rest, ...payload }
        : rest;
      const engine = ctx.engine ?? engineFor(ctx);
      try {
        return engine.tables.act({
          place,
          tableId,
          playerId: me.id,
          playerName: me.name,
          action,
          payload: mergedPayload,
        });
      } catch (error) {
        if (!(error.status >= 400 && error.status < 500)) throw error;
        sendError(ctx, error);
      }
    },
  },
];
