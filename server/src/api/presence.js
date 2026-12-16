// The app checks the session, origin and JSON. Like game actions, presence refusals are
// { ok: false, code, error }, but a pose must not refresh scoring or read a durable game snapshot.
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { playerOfUser } from '../engine/config.js';
import { engineFor } from '../engine/service.js';
import { HttpError, SECURITY_HEADERS } from '../http/util.js';

const compress = promisify(gzip);

function acceptsGzip(req) {
  return String(req.headers['accept-encoding'] ?? '').split(',').some((part) => {
    const [encoding, quality] = part.trim().split(/\s*;\s*/);
    return encoding.toLowerCase() === 'gzip' && (!quality || Number(quality.replace(/^q=/i, '')) > 0);
  });
}

export const presenceRoutes = [{
  method: 'POST', path: '/play/api/presence', auth: 'user',
  async handler(ctx) {
    if (ctx.demoOnly || ctx.url.searchParams.get('demo') === '1') throw new HttpError(403, 'demo', 'Presence is unavailable in demo mode');
    const intent = await ctx.body();
    const me = await playerOfUser(ctx.db, ctx.user.id);
    if (!me) throw new HttpError(403, 'not_player', 'Ranked is only open to its players');
    const engine = ctx.engine ?? engineFor(ctx);
    try {
      const result = await engine.presence.update(me.id, intent);
      // Leave small snapshots and sparse changes on the ordinary JSON path.
      if ((result.peers ?? result.changes)?.length >= 32 && acceptsGzip(ctx.req)) {
        const bytes = await compress(JSON.stringify(result), { level: 1 });
        ctx.res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
          Vary: 'Accept-Encoding', 'Content-Encoding': 'gzip', 'Content-Length': bytes.length });
        ctx.res.end(bytes);
        return;
      }
      return result;
    } catch (error) {
      if (!(error.status >= 400 && error.status < 500)) throw error;
      ctx.res.writeHead(error.status, { ...SECURITY_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      ctx.res.end(JSON.stringify({ ok: false, code: error.code, error: error.message }));
    }
  },
}];
