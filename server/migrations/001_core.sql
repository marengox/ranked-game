-- Core: settings, secrets, users and sign-in, setup, audit.

CREATE TABLE settings (
  key        text PRIMARY KEY,
  value      jsonb NOT NULL,
  version    integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by integer
);

CREATE TABLE settings_history (
  id         integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  key        text NOT NULL,
  value      jsonb NOT NULL,
  version    integer NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT now(),
  changed_by integer
);
CREATE INDEX settings_history_key ON settings_history (key, version DESC);

-- Encrypted with a key derived from APP_SECRET; the secret's name is the associated data.
CREATE TABLE secrets (
  name       text PRIMARY KEY,
  ciphertext text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by integer
);

CREATE TABLE users (
  id            integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email         text NOT NULL UNIQUE CHECK (email = lower(email)),
  name          text,
  avatar_url    text,
  role          text NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
  status        text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_login_at timestamptz
);

-- Sign-in identities (provider + the provider's stable user id).
CREATE TABLE identities (
  provider   text NOT NULL,
  subject    text NOT NULL,
  user_id    integer NOT NULL REFERENCES users ON DELETE CASCADE,
  email      text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (provider, subject)
);
CREATE INDEX identities_user ON identities (user_id);

CREATE TABLE invites (
  email      text PRIMARY KEY CHECK (email = lower(email)),
  role       text NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
  invited_by integer REFERENCES users ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Only the SHA-256 of the session token is stored.
CREATE TABLE sessions (
  id_hash      text PRIMARY KEY,
  user_id      integer NOT NULL REFERENCES users ON DELETE CASCADE,
  created_at   timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,
  last_seen_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user ON sessions (user_id);

CREATE TABLE setup_tokens (
  token_hash text PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  used_by    integer REFERENCES users ON DELETE SET NULL
);

CREATE TABLE audit_log (
  id          integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at          timestamptz NOT NULL DEFAULT now(),
  actor_id    integer REFERENCES users ON DELETE SET NULL,
  actor_email text,
  action      text NOT NULL,
  target      text,
  details     jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX audit_log_id ON audit_log (id DESC);
