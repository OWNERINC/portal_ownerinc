-- Portal Ownerinc - schema for new PostgreSQL databases.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE IF NOT EXISTS schema_migrations (
  version     TEXT        PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS job_titles (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  name       TEXT        NOT NULL,
  active     BOOLEAN     NOT NULL DEFAULT TRUE,
  page_access JSONB      NOT NULL DEFAULT '{"autocard":false,"posCards":false}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT job_titles_name_check CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  CONSTRAINT job_titles_page_access_check CHECK (
    jsonb_typeof(page_access) = 'object'
    AND jsonb_typeof(page_access->'autocard') = 'boolean'
    AND jsonb_typeof(page_access->'posCards') = 'boolean'
  ),
  CONSTRAINT job_titles_name_no_legacy_rh_check CHECK (
    name !~* '(^|[^[:alnum:]_])RH([^[:alnum:]_]|$)'
  ),
  CONSTRAINT job_titles_name_unique UNIQUE (name)
);

CREATE UNIQUE INDEX IF NOT EXISTS job_titles_name_lower_unique ON job_titles (btrim(lower(name)));

CREATE TABLE IF NOT EXISTS users (
  uid            TEXT        PRIMARY KEY,
  email          TEXT        NOT NULL,
  name           TEXT        NOT NULL DEFAULT '',
  bio            TEXT        NOT NULL DEFAULT '',
  phone          TEXT        NOT NULL DEFAULT '',
  linkedin_url   TEXT        NOT NULL DEFAULT '',
  photo_url      TEXT        NOT NULL DEFAULT '',
  photo_crop     JSONB       NOT NULL DEFAULT '{"x":0.5,"y":0.5,"zoom":1}'::jsonb,
  role           TEXT        NOT NULL DEFAULT 'viewer' CHECK (role IN ('viewer', 'admin')),
  contract_type  TEXT        NOT NULL DEFAULT 'clt' CHECK (contract_type IN ('clt', 'pj')),
  is_pj          BOOLEAN     NOT NULL DEFAULT FALSE,
  pj_due_day     INTEGER     CHECK (pj_due_day BETWEEN 1 AND 31),
  job_title_id   UUID        REFERENCES job_titles(id) ON DELETE RESTRICT,
  permissions    JSONB       NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(permissions) = 'object'),
  firebase_enable_pending BOOLEAN NOT NULL DEFAULT FALSE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT users_contract_consistency CHECK (
    (contract_type = 'pj' AND is_pj IS TRUE AND pj_due_day BETWEEN 1 AND 31)
    OR (contract_type = 'clt' AND is_pj IS FALSE AND pj_due_day IS NULL)
  ),
  CONSTRAINT users_linkedin_url_check CHECK (linkedin_url = '' OR linkedin_url ~ '^https?://'),
  CONSTRAINT users_photo_crop_check CHECK (
    jsonb_typeof(photo_crop) = 'object'
    AND jsonb_typeof(photo_crop->'x') = 'number'
    AND jsonb_typeof(photo_crop->'y') = 'number'
    AND jsonb_typeof(photo_crop->'zoom') = 'number'
    AND jsonb_path_exists(photo_crop, '$ ? (@.x >= 0 && @.x <= 1 && @.y >= 0 && @.y <= 1 && @.zoom >= 1 && @.zoom <= 3)')
  )
);

CREATE INDEX IF NOT EXISTS users_job_title_id_idx ON users (job_title_id);
CREATE INDEX IF NOT EXISTS users_firebase_enable_pending_idx
  ON users (created_at) WHERE firebase_enable_pending = TRUE;

CREATE TABLE IF NOT EXISTS ethics_acceptances (
  user_uid       TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  term_version   TEXT NOT NULL CHECK (char_length(btrim(term_version)) BETWEEN 1 AND 120),
  content_sha256 TEXT NOT NULL CHECK (content_sha256 ~ '^[0-9a-f]{64}$'),
  is_mock        BOOLEAN NOT NULL,
  accepted_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_uid, term_version, content_sha256)
);

CREATE TABLE IF NOT EXISTS pending_registrations (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firebase_uid      TEXT NOT NULL UNIQUE,
  email             TEXT NOT NULL CHECK (email = lower(email) AND char_length(email) BETWEEN 3 AND 254),
  name              TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 120),
  status            TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_at       TIMESTAMPTZ,
  reviewed_by       TEXT REFERENCES users(uid) ON DELETE SET NULL,
  rejection_reason  TEXT CHECK (rejection_reason IS NULL OR char_length(rejection_reason) <= 500),
  firebase_cleanup_pending BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE UNIQUE INDEX IF NOT EXISTS pending_registrations_pending_email_unique
  ON pending_registrations (lower(email)) WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS pending_registrations_status_created_idx
  ON pending_registrations (status, created_at DESC);
CREATE INDEX IF NOT EXISTS pending_registrations_cleanup_idx
  ON pending_registrations (firebase_cleanup_pending, created_at);

CREATE TABLE IF NOT EXISTS firebase_cleanup_queue (
  firebase_uid    TEXT PRIMARY KEY CHECK (btrim(firebase_uid) <> ''),
  reason          TEXT NOT NULL DEFAULT 'compensation' CHECK (char_length(btrim(reason)) BETWEEN 1 AND 120),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_attempt_at TIMESTAMPTZ,
  attempts        INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error      TEXT
);

CREATE INDEX IF NOT EXISTS firebase_cleanup_queue_attempt_idx
  ON firebase_cleanup_queue (last_attempt_at NULLS FIRST, created_at);

CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique ON users (lower(email));

CREATE TABLE IF NOT EXISTS autocard_media (
  id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  storage_key  TEXT        NOT NULL UNIQUE,
  content_type TEXT        NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp')),
  byte_size    INTEGER     NOT NULL CHECK (byte_size BETWEEN 1 AND 3145728),
  created_by   TEXT        REFERENCES users(uid) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT autocard_media_storage_key_check CHECK (storage_key ~ '^autocard-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$')
);

CREATE TABLE IF NOT EXISTS autocard_cards (
  id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  name         TEXT        NOT NULL,
  template     TEXT        NOT NULL CHECK (template IN ('comunicado', 'vaga', 'aniversariante', 'novo_funcionario')),
  "values"    JSONB       NOT NULL CHECK (jsonb_typeof("values") = 'object'),
  icon         TEXT,
  illustration TEXT,
  mode         TEXT        NOT NULL DEFAULT 'light' CHECK (mode IN ('light', 'dark', 'beige')),
  variant      TEXT        NOT NULL DEFAULT 'editorial' CHECK (variant IN ('editorial', 'noir', 'beige')),
  media_size   TEXT        NOT NULL DEFAULT 'medium' CHECK (media_size IN ('small', 'medium', 'large')),
  media_id     UUID        REFERENCES autocard_media(id) ON DELETE SET NULL,
  media_crop   JSONB       NOT NULL DEFAULT '{"x":0.5,"y":0.5,"zoom":1}'::jsonb,
  created_by   TEXT        REFERENCES users(uid) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT autocard_cards_name_check CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  CONSTRAINT autocard_cards_icon_check CHECK (icon IS NULL OR (char_length(icon) BETWEEN 1 AND 80 AND icon ~ '^[a-z0-9]+(-[a-z0-9]+)*$')),
  CONSTRAINT autocard_cards_illustration_check CHECK (illustration IS NULL OR (char_length(illustration) BETWEEN 1 AND 80 AND illustration ~ '^[a-z0-9]+(-[a-z0-9]+)*$')),
  CONSTRAINT autocard_cards_media_crop_check CHECK (
    jsonb_typeof(media_crop) = 'object'
    AND jsonb_typeof(media_crop->'x') = 'number'
    AND jsonb_typeof(media_crop->'y') = 'number'
    AND jsonb_typeof(media_crop->'zoom') = 'number'
    AND jsonb_path_exists(media_crop, '$ ? (@.x >= 0 && @.x <= 1 && @.y >= 0 && @.y <= 1 && @.zoom >= 1 && @.zoom <= 3)')
  )
);

CREATE INDEX IF NOT EXISTS autocard_cards_updated_idx ON autocard_cards (updated_at DESC);
CREATE INDEX IF NOT EXISTS autocard_cards_template_idx ON autocard_cards (template, updated_at DESC);

CREATE TABLE IF NOT EXISTS pos_card_media (
  id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  storage_key  TEXT        NOT NULL UNIQUE,
  content_type TEXT        NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp')),
  byte_size    INTEGER     NOT NULL CHECK (byte_size BETWEEN 1 AND 3145728),
  created_by   TEXT        REFERENCES users(uid) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT pos_card_media_storage_key_check CHECK (storage_key ~ '^pos-card-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$')
);

CREATE TABLE IF NOT EXISTS pos_cards (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  name       TEXT        NOT NULL,
  template   TEXT        NOT NULL CHECK (template IN ('convite_owntime', 'convite_owner')),
  "values"  JSONB       NOT NULL CHECK (jsonb_typeof("values") = 'object'),
  media_id   UUID        REFERENCES pos_card_media(id) ON DELETE SET NULL,
  created_by TEXT        REFERENCES users(uid) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT pos_cards_name_check CHECK (char_length(btrim(name)) BETWEEN 1 AND 120)
);

CREATE INDEX IF NOT EXISTS pos_cards_updated_idx ON pos_cards (updated_at DESC);
CREATE INDEX IF NOT EXISTS pos_cards_template_idx ON pos_cards (template, updated_at DESC);

CREATE TABLE IF NOT EXISTS knowledge_base (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  title       TEXT        NOT NULL,
  category    TEXT        NOT NULL DEFAULT '',
  content     TEXT        NOT NULL DEFAULT '',
  document    JSONB,
  created_by  TEXT        REFERENCES users(uid) ON DELETE SET NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT knowledge_document_check CHECK (
    document IS NULL OR ((
      document = '{"kind":"ethics"}'::jsonb
      OR (
        jsonb_typeof(document) = 'object'
        AND document->>'kind' = 'pdf'
        AND jsonb_typeof(document->'key') = 'string'
        AND document->>'key' ~ '^[a-f0-9]{64}$'
        AND (document - 'kind' - 'key') = '{}'::jsonb
      )
    ) IS TRUE)
  ),
  CONSTRAINT knowledge_base_content_lengths CHECK (
    char_length(title) <= 200 AND char_length(category) <= 100 AND char_length(content) <= 50000
  )
);

CREATE TABLE IF NOT EXISTS reminders (
  id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  title         TEXT        NOT NULL,
  description   TEXT        NOT NULL DEFAULT '',
  trigger_day   INTEGER     CHECK (trigger_day BETWEEN 1 AND 31),
  scheduled_at  TIMESTAMPTZ,
  once_state    TEXT,
  once_snapshot JSONB,
  request_key   UUID,
  request_hash  TEXT,
  target_users  JSONB       NOT NULL DEFAULT '"all"' CHECK (
    target_users IN ('"all"'::jsonb, '"pj"'::jsonb, '"clt"'::jsonb)
    OR (jsonb_typeof(target_users) = 'array' AND NOT jsonb_path_exists(target_users, '$[*] ? (@.type() != "string")'))
  ),
  channel       TEXT        NOT NULL DEFAULT 'email' CHECK (channel IN ('email', 'whatsapp', 'both')),
  active        BOOLEAN     NOT NULL DEFAULT TRUE,
  created_by    TEXT        REFERENCES users(uid) ON DELETE SET NULL,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  once_email_preset JSONB,
  CONSTRAINT reminders_content_lengths CHECK (
    char_length(title) <= 200 AND char_length(description) <= 5000
  ),
  CONSTRAINT reminders_email_preset_check CHECK (
    once_email_preset IS NULL OR (scheduled_at IS NOT NULL
      AND jsonb_typeof(once_email_preset) = 'object'
      AND once_email_preset->'version' = '1'::jsonb
      AND once_email_preset->>'model' IN ('plain','announcement','opportunities','deadline')
      AND jsonb_typeof(once_email_preset->'destination') = 'string'
      AND CASE WHEN once_email_preset->>'model' = 'deadline'
        THEN jsonb_typeof(once_email_preset->'action_time') = 'string'
          AND length(once_email_preset->>'action_time') = 16
        ELSE once_email_preset->'action_time' = 'null'::jsonb END) IS TRUE
  ),
  CONSTRAINT reminders_schedule_check CHECK (
    (scheduled_at IS NULL AND trigger_day IS NOT NULL AND once_state IS NULL
      AND once_snapshot IS NULL AND request_key IS NULL AND request_hash IS NULL)
    OR (scheduled_at IS NOT NULL AND trigger_day IS NULL AND channel = 'email'
      AND once_state IS NOT NULL AND once_state IN ('pending','processing','completed','cancelled')
      AND active = (once_state <> 'cancelled')
      AND request_key IS NOT NULL AND request_hash IS NOT NULL
      AND jsonb_typeof(target_users) = 'array'
      AND once_snapshot IS NOT NULL AND jsonb_typeof(once_snapshot) = 'object')
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS reminders_once_request ON reminders(created_by,request_key)
  WHERE request_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS reminders_once_due ON reminders(scheduled_at,id)
  WHERE once_state IN ('pending','processing');

CREATE TABLE IF NOT EXISTS academy (
  id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  title        TEXT        NOT NULL,
  category     TEXT        NOT NULL DEFAULT '',
  description  TEXT        NOT NULL DEFAULT '',
  url          TEXT        CHECK (url ~ '^https?://'),
  delivery_mode TEXT NOT NULL DEFAULT 'external' CHECK (delivery_mode IN ('external', 'internal')),
  audience TEXT NOT NULL DEFAULT 'all' CHECK (audience IN ('all', 'job_titles')),
  learning_group TEXT NOT NULL DEFAULT 'initial' CHECK (learning_group IN ('initial', 'role')),
  icon_key TEXT NOT NULL DEFAULT 'icon-01'
    CHECK (icon_key IN ('icon-01','icon-02','icon-03','icon-04','icon-05','icon-06')),
  instructor_name TEXT NOT NULL DEFAULT '' CHECK (char_length(instructor_name) <= 120),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "order"      INTEGER     NOT NULL DEFAULT 0,
  active       BOOLEAN     NOT NULL DEFAULT TRUE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT academy_delivery_url_check CHECK (
    (delivery_mode='external' AND url IS NOT NULL AND url ~ '^https?://')
    OR (delivery_mode='internal' AND url IS NULL)
  ),
  CONSTRAINT academy_content_lengths CHECK (
    char_length(title) <= 200 AND char_length(category) <= 100
    AND char_length(description) <= 5000 AND char_length(url) <= 2048
    AND "order" BETWEEN -100000 AND 100000
  )
);

CREATE TABLE IF NOT EXISTS academy_course_job_titles (
  course_id UUID NOT NULL REFERENCES academy(id) ON DELETE CASCADE,
  job_title_id UUID NOT NULL REFERENCES job_titles(id) ON DELETE RESTRICT,
  PRIMARY KEY (course_id, job_title_id)
);
CREATE INDEX IF NOT EXISTS academy_course_job_titles_job_idx
  ON academy_course_job_titles(job_title_id, course_id);

CREATE TABLE IF NOT EXISTS academy_modules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id UUID NOT NULL REFERENCES academy(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 200),
  "order" INTEGER NOT NULL DEFAULT 0 CHECK ("order" BETWEEN -100000 AND 100000),
  active BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS academy_modules_course_idx ON academy_modules(course_id, "order", id);

CREATE TABLE IF NOT EXISTS academy_lessons (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  module_id UUID NOT NULL REFERENCES academy_modules(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 200),
  description TEXT NOT NULL DEFAULT '' CHECK (char_length(description)<=5000),
  "order" INTEGER NOT NULL DEFAULT 0 CHECK ("order" BETWEEN -100000 AND 100000),
  active BOOLEAN NOT NULL DEFAULT FALSE,
  media_type TEXT NOT NULL CHECK (media_type IN ('youtube','file')),
  youtube_video_id TEXT,
  media_url TEXT,
  media_version INTEGER NOT NULL DEFAULT 1 CHECK (media_version>0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT academy_lesson_media_check CHECK (
    (media_type='youtube' AND youtube_video_id IS NOT NULL
      AND youtube_video_id ~ '^[A-Za-z0-9_-]{11}$' AND media_url IS NULL)
    OR (media_type='file' AND youtube_video_id IS NULL AND media_url IS NOT NULL
      AND media_url ~ '^https://' AND char_length(media_url)<=2048)
  )
);
CREATE INDEX IF NOT EXISTS academy_lessons_module_idx ON academy_lessons(module_id, "order", id);

CREATE TABLE IF NOT EXISTS academy_lesson_progress (
  user_uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  lesson_id UUID NOT NULL REFERENCES academy_lessons(id) ON DELETE CASCADE,
  media_version INTEGER NOT NULL CHECK (media_version>0),
  position_seconds INTEGER NOT NULL DEFAULT 0 CHECK (position_seconds BETWEEN 0 AND 86400),
  completed BOOLEAN NOT NULL DEFAULT FALSE,
  completed_at TIMESTAMPTZ,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version>0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_uid, lesson_id, media_version),
  CHECK ((completed AND completed_at IS NOT NULL)
    OR (NOT completed AND completed_at IS NULL))
);
CREATE INDEX IF NOT EXISTS academy_progress_recent_idx ON academy_lesson_progress(user_uid, updated_at DESC);

CREATE TABLE IF NOT EXISTS benefits (
  id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  company       TEXT        NOT NULL,
  category      TEXT        NOT NULL DEFAULT '',
  description   TEXT        NOT NULL DEFAULT '',
  instructions  TEXT        NOT NULL DEFAULT '',
  "order"       INTEGER     NOT NULL DEFAULT 0,
  active        BOOLEAN     NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT benefits_content_lengths CHECK (
    char_length(company) <= 200 AND char_length(category) <= 100
    AND char_length(description) <= 5000 AND char_length(instructions) <= 10000
    AND "order" BETWEEN -100000 AND 100000
  )
);

CREATE TABLE IF NOT EXISTS notifications_log (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  reminder_id     UUID        REFERENCES reminders(id) ON DELETE SET NULL,
  user_uid        TEXT        REFERENCES users(uid) ON DELETE SET NULL,
  scheduled_date  DATE        NOT NULL,
  channel         TEXT        NOT NULL CHECK (channel IN ('email', 'whatsapp')),
  status          TEXT        NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sending', 'sent', 'failed', 'skipped')),
  attempt_count   INTEGER     NOT NULL DEFAULT 1 CONSTRAINT notifications_log_attempt_count_check CHECK (
    attempt_count BETWEEN 1 AND 3 OR (attempt_count = 0 AND status IN ('pending','skipped'))
  ),
  claimed_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  sent_at         TIMESTAMPTZ,
  finished_at     TIMESTAMPTZ,
  last_error      TEXT CHECK (last_error IS NULL OR char_length(last_error) <= 1000),
  CONSTRAINT notifications_log_occurrence_key UNIQUE (reminder_id, user_uid, scheduled_date, channel)
);

CREATE TABLE IF NOT EXISTS audit_log (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_uid   TEXT        REFERENCES users(uid) ON DELETE SET NULL,
  action      TEXT        NOT NULL,
  target_type TEXT        NOT NULL,
  target_id   TEXT,
  request_id  TEXT,
  details     JSONB       NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(details) = 'object'),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS cron_status (
  name                TEXT        PRIMARY KEY,
  heartbeat_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_started_at     TIMESTAMPTZ,
  last_finished_at    TIMESTAMPTZ,
  last_success_at     TIMESTAMPTZ,
  last_scheduled_date DATE,
  duration_ms         INTEGER     CHECK (duration_ms >= 0),
  attempted_count     INTEGER     NOT NULL DEFAULT 0 CHECK (attempted_count >= 0),
  sent_count          INTEGER     NOT NULL DEFAULT 0 CHECK (sent_count >= 0),
  failed_count        INTEGER     NOT NULL DEFAULT 0 CHECK (failed_count >= 0),
  skipped_count       INTEGER     NOT NULL DEFAULT 0 CHECK (skipped_count >= 0),
  last_error          TEXT CHECK (last_error IS NULL OR char_length(last_error) <= 1000),
  alert_signature     TEXT CHECK (alert_signature IS NULL OR char_length(alert_signature) <= 200),
  alert_sent_at       TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS user_import_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), created_by TEXT REFERENCES users(uid) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'processing', 'completed')),
  total_count INTEGER NOT NULL CHECK (total_count BETWEEN 1 AND 500), ready_count INTEGER NOT NULL CHECK (ready_count BETWEEN 0 AND 500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), started_at TIMESTAMPTZ, finished_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '30 days'
);
CREATE TABLE IF NOT EXISTS user_import_rows (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), job_id UUID NOT NULL REFERENCES user_import_jobs(id) ON DELETE CASCADE,
  row_number INTEGER NOT NULL CHECK (row_number >= 2), name TEXT NOT NULL, email TEXT NOT NULL, firebase_uid TEXT,
  job_title TEXT NOT NULL,
  contract_type TEXT NOT NULL, pj_due_day TEXT, phone TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'invited', 'failed', 'invalid', 'duplicate')), attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count BETWEEN 0 AND 3),
  last_error TEXT CHECK (last_error IS NULL OR char_length(last_error) <= 1000), invited_at TIMESTAMPTZ, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT user_import_rows_job_row_unique UNIQUE (job_id, row_number),
  validation_errors JSONB NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(validation_errors) = 'array'),
  CONSTRAINT user_import_rows_firebase_uid_check CHECK (firebase_uid IS NULL OR btrim(firebase_uid) <> '')
);
CREATE INDEX IF NOT EXISTS user_import_jobs_pending_idx ON user_import_jobs (status, created_at);
CREATE INDEX IF NOT EXISTS user_import_jobs_expiry_idx ON user_import_jobs (expires_at);
CREATE INDEX IF NOT EXISTS user_import_rows_work_idx ON user_import_rows (job_id, status, attempt_count);

CREATE TABLE IF NOT EXISTS solides_employee_links (
  user_uid             TEXT        PRIMARY KEY REFERENCES users(uid) ON DELETE CASCADE,
  employee_id          BIGINT      NOT NULL CHECK (employee_id > 0),
  external_id          TEXT,
  employer_scope       TEXT        NOT NULL DEFAULT 'default',
  status               TEXT        NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'disabled', 'conflict')),
  matched_by           TEXT        NOT NULL DEFAULT 'manual' CHECK (matched_by IN ('manual', 'external_id')),
  verified_by          TEXT        REFERENCES users(uid) ON DELETE SET NULL,
  verified_at          TIMESTAMPTZ,
  last_seen_at         TIMESTAMPTZ,
  upstream_updated_at  TIMESTAMPTZ,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT solides_employee_links_lengths CHECK (
    (external_id IS NULL OR char_length(external_id) BETWEEN 1 AND 200)
    AND char_length(employer_scope) BETWEEN 1 AND 100
  ),
  CONSTRAINT solides_employee_links_verification CHECK (
    status <> 'verified' OR verified_at IS NOT NULL
  ),
  CONSTRAINT solides_employee_links_scope_check CHECK (employer_scope = 'default'),
  CONSTRAINT solides_employee_links_employee_unique UNIQUE (employee_id)
);

CREATE INDEX IF NOT EXISTS notifications_log_history_idx
  ON notifications_log (scheduled_date DESC, claimed_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS solides_employee_links_external_unique
  ON solides_employee_links (employer_scope, external_id)
  WHERE external_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS solides_employee_links_status_idx
  ON solides_employee_links (status, updated_at DESC);

-- Pages includes 042 identity/v3 shape; typed media is expanded by pending 041.
-- 040 (runtime grants), 041 and 042 remain pending and run in order after
-- historical bootstrap migrations. Do not mark them applied in this ledger.
CREATE TABLE IF NOT EXISTS pages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  author_uid TEXT REFERENCES users(uid) ON DELETE SET NULL,
  version INTEGER NOT NULL DEFAULT 0 CHECK (version >= 0),
  draft_revision_id UUID,
  published_revision_id UUID,
  published_at TIMESTAMPTZ,
  published_by TEXT REFERENCES users(uid) ON DELETE SET NULL,
  archived_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  slug TEXT,
  CONSTRAINT pages_slug_check CHECK (
    slug IS NULL OR (length(slug) BETWEEN 1 AND 120 AND slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
  ),
  CONSTRAINT pages_publication_check CHECK ((published_revision_id IS NULL) = (published_at IS NULL)),
  CONSTRAINT pages_archive_check CHECK (archived_at IS NULL OR published_revision_id IS NULL)
);
CREATE TABLE IF NOT EXISTS page_revisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  page_id UUID NOT NULL REFERENCES pages(id) ON DELETE RESTRICT,
  schema_version INTEGER NOT NULL CHECK (schema_version IN (1,2,3)),
  title TEXT NOT NULL CHECK (length(title) <= 200),
  document JSONB NOT NULL CHECK (jsonb_typeof(document) = 'object'),
  audience TEXT NOT NULL DEFAULT 'job_titles' CHECK (audience = 'job_titles'),
  created_by TEXT REFERENCES users(uid) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(page_id, id)
);
CREATE TABLE IF NOT EXISTS page_revision_job_titles (
  revision_id UUID NOT NULL REFERENCES page_revisions(id) ON DELETE RESTRICT,
  job_title_id UUID NOT NULL REFERENCES job_titles(id) ON DELETE RESTRICT,
  PRIMARY KEY(revision_id, job_title_id)
);
CREATE TABLE IF NOT EXISTS page_media (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  page_id UUID NOT NULL REFERENCES pages(id) ON DELETE RESTRICT,
  uploaded_by TEXT REFERENCES users(uid) ON DELETE SET NULL,
  storage_key TEXT NOT NULL UNIQUE CHECK (storage_key ~ '^pages-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$'),
  mime_type TEXT NOT NULL CHECK (mime_type = 'image/webp'),
  byte_size INTEGER NOT NULL CHECK (byte_size > 0 AND byte_size <= 5242880),
  width INTEGER NOT NULL CHECK (width > 0 AND width <= 2400),
  height INTEGER NOT NULL CHECK (height > 0 AND height <= 2400),
  sha256 TEXT NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(page_id, id)
);
CREATE TABLE IF NOT EXISTS page_revision_media (
  page_id UUID NOT NULL,
  revision_id UUID NOT NULL,
  media_id UUID NOT NULL,
  PRIMARY KEY(revision_id, media_id),
  FOREIGN KEY(page_id, revision_id) REFERENCES page_revisions(page_id, id) ON DELETE RESTRICT,
  FOREIGN KEY(page_id, media_id) REFERENCES page_media(page_id, id) ON DELETE RESTRICT
);
CREATE TABLE IF NOT EXISTS page_requests (
  actor_uid TEXT NOT NULL,
  client_mutation_id UUID NOT NULL,
  operation TEXT NOT NULL CHECK (operation IN ('create','draft','publish','archive','restore','media')),
  target_id UUID NOT NULL,
  request_hash TEXT NOT NULL CHECK (request_hash ~ '^[0-9a-f]{64}$'),
  response JSONB NOT NULL CHECK (jsonb_typeof(response) = 'object' AND octet_length(response::text) <= 2048),
  status INTEGER NOT NULL CHECK (status IN (200,201)),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(actor_uid, client_mutation_id)
);
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'pages'::regclass AND conname = 'pages_draft_revision_fk') THEN
    ALTER TABLE pages ADD CONSTRAINT pages_draft_revision_fk FOREIGN KEY(id, draft_revision_id) REFERENCES page_revisions(page_id, id) ON DELETE RESTRICT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'pages'::regclass AND conname = 'pages_published_revision_fk') THEN
    ALTER TABLE pages ADD CONSTRAINT pages_published_revision_fk FOREIGN KEY(id, published_revision_id) REFERENCES page_revisions(page_id, id) ON DELETE RESTRICT;
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS pages_author_idx ON pages(author_uid);
CREATE INDEX IF NOT EXISTS pages_publisher_idx ON pages(published_by);
CREATE INDEX IF NOT EXISTS pages_draft_revision_idx ON pages(draft_revision_id);
CREATE INDEX IF NOT EXISTS pages_published_revision_idx ON pages(published_revision_id);
CREATE INDEX IF NOT EXISTS pages_catalog_idx ON pages(published_at DESC, id) WHERE archived_at IS NULL AND published_revision_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS page_revisions_creator_idx ON page_revisions(created_by);
CREATE INDEX IF NOT EXISTS page_revision_job_titles_job_idx ON page_revision_job_titles(job_title_id, revision_id);
CREATE INDEX IF NOT EXISTS page_media_uploader_idx ON page_media(uploaded_by);
CREATE INDEX IF NOT EXISTS page_revision_media_page_revision_idx ON page_revision_media(page_id, revision_id);
CREATE INDEX IF NOT EXISTS page_revision_media_page_media_idx ON page_revision_media(page_id, media_id);
CREATE INDEX IF NOT EXISTS page_requests_target_idx ON page_requests(target_id);
CREATE UNIQUE INDEX IF NOT EXISTS pages_slug_unique_idx ON pages(slug) WHERE slug IS NOT NULL;

-- The legacy catalog seed is superseded by migration 030 on fresh databases.
-- Migration 033 must remain pending: migration 015 creates CMS tables first,
-- then 033 expands their content type constraint to include Academy lessons.
INSERT INTO schema_migrations (version) VALUES
  ('001_initial_schema'),
  ('002_reliable_notifications'),
  ('003_governance'),
  ('004_operational_hardening'),
  ('005_notification_claim_state'),
  ('006_user_erasure'),
  ('007_solides_employee_links'),
  ('008_solides_link_hardening'),
  ('009_job_titles'),
  ('010_autocard'),
  ('011_cron_alert_state'),
  ('012_autocard_media_crop'),
  ('013_job_title_catalog'),
  ('017_pos_cards'),
  ('018_pos_card_storage_key'),
  ('020_profile_photo_crop'),
  ('021_bulk_user_imports'),
  ('022_bulk_user_import_validation'),
  ('023_pos_owner_cards'),
  ('029_autocard_media_safety'),
  ('031_contract_invariants'),
  ('032_user_import_identity')
ON CONFLICT (version) DO NOTHING;
