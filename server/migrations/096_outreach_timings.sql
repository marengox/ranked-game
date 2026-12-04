-- When each outreach candidate (source, ref) was seen, classified, awarded and applied to LP, for the admin's latency
-- view. Instrumentation only: no processing triggers, so recording a timestamp never republishes the board.
CREATE TABLE outreach_timings (
  source         text NOT NULL,
  ref            text NOT NULL,
  occurred_at    timestamptz NOT NULL, -- the message (or meeting end, notice) the stage was read from
  seen_at        timestamptz NOT NULL, -- first offered to the pipeline
  classified_at  timestamptz,          -- the judge's last ruling on it
  awarded_at     timestamptz,          -- its ledger award committed
  board_version  bigint,               -- the board version that award landed in
  applied_at     timestamptz,          -- that board version was published (grants and feed refreshed)
  PRIMARY KEY (source, ref)
);
CREATE INDEX outreach_timings_seen ON outreach_timings (seen_at);
CREATE INDEX outreach_timings_unapplied ON outreach_timings (board_version) WHERE applied_at IS NULL AND board_version IS NOT NULL;
