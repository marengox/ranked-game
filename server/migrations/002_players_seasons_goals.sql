-- Players, seasons and goals: what internal hardcoded (rules.js PLAYERS, weeks.js season dates, the Dashboard's monthly
-- goals) is data here.

-- A user who plays. id is the stable player id used everywhere in the ledger and the game (lowercase, e.g. 'ada').
-- identities: per-source handles the connectors match on, e.g. {"github": "ada-l", "x": "ada", "emails": ["ada@..."]}.
-- lane is only a label (what the player mostly does); scoring ignores it. A player with no user cannot sign in to play
-- but still scores (connectors attribute work by identities).
CREATE TABLE players (
  id           text PRIMARY KEY CHECK (id ~ '^[a-z][a-z0-9_-]{0,31}$'),
  user_id      integer UNIQUE REFERENCES users ON DELETE SET NULL,
  name         text NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  lane         text NOT NULL DEFAULT 'engineering' CHECK (length(lane) BETWEEN 1 AND 40),
  active       boolean NOT NULL DEFAULT true,
  active_from  date,
  active_until date,
  identities   jsonb NOT NULL DEFAULT '{}',
  position     integer NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

-- A season: LP starts at 0 on its first day. Numbered by start date (season 1 is the earliest). theme is one of the
-- game's art themes (haunted, glacier, meadow, volcano) or NULL to follow the calendar month.
CREATE TABLE seasons (
  id         integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name       text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  starts_on  date NOT NULL,
  ends_on    date NOT NULL,
  theme      text CHECK (theme IN ('haunted', 'glacier', 'meadow', 'volcano')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_on >= starts_on)
);
CREATE UNIQUE INDEX seasons_start ON seasons (starts_on);

-- The raid bosses: a month's goals. An admin (or a connector) writes them; the judge may read a goal once and name the
-- metric that measures it. value and status are kept current; a goal is beaten when its metric reaches the target (an
-- "at most" goal only once the month is over) or when it is marked hit. A win pays every player in hit_week, once.
-- present = false keeps a goal that was removed after it already paid.
CREATE TABLE goals (
  month           date NOT NULL CHECK (extract(day FROM month) = 1),
  title           text NOT NULL CHECK (length(title) BETWEEN 1 AND 300),
  position        integer NOT NULL DEFAULT 0,
  present         boolean NOT NULL DEFAULT true,
  status          text NOT NULL DEFAULT 'open',
  metric          text,
  target          numeric,
  direction       text CHECK (direction IN ('at_least', 'at_most')),
  value           numeric,
  reason          text,
  prompt_version  text,
  model           text,
  judge_error     text,
  attempts        integer NOT NULL DEFAULT 0,
  judged_at       timestamptz,
  hit_week        date,
  hit_at          timestamptz,
  PRIMARY KEY (month, title)
);
