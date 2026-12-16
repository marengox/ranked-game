-- Reservations survive inactivity. Invalidate the Village only when a Gate
-- appears or disappears, not for scores, roster order or unrelated profile edits.
ALTER TABLE game_world ADD COLUMN roster_revision bigint NOT NULL DEFAULT 0;

CREATE FUNCTION world_roster_changed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NOT EXISTS (SELECT FROM prior p JOIN changed c USING (id) WHERE p.active <> c.active) THEN RETURN NULL; END IF;
  ELSIF NOT EXISTS (SELECT FROM changed WHERE active) THEN RETURN NULL;
  END IF;
  UPDATE game_world SET roster_revision = roster_revision + 1 WHERE id = 1;
  RETURN NULL;
END $$;

-- As for the board, take the singleton lock once per statement, even on a bulk import.
CREATE TRIGGER world_roster_ins AFTER INSERT ON players
  REFERENCING NEW TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION world_roster_changed();
CREATE TRIGGER world_roster_del AFTER DELETE ON players
  REFERENCING OLD TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION world_roster_changed();
CREATE TRIGGER world_roster_upd AFTER UPDATE ON players
  REFERENCING OLD TABLE AS prior NEW TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION world_roster_changed();
