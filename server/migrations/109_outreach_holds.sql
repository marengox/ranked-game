-- Outreach and reply credit every person on a thread from here on, and the pipeline finds stages in older threads that
-- earlier versions read past. Neither may move past points by itself, so a stage is held back when an account's last
-- completed pass had already read it and no candidate was stored for it (engine/outreach-pipeline.js).
--
-- One row per account that had completed a pass before this upgrade: the channel, the account's own identity (a mailbox
-- address or a LinkedIn member id), and when that last pass started. A pass records that time only after it has read the
-- account and offered everything it found, so anything later was never read and scores normally. (A message dated just
-- before that pass but delivered after it is held too: it is listed, not lost.) It is copied here once:
-- full reads, reconnects and cleared sync keys do not touch it. An account first connected later has no row.
-- To list or release what is held, see docs/upgrades.md.
CREATE TABLE outreach_holds (
  channel   text NOT NULL,
  owner     text NOT NULL,
  before    timestamptz NOT NULL,
  released  boolean NOT NULL DEFAULT false,
  PRIMARY KEY (channel, owner)
);

-- Gmail: the pass time is kept per player (before that, one for all mailboxes), the mail per address. A mailbox that no
-- longer belongs to any player is held up to the latest pass of all.
WITH synced AS (
  SELECT substr(key, length('outreach_synced_at:') + 1) AS player, value::timestamptz AS at FROM sync_state WHERE key LIKE 'outreach\_synced\_at:%'
), shared AS (
  SELECT value::timestamptz AS at FROM sync_state WHERE key = 'outreach_synced_at'
), addresses AS (
  SELECT p.id AS player, lower(a.address) AS owner FROM players p LEFT JOIN users u ON u.id = p.user_id
  LEFT JOIN connections c ON c.user_id = p.user_id AND c.connector = 'google'
  CROSS JOIN LATERAL (VALUES (c.email), (u.email), (p.identities->>'google')) AS a(address) WHERE a.address IS NOT NULL
), accounts AS (
  SELECT m.owner, COALESCE(max(s.at), (SELECT at FROM shared), CASE WHEN count(a.player) = 0 THEN (SELECT max(at) FROM synced) END) AS before
  FROM gmail_mailboxes m LEFT JOIN addresses a ON a.owner = m.owner LEFT JOIN synced s ON s.player = a.player GROUP BY m.owner
)
INSERT INTO outreach_holds (channel, owner, before) SELECT 'email', owner, before FROM accounts WHERE before IS NOT NULL;

-- LinkedIn: the pass time is kept per player too; 'unipile_team' names each player's LinkedIn id, and the stored chats
-- name the account they were read from.
WITH synced AS (
  SELECT substr(key, length('unipile_offered_at:') + 1) AS player, value::timestamptz AS at FROM sync_state WHERE key LIKE 'unipile\_offered\_at:%'
), owners AS (
  SELECT t.key AS player, lower(t.value) AS owner FROM sync_state s CROSS JOIN LATERAL jsonb_each_text(s.value::jsonb) AS t WHERE s.key = 'unipile_team'
  UNION
  SELECT p.id, lower(c.profile->>'linkedinId') FROM connections c JOIN players p ON p.user_id = c.user_id WHERE c.connector = 'unipile' AND c.profile->>'linkedinId' IS NOT NULL
), chats AS (
  SELECT DISTINCT lower(v.value->>'owner') AS owner FROM sync_state s
  CROSS JOIN LATERAL jsonb_each(COALESCE(s.value::jsonb->'conversations', '{}'::jsonb)) AS v
  WHERE s.key LIKE 'unipile\_chats:%' AND v.value->>'owner' IS NOT NULL
), accounts AS (
  SELECT x.owner, COALESCE(max(s.at), CASE WHEN count(o.player) = 0 THEN (SELECT max(at) FROM synced) END) AS before
  FROM (SELECT owner FROM owners UNION SELECT owner FROM chats) x LEFT JOIN owners o ON o.owner = x.owner LEFT JOIN synced s ON s.player = o.player GROUP BY x.owner
)
INSERT INTO outreach_holds (channel, owner, before) SELECT 'linkedin', owner, before FROM accounts WHERE before IS NOT NULL;
