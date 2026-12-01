CREATE TABLE gmail_mailboxes (
  owner text PRIMARY KEY,
  state jsonb NOT NULL DEFAULT '{}'
);

-- A staged kind is invisible to readers until publication with the consumed cursor.
CREATE TABLE gmail_evidence (
  owner text NOT NULL REFERENCES gmail_mailboxes(owner) ON DELETE CASCADE,
  kind text NOT NULL,
  ref text NOT NULL,
  occurred_at timestamptz,
  payload jsonb NOT NULL,
  PRIMARY KEY (owner, kind, ref)
);
CREATE INDEX gmail_evidence_window ON gmail_evidence (owner, kind, occurred_at DESC);
