# Companion integration migration (PostgreSQL / Supabase)

`001_companion_v16.sql` is additive to the existing schema in `database/models.py`. It creates seven Companion tables, extends the five original table relationships and roles, preserves existing user/question/mock/test/attempt rows, and enables RLS on the new tables (no browser-facing policies yet).

**Deployment order**
1. Back up the intended database and verify the original five Companion tables and their column types, constraints and FastAPI database role. Do not use the public Supabase anon key for migrations.
2. Run the SQL against a disposable/staging PostgreSQL database first. It must succeed twice; verify preserved data, new constraints and RLS. Standard `psql -v ON_ERROR_STOP=1 -f database/migrations/001_companion_v16.sql` uses the operator's configured database connection. Do not paste credentials into a command, log, or Git.
3. Test the migration with the app. The new PostgreSQL source expects this migration to be applied **before** enabling the new Companion code; the previous application remains compatible with the additive schema.
4. Only after staging verification, apply to the confirmed production database, build the React app (`npm ci && npm run build`) and deploy the API/frontend. No browser-local demo datasets are imported.
5. For rollback, revert the application deployment first. Leave additive tables intact to preserve user records. Do not drop progress or attempt tables as a routine rollback.

The test script `scripts/test_companion_v16_schema.py` requires a fresh disposable test DB named `companion_test*` plus `COMPANION_TEST_DSN`. Never run it against actual production data.

Stable segment identity: existing React editors now send `segment_id` on each retained activity, null for newly added activities, and `expected_version` for concurrency. Existing results stay associated after reordering or editing; omitted child rows are archived on PostgreSQL rather than deleted.

`002_companion_v16_parity.sql` adds separate block notes, member assignment, per-member subject/activity classification and private reusable block templates. It is additive; run after 001 on the correct database. The staging guard applies both numbered SQL files in order. No user question/attempt records are copied across environments. New copy/repeat/bulk/reschedule operations are transactional, authorization-checked and preserve stable source IDs/history; mock preview does not persist imported drafts or disclose answer keys.
