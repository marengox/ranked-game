-- A calendar pass rereads overlapping days, and full reads can reach the start of the season.
-- Never award old internal meetings on upgrade. Fresh installations have no cutoff.
INSERT INTO scoring_since (rule, since)
SELECT 'internal_meetings', now()
WHERE EXISTS (SELECT 1 FROM ledger) OR EXISTS (SELECT 1 FROM outreach_candidates);
