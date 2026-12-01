-- Keep event identities identical to engine/event-index.js. Cast the PR number
-- explicitly: text || anynonarray isn't immutable, but text || text is.
CREATE INDEX prs_event_ref ON prs ((repo || '#' || number::text));
CREATE INDEX prs_player_merged ON prs (player, merged_at DESC);
CREATE INDEX outreach_event_ref ON outreach ((entry_key || ':' || stage));
CREATE INDEX outreach_verdict_ref ON outreach ((source || ':' || ref));
CREATE INDEX ledger_event_order ON ledger (event_at DESC, id DESC);
CREATE INDEX ledger_player_event_order ON ledger (player, event_at DESC, id DESC);
CREATE INDEX ledger_override_ref ON ledger (split_part(ref, '@', 1)) WHERE kind = 'override';
CREATE INDEX ledger_outreach_week ON ledger (player, week) WHERE kind IN ('outreach', 'outreach-reversal');
CREATE INDEX ledger_outreach_ref ON ledger (regexp_replace(ref, ':(outreach|reply|meeting|qualified|deal)(@.*)?$', ':\1')) WHERE kind = 'outreach';
CREATE INDEX verdicts_decided ON verdicts (decided_at DESC);
CREATE INDEX verdicts_event_ref ON verdicts (ref, kind);
