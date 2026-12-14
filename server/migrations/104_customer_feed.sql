-- Coverage survives a drained queue and an account reconnect.
CREATE TABLE customer_feed_sources (
  source_key text PRIMARY KEY,
  activated_at timestamptz NOT NULL
);

-- Only unacknowledged content lives here. Re-reads after acknowledgement are
-- deduplicated by the receiver using the same provider, account and message id.
CREATE TABLE customer_feed_outbox (
  id bigserial PRIMARY KEY,
  source_key text NOT NULL REFERENCES customer_feed_sources,
  observation jsonb NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  due_at timestamptz NOT NULL
);
CREATE UNIQUE INDEX customer_feed_pending_message ON customer_feed_outbox
  (source_key, (observation->>'provider_message_id'));
CREATE INDEX customer_feed_due ON customer_feed_outbox (due_at, id);
