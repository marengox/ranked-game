-- A folder and a signed NDA both qualify the same counterparty. Reserve the counterparty key on the first
-- counted row without rewriting ledger refs or repricing history. Keep excluded awards reserved for restoration.
WITH first_qualification AS (
  SELECT DISTINCT ON (prospect) entry_key, prospect
  FROM outreach
  WHERE stage = 'qualified' AND (status IN ('counted', 'pending') OR reason = 'Excluded')
  ORDER BY prospect, (status = 'counted') DESC, occurred_at, entry_key
)
UPDATE outreach o SET dedup_key = q.prospect
FROM first_qualification q
WHERE o.stage = 'qualified' AND o.entry_key = q.entry_key;

-- Candidates awaiting a verdict or settlement now wait in the same line as notices from other sources.
UPDATE outreach_candidates
SET entry_key = prospect, payload = jsonb_set(payload, '{key}', to_jsonb(prospect))
WHERE stage = 'qualified' AND NOT settled;
