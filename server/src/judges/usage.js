// AI usage: one row per call (provider, model, role, tokens, latency, ok or error code) and a monthly summary.
const clampInt = (n) => Math.max(0, Math.min(2_000_000_000, Math.round(Number(n) || 0)));

export async function recordUsage(db, { provider, model, role, inputTokens = 0, outputTokens = 0, latencyMs = 0, ok, error = null }) {
  await db.query(
    'INSERT INTO ai_usage (provider, model, role, input_tokens, output_tokens, latency_ms, ok, error) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
    [provider, model, role, clampInt(inputTokens), clampInt(outputTokens), clampInt(latencyMs), ok, error ? String(error).slice(0, 200) : null],
  );
}

// month: 'YYYY-MM' (UTC). Defaults to the current month.
export function monthRange(month = null, now = new Date()) {
  const m = month ?? now.toISOString().slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) return null;
  const [y, mo] = m.split('-').map(Number);
  return { month: m, from: new Date(Date.UTC(y, mo - 1, 1)), to: new Date(Date.UTC(y, mo, 1)) };
}

export async function monthlyUsage(db, month = null) {
  const range = monthRange(month);
  if (!range) return null;
  const { rows } = await db.query(
    `SELECT provider, model, role,
            count(*)::float8 AS calls,
            count(*) FILTER (WHERE NOT ok)::float8 AS errors,
            coalesce(sum(input_tokens), 0)::float8 AS input_tokens,
            coalesce(sum(output_tokens), 0)::float8 AS output_tokens,
            coalesce(avg(latency_ms), 0)::float8 AS avg_latency_ms
       FROM ai_usage WHERE at >= $1 AND at < $2
      GROUP BY provider, model, role ORDER BY provider, model, role`,
    [range.from.toISOString(), range.to.toISOString()],
  );
  const list = rows.map((r) => ({
    provider: r.provider, model: r.model, role: r.role,
    calls: Number(r.calls), errors: Number(r.errors),
    inputTokens: Number(r.input_tokens), outputTokens: Number(r.output_tokens),
    avgLatencyMs: Math.round(Number(r.avg_latency_ms)),
  }));
  const totals = list.reduce((t, r) => ({ calls: t.calls + r.calls, errors: t.errors + r.errors, inputTokens: t.inputTokens + r.inputTokens, outputTokens: t.outputTokens + r.outputTokens }), { calls: 0, errors: 0, inputTokens: 0, outputTokens: 0 });
  return { month: range.month, totals, rows: list };
}
