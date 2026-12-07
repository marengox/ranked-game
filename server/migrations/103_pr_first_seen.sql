-- When the server first stored a PR (or a direct-commit item). A PR first seen after its merge day had closed (a player
-- whose GitHub login was set late, a missed webhook found by a scan) counts on its own day, like history read after the
-- fact (engine/store.js seenLate); one seen on time and judged late still lands on the day it is decided. Rows stored
-- before the column count as seen on time.
ALTER TABLE prs ADD COLUMN IF NOT EXISTS first_seen_at timestamptz;
UPDATE prs SET first_seen_at = merged_at WHERE first_seen_at IS NULL;
ALTER TABLE prs ALTER COLUMN first_seen_at SET DEFAULT now();
