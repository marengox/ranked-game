// The signed-in user. Connected accounts (GitHub, Google, X, LinkedIn) join this in phase 4.
export const meRoutes = [
  {
    method: 'GET', path: '/api/me', auth: 'user',
    async handler(ctx) {
      const { rows } = await ctx.db.query('SELECT provider, email, created_at FROM identities WHERE user_id = $1 ORDER BY created_at', [ctx.user.id]);
      return { user: ctx.user, signIns: rows.map((r) => ({ provider: r.provider, email: r.email, since: r.created_at })) };
    },
  },
];
