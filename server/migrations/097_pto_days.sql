-- PTO days: a per-player, per-game-day flag. On a PTO day the player has no match: no LP change, and the day's median
-- leaves them out (engine/scoring.js away). A player sets their own (source 'player'); with the Google connector's
-- option on, Calendar out-of-office events set them too (source 'calendar'). away = false is a player's "I am in after
-- all" on a day the calendar marked, so the next sync does not mark it again.
CREATE TABLE pto_days (
  player     text NOT NULL,
  day        date NOT NULL,
  away       boolean NOT NULL DEFAULT true,
  source     text NOT NULL CHECK (source IN ('player', 'calendar')),
  set_by     text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (player, day)
);

-- LP is a recompute: a PTO change moves the board (092_processing_triggers.sql).
CREATE TRIGGER processing_pto_begin BEFORE INSERT ON pto_days FOR EACH STATEMENT EXECUTE FUNCTION processing_changed();
CREATE TRIGGER processing_pto_ins AFTER INSERT ON pto_days REFERENCING NEW TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION processing_changed('board');
CREATE TRIGGER processing_pto_upd AFTER UPDATE ON pto_days REFERENCING OLD TABLE AS prior NEW TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION processing_changed('board');
CREATE TRIGGER processing_pto_del AFTER DELETE ON pto_days REFERENCING OLD TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION processing_changed('board');
