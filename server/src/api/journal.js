import { HttpError } from '../http/util.js';
import { readJournal, writeJournal } from '../game/journal.js';

export const journalRoutes = ['GET', 'POST'].map(method => ({
  method, path: '/play/api/journal', auth: 'user',
  async handler(ctx) {
    const params = ctx.url.searchParams;
    if (ctx.demoOnly || params.get('demo') === '1') throw new HttpError(403, 'demo', 'Demo journals stay on this device');
    const write = method === 'POST';
    const body = write && await ctx.body();
    return ctx.db.tx(async q => {
      // The session selects the player. Serialize writes for this player only,
      // keeping the account link stable until the transaction is complete.
      const { rows: [owner] } = await q.query(`
        SELECT p.id AS player, w.seed::text AS seed FROM players p CROSS JOIN game_world w
         WHERE p.user_id = $1 AND p.active
         FOR ${write ? 'UPDATE' : 'SHARE'} OF p`, [ctx.user.id]);
      if (!owner) throw new HttpError(403, 'not_player', 'Ranked is only open to its players');
      const { player, seed } = owner;
      // A tab left open through sign-out must not read or update a new account.
      if (params.get('player') !== player || params.get('seed') !== seed) {
        throw new HttpError(409, 'stale_journal', 'The player or World changed. Reload to continue.');
      }
      const result = write ? await writeJournal(q, player, seed, body) : await readJournal(q, player, seed);
      if (result.error === 'invalid') throw new HttpError(400, 'invalid_journal', 'Invalid journal entry');
      if (result.error === 'limit') throw new HttpError(409, 'journal_full', 'This journal is full');
      return { player, seed, ...result };
    });
  },
}));
