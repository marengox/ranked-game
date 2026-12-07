// Admin API for the observability log (Admin > Logs): every incoming event per player and the full record behind one.
// The logic lives in admin/logs.js.
import { loadEngine } from '../engine/config.js';
import { listLogs, logEntry } from '../admin/logs.js';

export const logRoutes = [
  {
    method: 'GET', path: '/api/admin/logs', auth: 'admin',
    async handler(ctx) {
      await loadEngine(ctx.db);
      return listLogs(ctx.db, { days: Number(ctx.url.searchParams.get('days') ?? 3), player: ctx.url.searchParams.get('player') || null });
    },
  },
  {
    method: 'GET', path: '/api/admin/logs/:id', auth: 'admin',
    async handler(ctx) { await loadEngine(ctx.db); return logEntry(ctx.db, ctx.params.id); },
  },
];
