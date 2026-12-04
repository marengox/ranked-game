-- Outreach, reply and meeting count once per party (one email address or one LinkedIn profile); qualified and deal
-- once per signed document with a counterparty. New rows are keyed that way, and dedup_key carries the key a row
-- counts under. Rows from before launch keep their per-thread or per-company entry_key (their ledger refs point at
-- it); where one maps cleanly to a party it gets that party as its dedup_key, so the party is not scored again for
-- the stage. Old keys that do not map stay valid and block nothing.
ALTER TABLE outreach ADD COLUMN dedup_key text;

WITH candidate_parties AS (
  -- The outside people on the candidate an old row was settled from (a conversation's or a meeting's participants).
  SELECT o.entry_key, o.stage, lower(p->>'identity') AS identity
  FROM outreach o
  JOIN outreach_candidates c ON c.source = o.source AND c.ref = o.ref AND c.settled
  CROSS JOIN LATERAL jsonb_array_elements(COALESCE(c.payload->'conversation'->'participants', c.payload->'participants', '[]'::jsonb)) AS p
  WHERE o.stage IN ('outreach', 'reply', 'meeting') AND p->>'role' = 'party' AND COALESCE(p->>'automated', 'false') <> 'true'
), mapped AS (
  -- A free-mail key is already one address; otherwise the row maps when exactly one outside person was on it.
  SELECT entry_key, stage, prospect AS dedup_key FROM outreach
  WHERE stage IN ('outreach', 'reply', 'meeting') AND prospect LIKE '%@%'
  UNION ALL
  SELECT o.entry_key, o.stage, min(cp.identity) FROM outreach o JOIN candidate_parties cp USING (entry_key, stage)
  WHERE o.prospect NOT LIKE '%@%'
  GROUP BY o.entry_key, o.stage HAVING count(DISTINCT cp.identity) = 1 AND min(cp.identity) LIKE '%@%'
  UNION ALL
  -- Before notices carried a document id, a notice was its own document.
  SELECT entry_key, stage, prospect || '#' || ref FROM outreach WHERE stage IN ('qualified', 'deal') AND source = 'signed' AND ref IS NOT NULL
), earliest AS (
  -- Several old threads with one party: the earliest keeps the party key, the rest stay as they are.
  SELECT DISTINCT ON (m.dedup_key, m.stage) m.entry_key, m.stage, m.dedup_key
  FROM mapped m JOIN outreach o USING (entry_key, stage)
  ORDER BY m.dedup_key, m.stage, o.occurred_at, o.entry_key
)
UPDATE outreach o SET dedup_key = e.dedup_key FROM earliest e WHERE o.entry_key = e.entry_key AND o.stage = e.stage;

CREATE UNIQUE INDEX outreach_dedup_key ON outreach (dedup_key, stage) WHERE dedup_key IS NOT NULL;

-- Candidates settle in line per entry key: the earliest pending candidate for a key holds the later ones back.
ALTER TABLE outreach_candidates ADD COLUMN entry_key text;
UPDATE outreach_candidates SET entry_key = prospect;
ALTER TABLE outreach_candidates ALTER COLUMN entry_key SET NOT NULL;
DROP INDEX outreach_candidates_order;
CREATE INDEX outreach_candidates_key ON outreach_candidates (entry_key, stage, occurred_at);
