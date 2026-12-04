// The admin latency view: how long outreach takes to show up as LP. Each outreach candidate's timestamps
// (outreach_timings: message, seen, classified, awarded, applied) are recorded by the pipeline and the publication; this
// reads p50 and p95 per stage and end to end (message to LP) for a window, against the 60-second target.
import { HttpError } from '../http/util.js';

export const TARGET_SECONDS = 60;
export const WINDOWS = { '1h': 3600, '24h': 86400, '7d': 7 * 86400, '30d': 30 * 86400 };
// A message seen more than a day after it was sent was read as history (a new connection, a backfill), not live:
// counting it would measure how far back the history goes, not how fast the pipeline is.
const CATCH_UP_SECONDS = 86400;
const STAGES = [
  ['seen', 'occurred_at', 'seen_at'],
  ['classified', 'seen_at', 'classified_at'],
  ['awarded', 'classified_at', 'awarded_at'],
  ['applied', 'awarded_at', 'applied_at'],
];
const span = (from, to) => `extract(epoch FROM ${to} - ${from})`;
// Aggregates skip nulls, so a stage not reached yet is left out of its own count and percentiles.
const percentiles = (name, from, to, where = 'true') => [
  `count(${span(from, to)}) FILTER (WHERE ${where}) AS ${name}_n`,
  `percentile_cont(0.5) WITHIN GROUP (ORDER BY ${span(from, to)}) FILTER (WHERE ${where}) AS ${name}_p50`,
  `percentile_cont(0.95) WITHIN GROUP (ORDER BY ${span(from, to)}) FILTER (WHERE ${where}) AS ${name}_p95`,
].join(', ');
const seconds = (v) => (v === null || v === undefined ? null : Math.round(Number(v) * 10) / 10);

export async function readLatency(db, { window = '7d', now = new Date() } = {}) {
  if (!Object.hasOwn(WINDOWS, window)) throw new HttpError(400, 'invalid_window', `Window must be one of ${Object.keys(WINDOWS).join(', ')}`);
  const from = new Date(+new Date(now) - WINDOWS[window] * 1000).toISOString();
  const live = `${span('occurred_at', 'seen_at')} <= ${CATCH_UP_SECONDS}`;
  const [totals, channels] = await Promise.all([
    db.query(`SELECT count(*) FILTER (WHERE ${live}) AS events, count(*) FILTER (WHERE NOT (${live})) AS catch_up,
      ${STAGES.map(([name, a, b]) => percentiles(name, a, b, live)).join(', ')}, ${percentiles('e2e', 'occurred_at', 'applied_at', live)}
      FROM outreach_timings WHERE seen_at >= $1`, [from]),
    db.query(`SELECT source AS channel, ${percentiles('e2e', 'occurred_at', 'applied_at')}
      FROM outreach_timings WHERE seen_at >= $1 AND ${live} AND applied_at IS NOT NULL GROUP BY source ORDER BY source`, [from]),
  ]);
  const row = totals.rows[0];
  const p50 = seconds(row.e2e_p50);
  return {
    window, windows: Object.keys(WINDOWS), from, to: new Date(now).toISOString(), targetSeconds: TARGET_SECONDS,
    events: Number(row.events), catchUp: Number(row.catch_up),
    stages: STAGES.map(([stage]) => ({ stage, count: Number(row[`${stage}_n`]), p50: seconds(row[`${stage}_p50`]), p95: seconds(row[`${stage}_p95`]) })),
    endToEnd: { count: Number(row.e2e_n), p50, p95: seconds(row.e2e_p95), withinTarget: p50 === null ? null : p50 <= TARGET_SECONDS },
    channels: channels.rows.map((r) => ({ channel: r.channel, count: Number(r.e2e_n), p50: seconds(r.e2e_p50), p95: seconds(r.e2e_p95) })),
  };
}
