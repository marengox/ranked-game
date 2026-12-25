-- Outreach and reply count once per person for each teammate, and someone new on a thread counts when a player writes to
-- them. Both apply only to messages written from this upgrade on, so that it moves no points by itself: scoring_since
-- says when each began here (110). An installation with nothing scored yet has no row and has always followed them.
INSERT INTO scoring_since (rule, since)
SELECT rule, now() FROM (VALUES ('teammate_credit'), ('thread_newcomers')) AS r(rule)
WHERE EXISTS (SELECT 1 FROM ledger) OR EXISTS (SELECT 1 FROM outreach_candidates);

-- When the judge's current rule for conversations began here: it came with the version that brought 110. Admin > Logs says
-- so beside an older no. A version that changes what counts moves it.
INSERT INTO scoring_since (rule, since)
SELECT 'judge_rule', applied_at FROM schema_migrations WHERE version = '110_joint_meetings_second_look'
  AND (EXISTS (SELECT 1 FROM ledger) OR EXISTS (SELECT 1 FROM outreach_candidates));

-- The ledger ref of the award an outreach or reply candidate got. A person has one outreach row a stage, the first
-- teammate's, so another teammate's award ('<party>:<stage>@<player>') finds its own conversation and verdict here.
ALTER TABLE outreach_candidates ADD COLUMN award_ref text;
CREATE INDEX outreach_candidates_award ON outreach_candidates (award_ref) WHERE award_ref IS NOT NULL;

-- Awards of that form an admin made before this upgrade belong to that teammate's own settled conversation with the
-- person, when there is one: the one closest in time. Nothing is awarded here.
UPDATE outreach_candidates c SET award_ref = own.award_ref
FROM (
  SELECT DISTINCT ON (l.ref) l.ref AS award_ref, c.source, c.ref
  FROM ledger l
  JOIN outreach o ON (o.entry_key || ':' || o.stage) = regexp_replace(l.ref, ':(outreach|reply|meeting|qualified|deal)(@.*)?$', ':\1')
  JOIN outreach_candidates c ON c.entry_key = COALESCE(o.dedup_key, o.entry_key) AND c.stage = o.stage AND c.settled AND c.payload->>'player' = l.player
  WHERE l.kind = 'outreach' AND l.points > 0 AND o.stage IN ('outreach', 'reply') AND l.ref = o.entry_key || ':' || o.stage || '@' || l.player
    AND NOT (c.source = o.source AND c.ref IS NOT DISTINCT FROM o.ref)
  ORDER BY l.ref, abs(extract(epoch FROM l.event_at - c.occurred_at)), c.ref
) own
WHERE c.source = own.source AND c.ref = own.ref;
