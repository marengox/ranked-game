-- The Slack feed (server/src/connectors/slack, docs/connectors/slack.md).
--
-- slack_posts: one row per thing already said, so a retry or a restart never says it twice. A crash after Slack accepts
-- a message but before the database records it can repeat it (delivery is at least once). key: event:<player>:<ref>,
-- promo:..., goal:..., boss:<month>, grant:<player>:<item>, daily:<day>, season-end:<n>, season-start:<n>,
-- month:<YYYY-MM>. A row is written only after Slack answered ok. ts is Slack's id for the message (null for a seeded
-- row: something that already existed when the feed was first switched on, or a kind the admin does not post).
-- message: the key of the message that said it (a combined message covers several keys). The moment the feed was
-- first enabled is in sync_state under 'slack_feed_since'.
CREATE TABLE slack_posts (
  key        text PRIMARY KEY,
  kind       text NOT NULL,
  channel    text,
  ts         text,
  seeded     boolean NOT NULL DEFAULT false,
  message    text,
  posted_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX slack_posts_ts ON slack_posts (ts) WHERE ts IS NOT NULL;

-- A frozen message: planned and formatted once, so it survives the board's recent-list truncation and a season
-- rollover. Its keys are reserved (slack_outbox_keys) before any network request is made.
CREATE TABLE slack_outbox (
  id          text PRIMARY KEY,
  keys        jsonb NOT NULL,
  payload     jsonb NOT NULL,
  attempts    integer NOT NULL DEFAULT 0,
  retry_at    timestamptz NOT NULL DEFAULT now(),
  sent_at     timestamptz,
  channel     text,
  ts          text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX slack_outbox_pending ON slack_outbox (created_at, id) WHERE sent_at IS NULL;
CREATE TABLE slack_outbox_keys (
  key      text PRIMARY KEY,
  message  text NOT NULL REFERENCES slack_outbox (id)
);

-- One sender per channel at a time, about a message a second (Slack's per-channel rate).
CREATE TABLE slack_channel_leases (
  channel      text PRIMARY KEY,
  owner        text,
  lease_until  timestamptz,
  next_at      timestamptz NOT NULL DEFAULT now()
);
