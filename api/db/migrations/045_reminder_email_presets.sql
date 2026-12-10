-- Owned entirely by reminders: a pre-045 dump can replace this table without
-- dependencies from objects absent from its TOC. Old rows need no backfill.
ALTER TABLE reminders ADD COLUMN IF NOT EXISTS once_email_preset jsonb;
ALTER TABLE reminders DROP CONSTRAINT IF EXISTS reminders_email_preset_check;
ALTER TABLE reminders ADD CONSTRAINT reminders_email_preset_check CHECK (
  once_email_preset IS NULL OR (scheduled_at IS NOT NULL
    AND jsonb_typeof(once_email_preset) = 'object'
    AND once_email_preset->'version' = '1'::jsonb
    AND once_email_preset->>'model' IN ('plain','announcement','opportunities','deadline')
    AND jsonb_typeof(once_email_preset->'destination') = 'string'
    AND CASE WHEN once_email_preset->>'model' = 'deadline'
      THEN jsonb_typeof(once_email_preset->'action_time') = 'string'
        AND length(once_email_preset->>'action_time') = 16
      ELSE once_email_preset->'action_time' = 'null'::jsonb END) IS TRUE
);
