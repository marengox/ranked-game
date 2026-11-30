-- Connectors: per-connector status (their configuration is settings connectors.<id>.* and secrets), recent errors,
-- and per-user connections (OAuth tokens or a declared handle).

CREATE TABLE connectors (
  id            text PRIMARY KEY,
  last_sync_at  timestamptz,
  last_error    text,
  last_error_at timestamptz,
  health        jsonb,
  health_at     timestamptz,
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE connector_errors (
  id        integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  connector text NOT NULL,
  at        timestamptz NOT NULL DEFAULT now(),
  source    text,
  message   text NOT NULL
);
CREATE INDEX connector_errors_recent ON connector_errors (connector, id DESC);

-- tokens: AES-256-GCM under APP_SECRET (associated data 'connection:<connector>:<user_id>'), JSON
-- { access_token, refresh_token, expires_at, token_type }. NULL for identity connections.
CREATE TABLE connections (
  id           integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id      integer NOT NULL REFERENCES users ON DELETE CASCADE,
  connector    text NOT NULL,
  external_id  text,
  label        text,
  email        text,
  profile      jsonb NOT NULL DEFAULT '{}',
  tokens       text,
  scopes       jsonb NOT NULL DEFAULT '[]',
  status       text NOT NULL DEFAULT 'connected' CHECK (status IN ('connected', 'error')),
  last_sync_at timestamptz,
  last_error   text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, connector)
);
CREATE UNIQUE INDEX connections_external ON connections (connector, lower(external_id)) WHERE external_id IS NOT NULL;
