-- AI usage per provider call, and admin overrides of the prompt templates with their history.

CREATE TABLE ai_usage (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at            timestamptz NOT NULL DEFAULT now(),
  provider      text NOT NULL,
  model         text NOT NULL,
  role          text NOT NULL,
  input_tokens  integer NOT NULL DEFAULT 0,
  output_tokens integer NOT NULL DEFAULT 0,
  latency_ms    integer NOT NULL DEFAULT 0,
  ok            boolean NOT NULL,
  error         text
);
CREATE INDEX ai_usage_at ON ai_usage (at);

-- One row per overridden prompt; no row means the default template in server/prompts/ is used.
CREATE TABLE prompts (
  name       text PRIMARY KEY,
  body       text NOT NULL,
  version    integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by integer REFERENCES users ON DELETE SET NULL
);

-- Every save and reset. body is null for a reset to the default.
CREATE TABLE prompt_history (
  id         integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name       text NOT NULL,
  body       text,
  version    integer NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT now(),
  changed_by integer REFERENCES users ON DELETE SET NULL
);
CREATE INDEX prompt_history_name ON prompt_history (name, id DESC);
