ALTER TABLE customer_feed_sources
  ADD COLUMN last_ok_at timestamptz,
  ADD COLUMN last_error text,
  ADD COLUMN last_error_at timestamptz;

-- Retry scheduling moves due_at; the age of an unacknowledged row must not move.
ALTER TABLE customer_feed_outbox ADD COLUMN queued_at timestamptz;
UPDATE customer_feed_outbox SET queued_at = least(due_at, now());
ALTER TABLE customer_feed_outbox ALTER COLUMN queued_at SET NOT NULL;
CREATE INDEX customer_feed_oldest ON customer_feed_outbox (source_key, queued_at);
