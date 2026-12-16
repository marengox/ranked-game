-- One world per installation, independent of the company's editable settings.
CREATE TABLE game_world (
  id    integer PRIMARY KEY CHECK (id = 1),
  seed  uuid NOT NULL
);
INSERT INTO game_world (id, seed) VALUES (1, gen_random_uuid());

-- Reserve a gate at player creation, not at first visit. Inactivity keeps the
-- reservation; only deleting the player removes it, without recycling the slot.
CREATE TABLE world_addresses (
  player  text PRIMARY KEY REFERENCES players (id) ON DELETE CASCADE,
  slot    integer GENERATED ALWAYS AS IDENTITY (MINVALUE 0 START WITH 0) UNIQUE
);

CREATE FUNCTION reserve_world_address() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO world_addresses (player) VALUES (NEW.id);
  RETURN NULL;
END $$;
CREATE TRIGGER reserve_world_address AFTER INSERT ON players
  FOR EACH ROW EXECUTE FUNCTION reserve_world_address();

-- Backfill without updating players (which would publish a board revision).
INSERT INTO world_addresses (player)
  SELECT id FROM players ORDER BY created_at, id COLLATE "C";
