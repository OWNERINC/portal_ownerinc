-- Optional companion row, inserted in the confirmation transaction. No backfill.
CREATE TABLE IF NOT EXISTS reminder_email_presets (
  reminder_id UUID PRIMARY KEY REFERENCES reminders(id) ON DELETE CASCADE,
  version SMALLINT NOT NULL CHECK (version = 1),
  model TEXT NOT NULL CHECK (model IN ('plain','announcement','opportunities','deadline')),
  action_time VARCHAR(16),
  destination TEXT NOT NULL,
  CHECK ((model = 'deadline') = (action_time IS NOT NULL))
);
