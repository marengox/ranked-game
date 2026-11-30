-- The scoring engine (ported from the internal schema, without its schema prefix: Ranked owns its database).
-- Points only ever enter through the append-only ledger; everything else explains or schedules them.

-- Merged PRs and direct-commit groups by the players. size stays NULL until the judge has ruled.
-- Direct pushes: a day's commits to a branch with no PR, kept as one item with a negative number; commits holds
-- their SHAs (PRs leave it NULL). work_kind: pr, direct_group, direct_feature, integration_pr.
CREATE TABLE prs (
  repo               text NOT NULL,
  number             integer NOT NULL,
  player             text NOT NULL,
  author_login       text NOT NULL,
  title              text NOT NULL,
  url                text NOT NULL,
  merged_at          timestamptz NOT NULL,
  is_revert          boolean NOT NULL DEFAULT false,
  reverts            text,
  size               text CHECK (size IN ('none', 'S', 'M', 'L')),
  judge_size         text CHECK (judge_size IN ('none', 'S', 'M', 'L')),
  summary            text,
  reason             text,
  prompt_version     text,
  model              text,
  judged_at          timestamptz,
  judge_attempts     integer NOT NULL DEFAULT 0,
  judge_error        text,
  override_by        text,
  override_reason    text,
  override_at        timestamptz,
  ship_claimed_by    text,
  ship_claimed_at    timestamptz,
  ship_confirmed_by  text,
  ship_confirmed_at  timestamptz,
  reverted_by        text,
  reverted_at        timestamptz,
  commits            text[],
  branch             text,
  work_kind          text,
  PRIMARY KEY (repo, number)
);
CREATE INDEX prs_unjudged ON prs (merged_at) WHERE size IS NULL;

-- Everyone's outreach funnel: one row per prospect key per stage (thread-scoped for outreach/reply, company-scoped for
-- meeting/qualified/deal). The ledger row says whose point it was.
CREATE TABLE outreach (
  entry_key       text NOT NULL,
  prospect        text NOT NULL,
  stage           text NOT NULL CHECK (stage IN ('outreach', 'reply', 'meeting', 'qualified', 'deal')),
  status          text NOT NULL CHECK (status IN ('counted', 'pending', 'rejected')),
  occurred_at     timestamptz NOT NULL,
  source          text NOT NULL,
  ref             text,
  title           text,
  note            text,
  reason          text,
  prompt_version  text,
  model           text,
  judge_error     text,
  decided_by      text,
  decided_at      timestamptz,
  PRIMARY KEY (entry_key, stage)
);
CREATE INDEX outreach_prospect_stage ON outreach (prospect, stage);

-- Domains that never score for outreach: customers, investors, vendors.
CREATE TABLE excluded_prospects (
  prospect   text PRIMARY KEY,
  reason     text,
  added_by   text NOT NULL,
  added_at   timestamptz NOT NULL DEFAULT now()
);

-- Every point ever awarded or taken away. Append-only: corrections are new rows, which land in the open week, so a
-- week that has closed never changes. Scores are the sum per week.
CREATE TABLE ledger (
  id          bigserial PRIMARY KEY,
  player      text NOT NULL,
  week        date NOT NULL,
  points      numeric NOT NULL,
  kind        text NOT NULL,
  ref         text NOT NULL,
  note        text,
  event_at    timestamptz NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (kind, ref)
);
CREATE INDEX ledger_week ON ledger (week, player);

-- Every human correction of the judge: the raw material for improving its prompts.
CREATE TABLE judge_feedback (
  id          bigserial PRIMARY KEY,
  kind        text NOT NULL,
  ref         text NOT NULL,
  from_value  text,
  to_value    text NOT NULL,
  reason      text NOT NULL,
  by_email    text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sync_state (
  key         text PRIMARY KEY,
  value       text NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- Signed documents and new customer folders, found automatically. Each is judged once: stage 'deal' or 'qualified'
-- counts for the mailbox owner (player) once per counterparty, 'none' counts nothing.
CREATE TABLE signals (
  ref             text PRIMARY KEY,
  source          text NOT NULL,
  occurred_at     timestamptz NOT NULL,
  sender          text,
  subject         text,
  stage           text CHECK (stage IN ('deal', 'qualified', 'none')),
  counterparty    text,
  reason          text,
  prompt_version  text,
  model           text,
  judge_error     text,
  attempts        integer NOT NULL DEFAULT 0,
  judged_at       timestamptz,
  player          text,
  evidence        jsonb
);

-- One excused week per player per season: that week counts for nothing.
CREATE TABLE excused_weeks (
  player     text NOT NULL,
  season     integer NOT NULL,
  week       date NOT NULL,
  reason     text,
  added_by   text NOT NULL,
  added_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (player, season)
);

-- The judge's verdicts. Rejected and accepted evidence can both be replayed when a season is re-judged.
CREATE TABLE verdicts (
  kind           text NOT NULL,
  ref            text NOT NULL,
  gate_model     text NOT NULL,
  gate_version   text NOT NULL,
  relevant       boolean NOT NULL,
  category       text,
  gate_answers   jsonb NOT NULL,
  score_model    text,
  score_version  text,
  tier           text NOT NULL,
  points         integer NOT NULL,
  rationale      text NOT NULL,
  evidence       jsonb NOT NULL,
  score_pending  boolean NOT NULL DEFAULT false,
  rules_version  text,
  decided_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (kind, ref)
);

-- Short-lived leases fence model calls across workers, passes and app instances.
CREATE TABLE judge_claims (
  kind           text NOT NULL,
  ref            text NOT NULL,
  claimed_by     text NOT NULL,
  claimed_until  timestamptz NOT NULL,
  PRIMARY KEY (kind, ref)
);

-- Durable processing revisions. Updating one locked row orders revisions by commit, not sequence allocation. Triggers
-- are in the SAME transaction as each score or status write.
CREATE TABLE processing_head (
  id                integer PRIMARY KEY CHECK (id = 1),
  board_version     bigint NOT NULL DEFAULT 0,
  activity_version  bigint NOT NULL DEFAULT 0,
  published_version bigint NOT NULL DEFAULT -1,
  clock_key         text,
  lease_owner       text,
  lease_until       timestamptz,
  updated_at        timestamptz NOT NULL DEFAULT now()
);
INSERT INTO processing_head (id) VALUES (1);

-- Source work requested by connectors, webhooks and timers (one row per source key; requests coalesce).
CREATE TABLE processing_jobs (
  key          text PRIMARY KEY,
  payload      jsonb NOT NULL,
  requested    bigint NOT NULL DEFAULT 1,
  completed    bigint NOT NULL DEFAULT 0,
  lease_owner  text,
  lease_until  timestamptz,
  attempts     integer NOT NULL DEFAULT 0,
  retry_at     timestamptz NOT NULL DEFAULT now(),
  last_error   text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX processing_jobs_due ON processing_jobs (retry_at) WHERE requested > completed;

-- Known outreach candidates outlive source windows and concurrent source-specific jobs.
CREATE TABLE outreach_candidates (
  source       text NOT NULL,
  ref          text NOT NULL,
  prospect     text NOT NULL,
  stage        text NOT NULL,
  occurred_at  timestamptz NOT NULL,
  payload      jsonb NOT NULL,
  state        text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'ready', 'irrelevant')),
  settled      boolean NOT NULL DEFAULT false,
  delayed      boolean NOT NULL DEFAULT false,
  updated_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (source, ref)
);
CREATE INDEX outreach_candidates_order ON outreach_candidates (prospect, stage, occurred_at);

CREATE TABLE processing_receipts (
  id           text PRIMARY KEY,
  received_at  timestamptz NOT NULL DEFAULT now()
);

CREATE FUNCTION processing_changed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW IS NOT DISTINCT FROM OLD THEN RETURN NULL; END IF;
  UPDATE processing_head SET
    board_version = board_version + CASE WHEN TG_ARGV[0] = 'board' THEN 1 ELSE 0 END,
    activity_version = activity_version + 1, updated_at = now() WHERE id = 1;
  RETURN NULL;
END $$;
-- Row triggers skip unchanged upserts and cover transaction-scoped stores.
CREATE TRIGGER processing_ledger AFTER INSERT ON ledger FOR EACH ROW EXECUTE FUNCTION processing_changed('board');
CREATE TRIGGER processing_prs AFTER INSERT OR UPDATE ON prs FOR EACH ROW EXECUTE FUNCTION processing_changed('board');
CREATE TRIGGER processing_outreach AFTER INSERT OR UPDATE ON outreach FOR EACH ROW EXECUTE FUNCTION processing_changed('board');
CREATE TRIGGER processing_goals AFTER INSERT OR UPDATE OR DELETE ON goals FOR EACH ROW EXECUTE FUNCTION processing_changed('board');
CREATE TRIGGER processing_excuses AFTER INSERT OR UPDATE OR DELETE ON excused_weeks FOR EACH ROW EXECUTE FUNCTION processing_changed('board');
CREATE TRIGGER processing_players AFTER INSERT OR UPDATE OR DELETE ON players FOR EACH ROW EXECUTE FUNCTION processing_changed('board');
CREATE TRIGGER processing_seasons AFTER INSERT OR UPDATE OR DELETE ON seasons FOR EACH ROW EXECUTE FUNCTION processing_changed('board');
CREATE TRIGGER processing_signals AFTER INSERT OR UPDATE ON signals FOR EACH ROW EXECUTE FUNCTION processing_changed('activity');
CREATE TRIGGER processing_verdicts AFTER INSERT OR UPDATE ON verdicts FOR EACH ROW EXECUTE FUNCTION processing_changed('activity');
CREATE TRIGGER processing_claims AFTER INSERT OR UPDATE OR DELETE ON judge_claims FOR EACH ROW EXECUTE FUNCTION processing_changed('activity');
CREATE TRIGGER processing_candidates AFTER INSERT OR UPDATE ON outreach_candidates FOR EACH ROW EXECUTE FUNCTION processing_changed('activity');
CREATE TRIGGER processing_jobs AFTER INSERT OR UPDATE ON processing_jobs FOR EACH ROW EXECUTE FUNCTION processing_changed('activity');
