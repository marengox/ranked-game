// The signed-in user. Connected accounts (GitHub, Google, X, LinkedIn) join this in phase 4.
import { googleWarnings } from '../connectors/connections.js';
export const meRoutes = [
  {
    method: 'GET', path: '/api/me', auth: 'user',
    async handler(ctx) {
      const { rows } = await ctx.db.query('SELECT provider, email, created_at FROM identities WHERE user_id = $1 ORDER BY created_at', [ctx.user.id]);
      return { user: ctx.user, googleWarning: (await googleWarnings(ctx.db, ctx.user.id)).length > 0, signIns: rows.map((r) => ({ provider: r.provider, email: r.email, since: r.created_at })) };
    },
  },
];
