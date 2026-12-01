-- Transition tables preserve the old no-op semantics (including empty upsert
-- branches) without taking the singleton head lock once per affected row.
CREATE OR REPLACE FUNCTION processing_changed() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  -- ON CONFLICT can run both AFTER UPDATE and AFTER INSERT for one statement.
  -- Its BEFORE INSERT opens a transaction-local marker; AFTER INSERT closes it.
  marker text := 'ranked.upsert_' || TG_RELID || '_' || pg_trigger_depth();
  phase text;
BEGIN
  IF TG_WHEN = 'BEFORE' THEN
    PERFORM set_config(marker, 'open', true);
    RETURN NULL;
  END IF;
  IF TG_OP = 'INSERT' THEN
    phase := current_setting(marker, true);
    IF phase IN ('published', 'open') THEN PERFORM set_config(marker, '', true); END IF;
    IF phase = 'published' THEN RETURN NULL; END IF;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NOT EXISTS (SELECT * FROM changed EXCEPT ALL SELECT * FROM prior) THEN RETURN NULL; END IF;
    IF current_setting(marker, true) = 'open' THEN PERFORM set_config(marker, 'published', true); END IF;
  ELSE
    IF NOT EXISTS (SELECT FROM changed) THEN RETURN NULL; END IF;
  END IF;
  UPDATE processing_head SET
    board_version = board_version + CASE WHEN TG_ARGV[0] = 'board' THEN 1 ELSE 0 END,
    activity_version = activity_version + 1, updated_at = now() WHERE id = 1;
  RETURN NULL;
END $$;

-- PostgreSQL requires one event per trigger when using transition tables.
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('ledger','ledger','board',false,false),
    ('prs','prs','board',true,false),
    ('outreach','outreach','board',true,false),
    ('goals','goals','board',true,true),
    ('excuses','excused_weeks','board',true,true),
    ('players','players','board',true,true),
    ('seasons','seasons','board',true,true),
    ('signals','signals','activity',true,false),
    ('verdicts','verdicts','activity',true,false),
    ('claims','judge_claims','activity',true,true),
    ('candidates','outreach_candidates','activity',true,false),
    ('jobs','processing_jobs','activity',true,false)
  ) AS triggers(suffix, tbl, kind, updates, deletes)
  LOOP
    EXECUTE format('DROP TRIGGER processing_%s ON %I', r.suffix, r.tbl);
    IF r.updates THEN
      EXECUTE format('CREATE TRIGGER processing_%s_begin BEFORE INSERT ON %I FOR EACH STATEMENT EXECUTE FUNCTION processing_changed()', r.suffix, r.tbl);
    END IF;
    EXECUTE format('CREATE TRIGGER processing_%s_ins AFTER INSERT ON %I REFERENCING NEW TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION processing_changed(%L)', r.suffix, r.tbl, r.kind);
    IF r.updates THEN
      EXECUTE format('CREATE TRIGGER processing_%s_upd AFTER UPDATE ON %I REFERENCING OLD TABLE AS prior NEW TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION processing_changed(%L)', r.suffix, r.tbl, r.kind);
    END IF;
    IF r.deletes THEN
      EXECUTE format('CREATE TRIGGER processing_%s_del AFTER DELETE ON %I REFERENCING OLD TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION processing_changed(%L)', r.suffix, r.tbl, r.kind);
    END IF;
  END LOOP;
END $$;
