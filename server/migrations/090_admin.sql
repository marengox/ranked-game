-- Admin features: verdict overrides, disputes and read-only API tokens.

-- Every change an admin made to an event's tier (a manual override, a re-score, or an accepted dispute). The points move
-- through the ledger (a kind 'override' row); this table says who, why, and from what to what.
CREATE TABLE event_overrides (
  id          integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_kind  text NOT NULL,
  event_ref   text NOT NULL,
  player      text NOT NULL,
  source      text NOT NULL CHECK (source IN ('override', 'rescore', 'dispute')),
  from_tier   text,
  to_tier     text NOT NULL,
  from_points numeric NOT NULL,
  to_points   numeric NOT NULL,
  reason      text NOT NULL,
  ledger_ref  text,
  by_user     integer REFERENCES users ON DELETE SET NULL,
  by_email    text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX event_overrides_event ON event_overrides (event_kind, event_ref, id);

-- A player's dispute of one of their scored events. Admins accept it (with a new tier) or reject it (with a reply).
CREATE TABLE disputes (
  id          integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_kind  text NOT NULL,
  event_ref   text NOT NULL,
  player      text NOT NULL,
  user_id     integer REFERENCES users ON DELETE SET NULL,
  note        text NOT NULL CHECK (length(note) BETWEEN 1 AND 1000),
  status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'accepted', 'rejected')),
  reply       text CHECK (length(reply) <= 1000),
  from_tier   text,
  to_tier     text,
  resolved_by integer REFERENCES users ON DELETE SET NULL,
  resolved_at timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX disputes_one_open ON disputes (event_kind, event_ref) WHERE status = 'open';
CREATE INDEX disputes_status ON disputes (status, id DESC);

-- Read-only API tokens for integrations (/api/v1/*). Only the SHA-256 of a token is stored; prefix is shown to tell
-- tokens apart.
CREATE TABLE api_tokens (
  id           integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name         text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  token_hash   text NOT NULL UNIQUE,
  prefix       text NOT NULL,
  scopes       text[] NOT NULL,
  created_by   integer REFERENCES users ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  revoked_at   timestamptz
);
