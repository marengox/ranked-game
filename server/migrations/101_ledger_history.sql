-- A ledger row for history read after the fact: an event a full read of a mailbox or LinkedIn account (the first read,
-- or a full read again) found from before that read started. It counts at its own time, in its own week, whatever day
-- it was recorded on (engine/weeks.js ledgerInstant). Rows recorded before the column were not, so they stay as they are.
ALTER TABLE ledger ADD COLUMN IF NOT EXISTS history boolean NOT NULL DEFAULT false;
