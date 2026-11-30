-- Judge context: the sources the AI judges read (company brief, customer list, documents, URLs, MCP servers), the
-- searchable chunks of documents and pages, and the customer list.

CREATE TABLE context_sources (
  id                integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind              text NOT NULL CHECK (kind IN ('brief', 'customers', 'document', 'url', 'mcp')),
  name              text NOT NULL,
  enabled           boolean NOT NULL DEFAULT true,
  config            jsonb NOT NULL DEFAULT '{}',
  -- AES-256-GCM ciphertext (core/crypto.js keys, associated data 'context_source:<id>'): the MCP bearer token.
  credentials       text,
  -- The brief, an uploaded document's text, or the last fetched text of a page.
  content           text NOT NULL DEFAULT '',
  last_refreshed_at timestamptz,
  last_error        text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  updated_by        integer REFERENCES users ON DELETE SET NULL
);
-- One brief and one customer list; both always exist (they can be switched off, not deleted).
CREATE UNIQUE INDEX context_sources_singletons ON context_sources (kind) WHERE kind IN ('brief', 'customers');
INSERT INTO context_sources (kind, name) VALUES ('brief', 'Company brief'), ('customers', 'Customers and prospects');

CREATE TABLE context_chunks (
  source_id integer NOT NULL REFERENCES context_sources ON DELETE CASCADE,
  seq       integer NOT NULL,
  text      text NOT NULL,
  PRIMARY KEY (source_id, seq)
);

CREATE TABLE context_customers (
  id         integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name       text NOT NULL,
  domain     text,
  relation   text NOT NULL DEFAULT 'customer' CHECK (relation IN ('customer', 'prospect', 'partner', 'investor')),
  notes      text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX context_customers_domain ON context_customers (lower(domain)) WHERE domain IS NOT NULL;
