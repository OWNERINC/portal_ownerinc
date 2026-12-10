-- NULL scheduled_at is the existing monthly schedule; no backfill of history.
ALTER TABLE reminders
  ALTER COLUMN trigger_day DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS scheduled_at timestamptz,
  ADD COLUMN IF NOT EXISTS once_state text,
  ADD COLUMN IF NOT EXISTS once_snapshot jsonb,
  ADD COLUMN IF NOT EXISTS request_key uuid,
  ADD COLUMN IF NOT EXISTS request_hash text,
  DROP CONSTRAINT IF EXISTS reminders_schedule_check;
CREATE UNIQUE INDEX IF NOT EXISTS reminders_once_request ON reminders(created_by,request_key)
  WHERE request_key IS NOT NULL;
ALTER TABLE reminders
  ADD CONSTRAINT reminders_schedule_check CHECK (
    (scheduled_at IS NULL AND trigger_day IS NOT NULL AND once_state IS NULL
      AND once_snapshot IS NULL AND request_key IS NULL AND request_hash IS NULL)
    OR (scheduled_at IS NOT NULL AND trigger_day IS NULL AND channel = 'email'
      AND once_state IS NOT NULL AND once_state IN ('pending','processing','completed','cancelled')
      AND active = (once_state <> 'cancelled')
      AND request_key IS NOT NULL AND request_hash IS NOT NULL
      AND jsonb_typeof(target_users) = 'array'
      AND once_snapshot IS NOT NULL AND jsonb_typeof(once_snapshot) = 'object')
  );
CREATE INDEX IF NOT EXISTS reminders_once_due ON reminders(scheduled_at, id)
  WHERE once_state IN ('pending','processing');
ALTER TABLE notifications_log DROP CONSTRAINT notifications_log_attempt_count_check;
ALTER TABLE notifications_log ADD CONSTRAINT notifications_log_attempt_count_check
  CHECK (attempt_count BETWEEN 1 AND 3 OR (attempt_count = 0 AND status IN ('pending','skipped')));
