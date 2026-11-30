-- Branding: uploaded files (logo, favicon) stored in Postgres with a content hash.
CREATE TABLE assets (
  name         text PRIMARY KEY,
  content_type text NOT NULL,
  data         bytea NOT NULL,
  sha256       text NOT NULL,
  size         integer NOT NULL,
  updated_by   integer REFERENCES users ON DELETE SET NULL,
  updated_at   timestamptz NOT NULL DEFAULT now()
);
