import { HttpError } from '../http/util.js';
import { choosePlot, readPlots } from '../game/addresses.js';

// The session, not a submitted owner or the client roster, identifies the Home.
export const plotRoutes = ['GET', 'POST'].map(method => ({
  method, path: '/play/api/plots', auth: 'user',
  async handler(ctx) {
    if (ctx.demoOnly || ctx.url.searchParams.get('demo') === '1') throw new HttpError(403, 'demo', 'Plots are read-only in demo mode');
    const plots = method === 'GET'
      ? await readPlots(ctx.db, ctx.user.id)
      : await choosePlot(ctx.db, ctx.user.id, await ctx.body());
    if (!plots) throw new HttpError(403, 'not_player', 'Ranked is only open to its players');
    if (plots.error === 'invalid_plot') throw new HttpError(400, plots.error, 'Choose a different surveyed plot');
    if (plots.error === 'stale_plot') throw new HttpError(409, plots.error, 'Plots have changed. Choose again.');
    return plots;
  },
}));
