-- The game (server/src/game). Every change to game state is one row in game_events, written by the action pipeline
-- (game/actions.js) in the same transaction as the derived tables below, which hold nothing the events do not explain.
-- Nothing here feeds LP or the season score. Item and slot ids are catalog ids (game/shared/catalog.js), validated by
-- the server, not by constraints: the catalog lives in code.

-- The game's version: bumped by every event, under a row lock, so versions are gap-free and in commit order.
-- Clients use it as their ETag and as baseVersion for optimistic concurrency.
CREATE TABLE game_head (
  id          integer PRIMARY KEY CHECK (id = 1),
  version     bigint NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);
INSERT INTO game_head (id, version) VALUES (1, 0);

-- Append-only. key makes an action idempotent (a player's own key is stored as "<player>:<key>"; a grant's is
-- "grant:<player>:<item>"). actor is a player id or 'system'; player is whose state changed. week is the open week
-- when it happened, for weekly limits. type_version is the payload version of the action type.
CREATE TABLE game_events (
  version       bigint PRIMARY KEY,
  key           text NOT NULL UNIQUE,
  actor         text NOT NULL,
  player        text,
  type          text NOT NULL,
  type_version  integer NOT NULL DEFAULT 1,
  week          date NOT NULL,
  payload       jsonb NOT NULL,
  at            timestamptz NOT NULL,
  recorded_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX game_events_actor_week ON game_events (actor, type, week);

-- Items granted by the rewards rules (computeInventory), each once per player, never removed. Defaults are not stored.
CREATE TABLE game_grants (
  player         text NOT NULL,
  item           text NOT NULL,
  week           date NOT NULL,
  reason         text NOT NULL,
  event_version  bigint NOT NULL REFERENCES game_events (version),
  granted_at     timestamptz NOT NULL,
  PRIMARY KEY (player, item)
);

-- The event log and the grants are append-only (internal enforced it with a database role; one role here, so a trigger).
CREATE FUNCTION game_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END $$;
CREATE TRIGGER game_events_append_only BEFORE UPDATE OR DELETE ON game_events FOR EACH ROW EXECUTE FUNCTION game_append_only();
CREATE TRIGGER game_grants_append_only BEFORE UPDATE OR DELETE ON game_grants FOR EACH ROW EXECUTE FUNCTION game_append_only();

-- What a player chose to wear: one row per slot they ever set (item NULL = nothing worn). A missing row means "my best
-- owned item"; event_version is the equip that set it.
CREATE TABLE game_loadouts (
  player         text NOT NULL,
  slot           text NOT NULL,
  item           text,
  event_version  bigint NOT NULL REFERENCES game_events (version),
  updated_at     timestamptz NOT NULL,
  PRIMARY KEY (player, slot)
);

-- Granted items a player has looked at (the NEW badges and unlock celebrations).
CREATE TABLE game_seen (
  player         text NOT NULL,
  item           text NOT NULL,
  event_version  bigint NOT NULL REFERENCES game_events (version),
  seen_at        timestamptz NOT NULL,
  PRIMARY KEY (player, item)
);

-- A player's look (the whole appearance document, game/shared/appearance.js). Missing row = their default.
CREATE TABLE game_appearances (
  player         text PRIMARY KEY,
  appearance     jsonb NOT NULL,
  event_version  bigint NOT NULL REFERENCES game_events (version),
  updated_at     timestamptz NOT NULL
);

-- A player's portrait: the PNG of their character's head, rendered by their own game (the 'portrait' action) and served
-- at GET /play/api/portraits/<player>.png. look is the client's key for what it shows; sha names the picture (its ETag).
CREATE TABLE game_portraits (
  player         text PRIMARY KEY,
  look           text NOT NULL,
  sha            text NOT NULL,
  png            bytea NOT NULL,
  event_version  bigint NOT NULL REFERENCES game_events (version),
  updated_at     timestamptz NOT NULL
);

-- A player's home (game/shared/home.js). Missing row = the default home. placed lists the trophies ever placed in it:
-- a trophy is auto-placed once, so one the owner put away is never put back.
CREATE TABLE game_homes (
  player         text PRIMARY KEY,
  home           jsonb NOT NULL,
  placed         jsonb NOT NULL DEFAULT '[]'::jsonb,
  event_version  bigint NOT NULL REFERENCES game_events (version),
  updated_at     timestamptz NOT NULL
);

-- Guestbook entries. The id is the 'guestbook.sign' event's version. The host may delete entries from their own book.
CREATE TABLE game_guestbook (
  event_version  bigint PRIMARY KEY REFERENCES game_events (version),
  host           text NOT NULL,
  author         text NOT NULL,
  text           text NOT NULL,
  at             timestamptz NOT NULL
);
CREATE INDEX game_guestbook_host ON game_guestbook (host, event_version DESC);

-- Where a player is, rounded to one decimal (about 10 km): the latest 'location' event. It places the hero on the stage
-- and gives the viewer's weather; it is never shown as text. source: 'geo' (the browser's position) or 'zone'.
CREATE TABLE game_locations (
  player         text PRIMARY KEY,
  lat            double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lon            double precision NOT NULL CHECK (lon BETWEEN -180 AND 180),
  source         text NOT NULL CHECK (source IN ('geo', 'zone')),
  event_version  bigint NOT NULL REFERENCES game_events (version),
  updated_at     timestamptz NOT NULL
);
