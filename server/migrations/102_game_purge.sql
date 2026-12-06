-- The game's event log and grants stay append-only, with one exception: deleting a player entirely (api/players.js
-- purgePlayer) may delete that player's own rows. It names the player in the transaction-local setting
-- ranked.purge_player (SET LOCAL), so the exception ends with that transaction and covers no one else's rows.
CREATE OR REPLACE FUNCTION game_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  purged text := nullif(current_setting('ranked.purge_player', true), '');
BEGIN
  IF TG_OP = 'DELETE' AND purged IS NOT NULL
    AND (to_jsonb(OLD)->>'player' = purged OR to_jsonb(OLD)->>'actor' = purged) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END $$;
