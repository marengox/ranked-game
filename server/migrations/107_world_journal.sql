-- A permanent, unordered set of explored tiles. Each row covers a strip of
-- 512 coarse tiles; even a fully explored World needs just 32 KiB of bits.
CREATE TABLE world_journal_map (
  player text NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  seed   uuid NOT NULL,
  band   smallint NOT NULL CHECK (band BETWEEN 0 AND 511),
  tiles  bit(512) NOT NULL,
  PRIMARY KEY (player, seed, band)
);

CREATE TABLE world_journal_records (
  player    text NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  seed      uuid NOT NULL,
  id        text NOT NULL,
  activity  boolean NOT NULL,
  count     integer NOT NULL CHECK (count > 0),
  best_ms   integer,
  best      integer,
  PRIMARY KEY (player, seed, id)
);

-- Keep only idempotency keys, not a timeline or the individual results.
CREATE TABLE world_journal_receipts (
  player   text NOT NULL,
  seed     uuid NOT NULL,
  id       text NOT NULL,
  event_id text NOT NULL,
  PRIMARY KEY (player, seed, id, event_id),
  FOREIGN KEY (player, seed, id) REFERENCES world_journal_records ON DELETE CASCADE
);
