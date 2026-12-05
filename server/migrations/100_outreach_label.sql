-- What players call the party of an outreach row when its prospect key is not readable. A LinkedIn party's key is its
-- provider id ("acoaaf27bs..."), so the row carries the person's name as its label, and the lists players see show
-- label before prospect. Email, calendar, signed and folder rows keep their readable prospect (a domain): no label.
ALTER TABLE outreach ADD COLUMN IF NOT EXISTS label text;

-- Rows recorded before the column: the named party on a candidate of the row's channel whose identity is the row's
-- prospect key, preferring the candidate the row was settled from, then the latest. Only empty labels are filled,
-- so running this again changes nothing.
UPDATE outreach o SET label = n.name
FROM (
  SELECT o.entry_key, o.stage, (
    SELECT left(btrim(regexp_replace(p->>'name', '\s+', ' ', 'g')), 200)
    FROM outreach_candidates c
    CROSS JOIN LATERAL jsonb_array_elements(COALESCE(c.payload->'conversation'->'participants', '[]'::jsonb)) AS p
    WHERE c.source = o.source AND p->>'role' = 'party' AND lower(p->>'identity') = lower(split_part(o.prospect, '#', 1))
      AND btrim(COALESCE(p->>'name', '')) <> ''
    ORDER BY (c.ref = o.ref) DESC, c.occurred_at DESC
    LIMIT 1) AS name
  FROM outreach o
  WHERE o.label IS NULL AND o.source NOT IN ('email', 'calendar', 'signed', 'drive', 'claim', 'demo')
) n
WHERE o.entry_key = n.entry_key AND o.stage = n.stage AND n.name IS NOT NULL;

-- A candidate's conversation keeps only the people on its opening messages, and a LinkedIn chat message has no
-- recipient list, so an unanswered LinkedIn outreach can carry no named party. The LinkedIn chat cache
-- (sync_state 'unipile_chats:<account>', JSON text) names every party: fill what is still empty from it.
UPDATE outreach o SET label = n.name
FROM (
  SELECT DISTINCT ON (lower(p->>'identity')) lower(p->>'identity') AS identity,
         left(btrim(regexp_replace(p->>'name', '\s+', ' ', 'g')), 200) AS name
  FROM sync_state s
  CROSS JOIN LATERAL jsonb_each(COALESCE(s.value::jsonb->'conversations', '{}'::jsonb)) AS c
  CROSS JOIN LATERAL jsonb_array_elements(COALESCE(c.value->'participants', '[]'::jsonb)) AS p
  WHERE s.key LIKE 'unipile_chats:%' AND p->>'role' = 'party' AND btrim(COALESCE(p->>'name', '')) <> ''
  ORDER BY lower(p->>'identity'), s.updated_at DESC
) n
WHERE o.label IS NULL AND o.source = 'linkedin' AND lower(split_part(o.prospect, '#', 1)) = n.identity;
