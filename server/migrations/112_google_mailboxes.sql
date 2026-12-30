-- Existing connections remain primary, including their id and encrypted grant. Only Google can
-- have extra rows. Never promote a Gmail-only grant when the primary account is removed.
ALTER TABLE connections
  ADD COLUMN is_primary boolean NOT NULL DEFAULT true,
  ADD CONSTRAINT connections_extra_google CHECK (is_primary OR (connector = 'google' AND external_id IS NOT NULL AND email IS NOT NULL)),
  DROP CONSTRAINT connections_user_id_connector_key;
CREATE UNIQUE INDEX connections_primary ON connections (user_id, connector) WHERE is_primary;
-- A Workspace address could have been reassigned to another subject. Keep both grants
-- and display the old label, but route neither until Google verifies its current address.
UPDATE connections SET label = email, email = NULL, status = 'error',
  last_error = 'Google address shared by multiple accounts. Reconnect to verify the current address.'
WHERE connector = 'google' AND lower(email) IN (
  SELECT lower(email) FROM connections WHERE connector = 'google' GROUP BY lower(email) HAVING count(*) > 1
);
CREATE UNIQUE INDEX connections_google_mailbox ON connections (lower(email)) WHERE connector = 'google';

-- Carry over only the current primary's offer window. New accounts must read their own history.
-- Delegated mailboxes still use the original player keys.
INSERT INTO sync_state (key, value)
SELECT 'outreach_synced_at:google:' || c.id, COALESCE(personal.value, shared.value)
FROM connections c JOIN players p ON p.user_id = c.user_id
LEFT JOIN sync_state personal ON personal.key = 'outreach_synced_at:' || p.id
LEFT JOIN sync_state shared ON shared.key = 'outreach_synced_at'
WHERE c.connector = 'google' AND COALESCE(personal.value, shared.value) IS NOT NULL;
