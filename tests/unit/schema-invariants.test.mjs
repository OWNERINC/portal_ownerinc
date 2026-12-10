import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';
import {
  assertApprovedMigrationCluster, assertEmptyMigrationDatabase,
} from '../../scripts/migration-test-guards.mjs';

test('migrations are numbered, ordered, and tracked by a ledger', async () => {
  const files = (await readdir('api/db/migrations')).filter((file) => file.endsWith('.sql')).sort();
  assert.deepEqual(files, ['001_initial_schema.sql', '002_reliable_notifications.sql', '003_governance.sql', '004_operational_hardening.sql', '005_notification_claim_state.sql', '006_user_erasure.sql', '007_solides_employee_links.sql', '008_solides_link_hardening.sql', '009_job_titles.sql', '010_autocard.sql', '011_cron_alert_state.sql', '012_autocard_media_crop.sql', '013_job_title_catalog.sql', '015_cms_editor.sql', '016_remove_ombudsman.sql', '017_pos_cards.sql', '018_pos_card_storage_key.sql', '019_cms_asset_deletion_state.sql', '020_profile_photo_crop.sql', '021_bulk_user_imports.sql', '022_bulk_user_import_validation.sql', '023_pos_owner_cards.sql', '024_job_title_page_access.sql', '025_pending_registrations.sql', '026_firebase_enable_pending.sql', '027_pending_registration_cleanup.sql', '028_firebase_cleanup_queue.sql', '029_autocard_media_safety.sql', '030_dho_job_title_catalog.sql', '031_contract_invariants.sql', '032_user_import_identity.sql', '033_academy_learning.sql', '034_owner_news_editorial.sql', '035_owner_news_polls.sql', '038_disable_legacy_editorial_writes.sql', '039_ethics_acceptances.sql', '040_pages.sql', '041_pages_media.sql', '042_pages_reference_fidelity.sql', '043_knowledge_documents.sql', '044_one_time_notifications.sql', '045_reminder_email_presets.sql']);

  const runner = await readFile('api/db/migrate.js', 'utf8');
  assert.match(runner, /CREATE TABLE IF NOT EXISTS schema_migrations/);
  assert.match(runner, /pg_advisory_lock/);
  assert.match(runner, /BEGIN/);
  assert.match(runner, /INSERT INTO schema_migrations/);

  const schema = await readFile('api/db/schema.sql', 'utf8');
  const ledger = [...schema.matchAll(/\('([0-9]{3}_[a-z0-9_]+)'\)/g)].map((match) => match[1]);
  for (const migration of ['015_cms_editor', '016_remove_ombudsman', '019_cms_asset_deletion_state', '033_academy_learning', '034_owner_news_editorial', '035_owner_news_polls']) {
    assert.equal(ledger.includes(migration), false, `${migration} must run after the bootstrap schema`);
  }
});

test('Academy schema preserves legacy delivery and API-only learning storage', async () => {
  const [schema, migration, provision, verification, integration, guard] = await Promise.all([
    readFile('api/db/schema.sql', 'utf8'),
    readFile('api/db/migrations/033_academy_learning.sql', 'utf8'),
    readFile('api/db/provision.js', 'utf8'),
    readFile('api/db/verify-migrations.js', 'utf8'),
    readFile('scripts/test-migrations.mjs', 'utf8'),
    readFile('scripts/migration-test-guards.mjs', 'utf8'),
  ]);
  for (const source of [schema, migration]) {
    for (const table of ['academy_course_job_titles', 'academy_modules', 'academy_lessons', 'academy_lesson_progress']) {
      assert.ok(source.includes(`CREATE TABLE IF NOT EXISTS ${table} (`));
      assert.ok(provision.includes(table));
    }
    assert.match(source, /delivery_mode TEXT NOT NULL DEFAULT 'external'/);
    assert.match(source, /audience TEXT NOT NULL DEFAULT 'all'/);
    assert.match(source, /learning_group TEXT NOT NULL DEFAULT 'initial'/);
    assert.match(source, /academy_delivery_url_check CHECK/);
    assert.match(source, /job_title_id UUID NOT NULL REFERENCES job_titles\(id\) ON DELETE RESTRICT/);
    assert.match(source, /user_uid TEXT NOT NULL REFERENCES users\(uid\) ON DELETE CASCADE/);
    assert.match(source, /PRIMARY KEY\s*\(user_uid, lesson_id, media_version\)/);
    assert.match(source, /academy_lesson_media_check CHECK/);
    assert.match(source, /position_seconds BETWEEN 0 AND 86400/);
    assert.match(source, /NOT completed AND completed_at IS NULL/);
  }
  assert.match(migration, /ALTER TABLE academy ALTER COLUMN url DROP NOT NULL/);
  assert.match(migration, /ALTER TABLE cms_documents ADD CONSTRAINT cms_documents_content_type_check CHECK/);
  assert.match(migration, /'academy_lesson'/);
  assert.doesNotMatch(schema, /CREATE TABLE IF NOT EXISTS cms_documents/);
  const tablesStart = 'CREATE TABLE IF NOT EXISTS academy_course_job_titles';
  assert.equal(
    schema.slice(schema.indexOf(tablesStart), schema.indexOf('CREATE TABLE IF NOT EXISTS benefits')).trim(),
    migration.slice(migration.indexOf(tablesStart), migration.indexOf('ALTER TABLE cms_documents')).trim(),
    'Fresh Academy relations and indexes must match the incremental migration',
  );
  assert.doesNotMatch(provision, /GRANT[^;]*academy_(?:course_job_titles|modules|lessons|lesson_progress)[^;]*TO portal_cron/);
  for (const source of [verification, integration]) {
    assert.match(source, /'033_academy_learning'/);
    assert.match(source, /has_table_privilege\('portal_api',[^\n]*'SELECT'\)/);
    assert.match(source, /academyTables/);
    assert.match(source, /has_table_privilege\('portal_cron', \$1, \$2\)/);
  }
  assert.match(guard, /Migration setup requires an empty disposable database/);
  assert.match(integration, /ledgerAfterRepeat.rows, ledgerBeforeRepeat.rows/);
});

test('migration gate requires explicit disposable setup and protects legacy editorial writes', async () => {
  const [integration, migration, readiness] = await Promise.all([
    readFile('scripts/test-migrations.mjs', 'utf8'),
    readFile('api/db/migrations/038_disable_legacy_editorial_writes.sql', 'utf8').catch(() => ''),
    readFile('scripts/test-migration-readiness.mjs', 'utf8'),
  ]);
  assert.match(integration, /MIGRATION_TEST_SETUP.*required/);
  assert.match(integration, /MIGRATION_TEST_SETUP must be bootstrap or upgrade/);
  assert.match(migration, /to_regclass\('public\.cms_documents'\)/);
  assert.match(migration, /REVOKE INSERT, UPDATE, DELETE ON TABLE public\.cms_documents FROM portal_api, portal_cron/);
  assert.match(migration, /cms_revisions/);
  assert.match(migration, /cms_assets/);
  assert.match(integration, /left\(n\.nspname, 3\) <> 'pg_'/);
  assert.match(readiness, /left\(n\.nspname, 3\) <> 'pg_'/);
  assert.match(readiness, /'030_dho_job_title_catalog'/);
  assert.doesNotMatch(readiness, /\bawait migrate\(/);
});

test('migration harness rejects missing and invalid setup before opening a database pool', () => {
  const baseEnv = {
    ...process.env,
    NODE_ENV: 'test',
    MIGRATION_TEST_DISPOSABLE: 'true',
    MIGRATION_DATABASE_URL: 'postgresql://not-used@example.invalid/never-connect',
  };
  delete baseEnv.MIGRATION_TEST_SETUP;
  const missing = spawnSync(process.execPath, ['scripts/test-migrations.mjs'], {
    env: baseEnv,
    encoding: 'utf8',
  });
  assert.equal(missing.status, 1);
  assert.match(`${missing.stdout}\n${missing.stderr}`, /MIGRATION_TEST_SETUP is required/);

  const invalid = spawnSync(process.execPath, ['scripts/test-migrations.mjs'], {
    env: { ...baseEnv, MIGRATION_TEST_SETUP: 'unexpected' },
    encoding: 'utf8',
  });
  assert.equal(invalid.status, 1);
  assert.match(`${invalid.stdout}\n${invalid.stderr}`, /MIGRATION_TEST_SETUP must be bootstrap or upgrade/);
});

test('migration harness requires the approved disposable cluster marker before mutation', async () => {
  const baseEnv = {
    ...process.env,
    NODE_ENV: 'test',
    MIGRATION_TEST_DISPOSABLE: 'true',
    MIGRATION_TEST_SETUP: 'bootstrap',
    MIGRATION_DATABASE_URL: 'postgresql://not-used@example.invalid/never-connect',
  };
  const missing = { ...baseEnv };
  delete missing.MIGRATION_TEST_CLUSTER_ID;
  const missingResult = spawnSync(process.execPath, ['scripts/test-migrations.mjs'], {
    env: missing,
    encoding: 'utf8',
  });
  assert.equal(missingResult.status, 1);
  assert.match(`${missingResult.stdout}\n${missingResult.stderr}`, /MIGRATION_TEST_CLUSTER_ID is required/);

  const invalidResult = spawnSync(process.execPath, ['scripts/test-migrations.mjs'], {
    env: { ...baseEnv, MIGRATION_TEST_CLUSTER_ID: 'unsafe-marker' },
    encoding: 'utf8',
  });
  assert.equal(invalidResult.status, 1);
  assert.match(`${invalidResult.stdout}\n${invalidResult.stderr}`, /MIGRATION_TEST_CLUSTER_ID must be the PostgreSQL system identifier/);

  await assert.rejects(
    () => assertApprovedMigrationCluster({
      query: async () => ({ rows: [{ database_name: 'portal', cluster_id: null }] }),
    }, 'approved-own43-cluster'),
    /approved disposable cluster/,
  );
});

test('migration harness rejects occupied disposable databases without dropping objects', () => {
  assert.doesNotThrow(() => assertEmptyMigrationDatabase([]));
  assert.throws(
    () => assertEmptyMigrationDatabase([{ schema_name: 'public', object_name: 'users', object_kind: 'r' }]),
    /requires an empty disposable database; no database objects are dropped/,
  );
  assert.throws(
    () => assertEmptyMigrationDatabase([{ schema_name: 'pgdata', object_name: 'only_view', object_kind: 'v' }]),
    /requires an empty disposable database; no database objects are dropped/,
  );
});

test('Owner News migrations remain historical without runtime grants or readiness coupling', async () => {
  const [migration, provision, verification, migrationTest, runner] = await Promise.all([
    readFile('api/db/migrations/034_owner_news_editorial.sql', 'utf8'),
    readFile('api/db/provision.js', 'utf8'),
    readFile('api/db/verify-migrations.js', 'utf8'),
    readFile('scripts/test-migrations.mjs', 'utf8'),
    readFile('api/db/migrate.js', 'utf8'),
  ]);
  assert.match(verification, /'032_user_import_identity',[\s\S]*'033_academy_learning',[\s\S]*'034_owner_news_editorial',[\s\S]*'035_owner_news_polls'/);
  assert.match(migrationTest, /'032_user_import_identity',[\s\S]*'033_academy_learning',[\s\S]*'034_owner_news_editorial',[\s\S]*'035_owner_news_polls'/);
  for (const table of ['owner_news_home', 'owner_news_polls', 'owner_news_poll_options', 'owner_news_poll_votes']) {
    assert.match(migrationTest, new RegExp(table));
  }
  for (const check of [
    'cms_revisions_editorial_object_check', 'owner_news_polls_status_check',
    'owner_news_poll_votes_pkey', 'owner_news_one_open_poll',
    'owner_news_polls_publication_idx',
  ]) {
    assert.match(migrationTest, new RegExp(check));
  }
  assert.match(migrationTest, /vote_composite_fk/);
  assert.match(migrationTest, /home_columns/);
  assert.doesNotMatch(provision, /GRANT[^;]*owner_news_/i);
  assert.match(verification, /api_owner_news_privileges_denied/);
  assert.match(verification, /cron_owner_news_privileges_denied/);
  assert.doesNotMatch(verification, /owner_news_home_columns|owner_news_polls_status_check|owner_news_poll_votes_composite_fk/);
  assert.match(migration, /CREATE TABLE owner_news_home/);
  assert.match(migration, /INSERT INTO owner_news_home\(singleton\) VALUES \(TRUE\)/);
  assert.match(runner, /033_owner_news_editorial/);
  assert.match(runner, /034_owner_news_polls/);
  assert.match(runner, /Migration compatibility error/);
  assert.match(runner, /explicit migration plan/);
});

test('DHO naming check follows migration filenames and scans generated HTML recursively', async () => {
  const result = spawnSync(process.execPath, ['scripts/check-dho-naming.mjs'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /dho naming: ok/);
  const checker = await readFile('scripts/check-dho-naming.mjs', 'utf8');
  assert.match(checker, /const migrationFilename = \/\^\\d\+_\[a-z0-9_\]\+\\\.sql\$\//);
  assert.match(checker, /readdir\(directory, \{ withFileTypes: true \}\)/);
  assert.match(checker, /htmlFiles\(new URL\(`\$\{entry\.name\}\/`, directory\), relative\)/);
  assert.match(checker, /legacy-job-title-migration:start/);
  assert.match(checker, /legacy-job-title-migration:end/);
});

test('Firebase enable reconciliation has a durable user marker', async () => {
  const [schema, migration, verification] = await Promise.all([
    readFile('api/db/schema.sql', 'utf8'),
    readFile('api/db/migrations/026_firebase_enable_pending.sql', 'utf8'),
    readFile('api/db/verify-migrations.js', 'utf8'),
  ]);
  assert.match(schema, /firebase_enable_pending\s+BOOLEAN\s+NOT NULL DEFAULT FALSE/);
  assert.match(migration, /ADD COLUMN IF NOT EXISTS firebase_enable_pending/);
  assert.match(migration, /users_firebase_enable_pending_idx/);
  assert.match(verification, /user_firebase_enable_pending/);
});

test('contract invariants and import identity survive fresh schema and upgrades', async () => {
  const [schema, contractMigration, identityMigration, provision, verification, migrationTest] = await Promise.all([
    readFile('api/db/schema.sql', 'utf8'),
    readFile('api/db/migrations/031_contract_invariants.sql', 'utf8'),
    readFile('api/db/migrations/032_user_import_identity.sql', 'utf8'),
    readFile('api/db/provision.js', 'utf8'),
    readFile('api/db/verify-migrations.js', 'utf8'),
    readFile('scripts/test-migrations.mjs', 'utf8'),
  ]);
  assert.match(schema, /users_contract_consistency CHECK \([\s\S]*contract_type = 'pj'[\s\S]*is_pj IS TRUE[\s\S]*pj_due_day BETWEEN 1 AND 31[\s\S]*contract_type = 'clt'[\s\S]*is_pj IS FALSE[\s\S]*pj_due_day IS NULL/);
  assert.match(contractMigration, /Contract invariant preflight found/);
  assert.match(contractMigration, /SET pj_due_day = NULL[\s\S]*contract_type = 'clt'/);
  assert.match(contractMigration, /users_contract_consistency/);
  assert.match(identityMigration, /ADD COLUMN IF NOT EXISTS firebase_uid TEXT/);
  assert.match(schema, /firebase_uid TEXT/);
  assert.match(provision, /GRANT DELETE ON user_import_jobs TO portal_cron/);
  assert.match(provision, /GRANT SELECT \(expires_at\) ON user_import_jobs TO portal_cron/);
  assert.match(provision, /GRANT SELECT, UPDATE ON users TO portal_cron/);
  assert.match(provision, /GRANT SELECT, UPDATE \(once_state, updated_at\) ON reminders TO portal_cron/);
  assert.match(verification, /has_column_privilege\('portal_cron', 'public\.user_import_jobs', 'expires_at', 'SELECT'\)/);
  assert.match(verification, /user_contract_invariants/);
  assert.match(migrationTest, /const expectedVersions = \[[\s\S]*'031_contract_invariants'[\s\S]*'032_user_import_identity'/);
  assert.equal((migrationTest.match(/assert\.deepEqual\([^\n]+expectedVersions\)/g) || []).length, 2);
  assert.match(migrationTest, /cron_user_import_jobs/);
  assert.match(migrationTest, /NOT has_table_privilege\('portal_cron', 'public\.users', 'DELETE'\)/);
  assert.match(migrationTest, /NOT has_table_privilege\('portal_cron', 'public\.reminders', 'INSERT'\)/);
  assert.match(migrationTest, /AS cron_users_lock/);
  assert.match(migrationTest, /AS cron_reminders_lock/);
});

test('pending registration cleanup is resumable after external deletion failure', async () => {
  const migration = await readFile('api/db/migrations/027_pending_registration_cleanup.sql', 'utf8');
  const schema = await readFile('api/db/schema.sql', 'utf8');
  assert.match(migration, /ADD COLUMN IF NOT EXISTS firebase_cleanup_pending/);
  assert.match(migration, /pending_registrations_cleanup_idx/);
  assert.match(schema, /firebase_cleanup_pending\s+BOOLEAN\s+NOT NULL DEFAULT FALSE/);
});

test('Firebase compensation queue is durable and API-owned', async () => {
  const [schema, migration, provision, verification] = await Promise.all([
    readFile('api/db/schema.sql', 'utf8'),
    readFile('api/db/migrations/028_firebase_cleanup_queue.sql', 'utf8'),
    readFile('api/db/provision.js', 'utf8'),
    readFile('api/db/verify-migrations.js', 'utf8'),
  ]);
  for (const source of [schema, migration]) {
    assert.match(source, /CREATE TABLE IF NOT EXISTS firebase_cleanup_queue/);
    assert.match(source, /firebase_cleanup_queue_attempt_idx/);
  }
  assert.match(provision, /GRANT SELECT, INSERT, UPDATE, DELETE ON firebase_cleanup_queue TO portal_api/);
  assert.match(verification, /firebase_cleanup_queue_columns/);
  assert.match(verification, /api_firebase_cleanup_queue_privileges/);
});

test('AutoCard media, icon, crop, and fresh-install indexes stay aligned', async () => {
  const [schema, migration, verification, migrationTest] = await Promise.all([
    readFile('api/db/schema.sql', 'utf8'),
    readFile('api/db/migrations/029_autocard_media_safety.sql', 'utf8'),
    readFile('api/db/verify-migrations.js', 'utf8'),
    readFile('scripts/test-migrations.mjs', 'utf8'),
  ]);
  for (const source of [schema, migration]) {
    assert.match(source, /autocard_media_storage_key_check/);
    assert.match(source, /\^autocard-\[0-9a-f\]\{8\}-\[0-9a-f\]\{4\}-\[0-9a-f\]\{4\}-\[0-9a-f\]\{4\}-\[0-9a-f\]\{12\}/);
    assert.match(source, /autocard_cards_icon_check[\s\S]*\^\[a-z0-9\]\+\(-\[a-z0-9\]\+\)\*\$/);
    assert.match(source, /jsonb_path_exists\(.*photo_crop|jsonb_path_exists\(.*media_crop/);
  }
  for (const index of ['users_job_title_id_idx', 'users_firebase_enable_pending_idx', 'pending_registrations_cleanup_idx']) {
    assert.match(schema, new RegExp(index));
  }
  assert.match(verification, /conrelid = 'public\.autocard_media'::regclass[\s\S]*conname = 'autocard_media_storage_key_check'[\s\S]*replace\(pg_get_constraintdef\(oid\), chr\(92\) \|\| chr\(92\), chr\(92\)\)[\s\S]*\.webp\$%/);
  assert.doesNotMatch(verification, /WHERE conname = 'autocard_media_storage_key_check'\s+AND pg_get_constraintdef/);
  assert.match(verification, /has_table_privilege\('portal_api', 'public\.autocard_cards', 'SELECT'\)[\s\S]*has_table_privilege\('portal_api', 'public\.autocard_cards', 'DELETE'\)/);
  assert.match(migrationTest, /has_table_privilege\('portal_api', 'public\.autocard_media', 'SELECT'\)[\s\S]*has_table_privilege\('portal_api', 'public\.autocard_media', 'DELETE'\)/);
  assert.doesNotMatch(migrationTest, /has_table_privilege\([^\n]*'SELECT,INSERT|has_table_privilege\([^\n]*'SELECT,DELETE/);
  assert.match(verification, /'029_autocard_media_safety'/);
  assert.match(verification, /cron_cms_privileges_denied/);
});

test('profile photo crop schema is safe for fresh installs and upgrades', async () => {
  const [schema, migration, verification] = await Promise.all([
    readFile('api/db/schema.sql', 'utf8'),
    readFile('api/db/migrations/020_profile_photo_crop.sql', 'utf8'),
    readFile('api/db/verify-migrations.js', 'utf8'),
  ]);
  for (const source of [schema, migration]) {
    assert.match(source, /photo_crop\s+JSONB/);
    assert.match(source, /\{"x":0\.5,"y":0\.5,"zoom":1\}/);
    assert.match(source, /jsonb_typeof\(photo_crop\) = 'object'/);
    assert.match(source, /jsonb_typeof\(photo_crop->'x'\) = 'number'/);
    assert.match(source, /jsonb_typeof\(photo_crop->'y'\) = 'number'/);
    assert.match(source, /jsonb_typeof\(photo_crop->'zoom'\) = 'number'/);
  }
  assert.match(schema, /\('020_profile_photo_crop'\)/);
  assert.match(verification, /user_photo_crop_not_null/);
});

test('Sólides links are unique, reviewable, and removed with the Portal user', async () => {
  const [schema, migration, hardening] = await Promise.all([
    readFile('api/db/schema.sql', 'utf8'), readFile('api/db/migrations/007_solides_employee_links.sql', 'utf8'),
    readFile('api/db/migrations/008_solides_link_hardening.sql', 'utf8'),
  ]);
  for (const source of [schema, migration]) {
    assert.match(source, /CREATE TABLE IF NOT EXISTS solides_employee_links/);
    assert.match(source, /REFERENCES users\(uid\) ON DELETE CASCADE/);
    assert.match(source, /status IN \('pending', 'verified', 'disabled', 'conflict'\)/);
  }
  for (const source of [schema, hardening]) {
    assert.match(source, /UNIQUE \(employee_id\)/);
    assert.match(source, /employer_scope = 'default'/);
    assert.doesNotMatch(source, /status <> 'verified' OR \(verified_by IS NOT NULL/);
  }
});

test('governance schema retains generic constraints and audit indexes', async () => {
  const schema = await readFile('api/db/schema.sql', 'utf8');
  assert.match(schema, /knowledge_base_content_lengths/);
  assert.match(schema, /notifications_log_history_idx/);
  const schemaWithoutLedger = schema.replace(/INSERT INTO schema_migrations[\s\S]*?ON CONFLICT \(version\) DO NOTHING;/, '');
  assert.doesNotMatch(schemaWithoutLedger, /ombudsman|Ouvidoria|viewOmbudsman/i);
});

test('notification schema enforces one durable occurrence per channel', async () => {
  const schema = await readFile('api/db/schema.sql', 'utf8');
  const migration = await readFile('api/db/migrations/002_reliable_notifications.sql', 'utf8');

  for (const status of ['pending', 'sending', 'sent', 'failed', 'skipped']) assert.match(schema, new RegExp(`'${status}'`));
  assert.match(schema, /UNIQUE \(reminder_id, user_uid, scheduled_date, channel\)/);
  assert.match(schema, /channel IN \('email', 'whatsapp'\)/);
  assert.match(schema, /CREATE TABLE IF NOT EXISTS cron_status/);
  assert.match(schema, /CREATE TABLE IF NOT EXISTS audit_log/);
  assert.match(migration, /CREATE UNIQUE INDEX IF NOT EXISTS notifications_log_occurrence_key/);
});

test('cron schema stores deduplicated operational alert state', async () => {
  const schema = await readFile('api/db/schema.sql', 'utf8');
  const migration = await readFile('api/db/migrations/011_cron_alert_state.sql', 'utf8');
  assert.match(schema, /alert_signature/);
  assert.match(schema, /alert_sent_at/);
  assert.match(migration, /ADD COLUMN IF NOT EXISTS alert_signature/);
  assert.match(migration, /ADD COLUMN IF NOT EXISTS alert_sent_at/);
});

test('AutoCard crop schema is safe for fresh installs and upgrades', async () => {
  const [schema, migration, provision, verification] = await Promise.all([
    readFile('api/db/schema.sql', 'utf8'), readFile('api/db/migrations/012_autocard_media_crop.sql', 'utf8'),
    readFile('api/db/provision.js', 'utf8'), readFile('api/db/verify-migrations.js', 'utf8'),
  ]);
  for (const source of [schema, migration]) {
    assert.match(source, /media_crop\s+JSONB/);
    assert.match(source, /\{"x":0\.5,"y":0\.5,"zoom":1\}/);
    assert.match(source, /jsonb_typeof\(media_crop\) = 'object'/);
    assert.match(source, /jsonb_typeof\(media_crop->'x'\) = 'number'/);
    assert.match(source, /jsonb_typeof\(media_crop->'y'\) = 'number'/);
    assert.match(source, /jsonb_typeof\(media_crop->'zoom'\) = 'number'/);
  }
  assert.match(migration, /SET media_crop = '\{"x":0\.5,"y":0\.5,"zoom":1\}'::jsonb\s+WHERE media_crop IS NULL/);
  assert.match(migration, /ALTER COLUMN media_crop SET DEFAULT/);
  assert.match(migration, /ALTER COLUMN media_crop SET NOT NULL/);
  assert.match(schema, /'012_autocard_media_crop'/);
   assert.match(provision, /GRANT SELECT ON autocard_cards TO portal_cron/);
   assert.match(provision, /GRANT SELECT, DELETE ON autocard_media TO portal_cron/);
   assert.doesNotMatch(provision, /GRANT SELECT, DELETE ON pending_registrations TO portal_cron/);
   assert.match(provision, /GRANT SELECT, INSERT, UPDATE, DELETE ON audit_log TO portal_cron/);
  assert.match(verification, /autocard_media_crop_not_null/);
   assert.match(verification, /cron_autocard_cards_privileges/);
   assert.match(verification, /cron_autocard_media_privileges/);
   assert.match(verification, /cron_pending_registrations_denied/);
   assert.match(verification, /cron_user_import_jobs_privileges/);
   assert.match(verification, /cron_user_import_rows_denied/);
   assert.match(verification, /cron_audit_privileges/);
});

test('Pos-Cards storage is isolated, constrained, granted, and verified', async () => {
  const [schema, migration, storageMigration, ownerMigration, provision, verification, migrationTest] = await Promise.all([
    readFile('api/db/schema.sql', 'utf8'), readFile('api/db/migrations/017_pos_cards.sql', 'utf8'),
    readFile('api/db/migrations/018_pos_card_storage_key.sql', 'utf8'),
    readFile('api/db/migrations/023_pos_owner_cards.sql', 'utf8'),
    readFile('api/db/provision.js', 'utf8'), readFile('api/db/verify-migrations.js', 'utf8'),
    readFile('scripts/test-migrations.mjs', 'utf8'),
  ]);
  for (const source of [migration]) {
    assert.match(source, /CREATE TABLE IF NOT EXISTS pos_card_media/);
    assert.match(source, /CREATE TABLE IF NOT EXISTS pos_cards/);
    assert.match(source, /CREATE TABLE IF NOT EXISTS pos_card_media[\s\S]*?id\s+UUID\s+PRIMARY KEY DEFAULT gen_random_uuid\(\)/);
    assert.match(source, /CREATE TABLE IF NOT EXISTS pos_card_media[\s\S]*?storage_key\s+TEXT\s+NOT NULL UNIQUE/);
    assert.match(source, /CREATE TABLE IF NOT EXISTS pos_card_media[\s\S]*?created_at\s+TIMESTAMPTZ NOT NULL DEFAULT NOW\(\)/);
    assert.match(source, /CREATE TABLE IF NOT EXISTS pos_cards[\s\S]*?id\s+UUID\s+PRIMARY KEY DEFAULT gen_random_uuid\(\)/);
    assert.match(source, /CREATE TABLE IF NOT EXISTS pos_cards[\s\S]*?created_at\s+TIMESTAMPTZ NOT NULL DEFAULT NOW\(\)/);
    assert.match(source, /content_type TEXT\s+NOT NULL CHECK \(content_type IN \('image\/jpeg', 'image\/png', 'image\/webp'\)\)/);
    assert.match(source, /byte_size\s+INTEGER\s+NOT NULL CHECK \(byte_size BETWEEN 1 AND 3145728\)/);
    assert.match(source, /created_by\s+TEXT\s+REFERENCES users\(uid\) ON DELETE SET NULL/);
     assert.match(source, /template\s+TEXT\s+NOT NULL CHECK \(template IN \('convite_owntime'\)\)/);
    assert.match(source, /jsonb_typeof\("values"\) = 'object'/);
    assert.match(source, /media_id\s+UUID\s+REFERENCES pos_card_media\(id\) ON DELETE SET NULL/);
    assert.match(source, /CREATE TABLE IF NOT EXISTS pos_cards[\s\S]*?created_by\s+TEXT\s+REFERENCES users\(uid\) ON DELETE SET NULL/);
    assert.match(source, /CREATE TABLE IF NOT EXISTS pos_cards[\s\S]*?updated_at\s+TIMESTAMPTZ NOT NULL DEFAULT NOW\(\)/);
    assert.match(source, /pos_cards_name_check CHECK \(char_length\(btrim\(name\)\) BETWEEN 1 AND 120\)/);
    assert.match(source, /CREATE INDEX IF NOT EXISTS pos_cards_updated_idx ON pos_cards \(updated_at DESC\)/);
     assert.match(source, /CREATE INDEX IF NOT EXISTS pos_cards_template_idx ON pos_cards \(template, updated_at DESC\)/);
  }
  assert.match(schema, /template\s+TEXT\s+NOT NULL CHECK \(template IN \('convite_owntime', 'convite_owner'\)\)/);
  const exactStoragePattern = 'pos-card-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.webp$';
  assert.ok(schema.includes(exactStoragePattern));
  assert.ok(storageMigration.includes(exactStoragePattern));
  assert.match(storageMigration, /DROP CONSTRAINT IF EXISTS pos_card_media_storage_key_check/);
  assert.match(storageMigration, /RAISE EXCEPTION .*invalid storage keys/);
  assert.match(schema, /'017_pos_cards'/);
  assert.match(schema, /'018_pos_card_storage_key'/);
  assert.match(schema, /'023_pos_owner_cards'/);
  assert.match(ownerMigration, /DROP CONSTRAINT IF EXISTS pos_cards_template_check/);
  assert.match(ownerMigration, /convite_owntime', 'convite_owner/);
  assert.match(verification, /pos_cards_templates/);
  assert.match(provision, /GRANT SELECT, INSERT, UPDATE, DELETE ON pos_cards, pos_card_media TO portal_api/);
  assert.match(provision, /GRANT SELECT ON pos_cards TO portal_cron/);
  assert.match(provision, /GRANT SELECT, DELETE ON pos_card_media TO portal_cron/);
  for (const marker of [
    'pos_cards', 'pos_card_media', 'api_pos_cards_privileges', 'api_pos_card_media_privileges',
    'cron_pos_cards_privileges', 'cron_pos_card_media_privileges',
  ]) assert.match(verification, new RegExp(marker));
  assert.match(verification, /pos_card_media_storage_key_exact/);
  assert.match(verification, /conrelid = 'public\.pos_card_media'::regclass[\s\S]*conname = 'pos_card_media_storage_key_check'[\s\S]*replace\(pg_get_constraintdef\(oid\), chr\(92\) \|\| chr\(92\), chr\(92\)\)[\s\S]*\.webp\$%/);
  assert.doesNotMatch(verification, /WHERE conname = 'pos_card_media_storage_key_check'\s+AND/);
  assert.match(verification, /\^pos-card-\[0-9a-f\]\{8\}-\[0-9a-f\]\{4\}-\[0-9a-f\]\{4\}-\[0-9a-f\]\{4\}-\[0-9a-f\]\{12\}/);
  assert.match(verification, /chr\(92\) \|\| chr\(92\) \|\| '\.webp\$%'/);
  assert.doesNotMatch(verification, /pg_get_constraintdef\(oid\) LIKE '%\{8\}-%\{4\}-%\{4\}-%\{4\}-%\{12\}%'/);
  assert.match(migrationTest, /conrelid = 'public\.pos_card_media'::regclass[\s\S]*conname = 'pos_card_media_storage_key_check'/);
  assert.match(migrationTest, /canonicalStoragePattern = '[^']+\\\\\.webp\$'/);
});

test('domain constraints are present on fresh installs and upgrades', async () => {
  const sources = `${await readFile('api/db/schema.sql', 'utf8')}\n${await readFile('api/db/migrations/002_reliable_notifications.sql', 'utf8')}\n${await readFile('api/db/migrations/004_operational_hardening.sql', 'utf8')}`;
  assert.match(sources, /role IN \('viewer', 'admin'\)/);
  assert.match(sources, /contract_type IN \('clt', 'pj'\)/);
  assert.match(sources, /pj_due_day BETWEEN 1 AND 31/);
  assert.match(sources, /channel IN \('email', 'whatsapp', 'both'\)/);
  assert.match(sources, /users_contract_consistency/);
  assert.match(sources, /users_email_unique/);
  assert.match(sources, /ON DELETE SET NULL/);
});

test('job titles are managed independently and remain assigned when deactivated', async () => {
  const [schema, migration] = await Promise.all([
    readFile('api/db/schema.sql', 'utf8'), readFile('api/db/migrations/009_job_titles.sql', 'utf8'),
  ]);
  for (const source of [schema, migration]) {
    assert.match(source, /CREATE TABLE IF NOT EXISTS job_titles/);
    assert.match(source, /job_titles_name_lower_unique/);
    assert.match(source, /job_title_id\s+UUID\s+REFERENCES job_titles\(id\) ON DELETE RESTRICT/);
    assert.match(source, /active\s+BOOLEAN\s+NOT NULL DEFAULT TRUE/);
  }
  assert.match(migration, /INSERT INTO job_titles/);
});

test('DHO job title migration seeds, merges, and maps the approved names', async () => {
  const [migration, schema, verification, integration] = await Promise.all([
    readFile('api/db/migrations/030_dho_job_title_catalog.sql', 'utf8'),
    readFile('api/db/schema.sql', 'utf8'),
    readFile('api/db/verify-migrations.js', 'utf8'),
    readFile('scripts/test-migrations.mjs', 'utf8'),
  ]);
  for (const marker of ['job_titles', 'users', 'Analista de DHO', 'Analista de DHO Sênior', 'Gerente de DHO', 'page_access']) {
    assert.match(migration, new RegExp(marker));
  }
  assert.match(migration, /btrim\(name\) ~\* '\(\^\|\[\^\[:alnum:\]_\]\)RH\(\[\^\[:alnum:\]_\]\|\$\)'/);
  assert.match(migration, /migrated_name := btrim\(item\.name\)/);
  assert.match(migration, /regexp_replace\([\s\S]*E'\\\\1DHO\\\\2'[\s\S]*'i'/);
  assert.match(migration, /btrim\(migrated_name\)/);
  assert.match(migration, /char_length\(migrated_name\) > 120/);
  assert.match(migration, /RAISE EXCEPTION 'DHO job title migration aborted before mutation:/);
  assert.match(migration, /btrim\(lower\(name\)\)/);
  assert.match(migration, /btrim\(lower\(existing\.name\)\)/);
  assert.equal((migration.match(/replaced_name := regexp_replace/g) || []).length, 2);
  assert.doesNotMatch(migration, /E'\\\\1DHO\\\\2',\s*'gi'/);
  const preflightEnd = migration.indexOf('END $$;', migration.indexOf('before mutation'));
  const firstMutation = Math.min(...['DROP INDEX', 'DROP CONSTRAINT', 'UPDATE ', 'DELETE FROM'].map((token) => migration.indexOf(token)));
  assert.ok(preflightEnd >= 0 && preflightEnd < firstMutation);
  assert.match(migration, /UPDATE users SET job_title_id = target_id/);
  assert.match(migration, /target\.active OR source\.active/);
  assert.match(migration, /target\.page_access \|\| source\.page_access/);
  assert.match(migration, /DROP INDEX IF EXISTS job_titles_name_lower_unique/);
  assert.match(migration, /CREATE UNIQUE INDEX IF NOT EXISTS job_titles_name_lower_unique ON job_titles \(btrim\(lower\(name\)\)\)/);
  assert.match(integration, /const overflowName = `RH \$\{'x'\.repeat\(117\)\}`/);
  assert.match(integration, /await assert\.rejects\(client\.query\(dhoMigration\), \/before mutation\//);
  assert.match(integration, /name: 'RH RH'.*expected: 'DHO DHO'/);
  assert.match(integration, /name: 'Legacy DHO Merge'/);
  assert.match(integration, /assert\.deepEqual\(mergedTitle\.rows, \[\{ active: false, page_access: \{ autocard: true, posCards: true \} \}\]\)/);
  assert.match(integration, /ALTER TABLE job_titles DROP CONSTRAINT IF EXISTS job_titles_name_no_legacy_rh_check/);
  assert.match(integration, /setupMode === 'bootstrap'[\s\S]*Assistente de RH'[\s\S]*Coordenador de RH'/);
  assert.match(integration, /Assistente de RH', FALSE, '\{"autocard":false,"posCards":false\}'::jsonb/);
  assert.match(integration, /pg_get_constraintdef\(oid\)/);
  for (const source of [schema, migration]) {
    assert.match(source, /job_titles_name_no_legacy_rh_check/);
    assert.match(source, /name !~\* '\(\^\|\[\^\[:alnum:\]_\]\)RH\(\[\^\[:alnum:\]_\]\|\$\)'/);
  }
  assert.match(verification, /job_titles_no_legacy_rh_constraint/);
  assert.match(verification, /btrim\(name\) ~\* '\(\^\|\[\^\[:alnum:\]_\]\)rh\(\[\^\[:alnum:\]_\]\|\$\)'/);
  assert.match(migration, /active = FALSE/);
  const canonical = migration.slice(migration.indexOf('-- canonical-job-titles:start'), migration.indexOf('-- canonical-job-titles:end'));
  assert.doesNotMatch(canonical, /\bRH\b/i);
});

test('historical CMS migration remains byte-preserved while runtime privileges are denied', async () => {
  const [migration, verification, provision, migrate] = await Promise.all([
    readFile('api/db/migrations/015_cms_editor.sql', 'utf8'),
    readFile('api/db/verify-migrations.js', 'utf8'),
    readFile('api/db/provision.js', 'utf8'),
    readFile('api/db/migrate.js', 'utf8'),
  ]);
  for (const table of ['cms_documents', 'cms_revisions', 'cms_assets']) {
    assert.match(migration, new RegExp(`CREATE TABLE IF NOT EXISTS ${table}`));
  }
  for (const value of ['knowledge', 'academy', 'benefit', 'announcement', 'reminder', 'draft', 'published', 'scheduled', 'archived']) {
    assert.match(migration, new RegExp(`'${value}'`));
  }
  for (const constraint of [
    'cms_documents_content_type_check', 'cms_revisions_status_check', 'cms_revisions_blocks_check',
    'cms_documents_published_revision_id_fkey', 'cms_documents_draft_revision_id_fkey',
    'cms_documents_scheduled_revision_id_fkey',
  ]) assert.match(migration, new RegExp(constraint));
  assert.match(migration, /UNIQUE \(content_type, source_id\)/);
  assert.match(migration, /UNIQUE \(document_id, version\)/);
  assert.match(migration, /storage_key UUID/);
  assert.match(migration, /jsonb_typeof\(metadata\) = 'object'/);
  assert.match(migration, /byte_size BIGINT NOT NULL CHECK \(byte_size BETWEEN 1 AND 52428800\)/);
  for (const mimeType of ['image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'video/mp4', 'video/webm', 'video/quicktime']) {
    assert.match(migration, new RegExp(`'${mimeType}'`));
  }
  assert.doesNotMatch(migration, /cms_documents_content_type_source_id_idx/);
  assert.match(migration, /CREATE INDEX IF NOT EXISTS cms_revisions_status_idx/);
  assert.doesNotMatch(migration, /ALTER TABLE (?!cms_)/);
  assert.match(verification, /'015_cms_editor'/);
  assert.match(verification, /api_cms_privileges_denied/);
  assert.match(verification, /cron_cms_privileges_denied/);
  assert.doesNotMatch(provision, /GRANT[^;]*cms_documents|GRANT[^;]*cms_revisions|GRANT[^;]*cms_assets/i);
  assert.ok(migrate.indexOf('await grantRuntimeAccess(client)') > migrate.indexOf('for (const file of files)'));
});

test('historical CMS asset deletion state remains preserved but is not a readiness dependency', async () => {
  const [migration, verification] = await Promise.all([
    readFile('api/db/migrations/019_cms_asset_deletion_state.sql', 'utf8').catch(() => ''),
    readFile('api/db/verify-migrations.js', 'utf8'),
  ]);
  assert.match(migration, /deleting_at\s+TIMESTAMPTZ/);
  assert.doesNotMatch(verification, /cms_asset_deleting_at/);
});
