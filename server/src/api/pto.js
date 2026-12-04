// A player's PTO days (engine/store.js): GET /api/me/pto lists their own from the open game day on; PUT and DELETE
// /api/me/pto/:day mark and unmark one. Only the open game day and later ones change, at most a year ahead. Days marked
// from Calendar out-of-office events (the Google connector's option) come back with source 'calendar'.
import { HttpError } from '../http/util.js';
import { loadEngine, playerOfUser } from '../engine/config.js';
import { addDays, dayOf } from '../engine/weeks.js';
import { Store } from '../engine/store.js';

const AHEAD = 366;

async function mine(ctx) {
  await loadEngine(ctx.db);
  return { player: await playerOfUser(ctx.db, ctx.user.id), today: dayOf(new Date()) };
}
async function list(store, player, today) {
  const days = player ? await store.ptoDays({ player: player.id, from: today }) : [];
  return { player: player ? { id: player.id, name: player.name } : null, today, days: days.map(({ day, source }) => ({ day, source })) };
}
// Marks or unmarks one day for the signed-in player, then answers their list.
async function change(ctx, mark) {
  const { player, today } = await mine(ctx);
  if (!player) throw new HttpError(403, 'not_a_player', 'Only players have PTO days');
  const day = ctx.params.day;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day + 'T00:00:00Z')) || day < today || day > addDays(today, AHEAD)) {
    throw new HttpError(400, 'invalid', 'Pick today or a later day, up to a year ahead');
  }
  const store = new Store(ctx.db);
  try {
    await (mark ? store.markPto({ player: player.id, day, by: ctx.user.email }) : store.unmarkPto({ player: player.id, day, by: ctx.user.email }));
  } catch (error) {
    if (error.status === 400) throw new HttpError(400, 'invalid', error.message);
    throw error;
  }
  return list(store, player, today);
}

export const ptoRoutes = [
  { method: 'GET', path: '/api/me/pto', auth: 'user', async handler(ctx) { const { player, today } = await mine(ctx); return list(new Store(ctx.db), player, today); } },
  { method: 'PUT', path: '/api/me/pto/:day', auth: 'user', handler: (ctx) => change(ctx, true) },
  { method: 'DELETE', path: '/api/me/pto/:day', auth: 'user', handler: (ctx) => change(ctx, false) },
];
