-- Two rules that apply only to what happens from this upgrade on, so that it moves no points by itself: every teammate
-- who attended a meeting is paid for it, and a conversation the judge turned down is judged again when someone writes in
-- it again. scoring_since says when each began here. An installation with nothing scored yet has no row: both rules have
-- always applied to it, and its history import follows them.
CREATE TABLE scoring_since (
  rule   text PRIMARY KEY,
  since  timestamptz NOT NULL
);
INSERT INTO scoring_since (rule, since)
SELECT rule, now() FROM (VALUES ('joint_meetings'), ('second_look')) AS r(rule)
WHERE EXISTS (SELECT 1 FROM ledger) OR EXISTS (SELECT 1 FROM outreach_candidates);

-- Who was in a meeting, one row per calendar event and teammate: the evidence each is paid on (engine/store.js
-- creditAttendees), kept so that a teammate confirmed before the judge has ruled is still paid afterwards.
CREATE TABLE meeting_attendees (
  ref           text NOT NULL,                   -- the calendar event
  player        text NOT NULL,
  basis         text NOT NULL CHECK (basis IN ('verified', 'accepted', 'admin')), -- seen by Google Meet, accepted an invitation without a Meet link, added by an admin
  full_read_at  timestamptz,                     -- the full read that found it, if one did
  credited      boolean NOT NULL DEFAULT false,  -- has the points for this meeting: nothing left to do
  added_by      text,
  reason        text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (ref, player)
);
CREATE INDEX meeting_attendees_open ON meeting_attendees (ref) WHERE NOT credited;

-- read_through: the newest message by a person in the conversation when the candidate was last judged; only a later one
-- has it judged again. reopened_at: the message that did.
ALTER TABLE outreach_candidates ADD COLUMN read_through timestamptz, ADD COLUMN reopened_at timestamptz;

-- The verdicts a new judgement replaced, as they were, for the admin.
CREATE TABLE earlier_verdicts (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind         text NOT NULL,
  ref          text NOT NULL,
  verdict      jsonb NOT NULL,
  replaced_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX earlier_verdicts_ref ON earlier_verdicts (kind, ref, id);

-- From this version on, more people are seen on old email threads (shared addresses, lists, relays), so stages appear that
-- no version offered. Hold them back as migration 109 did, up to each mailbox's last completed pass before this upgrade.
-- LinkedIn chats are read as before, so their holds stay where they are.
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
INSERT INTO outreach_holds (channel, owner, before) SELECT 'email', owner, before FROM accounts WHERE before IS NOT NULL
ON CONFLICT (channel, owner) DO UPDATE SET before = GREATEST(outreach_holds.before, EXCLUDED.before), released = false;
