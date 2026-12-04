-- Outreach read from mail is filed under its channel, 'email', not under the Gmail adapter that read it.
UPDATE outreach_candidates SET source = 'email', payload = jsonb_set(payload, '{source}', '"email"') WHERE source = 'gmail';
UPDATE outreach SET source = 'email' WHERE source = 'gmail';
UPDATE verdicts v SET ref = 'email:' || substr(v.ref, 7), evidence = CASE WHEN v.evidence ? 'source' THEN jsonb_set(v.evidence, '{source}', '"email"') ELSE v.evidence END
  WHERE v.kind = 'outreach' AND v.ref LIKE 'gmail:%'
    AND NOT EXISTS (SELECT 1 FROM verdicts w WHERE w.kind = 'outreach' AND w.ref = 'email:' || substr(v.ref, 7));
